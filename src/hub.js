// The live part of Drift: every room, every connection and all moderation.
// It knows nothing about Cloudflare. worker.js hands it connections and storage.
// Voice goes browser -> here -> listeners, so strangers never see each other's IP address. It is never stored.
import crypto from 'node:crypto';

const EXTEND = 600e3, MAX_AHEAD = 1800e3; // votes can't push a room past 30 minutes from now
const MAX_MEMBERS = 150, MAX_SPEAKERS = 6, GRACE = 15e3, DEAD = 150e3, INVITE = 30e3;
const FRAME = 640, MAX_UNHEARD = 250; // audio frames a slow phone may fall behind before we skip some
const DAY = 864e5, HOUR = 36e5, LOBBY_EVERY = 1500, LOBBY_MAX = 300;
const TOPICS = ['sports', 'fun', 'war', 'tech', 'biz', 'work', 'love', 'family', 'food', 'travel', 'health', 'game', 'takes', 'ghost', 'night', 'theory'];
const ADJ = ['Sleepy', 'Brave', 'Calm', 'Loud', 'Tiny', 'Grumpy', 'Lucky', 'Quiet', 'Wild', 'Curious', 'Shy', 'Bold', 'Dizzy', 'Gentle', 'Sneaky', 'Proud'];
const ANIMAL = ['Goat', 'Owl', 'Rabbit', 'Frog', 'Fox', 'Bear', 'Cat', 'Falcon'];
const QUESTIONS = [
  "What's a secret you never told your family?", "What did you almost do, but didn't?", 'Who do you still owe an apology?',
  'What lie did you tell that got out of hand?', 'When did you last change your mind about someone?',
  'What would you do if nobody could find out?', 'What is the kindest thing a stranger did for you?',
  'What do you pretend to understand?', 'What habit did you get from your parents?', 'What made you leave?'];
const REASONS = ['Harassment or hate', 'Sexual content', 'Sounds under 18', 'Spam or a scam'];
const TITLE = 'title'; // reported instead of a person
const FULL = 'The stage is full right now.';

const rand = a => a[crypto.randomInt(a.length)];
const id = n => crypto.randomBytes(n).toString('hex');
const sha = x => crypto.createHash('sha256').update(x).digest();
const isToken = t => typeof t === 'string' && /^[0-9a-f]{32}$/.test(t);
const clean = t => (typeof t === 'string' ? t : '').slice(0, 500).replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60);

