{
const $ = i => document.getElementById(i), D = '#1c1a17', W = '#ffffff';
const T = {
  sports:['Sports','#58c46b',D], fun:['Entertainment','#f3b6e6',D], war:['War and politics','#b3122e',W], tech:['Tech and AI','#45c8d6',D],
  biz:['Business and money','#7fb2ff',D], work:['Work life','#c9b79c',D], love:['Relationships','#ff8fb0',D], family:['Family drama','#ffd84d',D],
  food:['Food','#ff8a3d',D], travel:['Travel and living abroad','#a5dfc4',D], health:['Health and fitness','#b8d430',D], game:['Gaming','#1f4fd1',W],
  takes:['Hot takes','#ff6f59',D], ghost:['Ghost stories','#23292f',W], night:['3am thoughts','#0f4a4f',W], theory:['Conspiracies','#e6c3a0',D] };
const FUR = {Goat:'#e9e2d2',Owl:'#a56a43',Rabbit:'#fbf3ea',Frog:'#2f9e58',Fox:'#f26b21',Bear:'#7a4a2e',Cat:'#4d5a66',Falcon:'#3f6fb5'};
const EAR = {
  Goat:() => `<path d="M38 40Q22 22 30 4Q42 14 50 34ZM82 40Q98 22 90 4Q78 14 70 34Z" fill="#b9a888"/>`,
  Owl:c => `<path d="M26 46L24 14L52 32ZM94 46L96 14L68 32Z" fill="${c}"/>`,
  Rabbit:c => `<ellipse cx="44" cy="24" rx="10" ry="24" fill="${c}"/><ellipse cx="76" cy="24" rx="10" ry="24" fill="${c}"/><ellipse cx="44" cy="26" rx="4" ry="16" fill="#f29bb0"/><ellipse cx="76" cy="26" rx="4" ry="16" fill="#f29bb0"/>`,
  Frog:c => `<circle cx="40" cy="36" r="17" fill="${c}"/><circle cx="80" cy="36" r="17" fill="${c}"/>`,
  Fox:c => `<path d="M22 56L26 8L58 34ZM98 56L94 8L62 34Z" fill="${c}"/><path d="M30 34L32 20L44 31ZM90 34L88 20L76 31Z" fill="#1c1a17"/>`,
  Bear:c => `<circle cx="32" cy="34" r="15" fill="${c}"/><circle cx="88" cy="34" r="15" fill="${c}"/><circle cx="32" cy="34" r="7" fill="#d9a57c"/><circle cx="88" cy="34" r="7" fill="#d9a57c"/>`,
  Cat:c => `<path d="M22 54L28 14L56 34ZM98 54L92 14L64 34Z" fill="${c}"/>`,
  Falcon:c => `<path d="M46 34Q52 8 60 22Q70 6 74 34Z" fill="${c}"/>` };
const art = name => { const a = name.split(' ').find(w => FUR[w]) || 'Cat', c = FUR[a], e = a === 'Frog' ? 36 : 62, bird = a === 'Owl' || a === 'Falcon';
  return `<svg viewBox="0 0 120 130" preserveAspectRatio="xMidYMax meet" aria-hidden="true">${EAR[a](c)}<path d="M14 130V80Q14 30 60 30T106 80V130Z" fill="${c}"/><path d="M88 41Q106 54 106 80V130H88Q98 90 88 41Z" fill="#0002"/><ellipse cx="60" cy="122" rx="28" ry="26" fill="#fff5"/><path d="M0 130H120V150H0Z" fill="none"/>
  <circle cx="42" cy="${e}" r="11" fill="#fff"/><circle cx="78" cy="${e}" r="11" fill="#fff"/><circle cx="44" cy="${e+1}" r="5.5" fill="#1c1a17"/><circle cx="76" cy="${e+1}" r="5.5" fill="#1c1a17"/>
  ${bird ? '<path d="M50 72H70L60 84Z" fill="#ffb01f"/>' : '<ellipse cx="60" cy="74" rx="5" ry="3.5" fill="#1c1a17"/>'}<ellipse class="mouth" cx="60" cy="${bird ? 91 : 88}" rx="9" ry="5" fill="#7c1430"/></svg>`; };
const esc = s => s.replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');
const store = (a, k, v) => { try { if (v === undefined) return a.getItem(k); a.setItem(k, v); } catch { return null; } };

let picks = [], rooms = [], cur = null, seen = new Set(), ends = 0, night = null, nightAt = 0, sound = true, busy = false, stageKey = '', loudMe = 0, skip = false;
try { picks = JSON.parse(store(localStorage, 'picks') || '[]').filter(k => T[k]).slice(0, 3); } catch {}

// ---------- connection ----------
let ws, wait = 500, token = store(sessionStorage, 'token') || undefined, got = 0;
// A random number for this browser. It tells the server which browser was banned, without an account.
const hex = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
let dev = store(localStorage, 'dev'); if (!dev) store(localStorage, 'dev', dev = hex());
const quiet = (o, d) => ws?.readyState === 1 && ws.send(JSON.stringify({ op: o, ...d }));
const op = (o, d = {}) => ws && ws.readyState === 1 ? (ws.send(JSON.stringify({ op: o, ...d })), true) : (say('Still connecting. Try again in a second.'), false);
const connect = () => {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/live'); ws.binaryType = 'arraybuffer';
  const me = ws;
  ws.onopen = () => { wait = 500; got = 0; $('net').hidden = true; ws.send(JSON.stringify({ op: 'hello', token, dev, was: !!cur })); };
  ws.onmessage = ({ data }) => {
    if (typeof data !== 'string') { if (++got % 100 === 0) quiet('got', { n: got }); const b = new Uint8Array(data); if (cur && player) player.port.postMessage({ slot: b[0], a: b.subarray(1) }); return; }
    const m = JSON.parse(data); on[m.t]?.(m);
  };
  ws.onclose = e => { if (me !== ws) return; if (e.code === 4001) { micOff(); $('net').textContent = 'Drift is open in another tab.'; $('net').hidden = false; return; } $('net').hidden = false; setTimeout(connect, wait * (.5 + Math.random())); wait = Math.min(wait * 2, 8000); };
};
const busiest = (a, b) => b.n - a.n;
let settle = null, wanted = '', viaLink = false;
const on = {
  hello(m) { token = m.token; store(sessionStorage, 'token', token); on.night(m); link(); },
  night(m) { night = m.night; nightAt = Date.now(); drawNight(); },
  rooms(m) { rooms = m.rooms.sort(busiest); drawLists(); },
  delta(m) { const gone = new Set([...m.del, ...m.set.map(r => r.id)]); rooms = [...rooms.filter(r => !gone.has(r.id)), ...m.set].sort(busiest); drawLists(); },
  say(m) { say(m.text); if (m.no) settle?.(); },
  nojoin(m) { // an old shared link still lands you in a live room
    rooms = rooms.filter(r => r.id !== wanted); drawLists();
    const was = viaLink; viaLink = false; if (cur) return say(m.why); if (location.pathname !== '/') history.replaceState(null, '', '/');
    if (!was) return say(m.why); if (rooms.length) { drift(); say(m.why + " Here's another one."); } else { drift(); say(m.why); } },
  left(m) { settle?.(); micOff(); const was = cur; cur = null; if (m.why) say(m.why); if (was) home(); },
  room({ room: r }) {
    const fresh = !cur || cur.id !== r.id, was = cur && cur.you; cur = r; viaLink = false; ends = Date.now() + r.left * 1000;
    if (fresh) enter();
    if (r.you.role !== 'speaker' && !busy) micOff();
    if (r.you.role === 'speaker' && !mic && !busy) op('step');
    if (r.you.invited && !(was && was.invited && !fresh)) $('dUp').showModal();
    if (!r.you.invited && $('dUp').open) $('dUp').close();
    if (r.you.role === 'speaker') settle?.();
    drawRoom();
  } };

// ---------- sound ----------
let ctx, player, gain, mic = null, loading;
const session = t => { try { navigator.audioSession.type = t; } catch {} };
const audio = () => { // call from a tap, so phones allow sound
  if (!self.AudioWorkletNode) { say("This browser can't play live rooms. Update it, or try Chrome or Safari."); return Promise.reject(); }
  if (!ctx) { session('playback'); ctx = new AudioContext({ latencyHint: 'interactive' }); ctx.onstatechange = () => cur && drawSound(); }
  ctx.resume().catch(() => {});
  return loading ||= ctx.audioWorklet.addModule('/audio.js').then(() => {
    player = new AudioWorkletNode(ctx, 'player', { numberOfInputs: 0, outputChannelCount: [2] }); gain = ctx.createGain(); player.connect(gain).connect(ctx.destination);
    player.port.onmessage = ({ data }) => { const live = new Set(data.filter(x => x[1] > .015).map(x => x[0]));
      if (mic && !cur?.you.muted && performance.now() - loudMe < 300) live.add(mySlot());
      document.querySelectorAll('#stage figure').forEach(f => f.classList.toggle('talk', live.has(+f.dataset.slot))); };
  }).catch(e => { loading = null; say("Sound couldn't start. Reload the page and try again."); throw e; });
};
const mySlot = () => cur?.speakers.find(s => s.pid === cur.you.pid)?.slot;
const micOn = async () => {
  if (!navigator.mediaDevices?.getUserMedia) { say('Open Drift in Chrome or Safari to use your mic.'); return false; }
  try {
    const p = audio(); session('play-and-record');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    try { await p; } catch { stream.getTracks().forEach(t => t.stop()); return false; }
    const src = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'mic', { numberOfOutputs: 0 });
    node.port.onmessage = ({ data }) => { if (cur?.you.role !== 'speaker' || cur.you.muted || ws.readyState !== 1 || ws.bufferedAmount > 16000) return; if (data.loud) loudMe = performance.now(); ws.send(data.a); };
    src.connect(node); mic = { stream, src, node };
    stream.getTracks()[0].onended = () => { if (mic) { micOff(); op('step'); say('Your mic disconnected, so you left the stage.'); } };
    return true;
  } catch (e) { session('playback'); say(e.name === 'NotAllowedError' ? 'Your mic is blocked. Allow it for this site in your browser settings.' : "Couldn't find a working mic."); return false; }
};
const micOff = () => { if (!mic) return; const m = mic; mic = null; m.stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); m.src.disconnect(); m.node.disconnect(); session('playback'); };

