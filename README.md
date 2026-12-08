# Greenhouse Melon IoT Monitoring

Frontend dashboard dengan backend Node.js yang memakai Supabase Postgres untuk menyimpan sensor, pembacaan, alert, dan device key. UI mengikuti layar Stitch di folder bernomor.

## Setup Supabase

1. Buat project Supabase.
2. Buka **SQL Editor**, lalu jalankan [`supabase/schema.sql`](supabase/schema.sql). SQL ini membuat tabel dan sensor awal.
3. Salin `.env.example` menjadi `.env`, lalu isi `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, dan `SUPABASE_SECRET_KEY` dari project. Publishable key dipakai untuk Supabase Auth; secret key hanya dipakai backend Node.
4. Set `DASHBOARD_ALLOWED_EMAILS` ke email operator dashboard.
5. Di **Authentication → Users**, buat user dengan email yang sama dan password yang kuat.
6. Jalankan `npm start`, lalu buka alamat yang dicetak di Terminal.

Dashboard memakai Supabase Auth. Hanya email dalam `DASHBOARD_ALLOWED_EMAILS` yang boleh masuk. Sesi disimpan sebagai cookie `HttpOnly` dan `SameSite=Strict`; endpoint data dan SSE menolak request tanpa sesi valid. Jika autentikasi Supabase belum diatur, dashboard belum bisa login.

## Hubungkan mikrokontroler

Buat device key yang terikat ke satu sensor:

```sh
npm run device:key -- water-a esp32-irigasi
```

Perintah ini menampilkan raw key satu kali dan hanya menyimpan hash SHA-256 ke tabel `device_keys`. Menjalankan perintah lagi dengan pasangan sensor dan label yang sama akan mencabut key aktif lama dan membuat pengganti. Kirim key tersebut sebagai Bearer token saat POST:

```sh
curl -X POST http://localhost:3000/api/ingest \
  -H 'Authorization: Bearer DEVICE_KEY_DARI_PERINTAH' \
  -H 'Content-Type: application/json' \
  -d '{"value":42.1}'
```

Payload minimum adalah `{ "value": 42.1 }`. `recorded_at` opsional dan harus timestamp ISO-8601. Setiap device key hanya boleh menulis ke sensor yang menjadi pasangannya. Backend menyimpan pembacaan, memperbarui nilai/status sensor, dan membuat atau memulihkan alert berdasarkan batas sensor.

Saat perangkat ada di luar jaringan lokal, deploy backend Node ini ke host HTTPS yang bisa dicapai MCU dan ganti URL pada firmware. MCU tidak mengakses Supabase langsung dan tidak memerlukan Supabase key.

## Endpoint aplikasi

- `POST /api/login` — login Supabase Auth
- `POST /api/logout`, `GET /api/session` — sesi dashboard
- `GET /api/health`, `GET /api/config`
- `GET /api/overview`, `GET /api/sensors`, `GET /api/sensors/:id?hours=24` — perlu sesi
- `GET /api/alerts?status=active|recovered`, `PATCH /api/alerts/:id` — perlu sesi
- `GET /api/history?sensor=water-a&from=<unix-ms>&to=<unix-ms>` — perlu sesi
- `POST /api/ingest` — ingestion pembacaan MCU
- `GET /api/events` — SSE snapshot untuk dashboard

Tabel Supabase: `sensors`, `sensor_readings`, `alerts`, dan `device_keys`. RLS aktif tanpa policy anon; backend mengakses database memakai Supabase secret key setelah memvalidasi sesi pengguna. Secret key tidak boleh ditaruh di frontend maupun firmware. Supabase merekomendasikan secret key hanya di kode server-side dan RLS untuk membatasi akses API. [Panduan API keys](https://supabase.com/docs/guides/getting-started/api-keys) · [Panduan RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

Login dilindungi rate limit, payload dibatasi, API menerima same-origin request, dan endpoint ingest memerlukan key khusus per sensor. Saat deploy, gunakan HTTPS dan `NODE_ENV=production` agar cookie sesi memakai flag `Secure`.