export function createHub({ adminKey = '', tz = 'Asia/Dubai', nightHour = 22, roomSecs = 1200, saved = {}, save = () => {}, log = () => {} } = {}) {
  const sessions = new Map(), rooms = new Map(), hits = new Map();
  const bans = new Map(saved.bans || []), reports = saved.reports || []; // these two survive a restart
  const hash = x => crypto.createHash('sha256').update(x + (adminKey || 'drift')).digest('hex').slice(0, 16);
  const persist = () => save({ bans: [...bans].slice(-5000), reports });

  function limited(key, max, ms) {
    const now = Date.now(), h = hits.get(key);
    if (!h || h.until < now) { hits.set(key, { n: 1, until: now + ms }); return false; }
    return ++h.n > max;
  }

  // ---------- bans ----------
  // Many phones share one IP address, so an address alone never blocks anybody.
  // The browser that was banned is locked out for a day. Anyone who turns up afterwards on the same
  // address with the same kind of browser can still listen, but can't speak for an hour.
  const until = (map, key) => { const b = map.get(key); return b && b.until > Date.now() ? b : null; };
  const banned = s => !!until(bans, s.dev);
  const held = (map, s) => { const b = until(map, s.net); return !!b && s.born > b.at; };
  function block(map, x, devMs, netMs) {
    const at = Date.now(); map.set(x.dev, { at, until: at + devMs }); map.set(x.net, { at, until: at + netMs });
  }
  function ban(x, why) {
    block(bans, x, DAY, HOUR); persist();
    for (const s of [...sessions.values()]) if (s.dev === x.dev) kick(s, why);
  }
  function maySpeak(s) {
    if (!held(bans, s) && !(s.room && held(s.room.removed, s))) return true;
    refuse(s, "You can listen, but you can't speak right now."); return false;
  }

  // ---------- sending ----------
  const raw = (s, data) => { if (s.conn) s.conn.send(data); };
  const send = (s, m) => raw(s, JSON.stringify(m));
  const say = (s, text) => send(s, { t: 'say', text });
  const refuse = (s, text) => send(s, { t: 'say', text, no: true }); // the browser can let go of the mic
  const speakers = r => [...r.members].filter(m => m.role === 'speaker').sort((a, b) => a.slot - b.slot);
  const need = r => r.members.size < 2 ? 1 : Math.max(2, Math.ceil(r.members.size / 2));

  function roomFor(r, me, live = speakers(r)) {
    return { t: 'room', room: {
      id: r.id, topic: r.topic, title: r.title, nightly: r.nightly, left: Math.max(0, Math.round((r.ends - Date.now()) / 1000)),
      n: r.members.size, votes: r.votes.size, need: need(r),
      speakers: live.map(m => ({ pid: m.pid, slot: m.slot, name: m.name, muted: m.muted, host: m === r.host })),
      hands: me === r.host ? queue(r).map(m => ({ pid: m.pid, name: m.name })) : [],
      you: { pid: me.pid, name: me.name, role: me.role, hand: !!me.hand, invited: !!me.invited, voted: r.votes.has(me), host: me === r.host, muted: me.muted } } };
  }
  function changed(r) {
    r.timer ||= setTimeout(() => {
      r.timer = null; if (!rooms.has(r.id)) return;
      const live = speakers(r); for (const m of r.members) send(m, roomFor(r, m, live));
    }, r.members.size > 30 ? 400 : 120);
    lobbyChanged();
  }

  // The lobby: a full list when you connect, then only what changed.
  let lobby = new Map(), lobbyTimer = null;
  const entry = r => ({ id: r.id, topic: r.topic, title: r.title, nightly: r.nightly, n: r.members.size, faces: speakers(r).slice(0, 1).map(m => m.name) });
  const listing = () => ({ t: 'rooms', rooms: [...lobby.values()].map(j => JSON.parse(j)) });
  function lobbyChanged() {
    lobbyTimer ||= setTimeout(() => {
      lobbyTimer = null;
      const list = [...rooms.values()].filter(r => r.members.size || r.nightly).sort((a, b) => b.nightly - a.nightly || b.members.size - a.members.size).slice(0, LOBBY_MAX);
      const next = new Map(list.map(r => [r.id, JSON.stringify(entry(r))]));
      const set = [...next].filter(([k, j]) => lobby.get(k) !== j).map(([, j]) => j), del = [...lobby.keys()].filter(k => !next.has(k));
      lobby = next; if (!set.length && !del.length) return;
      const m = `{"t":"delta","set":[${set}],"del":${JSON.stringify(del)}}`;
      for (const s of sessions.values()) raw(s, m);
    }, LOBBY_EVERY);
  }

  // ---------- rooms ----------
  function makeRoom(topic, title, ends, nightly = false, rid = id(4)) {
    const now = Date.now();
    const r = { id: rid, topic, title, nightly, ends, members: new Set(), votes: new Set(), host: null, owner: null, seen: now, reports: new Map(), removed: new Map(), timer: null };
    rooms.set(r.id, r); lobbyChanged(); return r;
  }
  const nojoin = (s, why) => send(s, { t: 'nojoin', why });
  function join(s, r) {
    if (s.room === r) return send(s, roomFor(r, s));
    if (until(r.removed, s.dev)) return nojoin(s, 'You were removed from that room.');
    if (r.members.size >= MAX_MEMBERS) return nojoin(s, 'That room is full.');
    leave(s);
    const used = new Set([...r.members].map(m => m.name)); let name, i = 0;
    do name = rand(ADJ) + ' ' + rand(ANIMAL) + (i++ > 60 ? ' ' + i : ''); while (used.has(name));
    Object.assign(s, { room: r, role: 'listener', name, hand: 0, invited: 0, muted: false, slot: -1 });
    r.members.add(s); changed(r);
  }
  function pickHost(r) {
    if (r.nightly || (r.host && r.members.has(r.host) && r.host.role === 'speaker')) return; // the nightly room belongs to nobody
    r.host = speakers(r)[0] || null;
    if (r.host) say(r.host, "You're the host now.");
  }
  const queue = r => [...r.members].filter(m => m.hand).sort((a, b) => a.hand - b.hand);
  let turn = 0;
  const raiseHand = s => { s.hand = ++turn; s.invited = 0; };
  // With no host, free places go to whoever asked first.
  function nextUp(r) {
    if (r.host) return;
    let free = MAX_SPEAKERS - [...r.members].filter(m => m.role === 'speaker' || m.invited).length;
    for (const m of queue(r)) { if (free-- <= 0) break; m.hand = 0; m.invited = Date.now(); changed(r); }
  }
  function offStage(s) {
    Object.assign(s, { role: 'listener', hand: 0, invited: 0, muted: false, slot: -1 });
    pickHost(s.room); nextUp(s.room); changed(s.room);
  }
  function onStage(s) {
    const r = s.room, live = speakers(r);
    if (live.length >= MAX_SPEAKERS) { raiseHand(s); changed(r); return refuse(s, FULL + " You're in line."); }
    const used = new Set(live.map(m => m.slot)); let slot = 0; while (used.has(slot)) slot++;
    Object.assign(s, { role: 'speaker', slot, hand: 0, invited: 0, muted: false });
    if (!r.host && !r.nightly) r.host = s;
    changed(r);
  }
  function tally(r) {
    if (r.nightly || !r.votes.size || r.votes.size < need(r)) return;
    r.votes.clear(); r.ends = Math.max(r.ends, Math.min(r.ends + EXTEND, Date.now() + Math.max(MAX_AHEAD, roomSecs * 1000)));
    for (const x of r.members) say(x, r.members.size > 1 ? 'The room voted to stay. More time added.' : 'More time added.');
  }
  function leave(s) {
    const r = s.room; if (!r) return;
    r.members.delete(s); r.votes.delete(s); Object.assign(s, { room: null, role: 'listener', hand: 0, invited: 0 });
    if (!r.members.size && !r.nightly) return end(r, '');
    pickHost(r); nextUp(r); tally(r); changed(r);
  }
  function end(r, why) {
    rooms.delete(r.id); clearTimeout(r.timer); r.timer = null;
    for (const m of r.members) { Object.assign(m, { room: null, role: 'listener', hand: 0, invited: 0 }); send(m, { t: 'left', why }); }
    r.members.clear(); lobbyChanged();
  }
  function kick(s, why) { const r = s.room; if (!r) return; block(r.removed, s, DAY, DAY); leave(s); send(s, { t: 'left', why }); }
  const find = (r, pid) => [...r.members].find(m => m.pid === pid);

  // ---------- what a browser can ask for ----------
  const hosting = s => s.room && s.room.host === s ? s.room : null;
  const ops = {
    ping() {},
    got(s, m) { if (Number.isSafeInteger(m.n) && m.n <= s.sent) s.heard = Math.max(s.heard, m.n); },
    join(s, m) { const r = rooms.get(m.id); r ? join(s, r) : nojoin(s, 'That room has ended.'); },
    leave(s) { leave(s); },
    create(s, m) {
      const title = clean(m.title);
      if (!TOPICS.includes(m.topic) || title.length < 3) return refuse(s, 'Give your room a title first.');
      if (/https?:|www\.|\.(com|net|org|xyz|io|me|co|gg|ly)\b/i.test(title)) return refuse(s, "Links aren't allowed in titles.");
      if (!maySpeak(s)) return;
      if (limited('make:' + s.dev, 15, HOUR) || limited('make:' + s.ip, 150, HOUR)) return refuse(s, 'Too many new rooms. Try again later.');
      const r = makeRoom(m.topic, title, Date.now() + roomSecs * 1000); r.owner = { dev: s.dev, net: s.net };
      join(s, r); onStage(s);
    },
    raise(s) {
      const r = s.room; if (!r || s.role === 'speaker' || s.invited) return;
      if (s.hand) s.hand = 0; else { if (!maySpeak(s)) return; raiseHand(s); nextUp(r); if (!s.invited && !r.host) say(s, FULL + " You're in line."); }
      changed(r);
    },
    stage(s) { if (s.room && s.invited && maySpeak(s)) onStage(s); },
    decline(s) { if (!s.room) return; s.invited = s.hand = 0; nextUp(s.room); changed(s.room); },
    step(s) { if (s.role === 'speaker') offStage(s); },
    mute(s, m) { if (s.role === 'speaker') { s.muted = !!m.on; changed(s.room); } },
    vote(s) {
      const r = s.room; if (!r || r.nightly) return;
      if (r.ends - Date.now() > Math.max(MAX_AHEAD, roomSecs * 1000) - 60e3) return say(s, 'This room already has plenty of time.');
      r.votes.add(s); tally(r); changed(r);
    },
    invite(s, m) {
      const r = hosting(s), x = r && find(r, m.pid); if (!x || !x.hand) return;
      if ([...r.members].filter(y => y.role === 'speaker' || y.invited).length >= MAX_SPEAKERS) return say(s, FULL);
      x.hand = 0; x.invited = Date.now(); changed(r);
    },
    ignore(s, m) { const r = hosting(s), x = r && find(r, m.pid); if (x) { x.hand = 0; changed(r); } },
    remove(s, m) { const r = hosting(s), x = r && find(r, m.pid); if (x && x !== s) { log('host_removed', { room: r.title, who: x.name }); kick(x, 'The host removed you from that room.'); } },
    endroom(s) { const r = hosting(s); if (r) end(r, 'The host ended the room.'); },
    report(s, m) {
      const r = s.room; if (!r || !REASONS.includes(m.reason)) return;
      const title = m.pid === TITLE && r.owner, x = title ? null : find(r, m.pid);
      if (title ? r.owner.dev === s.dev : !x || x === s || x.role !== 'speaker') return;
      if (limited('rep:' + s.dev, 10, HOUR) || limited('rep:' + s.ip, 60, HOUR)) return;
      const who = x || r.owner;
      reports.unshift({ rid: id(4), at: Date.now(), room: r.title, who: x ? x.name : 'Room title', reason: m.reason, dev: who.dev, net: who.net });
      reports.length = Math.min(reports.length, 300); persist(); log('report', { room: r.title, who: x ? x.name : 'Room title', reason: m.reason });
      if (!x) return; // titles wait for a moderator
      const by = r.reports.get(x.pid) || new Set(); by.add(s.ip); r.reports.set(x.pid, by);
      if (by.size >= 3) ban(x, 'Several people reported you, so you were removed.');
    }
  };

  // ---------- connections ----------
  // conn is { send(stringOrBytes), close(code), waiting() }. Returns what to call when something arrives.
  function open(conn, ip, agent = '') {
    let s = null, count = 0, audio = 0, win = Date.now();
    const mine = () => s && s.conn === conn;
    const giveUp = setTimeout(() => { if (!s) conn.close(1008); }, 8000);
    function hello(m) {
      if (s) return;
      clearTimeout(giveUp);
      const net = hash(ip + '|' + agent); s = isToken(m.token) ? sessions.get(m.token) : null;
      if (s) { clearTimeout(s.gone); const old = s.conn; s.conn = null; if (old) old.close(4001); Object.assign(s, { conn, ip, net }); }
      else {
        const token = isToken(m.token) ? m.token : id(16);
        s = { token, pid: id(4), dev: hash('dev' + (isToken(m.dev) ? m.dev : token)), net, ip, conn, born: Date.now(), room: null, role: 'listener' };
        sessions.set(token, s);
      }
      Object.assign(s, { last: Date.now(), sent: 0, heard: 0 });
      send(s, { t: 'hello', token: s.token, night: night() }); send(s, listing());
      if (s.room) send(s, roomFor(s.room, s)); else if (m.was) send(s, { t: 'left', why: '' });
    }
    function voice(bytes) {
      if (!mine() || s.role !== 'speaker' || s.muted || bytes.length !== FRAME || ++audio > 40) return;
      const out = new Uint8Array(FRAME + 1); out[0] = s.slot; out.set(bytes, 1);
      for (const m of s.room.members) if (m !== s && m.conn && m.sent - m.heard < MAX_UNHEARD && m.conn.waiting() < 64e3) { m.sent++; m.conn.send(out); }
    }
    return {
      message(data) {
        const now = Date.now(); if (now - win > 1000) { win = now; count = audio = 0; }
        if (s) s.last = now;
        try { // nothing a stranger sends may ever take the site down
          if (typeof data !== 'string') return voice(data);
          if (data.length > 4096 || ++count > 20) return;
          let m; try { m = JSON.parse(data); } catch { return; }
          if (!m || typeof m !== 'object') return;
          if (m.op === 'hello') return hello(m);
          if (!mine() || !Object.hasOwn(ops, m.op)) return;
          if (m.op !== 'ping' && banned(s)) { leave(s); return send(s, { t: 'left', why: "You can't use Drift right now because of reports against you." }); }
          ops[m.op](s, m);
        } catch (e) { log('error', { message: String(e && e.stack || e) }); }
      },
      alive() { if (s) s.last = Date.now(); },
      close() {
        clearTimeout(giveUp); if (!mine()) return;
        const me = s; me.conn = null; me.gone = setTimeout(() => { leave(me); sessions.delete(me.token); }, GRACE);
      }
    };
  }

  // ---------- moderation ----------
  function admin(m, ip) {
    if (!m || typeof m !== 'object') return [400, {}];
    const h = hits.get('adm:' + ip); if (h && h.until > Date.now() && h.n >= 10) return [429, {}];
    if (!adminKey || typeof m.key !== 'string' || !crypto.timingSafeEqual(sha(m.key), sha(adminKey))) { limited('adm:' + ip, 10, 6e5); return [403, {}]; }
    const r = rooms.get(m.room), x = r && find(r, m.pid), rep = m.do === 'banreport' && reports.find(y => y.rid === m.rid);
    if (m.do === 'close' && r) end(r, 'This room was closed by a moderator.');
    if (m.do === 'ban' && x) ban(x, 'A moderator removed you.');
    if (rep) ban(rep, 'A moderator removed you.');
    return [200, { online: sessions.size,
      reports: reports.map(({ dev, net, ...rest }) => ({ ...rest, banned: !!until(bans, dev) })),
      rooms: [...rooms.values()].map(r => ({ id: r.id, title: r.title, topic: r.topic, n: r.members.size, speakers: speakers(r).map(s => ({ pid: s.pid, name: s.name })) })) }];
  }

  // ---------- the nightly question ----------
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  function night() {
    const p = Object.fromEntries(clock.formatToParts(new Date()).map(x => [x.type, Number(x.value)]));
    const day = Date.UTC(p.year, p.month - 1, p.day) / DAY, secs = p.hour * 3600 + p.minute * 60 + p.second;
    const a = nightHour * 3600, open = secs >= a && secs < a + 3600, later = secs >= a + 3600;
    return { day, question: QUESTIONS[(day + (later ? 1 : 0)) % QUESTIONS.length], open, opensIn: open ? 0 : (a - secs + 86400) % 86400, closesIn: open ? a + 3600 - secs : 0 };
  }
  function tick() {
    const now = Date.now(), n = night(), was = [...rooms.values()].find(r => r.nightly), tell = () => { const m = { t: 'night', night: night() }; for (const s of sessions.values()) send(s, m); };
    // The same id all evening, so a shared link still works after a restart.
    if (n.open && !was) { makeRoom('night', n.question, now + n.closesIn * 1000, true, hash('night' + n.day).slice(0, 8)); tell(); }
    for (const s of [...sessions.values()]) if (s.conn && now - s.last > DEAD) { const c = s.conn; s.conn = null; c.close(1001); leave(s); sessions.delete(s.token); }
    for (const r of [...rooms.values()]) {
      for (const m of r.members) if (m.invited && now - m.invited > INVITE) { m.invited = 0; nextUp(r); changed(r); }
      if (speakers(r).length) r.seen = now;
      if (r.ends <= now) end(r, r.nightly ? "That's it for tonight. Back tomorrow." : 'That room drifted away.');
      else if (!r.nightly && now - r.seen > 90e3) end(r, 'Everyone left the stage, so the room closed.');
    }
    if (was && !rooms.has(was.id)) tell();
  }
  tick();
  const timers = [setInterval(() => { try { tick(); } catch (e) { log('error', { message: String(e && e.stack || e) }); } }, 1000),
    setInterval(() => { const now = Date.now(); for (const m of [hits, bans]) for (const [k, v] of m) if (v.until < now) m.delete(k); }, 6e4)];

  return { open, admin, title: rid => rooms.get(rid)?.title || '', allow: ip => !limited('conn:' + ip, 600, 6e4), stop: () => timers.forEach(clearInterval) };
}
