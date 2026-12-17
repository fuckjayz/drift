import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { randomBytes } from 'node:crypto';
import WebSocket from 'ws';
import { start } from './fake-cloudflare.js';

const pause = ms => new Promise(r => setTimeout(r, ms));
const open = []; after(() => { open.forEach(s => s.stop()); setTimeout(() => process.exit(), 50).unref(); });
const site = async (...a) => { const s = await start(...a); open.push(s); return s; };
const until = async (f, what) => { for (let i = 0; i < 150; i++) { const v = f(); if (v) return v; await pause(20); } assert.fail('Timed out: ' + (what || f)); };
let n = 0;
async function person(s, { ip = '10.0.0.' + ++n, agent = 'Test', dev = randomBytes(16).toString('hex'), token } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${s.port}/live`, { headers: { Origin: `http://127.0.0.1:${s.port}`, 'CF-Connecting-IP': ip, 'User-Agent': agent } });
  const p = { ws, ip, agent, dev, said: [], voice: [], rooms: new Map(), bytes: 0, room: null, do: (op, d) => ws.send(JSON.stringify({ op, ...d })), you: () => p.room?.you };
  ws.on('message', (d, bin) => {
    p.bytes += d.length; if (bin) return p.voice.push(d);
    const m = JSON.parse(d);
    if (m.t === 'hello') p.token = m.token; if (m.t === 'room') p.room = m.room; if (m.why || m.text) p.said.push(m.why || m.text);
    if (m.t === 'left') p.room = null; if (m.t === 'rooms') p.rooms = new Map(m.rooms.map(r => [r.id, r]));
    if (m.t === 'delta') { m.del.forEach(i => p.rooms.delete(i)); m.set.forEach(r => p.rooms.set(r.id, r)); }
  });
  await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
  p.do('hello', { dev, token }); await until(() => p.token); return p;
}
const host = async (s, o, title = 'A test room') => { const h = await person(s, o); h.do('create', { topic: 'fun', title }); await until(() => h.you()?.role === 'speaker', 'host on stage'); return h; };
const enter = async (p, id) => { p.do('join', { id }); await until(() => p.room?.id === id, 'joined'); return p; };
const talk = async p => { p.do('mute', { on: false }); await until(() => p.you().role === 'speaker' && !p.you().muted, 'unmuted'); };

test('bad input never takes the site down', async () => {
  const s = await site();
  const raw = line => new Promise(r => { const c = net.connect(s.port, '127.0.0.1', () => c.write(line + '\r\nHost: x\r\nConnection: close\r\n\r\n')); c.on('data', () => {}); c.on('close', r); });
  await raw('GET // HTTP/1.1'); await raw('GET /%00 HTTP/1.1'); await raw('GET /%zz HTTP/1.1');
  const p = await person(s);
  p.do('create', { topic: 'fun', title: { toString: 1, valueOf: 1 } });
  for (const x of ['null', '[]', '{', '"x"', '{"op":"__proto__"}', '{"op":"toString"}', '{"op":"vote"}', '{"op":"remove","pid":{}}', '{"op":"got","n":"x"}']) p.ws.send(x);
  p.ws.send(Buffer.alloc(9)); p.ws.send(Buffer.alloc(640));
  await pause(1100); p.do('create', { topic: 'fun', title: 'Still here' }); await until(() => p.room);
  assert.equal(await (await fetch(`http://127.0.0.1:${s.port}/health`)).text(), 'ok');
});

test('pages, headers and link previews', async () => {
  const s = await site(), u = `http://127.0.0.1:${s.port}`, h = await host(s, {}, 'Cats <b> & "dogs"');
  const page = await fetch(u + '/r/' + h.room.id), html = await page.text();
  assert.ok(html.includes('og:title" content="Cats &#60;b&#62; &#38; &#34;dogs&#34;"')); assert.ok(html.includes(u + '/card.png?v=2')); assert.ok(!html.includes('{{'));
  assert.ok(page.headers.get('content-security-policy'));
  for (const [p, c] of [['/', 200], ['/rules', 200], ['/admin', 200], ['/app.js', 200], ['/r/00000000', 200], ['/nope', 404], ['/constructor', 404]]) assert.equal((await fetch(u + p)).status, c, p);
  await assert.rejects(new Promise((r, j) => { const w = new WebSocket(u.replace('http', 'ws') + '/live', { origin: 'https://evil.example' }); w.on('open', r); w.on('error', j); }));
});

