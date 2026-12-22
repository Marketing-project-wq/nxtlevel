const $ = i => document.getElementById(i);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const when = t => new Date(t).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }) + ' WIB';
const day = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
let data;

async function api(path, body) {
  const r = await fetch('/api/admin/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== 'login') showLogin();
  if (!r.ok) throw new Error(d.error || 'Gagal menghubungi server.');
  return d;
}
function showLogin() { $('login').hidden = false; $('app').hidden = $('out').hidden = true; $('who').textContent = ''; $('list').replaceChildren(); }

// 0812… and 812… become 62812…
const waNumber = p => { const d = p.replace(/\D/g, '').replace(/^00/, ''); const n = d.startsWith('0') ? '62' + d.slice(1) : d.startsWith('8') ? '62' + d : d; return n.length >= 9 && n.length <= 15 ? n : ''; };

function briefs() {
  const q = $('q').value.toLowerCase();
  const rows = data.briefs.filter(b => [b.name, b.company, b.program, b.goal].join(' ').toLowerCase().includes(q));
  $('list').replaceChildren(...rows.map(b => {
    const n = waNumber(b.phone);
    const act = el('div', { className: 'bar' });
    if (n) act.append(el('a', { className: 'btn wa', target: '_blank', rel: 'noopener', textContent: 'Balas lewat WhatsApp', href: `https://wa.me/${n}?text=${encodeURIComponent(`Halo ${b.name}, saya dari Next Level Indonesia. Terima kasih atas brief untuk program ${b.program}.`)}` }));
    const t = el('button', { className: 'ghost', textContent: b.done ? 'Tandai belum dihubungi' : 'Tandai sudah dihubungi' });
    t.onclick = async () => { t.disabled = true; try { await api('brief', { id: b.id, done: !b.done }); b.done = b.done ? 0 : 1; render(); } catch (e) { alert(e.message); t.disabled = false; } };
    act.append(t);
    return el('article', { className: 'item' + (b.done ? ' done' : '') },
      el('h3', {}, `${b.name}, ${b.company}`, el('span', { className: 'tag', textContent: b.done ? 'Sudah dihubungi' : 'Baru' })),
      el('p', { className: 'meta', textContent: `${when(b.created)} · WhatsApp: ${b.phone || 'tidak diisi'}` }),
      el('p', { textContent: `${b.program} · ${b.format} · Peserta: ${b.participants || '-'} · Bulan: ${b.month || '-'}` }),
      el('p', { className: 'goal', textContent: b.goal || 'Tujuan tidak diisi.' }), act);
  }));
  if (!rows.length) $('list').append(el('p', { textContent: data.briefs.length ? 'Tidak ada brief yang cocok.' : 'Belum ada brief. Brief dari form di halaman utama akan muncul di sini.' }));
}
function articles() {
  const l = data.news.last;
  $('run').textContent = !data.news.enabled ? 'Belum aktif: kunci Deplooy AI belum dipasang (Variables → Use Deplooy AI).' : l ? `Terakhir: ${when(l.at)}. ${l.ok ? '' : 'Gagal: '}${l.note}` : 'Belum pernah berjalan.';
  $('now').disabled = !data.news.enabled;
  $('arts').replaceChildren(...data.news.articles.map(a => {
    const t = el('button', { className: 'ghost', textContent: a.hidden ? 'Tampilkan' : 'Sembunyikan' });
    t.onclick = async () => { t.disabled = true; try { await api('article', { id: a.id, hidden: !a.hidden }); a.hidden = a.hidden ? 0 : 1; articles(); } catch (e) { alert(e.message); t.disabled = false; } };
    return el('article', { className: 'item' + (a.hidden ? ' done' : '') }, el('h3', {}, el('a', { href: a.url, target: '_blank', rel: 'noopener', textContent: a.title_id })),
      el('p', { className: 'meta', textContent: `${a.category} · ${a.source} · ${when(a.created)}` }), el('div', { className: 'bar' }, t));
  }));
}
function render() {
  const now = Date.now(), b = data.briefs;
  $('s0').textContent = b.length; $('s1').textContent = b.filter(x => day(x.created) === day(now)).length;
  $('s2').textContent = b.filter(x => x.created > now - 7 * 864e5).length; $('s3').textContent = b.filter(x => !x.done).length;
  $('vol').hidden = data.persistent; $('who').textContent = data.user; briefs(); articles();
}
async function load() { data = await api('data'); $('login').hidden = true; $('app').hidden = $('out').hidden = false; render(); }

$('login').onsubmit = async e => {
  e.preventDefault(); $('lerr').textContent = '';
  try { await api('login', { username: $('u').value.trim(), password: $('p').value }); $('p').value = ''; await load(); } catch (x) { $('lerr').textContent = x.message; }
};
$('out').onclick = async () => { await api('logout', {}).catch(() => {}); showLogin(); };
$('q').oninput = briefs;
$('now').onclick = async () => { $('now').disabled = true; $('run').textContent = 'Sedang memperbarui. Ini bisa memakan waktu sampai dua menit.'; try { await api('news-run', {}); await load(); } catch (e) { $('run').textContent = e.message; $('now').disabled = false; } };
$('csv').onclick = () => {
  const cols = ['created', 'name', 'company', 'phone', 'program', 'format', 'participants', 'month', 'goal', 'done'];
  // A leading ' stops spreadsheets from running a cell as a formula.
  const cell = v => `"${String(v).replace(/^(?=[=+\-@\t\r])/, "'").replaceAll('"', '""')}"`;
  const text = [cols, ...data.briefs.map(b => cols.map(c => c === 'created' ? when(b.created) : c === 'done' ? (b.done ? 'ya' : 'belum') : b[c]))].map(r => r.map(cell).join(',')).join('\r\n');
  const a = el('a', { href: URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' })), download: `brief-${day(Date.now())}.csv` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
load().catch(e => { showLogin(); if (e.message !== 'Silakan masuk.') $('lerr').textContent = e.message; });
