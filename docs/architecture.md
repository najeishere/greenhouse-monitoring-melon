# Arsitektur

## Komponen

| Komponen | Tanggung jawab |
| --- | --- |
| Vite frontend di Vercel | Login UI dan dashboard browser |
| Supabase Auth | Sesi pengguna dashboard |
| Supabase Postgres + RLS | Sensor, pembacaan, alert, daftar pengguna, dan device key |
| Supabase Realtime | Mengirim perubahan tabel ke dashboard |
| Supabase Edge Function `ingest` | Memvalidasi device key dan menyimpan batch dari MCU |

```mermaid
flowchart LR
  MCU[ESP32 + beberapa sensor] -->|HTTPS batch + x-device-key| INGEST[Supabase Edge Function]
  INGEST -->|validasi hash dan sensor| DB[(Supabase Postgres)]
  DB -->|Postgres Changes| UI[Dashboard Vite di Vercel]
  USER[Operator] -->|Supabase Auth| UI
  UI -->|publishable key + sesi pengguna| DB
```

## Model data

- `devices`: satu baris per mikrokontroler.
- `sensors`: metadata sensor dan `device_id` pemiliknya.
- `sensor_readings`: histori nilai dengan timestamp.
- `alerts`: alert aktif atau sudah pulih.
- `device_keys`: hash SHA-256 device key; key mentah tidak disimpan.
- `dashboard_users`: UUID Auth yang boleh membaca dashboard.

## Alur ingest

1. MCU mengirim `readings` berisi beberapa `{sensor_id, value}`.
2. Function meng-hash `x-device-key`, menolak key yang tidak dikenal/dicabut, lalu memastikan seluruh sensor dimiliki perangkat tersebut.
3. Function menyimpan histori, memperbarui nilai dan status sensor, lalu membuat atau memulihkan alert.
4. Perubahan database dikirim melalui Realtime. Dashboard mengambil snapshot baru dan menampilkan data.

Detail payload dan pairing ada di [panduan firmware](firmware-integration.md).