// Keep the mic ready until the server answers, however slow the connection is.
const answered = () => new Promise(done => { const t = setTimeout(() => settle?.(), 10000); settle = () => { clearTimeout(t); settle = null; done(); }; })
  .then(() => { if (cur?.you.role !== 'speaker') micOff(); });

// ---------- drawing ----------
// Nothing redraws under a finger, or the tap would be lost.
let held = false, owed = false;
const release = () => { if (!held) return; held = false; setTimeout(() => { if (owed && !held) { owed = false; drawLists(); if (cur) drawRoom(); } }, 50); };
addEventListener('pointerdown', () => { held = true; clearTimeout(release.t); release.t = setTimeout(release, 3000); }, true); for (const t of ['pointerup', 'pointercancel', 'blur']) addEventListener(t, release, true);
const put = (el, html) => { if (el.drawn === html) return; const d = el.contains(document.activeElement) ? document.activeElement.dataset : {};
  el.innerHTML = el.drawn = html; for (const k of ['id', 'in', 'no', 'pid']) if (d[k]) el.querySelector(`[data-${k}="${d[k]}"]`)?.focus({ preventScroll: true }); };
const say = m => { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(say.t); say.t = setTimeout(() => t.hidden = true, 3400); };
const drawPicks = () => { document.querySelectorAll('#topics [data-k]').forEach(b => b.setAttribute('aria-pressed', picks.includes(b.dataset.k)));
  const n = 3 - picks.length; $('go').disabled = n > 0; $('go').textContent = n > 0 ? `Pick ${n} more topic${n > 1 ? 's' : ''}` : 'Drop me in'; store(localStorage, 'picks', JSON.stringify(picks)); };
