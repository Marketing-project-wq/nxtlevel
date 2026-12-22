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
const F = ['title_id', 'summary_id', 'url', 'category', 'source', 'title_en', 'summary_en'];
const state = a => a.hidden ? ['Draf', 'draft'] : a.publish_at > Date.now() ? ['Terjadwal', ''] : ['Tayang', 'live'];
const act = () => document.querySelector('[name=act]:checked').value;
let editing = null;
// datetime-local values are always read and written as Jakarta time.
const toLocal = t => new Date(t + 7 * 36e5).toISOString().slice(0, 16);

function syncForm() {
  const v = act(), live = editing && state(editing)[1] === 'live';
  $('sw').hidden = v !== 'schedule'; $('a_at').required = v === 'schedule';
  $('pl').textContent = live ? 'Tetap tayang' : 'Terbitkan sekarang';
  $('sv').textContent = v === 'schedule' ? 'Jadwalkan' : v === 'draft' ? 'Simpan draf' : live ? 'Simpan perubahan' : 'Terbitkan';
  $('eh').textContent = editing ? 'Edit artikel' : 'Tulis artikel'; $('cx').hidden = !editing;
}
function edit(a) {
  editing = a; $('ed').reset(); $('em').textContent = '';
  if (a) {
    for (const k of F) $('a_' + k).value = a[k] ?? '';
    const s = state(a)[0], v = s === 'Draf' ? 'draft' : s === 'Terjadwal' ? 'schedule' : 'publish';
    document.querySelector(`[name=act][value=${v}]`).checked = true;
    if (v === 'schedule') $('a_at').value = toLocal(a.publish_at);
    $('en').open = !!(a.title_en || a.summary_en); $('ed').scrollIntoView({ behavior: 'smooth' }); $('a_title_id').focus({ preventScroll: true });
  }
  syncForm();
}
function articles() {
  const n = data.news, l = n.last, q = $('aq').value.toLowerCase();
  if (!$('a_category').options.length) $('a_category').append(...n.categories.map(c => new Option({ 'AI at work': 'AI di tempat kerja', Skills: 'Keterampilan' }[c] || c, c)));
  $('run').textContent = !n.enabled ? 'Kunci Deplooy AI belum dipasang (Variables → Use Deplooy AI).' : `Status: ${n.auto ? 'aktif' : 'mati'}.` + (l ? ` Terakhir dijalankan ${when(l.at)}. ${l.ok ? '' : 'Gagal: '}${l.note}` : '');
  $('auto').textContent = n.auto ? 'Matikan' : 'Aktifkan'; $('now').disabled = $('auto').disabled = !n.enabled;
  const rows = n.articles.filter(a => [a.title_id, a.title_en, a.source].join(' ').toLowerCase().includes(q));
  $('arts').replaceChildren(...rows.map(a => {
    const [name, cls] = state(a);
    const e = el('button', { className: 'ghost', textContent: 'Edit' }), d = el('button', { className: 'danger', textContent: 'Hapus' });
    e.onclick = () => edit(a);
    d.onclick = async () => { if (!confirm(`Hapus artikel "${a.title_id}"? Ini tidak bisa dibatalkan.`)) return; try { await api('article-delete', { id: a.id }); if (editing?.id === a.id) edit(null); await load(); } catch (x) { alert(x.message); } };
    const time = name === 'Draf' ? 'Belum tayang' : `${name === 'Terjadwal' ? 'Tayang otomatis' : 'Tayang'} ${when(a.publish_at)}`;
    return el('article', { className: 'item' }, el('h3', {}, el('a', { href: a.url, target: '_blank', rel: 'noopener', textContent: a.title_id }), el('span', { className: 'tag ' + cls, textContent: name })),
      el('p', { textContent: a.summary_id }), el('p', { className: 'meta', textContent: `${time} · ${a.source}${a.auto ? ' · dibuat AI' : ''}` }), el('div', { className: 'bar' }, e, d));
  }));
  if (!rows.length) $('arts').append(el('p', { textContent: n.articles.length ? 'Tidak ada artikel yang cocok.' : 'Belum ada artikel. Tulis yang pertama lewat form di atas.' }));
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
$('now').onclick = async () => { $('now').disabled = true; $('run').textContent = 'Sedang berjalan. Ini bisa memakan waktu sampai dua menit.'; try { await api('news-run', {}); await load(); } catch (e) { $('run').textContent = e.message; $('now').disabled = false; } };
$('auto').onclick = async () => { try { await api('news-auto', { on: !data.news.auto }); await load(); } catch (e) { alert(e.message); } };
$('aq').oninput = articles;
$('cx').onclick = () => edit(null);
$('ed').onchange = syncForm;
$('ed').onsubmit = async e => {
  e.preventDefault(); $('em').className = ''; $('em').textContent = ''; $('sv').disabled = true;
  const v = act(), body = { id: editing?.id, action: v, publish_at: v === 'schedule' ? Date.parse($('a_at').value + ':00+07:00') : 0 };
  for (const k of F) body[k] = $('a_' + k).value;
  try {
    await api('article', body); edit(null); await load();
    $('em').textContent = v === 'schedule' ? `Dijadwalkan tayang ${when(body.publish_at)}.` : v === 'draft' ? 'Draf tersimpan.' : 'Artikel sudah tayang di halaman utama.';
  } catch (x) { $('em').className = 'err'; $('em').textContent = x.message; }
  $('sv').disabled = false;
};
const tab = n => { for (const i of [1, 2]) { $('p' + i).hidden = i !== n; $('t' + i).setAttribute('aria-current', i === n); } };
$('t1').onclick = () => tab(1); $('t2').onclick = () => tab(2);
$('csv').onclick = () => {
  const cols = ['created', 'name', 'company', 'phone', 'program', 'format', 'participants', 'month', 'goal', 'done'];
  // A leading ' stops spreadsheets from running a cell as a formula.
  const cell = v => `"${String(v).replace(/^(?=[=+\-@\t\r])/, "'").replaceAll('"', '""')}"`;
  const text = [cols, ...data.briefs.map(b => cols.map(c => c === 'created' ? when(b.created) : c === 'done' ? (b.done ? 'ya' : 'belum') : b[c]))].map(r => r.map(cell).join(',')).join('\r\n');
  const a = el('a', { href: URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' })), download: `brief-${day(Date.now())}.csv` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
load().catch(e => { showLogin(); if (e.message !== 'Silakan masuk.') $('lerr').textContent = e.message; });
