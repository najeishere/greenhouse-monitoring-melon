# Deployment

## Supabase Edge Function

Function `ingest` sudah dibuat di `supabase/functions/ingest/index.ts`. Untuk deploy/update dari root proyek:

```sh
npx supabase login
npx supabase link PROJECT_REF
npx supabase functions deploy ingest
```

Gunakan project ref, bukan URL lengkap. Function memakai secret key yang disediakan otomatis oleh runtime Supabase; jangan menambahkan secret key ke frontend atau firmware.

## Vercel

Project Vercel: `greenhouse-monitoring-melon`.

Build settings:

- Framework: Vite
- Install command: `npm install`
- Build command: `npm run build`
- Output directory: `dist`
- Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`

Tambahkan kedua variabel untuk Production, Preview, dan Development. Jangan tambahkan `SUPABASE_SECRET_KEY` sebagai `VITE_*`.

## Hubungkan deployment dengan GitHub

Deployment awal dapat dibuat dari source lokal. Agar push berikutnya otomatis memicu deployment:

1. Pasang GitHub integration di akun Vercel.
2. Hubungkan project Vercel ini ke repository GitHub `najeishere/greenhouse-monitoring-melon`.
3. Push branch `main` dari folder proyek:

   ```sh
   git push -u origin main
   ```

Jika repository belum terhubung, push hanya memperbarui GitHub dan tidak mengubah deployment Vercel.

## URL Auth

Di Supabase **Authentication → URL Configuration**, atur Site URL ke domain production Vercel dan tambahkan domain tersebut serta `http://localhost:5173/**` ke daftar redirect URL. Ini diperlukan untuk alur email seperti reset password.