const card = r => { const [l, b, i] = T[r.topic]; return `<button data-id="${esc(r.id)}" style="background:${r.nightly ? '#f0386b' : b};color:${r.nightly ? W : i}">${art(r.faces[0] || 'Quiet Owl')}<div><b>${esc(r.title)}</b><small>${r.nightly ? "Tonight's question" : l}, ${r.n} here</small></div></button>`; };
const drawLists = () => { if (held) return owed = true; const o = rooms.filter(r => r.id !== cur?.id);
  if (!cur) put($('list'), o.slice(0, 6).map(card).join('')); $('none').hidden = o.length > 0;
  put($('list2'), o.slice(0, 12).map(card).join('')); $('none2').hidden = o.length > 0; };
const drawNight = () => { if (!night) return; $('nq').textContent = night.question; $('q').hidden = !night.open;
  const m = Math.max(1, Math.ceil((night.opensIn - (Date.now() - nightAt) / 1000) / 60));
  $('clock').textContent = night.open ? "Tonight's question, open now" : `The next big question opens in ${Math.floor(m / 60)}h ${m % 60}m`; };
const drawSound = () => { const ok = sound && ctx?.state === 'running'; $('snd').textContent = ok ? 'Sound on' : sound ? 'Tap for sound' : 'Sound off'; $('snd').setAttribute('aria-pressed', ok); };
const targets = () => [...cur.speakers.filter(s => s.pid !== cur.you.pid), ...(cur.nightly || cur.you.host ? [] : [{ pid: 'title', name: 'The room title' }])];
const drawRoom = () => {
  if (held) return owed = true;
  const r = cur, y = r.you;
  $('meta').textContent = `${r.nightly ? "Tonight's question" : T[r.topic][0]}, ${r.n} ${r.n === 1 ? 'person' : 'people'} here`;
  const key = JSON.stringify([r.speakers, y.host]);
  if (key !== stageKey) { stageKey = key; const n = r.speakers.length; $('stage').style.setProperty('--c', n === 4 ? 2 : Math.min(3, n || 1));
    put($('stage'), r.speakers.map(s => { const me = s.pid === y.pid, man = y.host && !me;
      return `<figure data-slot="${s.slot}" class="${s.muted ? 'off' : ''}${man ? ' man' : ''}" ${man ? `data-pid="${s.pid}" tabindex="0" role="button" aria-label="Manage ${esc(s.name)}"` : ''}>${art(s.name)}<figcaption>${esc(s.name)}${me ? ' (you)' : ''}${s.muted ? ', muted' : s.host ? ', host' : ''}</figcaption></figure>`; }).join('') || '<p class="empty">Nobody is on stage. Take the mic and start it off.</p>'); }
  $('hands').hidden = !r.hands.length; put($('hands'), r.hands.map(h => `<div><b>${esc(h.name)} wants to talk</b><button data-no="${h.pid}">Skip</button><button class="solid" data-in="${h.pid}">Let in</button></div>`).join(''));
  $('mic').textContent = y.role === 'speaker' ? (y.muted ? 'Unmute' : 'Mute') : y.hand ? 'Lower hand' : 'Ask for the mic'; $('mic').classList.toggle('live', y.role === 'speaker' && !y.muted);
  $('next').textContent = y.role === 'speaker' ? (y.host && !r.nightly ? 'End room' : 'Leave the stage') : 'Next room';
  $('keep').hidden = r.nightly; $('keep').disabled = y.voted; $('keep').textContent = y.voted ? 'Voted' : 'Keep it alive';
  $('bar').firstChild.style.width = Math.min(100, r.votes / r.need * 100) + '%'; $('bar').hidden = r.nightly;
  $('rep').hidden = !targets().length; drawSound(); tick(); };
