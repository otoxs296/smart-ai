const $ = s => document.querySelector(s);
const cfg = await (await fetch('/api/config')).json();
const db = supabase.createClient(cfg.url, cfg.key);
let convs = [], current = null, msgs = [], doc = null, busy = null, user;
const store = (k, v) => v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v);
document.documentElement.dataset.theme = store('theme') || 'dark';
const ok = ({ data, error }) => { if (error) { alert('Database: ' + error.message); throw error; } return data; };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const btn = (text, onclick, props = {}) => el('button', { type: 'button', textContent: text, onclick, ...props });

// Autentikasi
$('#auth').onsubmit = async e => {
  e.preventDefault();
  const cred = { email: $('#email').value, password: $('#pass').value };
  const reg = e.submitter.value === 'register';
  const { data, error } = await (reg ? db.auth.signUp(cred) : db.auth.signInWithPassword(cred));
  $('#authMsg').textContent = error ? error.message : reg && !data.session ? 'Cek email untuk konfirmasi, lalu masuk.' : '';
};
db.auth.onAuthStateChange((_, session) => setTimeout(async () => {
  const changed = user?.id !== session?.user.id;
  user = session?.user;
  $('#auth').hidden = !!user; $('#app').hidden = !user;
  if (user && changed) { $('#profile').textContent = '👤 ' + (user.user_metadata.name || user.email); newChat(); await loadList(); }
}));

// Riwayat
async function loadList() {
  const q = $('#search').value.trim();
  convs = ok(await db.from('conversations').select().order('updated_at', { ascending: false }));
  let shown = convs;
  if (q) {
    const found = ok(await db.from('messages').select('conversation_id').ilike('content', `%${q}%`));
    const ids = new Set(found.map(m => m.conversation_id));
    shown = convs.filter(c => ids.has(c.id) || c.title.toLowerCase().includes(q.toLowerCase()));
  }
  $('#list').replaceChildren(...shown.map(c => el('div', { className: 'item' + (c.id === current ? ' on' : '') },
    btn(c.title, () => open(c.id), { className: 't' }),
    btn('✎', async () => { const title = prompt('Judul baru', c.title)?.trim(); if (title) { ok(await db.from('conversations').update({ title }).eq('id', c.id)); loadList(); } }, { title: 'Ganti judul' }),
    btn('🗑', async () => { if (!confirm('Hapus percakapan ini?')) return; if (current === c.id) newChat(); ok(await db.from('conversations').delete().eq('id', c.id)); loadList(); }, { title: 'Hapus' }))));
}
function newChat() { busy?.abort(); current = null; msgs = []; render(); $('#app').classList.remove('open'); }
async function open(id) {
  busy?.abort(); current = id;
  msgs = ok(await db.from('messages').select().eq('conversation_id', id).order('created_at'));
  render(); loadList(); $('#app').classList.remove('open');
}

// Tampilan pesan
const md = t => DOMPurify.sanitize(marked.parse(t), { FORBID_TAGS: ['img', 'style', 'form'] });
function render() {
  const chat = $('#chat');
  if (!msgs.length) return void (chat.innerHTML = '<div class="hello"><span class="logo">✦</span><h2>Halo! Ada yang bisa saya bantu hari ini?</h2><p>Tanya soal pelajaran, teknologi, kode, matematika, atau unggah dokumen.</p></div>');
  chat.replaceChildren(...msgs.map((m, i) => {
    const box = el('div', { className: 'msg ' + m.role });
    if (m.role === 'user') { box.textContent = m.content.split('\n\n<dokumen')[0]; return box; }
    const body = el('div', { innerHTML: m.content ? md(m.content) : '<span class="typing"></span>' });
    box.append(body);
    if (m.id) {
      const rate = v => async () => { m.feedback = m.feedback === v ? null : v; ok(await db.from('messages').update({ feedback: m.feedback }).eq('id', m.id)); render(); };
      box.append(el('div', { className: 'tools' },
        btn('Copy', e => navigator.clipboard.writeText(m.content).then(() => e.target.textContent = 'Tersalin')),
        btn('👍', rate(1), { className: m.feedback === 1 ? 'on' : '' }),
        btn('👎', rate(-1), { className: m.feedback === -1 ? 'on' : '' }),
        btn('🔊 Baca', () => { if (speechSynthesis.speaking) return speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(body.textContent); u.lang = store('lang') || 'id-ID'; speechSynthesis.speak(u); }),
        ...(i === msgs.length - 1 ? [btn('Regenerate', regenerate), btn('Sederhanakan', () => send('Sederhanakan jawaban tadi.'))] : [])));
    }
    return box;
  }));
  chat.scrollTop = chat.scrollHeight;
}

