# Greenhouse Melon Monitoring

Dashboard IoT untuk memantau kondisi greenhouse melon. Satu ESP32 dapat mengirim pembacaan beberapa sensor sekaligus. Frontend menggunakan Vite, sementara autentikasi, database, realtime, dan endpoint ingestion menggunakan Supabase.

## Fitur

- Overview, pencarian sensor, detail pembacaan, tren, histori, dan alert.
- Login Supabase Auth; akses dashboard dibatasi melalui allowlist database.
- Realtime updates dengan polling cadangan.
- Ingest batch dengan satu device key untuk satu mikrokontroler.
- Frontend statis yang bisa di-host di Vercel.

## Mulai cepat

1. Jalankan [`supabase/schema.sql`](supabase/schema.sql) di Supabase SQL Editor.
2. Buat user di **Authentication → Users**, lalu masukkan UUID-nya ke `public.dashboard_users` (lihat [setup lokal](docs/local-development.md)).
3. Isi `.env` lokal dengan Project URL, publishable key, dan secret key lokal untuk utilitas provisioning. Jangan commit `.env`.
4. Jalankan `npm install`, lalu `npm start` dan buka URL yang dicetak.

## Dokumentasi

- [Arsitektur dan alur data](docs/architecture.md)
- [Setup dan pengembangan lokal](docs/local-development.md)
- [Deployment Supabase dan Vercel](docs/deployment.md)
- [Integrasi firmware ESP32](docs/firmware-integration.md)
- [Model keamanan dan rotasi key](docs/security.md)
- [Design references](design/README.md)

## Struktur proyek

```text
.
├── design/                  # Dashboard screen and state references
├── docs/                     # Panduan proyek
├── public/                   # Aset statis
├── scripts/                  # Utilitas lokal, termasuk pembuatan device key
├── src/                      # Dashboard Vite
└── supabase/
    ├── functions/            # Edge Functions
    └── migrations/            # Perubahan schema SQL
```

## Perintah utama

```sh
npm start                              # Jalankan dashboard lokal
npm run build                          # Build frontend untuk production
npx supabase functions deploy ingest   # Deploy endpoint ingest
```