const tick = () => { if (!cur) return; const s = Math.max(0, Math.round((ends - Date.now()) / 1000));
  $('left').textContent = `Ends in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` + (cur.nightly ? '' : `. ${cur.votes} of ${cur.need} votes to extend`); };

const enter = () => { const r = cur, [, b, i] = T[r.topic], bg = r.nightly ? '#f0386b' : b, ink = r.nightly ? W : i; seen.add(r.id); stageKey = '';
  player?.port.postMessage({ clear: 1 });
  document.body.style.background = bg; document.body.style.color = ink; document.querySelector('[name=theme-color]').content = bg;
  $('room').style.setProperty('--rbg', bg); $('room').style.setProperty('--rink', ink);
  $('home').hidden = true; $('room').hidden = false; $('title').textContent = r.title; $('title').focus({ preventScroll: true }); scrollTo(0, 0);
  document.title = r.title; history[location.pathname === '/' ? 'pushState' : 'replaceState'](null, '', '/r/' + r.id); drawLists(); };
const home = () => { $('room').hidden = true; $('home').hidden = false; document.body.style.background = document.body.style.color = ''; document.querySelector('[name=theme-color]').content = '#ffc629';
  document.querySelectorAll('dialog[open]').forEach(d => d.close()); document.title = 'Drift'; if (location.pathname !== '/') history.replaceState(null, '', '/'); player?.port.postMessage({ clear: 1 }); drawLists(); scrollTo(0, 0); };
