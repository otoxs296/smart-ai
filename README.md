# SMART AI – Your Intelligent Assistant

## Menjalankan (Node.js 20.6 ke atas)
1. Buat proyek di supabase.com. Buka SQL Editor, jalankan isi `schema.sql`.
2. Salin `.env.example` menjadi `.env`. Isi URL dan anon key Supabase (Project Settings > API). Jangan pakai service_role key.
3. Buat API key di platform.openai.com (berbayar, terpisah dari langganan ChatGPT), isi `OPENAI_API_KEY`.
4. `npm install` lalu `npm start`, buka http://localhost:3000

Untuk percobaan, konfirmasi email bisa dimatikan di Supabase (Authentication > Providers > Email).

## Online
Deploy ke Render atau Railway: build `npm install`, start `npm start`, isi environment variables di dashboard. Mikrofon memerlukan HTTPS atau localhost.

## Batasan
Upload hanya teks, kode, dan PDF berteks (bukan Word, gambar, atau scan).
