// The shared server (server/host.js) in memory, for working on the app and for the
// tests: node scripts/serve.js 4173 --shared. Everything is gone when it stops. The
// real one runs on Cloudflare, see wrangler.host.jsonc.
// @ts-check
import { Readable } from 'node:stream';
import pkg from '../package.json' with { type: 'json' };
import { handle } from '../server/app.js';
import { NEW, gone, oneMore, route } from '../server/host.js';
import { open } from '../server/node.js';

/** @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>} */
export function sharedServer() {
  /** @type {Map<string, ReturnType<typeof open>['data']>} */
  const courses = new Map();
  /** @type {ReturnType<typeof oneMore>} */
  let desk = null;
  return async (req, res) => {
    const address = req.socket.remoteAddress ?? '', hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const request = new Request(new URL(req.url ?? '/', 'http://localhost'), {
      method: req.method, headers: /** @type {Record<string, string>} */ (req.headers),
      ...(hasBody ? { body: /** @type {ReadableStream} */ (Readable.toWeb(req)), duplex: 'half' } : {}),
    });
    const answer = await route(request, {
      version: pkg.version, mayOpen: async () => { const next = oneMore(desk, address, Date.now()); desk = next ?? desk; return next !== null; },
      course: id => async inner => {
        if (!courses.has(id) && inner.headers.has(NEW)) { const { data } = open(':memory:'); data.hosted = true; courses.set(id, data); }
        const data = courses.get(id);
        if (!data) return gone(inner);
        return handle(inner, { data, now: Date.now, version: pkg.version, address, erase: async () => { courses.delete(id); } });
      },
    });
    res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
  };
}