const quit = () => { micOff(); op('leave'); cur = null; home(); };

// ---------- actions ----------
let after = null;
const gate = f => { if (store(localStorage, 'adult') === '1' || gate.ok) return f(); after = f; $('dAge').showModal(); };
const join = id => gate(() => { audio().catch(() => {}); wanted = id; op('join', { id }); });
const own = (topic, why) => gate(() => { $('rk').value = topic || picks[0] || 'takes'; $('ownwhy').hidden = !why; $('ownwhy').textContent = why || ''; $('dOwn').showModal(); $('rt').focus(); });
const drift = () => gate(() => { audio().catch(() => {});
  const o = rooms.filter(r => r.id !== cur?.id); if (!o.length) return cur ? say('This is the only live room right now.') : own(picks[0], "Nobody is live right now, so you'd be the first. Post the link and people can walk in.");
  let c = o.filter(r => !seen.has(r.id)); if (!c.length) { seen.clear(); c = o; }
  const mine = c.filter(r => picks.includes(r.topic)), a = mine.length ? mine : c; wanted = a[Math.floor(Math.random() * a.length)].id; op('join', { id: wanted }); });
let linked = false;
const link = () => { const m = location.pathname.match(/^\/r\/(\w+)$/); if (linked || cur) return; linked = true; if (!m) return;
  after = () => { audio().catch(() => {}); wanted = m[1]; viaLink = !cur; op('join', { id: wanted }); }; $('dAge').showModal(); }; // always needs one tap, or phones stay silent

$('crowd').innerHTML = ['Sleepy Fox', 'Calm Owl', 'Loud Frog', 'Tiny Rabbit'].map(art).join('');
$('topics').innerHTML = '<button data-s>Surprise me</button>' + Object.entries(T).map(([k, t]) => `<button data-k="${k}" aria-pressed="false">${t[0]}</button>`).join('');
$('rk').innerHTML = Object.entries(T).map(([k, t]) => `<option value="${k}">${t[0]}</option>`).join('');
$('topics').onclick = e => { const d = e.target.dataset; if ('s' in d) picks = Object.keys(T).sort(() => Math.random() - .5).slice(0, 3); else if (!d.k) return; else if (picks.includes(d.k)) picks = picks.filter(x => x !== d.k); else { if (picks.length === 3) picks.shift(); picks.push(d.k); } drawPicks(); };
$('go').onclick = drift; $('own').onclick = () => own();
$('q').onclick = () => { const r = rooms.find(r => r.nightly); r ? join(r.id) : say('The room is opening. Try again in a second.'); };
for (const l of ['list', 'list2']) $(l).onclick = e => { const b = e.target.closest('[data-id]'); if (!b) return; if (cur?.you.role === 'speaker') return say('Leave the stage first.'); join(b.dataset.id); };
$('ageok').onclick = () => { gate.ok = true; store(localStorage, 'adult', '1'); $('dAge').close(); const f = after; after = null; f?.(); };
$('dAge').addEventListener('close', () => { if (!cur && location.pathname !== '/' && after) { after = null; history.replaceState(null, '', '/'); } });
$('dOwn').querySelector('form').onsubmit = async e => { e.preventDefault(); if (busy) return; busy = true; $('golive').disabled = true;
  if (await micOn()) { if (op('create', { title: $('rt').value, topic: $('rk').value })) { $('dOwn').close(); $('rt').value = ''; await answered(); } else micOff(); }
  busy = false; $('golive').disabled = false; };
