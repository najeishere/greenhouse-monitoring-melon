# Greenhouse Melon IoT Monitoring

Dashboard web untuk monitoring greenhouse melon. Frontend dibuat sebagai aplikasi statis Vite dan dapat di-host di Vercel. Login, database, realtime, dan endpoint ingestion memakai Supabase. Satu mikrokontroler dapat mengirim pembacaan dari banyak sensor dalam satu request.

## Arsitektur

- **Vercel:** file dashboard statis; tidak menjalankan server Node yang menetap.
- **Supabase Auth + Postgres + RLS:** login dan akses data dashboard. Pengguna harus tercatat di `dashboard_users`.
- **Supabase Realtime:** dashboard memperbarui data saat sensor, pembacaan, atau alert berubah.
- **Supabase Edge Function `ingest`:** menerima satu batch sensor dari MCU melalui HTTPS. Function memvalidasi satu device key dan keanggotaan setiap sensor.
- **Device key:** satu key untuk satu MCU. Database hanya menyimpan SHA-256-nya; key mentah hanya muncul saat dibuat.

## Setup Supabase

1. Buka **SQL Editor** project Supabase dan jalankan [`supabase/schema.sql`](supabase/schema.sql). Script ini kompatibel dengan tabel sensor lama, menambahkan tabel perangkat dan allowlist, mengaktifkan RLS, serta menyiapkan Realtime.
2. Di **Authentication → Users**, buat user dashboard menggunakan email dan password.
3. Salin UUID user dari Authentication → Users, lalu izinkan akses lewat SQL:

   ```sql
   insert into public.dashboard_users (user_id)
   values ('UUID_USER_DARI_AUTH');
   ```

4. Di **Project Settings → API Keys**, salin Project URL, publishable key, dan secret key. Simpan semuanya di `.env` lokal (jangan commit file ini):

   ```env
   SUPABASE_URL=https://PROJECT_REF.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   SUPABASE_SECRET_KEY=sb_secret_...
   ```

   Publishable key boleh hadir di bundle browser karena tabel dilindungi RLS. Secret key hanya dipakai oleh script lokal untuk membuat device key. Supabase Edge Function memakai secret key yang disediakan otomatis oleh platform.
5. Salin URL dan publishable key ke environment lokal sebagai `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` (atau isi nama `SUPABASE_URL` dan `SUPABASE_PUBLISHABLE_KEY`, yang juga dibaca oleh Vite config).
6. Pasang dependencies lalu jalankan dashboard lokal:

   ```sh
   npm install
   npm run dev
   ```

## Deploy dashboard ke Vercel

1. Push repository ke GitHub setelah meninjau perubahan.
2. Import repository di Vercel. Vercel mendeteksi Vite: build command `npm run build`, output directory `dist`.
3. Tambahkan environment variables `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` di Vercel, lalu deploy ulang setelah perubahan env.
4. Di Supabase **Authentication → URL Configuration**, masukkan domain Vercel ke daftar redirect URL yang diizinkan. Login password tetap memakai Supabase Auth.

Jangan pernah menambahkan `SUPABASE_SECRET_KEY` ke Vercel sebagai `VITE_*`, ke frontend, firmware, atau repository.

## Deploy endpoint MCU

Supabase CLI diperlukan untuk deploy function:

```sh
supabase login
supabase link --project-ref PROJECT_REF
supabase functions deploy ingest
```

Function memakai key server Supabase yang tersedia otomatis di runtime. `verify_jwt` dimatikan hanya untuk function ini karena perangkat menggunakan `x-device-key`; function tetap memeriksa key tersebut terhadap hash yang tersimpan dan memeriksa bahwa semua sensor dalam batch ditautkan ke MCU pemilik key.

## Pasangkan satu MCU dengan banyak sensor

Buat key setelah semua sensor tersedia pada tabel `sensors`:

```sh
npm run device:key -- esp32-irigasi water-a,water-b,water-temp,room-temp,tds,sht20
```

Nama setelah `--` adalah nama perangkat, lalu daftar sensor dipisahkan koma. Script membuat/menemukan perangkat, menautkan seluruh sensor, mencabut key lama dengan label/perangkat yang sama, lalu menampilkan key baru satu kali. Simpan key tersebut di firmware MCU.

MCU mengirim HTTPS POST ke:

```text
https://PROJECT_REF.supabase.co/functions/v1/ingest
```

Header:

```text
Content-Type: application/json
x-device-key: DEVICE_KEY_HASIL_COMMAND
```

Payload batch contoh:

```json
{
  "recorded_at": "2026-12-08T14:03:48.696Z",
  "readings": [
    { "sensor_id": "water-a", "value": 42.1 },
    { "sensor_id": "water-b", "value": 38.4 },
    { "sensor_id": "water-temp", "value": 25.2 },
    { "sensor_id": "room-temp", "value": 29.1 },
    { "sensor_id": "tds", "value": 880 },
    { "sensor_id": "sht20", "value": 68.2 }
  ]
}
```

`recorded_at` opsional; bila tidak dikirim, waktu server digunakan. Function membatasi payload ke 12 KB dan 30 readings per request, menolak ID sensor duplikat, menulis histori, memperbarui nilai dan status terakhir, serta membuat atau memulihkan alert menurut batas sensor.

**Keamanan:** jangan masukkan secret/service-role key Supabase ke firmware. MCU hanya menyimpan device key khususnya. Jika key terungkap, buat key pengganti dengan command yang sama; key lama akan dicabut. TLS/HTTPS harus digunakan saat mengirim ke internet.

## Fitur dashboard

Overview kondisi greenhouse, daftar dan pencarian sensor, detail dan grafik historis, filter alert aktif/pulih, serta halaman histori 24 jam atau 7 hari. Data dashboard hanya bisa dibaca oleh akun Auth yang UUID-nya terdaftar di `dashboard_users`; MCU hanya bisa menulis ke sensor yang dipasangkan dengan device key-nya.
