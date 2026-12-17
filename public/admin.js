{
const $ = i => document.getElementById(i), el = (t, x) => { const e = document.createElement(t); e.textContent = x; return e; };
let key = '';
const call = async (d = {}) => {
  const q = await fetch('/admin/api', { method: 'POST', body: JSON.stringify({ key, ...d }) });
  if (!q.ok) { key = ''; $('m').textContent = q.status === 429 ? 'Too many tries. Wait 10 minutes.' : 'That key is wrong.'; return; }
  const s = await q.json(); $('f').hidden = true; $('m').textContent = `${s.online} online, ${s.rooms.length} rooms`;
  $('r').replaceChildren(...s.rooms.map(r => { const d = el('div', ''); d.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:18px'; d.append(el('b', `${r.title} (${r.n})`));
    const b = (t, o) => { const x = el('button', t); x.onclick = () => call(o); d.append(x); }; b('Close room', { do: 'close', room: r.id }); r.speakers.forEach(p => b('Ban ' + p.name, { do: 'ban', room: r.id, pid: p.pid })); return d; }));
  $('p').replaceChildren(...s.reports.map(r => el('li', `${new Date(r.at).toLocaleString()}: ${r.who} in "${r.room}", ${r.reason}`)).map((li, i) => { const p = s.reports[i], b = el('button', p.banned ? 'Banned' : 'Ban'); b.disabled = p.banned; b.style.marginLeft = '8px'; b.onclick = () => call({ do: 'banreport', rid: p.rid }); li.append(b); return li; }));
};
$('f').onsubmit = e => { e.preventDefault(); key = $('k').value; call(); };
setInterval(() => key && call(), 5000);
}
