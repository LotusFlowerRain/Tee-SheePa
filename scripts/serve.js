// Serves the folder as it is, for working on the app. Not for a course: use server/node.js there.
// With --shared it is also a shared server for many courses, in memory, see scripts/shared.js.
// @ts-check
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = /** @type {Record<string, string>} */ ({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.csv': 'text/csv; charset=utf-8',
});
const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.argv[2] ?? 4173);
const shared = process.argv.includes('--shared') ? (await import('./shared.js')).sharedServer() : null;

createServer(async (req, res) => {
  let path;
  try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (shared && /^\/(api|c)\//.test(path)) { await shared(req, res); return; }
  const file = normalize(join(root, path.endsWith('/') ? `${path}index.html` : path));
  const inside = file.startsWith(root) && !file.slice(root.length).split(sep).some(part => part.startsWith('.') || part === 'node_modules');
  const info = inside ? await stat(file).catch(() => null) : null;
  if (!info?.isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  // The mark keeps the app from storing its files on the device, so that a change shows at once.
  if (file.endsWith('index.html')) res.end((await readFile(file, 'utf8')).replace('<html lang="en">', '<html lang="en" data-dev>'));
  else createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`Tee-SheePa on http://localhost:${port}`));