test('voice reaches everyone else, and slow listeners are skipped', async () => {
  const s = await site(), h = await host(s), a = await enter(await person(s), h.room.id);
  await until(() => a.you().role === 'speaker'); assert.ok(a.you().muted, 'nobody joins with a live mic');
  a.ws.send(Buffer.alloc(640)); h.ws.send(Buffer.alloc(640, 7)); await until(() => a.voice.length);
  assert.equal(a.voice[0].length, 641); assert.equal(a.voice[0][1], 7); assert.equal(h.voice.length, 0);
  await talk(a); a.ws.send(Buffer.alloc(640, 9)); await until(() => h.voice.length); // no permission needed from the host
  for (let i = 0; i < 10; i++) { for (let k = 0; k < 30; k++) h.ws.send(Buffer.alloc(640)); await pause(1010); }
  assert.equal(a.voice.length, 250); // never confirmed hearing anything
  a.do('got', { n: 250 }); await pause(50); h.ws.send(Buffer.alloc(640)); await until(() => a.voice.length === 251);
});

test('a ban hits the browser, not everyone on the same IP address', async () => {
  const s = await site(), ip = '20.0.0.1', agent = 'iPhone', neighbour = await person(s, { ip, agent });
  const h = await host(s), id = h.room.id, bad = await enter(await person(s, { ip, agent }), id); await talk(bad);
  for (let i = 0; i < 2; i++) { const r = await enter(await person(s), id); r.do('report', { pid: bad.you().pid, reason: 'Spam or a scam' }); r.do('report', { pid: bad.you().pid, reason: 'Spam or a scam' }); }
  await pause(150); assert.ok(bad.room, 'two people are not enough');
  const third = await enter(await person(s), id); third.do('report', { pid: bad.you().pid, reason: 'Spam or a scam' }); await until(() => !bad.room);
  neighbour.do('create', { topic: 'fun', title: 'I did nothing' }); await until(() => neighbour.room);
  const again = await person(s, { ip, agent, dev: bad.dev }); again.do('join', { id }); await until(() => again.said.some(t => /reports against you/.test(t)));
  const sneaky = await enter(await person(s, { ip, agent }), id); sneaky.do('mute', { on: false }); await until(() => sneaky.said.some(t => /can't speak/.test(t)));
  const other = await enter(await person(s, { ip, agent: 'Android' }), id); await talk(other);
  const s2 = await site({}, 0, s.store), back = await person(s2, { dev: bad.dev }); back.do('create', { topic: 'fun', title: 'After restart' });
  await until(() => back.said.length); assert.ok(!back.room, 'bans survive a restart');
});

test('someone the host removed cannot come back in a new tab', async () => {
  const s = await site(), h = await host(s), b = await enter(await person(s), h.room.id); await talk(b);
  h.do('remove', { pid: b.you().pid }); await until(() => !b.room);
  const tab = await person(s, { ip: b.ip, dev: b.dev }); tab.do('join', { id: h.room.id }); await until(() => tab.said.includes('You were removed from that room.')); assert.ok(!tab.room);
  const hidden = await enter(await person(s, { ip: b.ip }), h.room.id); hidden.do('mute', { on: false }); await until(() => hidden.said.some(t => /can't speak/.test(t)));
});

const thisHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
test('the nightly room has no host and outlives everyone in it', async () => {
  const s = await site({ NIGHTLY_HOUR: String(thisHour()) }), one = await person(s), id = (await until(() => [...one.rooms.values()].find(r => r.nightly))).id;
  await enter(one, id); await talk(one); const two = await enter(await person(s), id); await talk(two);
  assert.ok(!one.you().host); one.do('remove', { pid: two.you().pid }); one.do('endroom'); await pause(200); assert.ok(two.room);
  one.do('leave'); await pause(200); assert.ok(two.room);
  const s2 = await site({ NIGHTLY_HOUR: String(thisHour()) }), x = await person(s2); await until(() => x.rooms.has(id), 'same link after a restart');
});

test('when the host leaves, the room ends for everyone and leaves the list', async () => {
  const s = await site(), watcher = await person(s);
  for (const how of ['leave', 'endroom', 'switch', 'bye']) {
    const h = await host(s), a = await enter(await person(s), h.room.id), id = h.room.id; await talk(a); await until(() => watcher.rooms.has(id));
    if (how === 'switch') { const o = await host(s); h.do('join', { id: o.room.id }); } else if (how === 'bye') { h.do('bye'); h.ws.close(); } else h.do(how);
    if (how === 'bye') { await until(() => !watcher.rooms.has(id), 'hidden from the list at once'); for (let i = 0; i < 4 && a.room; i++) await pause(2300); } else await until(() => !a.room, how);
    assert.ok(!a.room, how); assert.ok(a.said.some(t => /host (left|ended)/.test(t))); await until(() => !watcher.rooms.has(id), 'gone from the list');
  }
});

test('a host who goes to another app for a moment keeps the room', async () => {
  const s = await site(), h = await host(s), a = await enter(await person(s), h.room.id); h.do('away', { on: true }); await pause(50); h.ws.close(); await pause(9000); assert.ok(a.room);
  const back = await person(s, { token: h.token, dev: h.dev }); await until(() => back.room); assert.ok(back.you().host);
});

test('only the host can remove people, and nobody can mute someone else', async () => {
  const s = await site(), h = await host(s), a = await enter(await person(s), h.room.id), b = await enter(await person(s), h.room.id); await talk(a);
  b.do('remove', { pid: a.you().pid }); b.do('endroom'); h.do('mute', { on: true, pid: a.you().pid }); await pause(250); assert.ok(a.room && !a.you().muted);
  h.do('remove', { pid: a.you().pid }); await until(() => !a.room); assert.ok(b.room);
});

test('twelve mics, then a line', async () => {
  const s = await site(), h = await host(s), all = []; for (let i = 0; i < 11; i++) { const p = await enter(await person(s), h.room.id); await talk(p); all.push(p); }
  const p = await enter(await person(s), h.room.id), q = await enter(await person(s), h.room.id); assert.equal(p.you().role, 'listener');
  p.do('mute', { on: false }); await until(() => p.you().hand); q.do('mute', { on: false }); await until(() => q.you().hand); assert.ok(p.said.some(t => /in line/.test(t)));
  all[3].do('leave'); await until(() => p.you().role === 'speaker' && !p.you().muted); await pause(200); assert.ok(q.you().hand);
  const names = h.room.speakers.map(x => x.name); assert.equal(new Set(names).size, 12); assert.ok(names.every(x => /^[A-Z][a-z]+[A-Z][a-z]+\d+$/.test(x)), names.join());
});

test('votes extend a room, even alone, but not forever', async () => {
  const s = await site(), h = await host(s); h.do('vote'); await until(() => h.room.left > 1700); assert.ok(h.room.left <= 1800);
  h.do('vote'); await until(() => h.said.some(t => /plenty of time/.test(t)));
});

test('an ended room says so without throwing you out of your own', async () => {
  const s = await site(), h = await host(s), id = h.room.id; h.do('join', { id: 'ffffffff' }); await until(() => h.said.includes('That room has ended.')); assert.equal(h.room.id, id);
  h.ws.close(); await pause(100); const back = await person(s, { token: h.token, dev: h.dev }); await until(() => back.room); assert.equal(back.you().role, 'speaker', 'a short dropout keeps your place');
});

test('moderation page', async () => {
  const s = await site({ ADMIN_KEY: 'right' }), call = async (b, ip = '1.1.1.1') => { const r = await fetch(`http://127.0.0.1:${s.port}/admin/api`, { method: 'POST', body: JSON.stringify(b), headers: { 'CF-Connecting-IP': ip } }); return { status: r.status, ...(await r.json()) }; };
  const h = await host(s, {}, 'Nasty title'), a = await enter(await person(s), h.room.id); a.do('report', { pid: 'title', reason: 'Harassment or hate' });
  a.do('report', { pid: h.you().pid, reason: 'Spam or a scam' }); await pause(100);
  const r = await call({ key: 'right' }); assert.deepEqual(r.reports.map(x => x.who), [h.you().name, 'Room title']); assert.ok(!('dev' in r.reports[0]));
  h.do('leave'); await until(() => !h.room || true); const b = await call({ key: 'right', do: 'banreport', rid: r.reports[1].rid }); assert.ok(b.reports[1].banned);
  h.do('create', { topic: 'fun', title: 'Back again' }); await until(() => h.said.some(t => /reports against you/.test(t)));
  for (let i = 0; i < 10; i++) assert.equal((await call({ key: 'wrong' })).status, 403);
  assert.equal((await call({ key: 'right' })).status, 429, 'guessing is locked out, even with the right key'); assert.equal((await call({ key: 'right' }, '2.2.2.2')).status, 200);
});
