import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
try { process.loadEnvFile(); } catch {}
const { OPENAI_API_KEY, OPENAI_MODEL = 'gpt-4o-mini', SUPABASE_URL, SUPABASE_ANON_KEY, PORT = 3000 } = process.env;
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.get('/api/config', (_, res) => res.json({ url: SUPABASE_URL, key: SUPABASE_ANON_KEY }));

const hits = new Map(); // batas 20 pesan per menit per pengguna
app.post('/api/chat', async (req, res) => {
  const ctrl = new AbortController();
  res.on('close', () => ctrl.abort());
  try {
    const auth = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: req.headers.authorization || '' } });
    if (!auth.ok) return res.status(401).send('Sesi berakhir. Silakan masuk lagi.');
    const { id } = await auth.json();
    const recent = (hits.get(id) || []).filter(t => Date.now() - t < 60000);
    if (recent.length >= 20) return res.status(429).send('Terlalu banyak pesan. Tunggu sebentar.');
    hits.set(id, [...recent, Date.now()]);
    const messages = (req.body.messages || []).slice(-20)
      .filter(m => ['user', 'assistant'].includes(m.role) && typeof m.content === 'string')
      .map(m => ({ role: m.role, content: m.content.slice(0, 60000) }));
    const ai = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${OPENAI_API_KEY}` },
      body: JSON.stringify({ model: OPENAI_MODEL, stream: true, messages: [{ role: 'system', content:
        'Kamu SMART AI, asisten yang ramah. Jawab dalam bahasa pengguna (Indonesia atau Inggris), jelas, bertahap, dengan contoh bila membantu. Gunakan Markdown.' }, ...messages] }) });
    if (!ai.ok) { console.error(await ai.text()); return res.status(502).send('Layanan AI menolak permintaan. Periksa API key, model, dan kuota.'); }
    res.type('text/plain; charset=utf-8');
    let buf = ''; const dec = new TextDecoder();
    for await (const chunk of ai.body) {
      buf += dec.decode(chunk, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop();
      for (const l of lines) {
        if (!l.startsWith('data: ') || l.includes('[DONE]')) continue;
        res.write(JSON.parse(l.slice(6)).choices[0]?.delta?.content || '');
      }
    }
    res.end();
  } catch (e) {
    console.error(e.message);
    res.headersSent ? res.destroy() : res.status(500).send('Gagal terhubung ke layanan AI.');
  }
});
app.listen(PORT, () => console.log(`SMART AI: http://localhost:${PORT}`));
