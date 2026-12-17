// The Cloudflare side of Drifty. Files in public/ are served by Cloudflare itself.
// Everything else lands here. One Durable Object holds all live rooms.
import { createHub } from './hub.js';

const SECURITY = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };
const PAGES = { '/': '/index.html', '/index.html': '/index.html', '/admin': '/admin.html', '/rules': '/rules.html' };
const esc = s => s.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const text = (body, status) => new Response(body, { status, headers: SECURITY });

export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    const hub = () => env.HUB.get(env.HUB.idFromName('main'));
    if (p === '/health') return text('ok', 200);
    if (p === '/live') {
      let same = false; try { same = new URL(req.headers.get('Origin')).host === url.host; } catch {}
      if (req.headers.get('Upgrade') !== 'websocket' || !same) return text('Not allowed', 403);
      return hub().fetch(req);
    }
    if (p === '/admin/api' && req.method === 'POST') return hub().fetch(req);
    if (req.method !== 'GET' && req.method !== 'HEAD') return text('Not allowed', 405);

    const room = p.match(/^\/r\/([0-9a-f]{8})$/), file = room ? '/index.html' : Object.hasOwn(PAGES, p) && PAGES[p];
    if (!file) return text('Not found', 404);
    const page = await env.ASSETS.fetch(new Request(url.origin + file));
    if (!page.ok) return text('Not found', 404);
    let html = await page.text();
    if (file === '/index.html') {
      let title = ''; // a shared link shows the room's title on X. The page must still open if that lookup fails.
      if (room) try { title = await (await hub().fetch(new Request(url.origin + '/title/' + room[1]))).text(); } catch {}
      html = html.replaceAll('{{ORIGIN}}', () => esc(url.origin)).replaceAll('{{TITLE}}', () => esc(title || 'Drifty: drop in on strangers talking'));
    }
    return new Response(req.method === 'HEAD' ? null : html, { headers: { ...SECURITY, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
  }
};

export class Hub {
  constructor(ctx, env) {
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get('moderation') || {};
      this.hub = createHub({
        adminKey: env.ADMIN_KEY || '', tz: env.NIGHTLY_TZ || undefined, nightHour: Number(env.NIGHTLY_HOUR ?? 22), roomSecs: Number(env.ROOM_SECS || 1200),
        saved, save: m => { ctx.storage.put('moderation', m).catch(e => console.error('save failed', e)); },
        log: (type, data) => console.log(JSON.stringify({ type, ...data })) });
    });
  }
  async fetch(req) {
    const p = new URL(req.url).pathname, ip = req.headers.get('CF-Connecting-IP') || 'local'; // Cloudflare sets this, so visitors can't fake it
    if (p.startsWith('/title/')) return new Response(this.hub.title(p.slice(7)));
    if (p === '/admin/api') {
      let m = null; try { const b = await req.text(); if (b.length <= 2000) m = JSON.parse(b); } catch {}
      const [status, body] = this.hub.admin(m, ip);
      return Response.json(body, { status, headers: { ...SECURITY, 'Cache-Control': 'no-store' } });
    }
    if (!this.hub.allow(ip)) return new Response('Too many connections', { status: 429 });
    const { 0: client, 1: ws } = new WebSocketPair();
    ws.accept(); try { ws.binaryType = 'arraybuffer'; } catch {}
    let shut = false;
    const close = code => { if (shut) return; shut = true; try { ws.close(code); } catch {} };
    const live = this.hub.open({
      send(d) { if (!shut) try { ws.send(d); } catch { close(1011); live.close(); } },
      close, waiting: () => ws.bufferedAmount || 0
    }, ip, req.headers.get('User-Agent') || '');
    ws.addEventListener('message', e => live.message(typeof e.data === 'string' ? e.data : new Uint8Array(e.data)));
    ws.addEventListener('close', () => { live.close(); close(1000); });
    ws.addEventListener('error', () => { live.close(); close(1011); });
    return new Response(null, { status: 101, webSocket: client });
  }
}