$('upok').onclick = async () => { if (busy) return; busy = true; const ok = await micOn(); $('dUp').close(); if (!ok) op('decline'); else if (op('stage')) await answered(); else micOff(); busy = false; };
$('upno').onclick = () => { op('decline'); $('dUp').close(); }; $('dUp').oncancel = () => op('decline');
$('mic').onclick = () => { const y = cur.you; y.role === 'speaker' ? op('mute', { on: !y.muted }) : op('raise'); };
$('next').onclick = () => { const y = cur.you; if (y.role !== 'speaker') return drift(); if (y.host && !cur.nightly) return op('endroom'); micOff(); op('step'); };
$('back').onclick = quit; $('keep').onclick = () => op('vote');
$('snd').onclick = () => { if (sound && ctx?.state !== 'running') { audio().catch(() => {}); return; } sound = !sound; if (gain) gain.gain.value = sound ? 1 : 0; drawSound(); };
$('hands').onclick = e => { const d = e.target.dataset; if (d.in) op('invite', { pid: d.in }); if (d.no) op('ignore', { pid: d.no }); };
let man = null; const manage = e => { const f = e.target.closest('[data-pid]'); if (!f) return; man = f.dataset.pid; $('manname').textContent = cur.speakers.find(s => s.pid === man).name; $('dMan').showModal(); };
$('stage').onclick = manage; $('stage').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); manage(e); } };
$('kick').onclick = () => { op('remove', { pid: man }); $('dMan').close(); };
$('rep').onclick = () => { $('who').innerHTML = targets().map(s => `<option value="${s.pid}">${esc(s.name)}</option>`).join(''); $('dRep').showModal(); };
$('dRep').querySelector('form').onsubmit = e => { e.preventDefault(); op('report', { pid: $('who').value, reason: $('why').value }); quit(); say('Reported. Thank you for speaking up.'); };
$('share').onclick = () => { const u = location.origin + '/r/' + cur.id; $('surl').value = u; $('tw').href = 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(`"${cur.title}" Strangers, live right now. No profile needed.`) + '&url=' + encodeURIComponent(u);
  if (navigator.share && matchMedia('(pointer:coarse)').matches) navigator.share({ title: cur.title, url: u }).catch(e => e.name !== 'AbortError' && $('dShare').showModal()); else $('dShare').showModal(); };
$('copy').onclick = async () => { try { await navigator.clipboard.writeText($('surl').value); $('dShare').close(); say('Link copied.'); } catch { $('surl').select(); } };
document.addEventListener('click', e => { if ('x' in e.target.dataset) e.target.closest('dialog').close(); });

const can = () => cur && cur.you.role !== 'speaker' && !document.querySelector('dialog[open]');
let y0 = null, sy = 0;
$('room').addEventListener('touchstart', e => { y0 = e.touches.length === 1 && !e.target.closest('#hands') ? e.touches[0].clientY : null; sy = scrollY; }, { passive: true });
$('room').addEventListener('touchend', e => { if (y0 !== null && y0 - e.changedTouches[0].clientY > 90 && Math.abs(scrollY - sy) < 8 && can()) drift(); y0 = null; });
addEventListener('keydown', e => { if (can() && e.key === 'ArrowDown') { e.preventDefault(); drift(); } if (cur?.you.role === 'speaker' && e.key === 'm' && !document.querySelector('dialog[open]')) $('mic').click(); });
addEventListener('popstate', () => { if (cur && location.pathname === '/') quit(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && cur) ctx?.resume().catch(() => {}); });
addEventListener('pagehide', () => micOff());
setInterval(tick, 1000); setInterval(quiet, 25000, 'ping'); setInterval(drawNight, 15000);
drawPicks(); drawLists(); connect();
}
