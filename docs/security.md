# Keamanan

## Dashboard

- Browser memakai Supabase publishable key; key ini memang publik. RLS membatasi tabel berdasarkan sesi Auth.
- UUID pengguna harus tercatat di `dashboard_users` sebelum dashboard mengembalikan data.
- Tabel key perangkat tidak dapat dibaca oleh role browser.

## MCU dan Edge Function

- `device_keys` menyimpan SHA-256 key, bukan key mentah.
- Function membandingkan key dari header `x-device-key`, menolak key yang dicabut, memvalidasi payload, dan memastikan setiap sensor dimiliki device tersebut.
- `verify_jwt = false` hanya untuk endpoint MCU ini karena autentikasinya memakai device key sendiri. Jangan menonaktifkan pemeriksaan key di function.
- Gunakan HTTPS dan rotasi key jika key hilang atau terungkap.

## Penanganan secret

- `SUPABASE_SECRET_KEY` hanya untuk script lokal/proses server tepercaya. Jangan taruh di `VITE_*`, firmware, GitHub, atau bundle browser.
- `.env`, `node_modules/`, `dist/`, `.vercel/`, dan `supabase/.temp/` diabaikan Git.
- Di Vercel, simpan hanya `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` untuk frontend.
