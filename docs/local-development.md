# Setup dan pengembangan lokal

## Prasyarat

- Node.js 20.19 atau lebih baru.
- Akun dan project Supabase.

## Siapkan database

1. Di Supabase **SQL Editor**, tempel isi [`supabase/schema.sql`](../supabase/schema.sql) dan jalankan.
2. Buat akun dashboard di **Authentication → Users**.
3. Salin UUID akun, lalu jalankan query berikut dengan UUID tersebut:

   ```sql
   insert into public.dashboard_users (user_id)
   values ('UUID_USER')
   on conflict (user_id) do nothing;
   ```

SQL schema menambahkan tabel dan policy RLS, membuat sensor awal, serta mengaktifkan Realtime.

## Siapkan environment

Buka `.env` di root proyek. Ambil Project URL dan publishable key dari Supabase **Connect** atau **Project Settings → API Keys**. Isi:

```env
VITE_SUPABASE_URL=https://PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...

SUPABASE_URL=https://PROJECT_REF.supabase.co
SUPABASE_SECRET_KEY=sb_secret_...
```

`VITE_*` dipakai saat membangun frontend. `SUPABASE_SECRET_KEY` hanya dibaca script lokal `device:key`; jangan beri prefix `VITE_` dan jangan commit file `.env`.

## Jalankan aplikasi

```sh
npm install
npm start
```

Buka URL yang dicetak Vite (umumnya `http://localhost:5173`). Untuk perubahan kode, Vite akan memperbarui halaman secara otomatis.

## Troubleshooting

- **Konfigurasi Supabase belum diisi:** cek dua nilai `VITE_*` di `.env`, lalu restart Vite.
- **Akun belum diberi akses dashboard:** pastikan UUID Auth terdaftar di `public.dashboard_users`.
- **Permission denied:** jalankan schema terbaru dan pastikan policy serta grant RLS dibuat.
- **Sensor dianggap offline:** dashboard menandai sensor offline setelah tidak menerima update selama 90 detik.
