// A small stand-in for Cloudflare, so the tests can run the real src/worker.js on plain Node.
// It is for tests only. "npm run dev" uses Cloudflare's own runtime.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { WebSocketServer } from 'ws';
import worker, { Hub } from '../src/worker.js';

const RealResponse = globalThis.Response;
globalThis.Response = class extends RealResponse {
  constructor(body, init = {}) { super(body, init.status === 101 ? { ...init, status: 200 } : init); this.upgrade = init.webSocket; }
  static json(b, i = {}) { return new this(JSON.stringify(b), { ...i, headers: { ...i.headers, 'Content-Type': 'application/json' } }); }
};
globalThis.WebSocketPair = class { constructor() {
  const on = {}, early = []; let real = null;
  this[1] = { accept() {}, addEventListener: (t, f) => { on[t] = f; }, send: d => real ? real.send(d) : early.push(d), close: c => real?.close(c) };
  this[0] = { bind(ws) { real = ws; early.forEach(d => ws.send(d));
    ws.on('message', (d, bin) => on.message({ data: bin ? d.buffer.slice(d.byteOffset, d.byteOffset + d.length) : d.toString() })); ws.on('close', () => on.close({})); ws.on('error', () => {}); } };
} };
const TYPES = { css: 'text/css', js: 'text/javascript', png: 'image/png', svg: 'image/svg+xml', html: 'text/html' };
const asset = async p => { try { if (/\.\.|_headers|\/$/.test(p)) throw 0; return new Response(await readFile(new URL('../public' + p, import.meta.url)), { headers: { 'Content-Type': TYPES[p.split('.').pop()] || 'application/octet-stream' } }); } catch { return new Response('Not found', { status: 404 }); } };

export async function start(vars = {}, port = 0, store = new Map()) {
  let hub = null;
  const storage = { get: async k => store.get(k), put: async (k, v) => { store.set(k, structuredClone(v)); } };
  const load = async () => { let wait; hub = new Hub({ storage, blockConcurrencyWhile: f => { wait = f(); } }, env); await wait; };
  const env = { ...vars, ASSETS: { fetch: r => asset(new URL(r.url).pathname) }, HUB: { idFromName: n => n, get: () => ({ fetch: r => hub.fetch(r) }) } };
  await load();
  const request = (q, body) => new Request('http://' + q.headers.host + q.url, { method: q.method, body, headers: { 'cf-connecting-ip': '127.0.0.1', ...q.headers, 'x-up': q.headers.upgrade || '' } });
  // Node's Request drops the Upgrade header, so put it back.
  const withUpgrade = r => new Proxy(r, { get: (t, k) => k === 'headers' ? { get: h => h === 'Upgrade' ? t.headers.get('x-up') : t.headers.get(h) } : typeof t[k] === 'function' ? t[k].bind(t) : t[k] });
  const server = http.createServer(async (q, res) => {
    const parts = []; for await (const c of q) parts.push(c);
    const p = q.url.split('?')[0]; let r = p === '/index.html' ? { ok: false } : await asset(p);
    if (!r.ok) r = await worker.fetch(request(q, parts.length ? Buffer.concat(parts) : undefined), env);
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
  });
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', async (q, sock, head) => {
    const r = await worker.fetch(withUpgrade(request(q)), env);
    if (!r.upgrade) return sock.end(`HTTP/1.1 ${r.status} No\r\n\r\n`);
    wss.handleUpgrade(q, sock, head, ws => r.upgrade.bind(ws));
  });
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  return { port: server.address().port, store, stop() { hub.hub.stop(); wss.clients.forEach(c => c.terminate()); server.closeAllConnections(); server.close(); } };
}
