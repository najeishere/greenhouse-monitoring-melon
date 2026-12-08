# Integrasi firmware ESP32

Satu device key mengidentifikasi satu mikrokontroler. Kirim pembacaan semua sensor yang dipasangkan dalam satu request HTTPS.

## 1. Deploy endpoint

Deploy function `ingest` terlebih dahulu (lihat [panduan deployment](deployment.md)). Endpoint project saat ini:

```text
https://PROJECT_REF.supabase.co/functions/v1/ingest
```

## 2. Buat device key

Pastikan semua ID sensor sudah ada di tabel `sensors`, lalu dari root repo jalankan:

```sh
npm run device:key -- esp32-irigasi water-a,water-b,water-temp,room-temp,tds,sht20
```

Argumen pertama adalah nama MCU; argumen kedua daftar ID sensor dipisahkan koma. Script menautkan sensor, membuat key acak, dan menyimpan hash-nya di database. Key mentah hanya ditampilkan satu kali. Simpan di firmware/secret storage perangkat, jangan commit atau kirim melalui chat.

Menjalankan command dengan nama MCU dan sensor yang sama akan merotasi key yang cocok: key lama dicabut dan key baru dibuat.

## 3. Kirim batch

URL:

```text
https://PROJECT_REF.supabase.co/functions/v1/ingest
```

Header wajib:

```text
Content-Type: application/json
x-device-key: DEVICE_KEY
```

Contoh payload:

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

`recorded_at` opsional. Jika tidak dikirim, server menggunakan waktu penerimaan. Function menerima 1–30 bacaan, membatasi payload ke 12 KB, menolak ID duplikat dan nilai non-numerik, serta memeriksa kepemilikan setiap sensor.

Respons sukses:

```json
{ "accepted": true, "count": 6, "recorded_at": "2026-12-08T14:03:48.696Z" }
```

Setelah menerima request, cek `sensor_readings`, nilai terbaru di `sensors`, lalu dashboard. Kirim HTTPS; firmware tidak membutuhkan Supabase publishable, secret, atau service-role key.

## Catatan implementasi firmware

- Kirim `sensor_id` persis sama dengan ID pada tabel `sensors`.
- Batasi frekuensi pengiriman sesuai kebutuhan dan kuota database.
- Jika pembacaan disimpan saat MCU offline lalu dikirim belakangan, timestamp lama boleh dipakai; status koneksi memakai waktu server menerima request.
- Jangan mengirim secret Supabase dari firmware.
