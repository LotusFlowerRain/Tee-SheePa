// Runs the server on any computer with Node: "npm start". It keeps everything in
// one SQLite file and serves the app as well, so there is one address for all.
// Settings come from the environment: PORT, HOST and DATA_DIR.
// @ts-check
import { createReadStream } from 'node:fs';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import * as sqlite from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createGzip, gzipSync } from 'node:zlib';
import pkg from '../package.json' with { type: 'json' };
import { HOUR } from '../core/time.js';
import { handle, namesSince, tidy } from './app.js';
import { Data } from './data.js';

/** @typedef {import('node:http').IncomingMessage} IncomingMessage */
/** @typedef {import('node:http').ServerResponse} ServerResponse */

const APP = fileURLToPath(new URL('..', import.meta.url));
/** What the app is made of. Nothing else in the folder can be read from outside. */
const FILES = /^\/(index\.html|round\.html|sw\.js|manifest\.webmanifest|(app|core|assets|demo|courses)(\/[\w-][\w.-]*)+)$/;
const TYPES = /** @type {Record<string, string>} */ ({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json', '.csv': 'text/csv; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
});
const HEADERS = {
  // The rest of the policy is in index.html, so that it also holds on hosts without headers. This part only works as a header.
  'content-security-policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin',
};
const COPIES = 7;

/** Node 26.11 gave it a new name. @type {typeof import('node:sqlite').DatabaseSync} */
export const Database = /** @type {any} */ (sqlite).Database ?? sqlite.DatabaseSync;

/** The database in a file, or in memory for the tests. @param {string} file */
export function open(file) {
  const db = new Database(file, { timeout: 5000 });
  // FULL: what was answered with 200 is on the disk. secure_delete: an erased name is gone from the file too.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON');
  /** @type {Map<string, import('node:sqlite').StatementSync>} */
  const ready = new Map();
  const prepared = (/** @type {string} */ sql) => {
    const statement = ready.get(sql) ?? db.prepare(sql);
    ready.set(sql, statement);
    return statement;
  };
  const data = new Data({
    all: (sql, ...values) => prepared(sql).all(...values),
    run: (sql, ...values) => { prepared(sql).run(...values); },
    transaction: fn => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK');
        throw error;
      }
    },
  });
  return { db, data };
}

/**
 * Start the server.
 * @param {{port?: number, host?: string, folder?: string, now?: () => number}} [settings] port 0 takes any free port
 */
export async function start({ port = 8080, host, folder = 'data', now = Date.now } = {}) {
  const home = resolve(folder), copies = join(home, 'copies');
  await mkdir(copies, { recursive: true });
  const { db, data } = open(join(home, 'tee-sheepa.db'));

  const server = createServer((req, res) => {
    respond(req, res, { data, now, version: pkg.version, address: req.socket.remoteAddress ?? '' }).catch(error => {
      console.error(error);
      if (res.headersSent) res.destroy();
      else res.writeHead(500, HEADERS).end();
    });
  });
  // Phones send a position every 30 or 60 seconds. A kept connection saves their battery.
  server.keepAliveTimeout = 120_000;

  /** Once an hour, for the nights when nobody opens the app. */
  const nightly = async () => {
    try {
      tidy(data, now());
      const today = String(data.meta('tidied'));
      await copy(db, copies, today, now(), namesSince(data, today));
      // Old names stay readable in the log beside the database until it is emptied.
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch (error) { console.error('The daily clean up or copy failed.', error); }
  };
  await nightly();
  /** @type {Promise<void>} */
  let copying = Promise.resolve();
  const timer = setInterval(() => { copying = nightly(); }, HOUR);

  try {
    await new Promise((done, failed) => { server.once('error', failed).listen(port, host, () => done(undefined)); });
  } catch (error) {
    clearInterval(timer);
    db.close();
    throw error;
  }
  const address = /** @type {import('node:net').AddressInfo} */ (server.address());

  return {
    port: address.port,
    /** Finish what is being answered, then close the file. */
    async close() {
      clearInterval(timer);
      const closed = new Promise(done => { server.close(done); });
      server.closeIdleConnections();
      const late = setTimeout(() => server.closeAllConnections(), 3000);
      await Promise.all([closed, copying]);
      clearTimeout(late);
      db.close();
    },
  };
}

/** @param {IncomingMessage} req @param {ServerResponse} res @param {import('./app.js').Env} env */
async function respond(req, res, env) {
  let request;
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!/^\/api\//.test(url.pathname)) return await sendFile(req, res, url.pathname);
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    request = new Request(url, {
      method: req.method, headers: /** @type {Record<string, string>} */ (req.headers),
      ...(hasBody ? { body: /** @type {ReadableStream} */ (Readable.toWeb(req)), duplex: 'half' } : {}),
    });
  } catch {
    res.writeHead(400, HEADERS).end();
    return;
  }
  const answer = await handle(request, env), body = Buffer.from(await answer.arrayBuffer());
  if (body.length < 2000 || !takesGzip(req)) res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(body);
  else res.writeHead(answer.status, { ...Object.fromEntries(answer.headers), 'content-encoding': 'gzip' }).end(gzipSync(body));
}