// Chat
const save = async (role, content) => ok(await db.from('messages').insert({ conversation_id: current, role, content }).select().single());
async function send(text) {
  if (busy || !text.trim()) return;
  if (!current) current = ok(await db.from('conversations').insert({ title: text.slice(0, 40) }).select().single()).id;
  const content = doc ? `${text}\n\n<dokumen nama="${doc.name}">\n${doc.text}\n</dokumen>` : text;
  msgs.push(await save('user', content));
  doc = null; $('#chip').hidden = true; $('#input').value = '';
  await answer();
}
async function answer() {
  const id = current, list = msgs, reply = { role: 'assistant', content: '' };
  const history = list.map(({ role, content }) => ({ role, content }));
  const ctrl = busy = new AbortController();
  list.push(reply); render(); $('#send').textContent = 'Stop';
  try {
    const { data } = await db.auth.getSession();
    const res = await fetch('/api/chat', { method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token },
      body: JSON.stringify({ messages: history }) });
    if (!res.ok) throw new Error(await res.text());
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    for (let r; !(r = await reader.read()).done;) { reply.content += r.value; if (id === current) render(); }
  } catch (e) {
    if (e.name !== 'AbortError') alert('Gagal mendapat jawaban: ' + e.message + '\nTekan Coba lagi.');
  }
  busy = null; $('#send').textContent = 'Kirim';
  if (reply.content) {
    Object.assign(reply, ok(await db.from('messages').insert({ conversation_id: id, role: 'assistant', content: reply.content }).select().single()));
    ok(await db.from('conversations').update({ updated_at: new Date().toISOString() }).eq('id', id));
  } else list.splice(list.indexOf(reply), 1);
  if (id === current) { render(); if (!reply.content) $('#chat').append(btn('Coba lagi', () => !busy && answer())); }
  loadList();
}
async function regenerate() {
  if (busy) return;
  const old = msgs.pop();
  ok(await db.from('messages').delete().eq('id', old.id));
  await answer();
}
$('#composer').onsubmit = e => { e.preventDefault(); busy ? busy.abort() : send($('#input').value); };
$('#input').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!busy) send(e.target.value); } };

// Unggah dokumen (teks dan PDF)
$('#file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  if (f.size > 5e6) return alert('Ukuran file maksimal 5 MB.');
  try {
    let text;
    if (f.name.toLowerCase().endsWith('.pdf')) {
      const base = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/build/';
      const pdfjs = await import(base + 'pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
      const pdf = await pdfjs.getDocument({ data: await f.arrayBuffer() }).promise;
      text = '';
      for (let p = 1; p <= pdf.numPages; p++) text += (await (await pdf.getPage(p)).getTextContent()).items.map(i => i.str).join(' ') + '\n';
    } else text = await f.text();
    if (!text.trim()) return alert('Tidak ada teks yang bisa dibaca (PDF hasil scan belum didukung).');
    doc = { name: f.name, text: text.slice(0, 50000) };
    $('#chip').hidden = false;
    $('#chip').textContent = `📄 ${f.name}${text.length > 50000 ? ' (dipotong)' : ''} siap dikirim bersama pertanyaan`;
  } catch { alert('File tidak bisa dibaca.'); }
};

// Suara ke teks
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
$('#mic').onclick = () => {
  if (!SR) return alert('Browser ini belum mendukung input suara. Coba Chrome.');
  const r = new SR(); r.lang = store('lang') || 'id-ID';
  r.onresult = e => $('#input').value += e.results[0][0].transcript;
  r.onerror = () => alert('Mikrofon tidak bisa digunakan.');
  r.onend = () => $('#mic').textContent = '🎤';
  $('#mic').textContent = '⏺'; r.start();
};

// Sidebar dan menu
const dialog = (...nodes) => { $('#dlgBody').replaceChildren(...nodes); $('#dlg').showModal(); };
$('#new').onclick = () => { newChat(); loadList(); };
$('#search').oninput = loadList;
$('#menu').onclick = e => { e.stopPropagation(); $('#app').classList.toggle('open'); };
$('main').onclick = () => $('#app').classList.remove('open');
$('#explore').onclick = () => dialog(el('h3', { textContent: 'Explore AI' }), ...[
  ['Jelaskan pelajaran', 'Jelaskan secara bertahap tentang: '], ['Bantu koding', 'Bantu saya memperbaiki kode ini:\n'],
  ['Selesaikan matematika', 'Selesaikan dengan langkah-langkah: '], ['Terjemahkan', 'Terjemahkan ke bahasa Inggris: ']
].map(([name, p]) => btn(name, () => { $('#input').value = p; $('#dlg').close(); $('#input').focus(); })));
$('#settings').onclick = () => {
  const lang = el('select', { onchange: () => store('lang', lang.value) }, new Option('Suara: Indonesia', 'id-ID'), new Option('Voice: English', 'en-US'));
  lang.value = store('lang') || 'id-ID';
  dialog(el('h3', { textContent: 'Settings' }),
    btn('Ganti tema gelap/terang', () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; store('theme', t); }), lang,
    btn('Hapus semua riwayat', async () => { if (!confirm('Hapus semua percakapan?')) return; newChat(); ok(await db.from('conversations').delete().eq('user_id', user.id)); loadList(); $('#dlg').close(); }));
};
$('#profile').onclick = () => {
  const name = el('input', { value: user.user_metadata.name || '', placeholder: 'Nama' });
  dialog(el('h3', { textContent: user.email }), name,
    btn('Simpan nama', async () => { ok(await db.auth.updateUser({ data: { name: name.value } })); $('#profile').textContent = '👤 ' + (name.value || user.email); $('#dlg').close(); }),
    btn('Logout', async () => { busy?.abort(); $('#dlg').close(); await db.auth.signOut(); }));
};