/** Text gets four times smaller, which matters on the seventh fairway. @param {IncomingMessage} req */
const takesGzip = req => /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));

/** @param {IncomingMessage} req @param {ServerResponse} res @param {string} path */
async function sendFile(req, res, path) {
  const name = path === '/' ? '/index.html' : path;
  const info = FILES.test(name) && (req.method === 'GET' || req.method === 'HEAD') ? await stat(join(APP, name)).catch(() => null) : null;
  if (!info?.isFile()) {
    res.writeHead(404, { ...HEADERS, 'content-type': 'text/plain' }).end('Not found');
    return;
  }
  // Ask every time, so that all files come from the same version after an update.
  const etag = `W/"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`;
  const headers = { ...HEADERS, etag, 'cache-control': 'no-cache', vary: 'accept-encoding' };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers).end(); return; }
  const type = TYPES[extname(name)] ?? 'application/octet-stream', small = /charset|json|svg/.test(type) && takesGzip(req);
  res.writeHead(200, { ...headers, 'content-type': type, ...(small ? { 'content-encoding': 'gzip' } : { 'content-length': info.size }) });
  if (req.method === 'HEAD') { res.end(); return; }
  const file = createReadStream(join(APP, name)).on('error', () => res.destroy());
  (small ? file.pipe(createGzip()) : file).pipe(res);
}

/**
 * Keep a copy of the database for each of the last days. Names that should be
 * gone are taken out of the older copies too.
 * @param {import('node:sqlite').DatabaseSync} db @param {string} folder @param {string} today at the course @param {number} now
 * @param {string} since  the first day that keeps its names today. A copy only knows what was chosen when it was made
 */
async function copy(db, folder, today, now, since) {
  const name = `tee-sheepa-${today}.db`;
  const all = async () => (await readdir(folder)).filter(f => /^tee-sheepa-[\d-]+\.db$/.test(f)).sort();
  if ((await all()).includes(name)) return;
  // Under another name first: a copy that was cut off must not look like a good one.
  await sqlite.backup(db, join(folder, 'unfinished'));
  await rename(join(folder, 'unfinished'), join(folder, name));
  const kept = await all();
  for (const old of kept.splice(0, Math.max(0, kept.length - COPIES))) await rm(join(folder, old));
  for (const file of kept) {
    const old = open(join(folder, file));
    try {
      tidy(old.data, now);
      for (const day of old.data.namedDays(since)) old.data.eraseNames(day);
      old.data.forgetPhones(); // their round is over long before anybody needs the copy
    } finally { old.db.close(); }
  }
}

if (import.meta.main) {
  const { PORT, HOST, DATA_DIR } = process.env;
  try {
    const running = await start({ port: PORT ? Number(PORT) : undefined, host: HOST, folder: DATA_DIR });
    console.log(`Tee-SheePa is running on http://localhost:${running.port}`);
    const stop = () => { running.close().then(() => process.exit(0)); };
    process.once('SIGINT', stop).once('SIGTERM', stop);
  } catch (error) {
    const code = /** @type {NodeJS.ErrnoException} */ (error).code;
    console.error(code === 'EADDRINUSE' ? 'This port is in use. Choose another one with PORT.' : error);
    process.exit(1);
  }
}
