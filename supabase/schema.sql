-- Jalankan sekali di Supabase Dashboard > SQL Editor.
create table if not exists public.sensors (
  id text primary key,
  name text not null,
  metric text not null,
  icon text not null default 'sensors',
  unit text not null,
  min_value double precision not null,
  max_value double precision not null,
  latest_value double precision,
  status text not null default 'normal' check (status in ('normal','warning','critical')),
  is_online boolean not null default false,
  last_seen timestamptz,
  created_at timestamptz not null default now(),
  check (min_value < max_value)
);

create table if not exists public.sensor_readings (
  id bigint generated always as identity primary key,
  sensor_id text not null references public.sensors(id) on delete cascade,
  value double precision not null,
  recorded_at timestamptz not null default now()
);
create index if not exists sensor_readings_sensor_time_idx on public.sensor_readings(sensor_id, recorded_at desc);

create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  sensor_id text not null references public.sensors(id) on delete cascade,
  severity text not null default 'warning' check (severity in ('warning','critical')),
  message text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists alerts_sensor_active_idx on public.alerts(sensor_id) where resolved_at is null;

-- Simpan hash SHA-256 device key saja. Raw key hanya ditampilkan satu kali saat dibuat.
create table if not exists public.device_keys (
  id uuid primary key default gen_random_uuid(),
  sensor_id text not null references public.sensors(id) on delete cascade,
  key_hash text not null unique,
  label text not null default 'device',
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

alter table public.sensors enable row level security;
alter table public.sensor_readings enable row level security;
alter table public.alerts enable row level security;
alter table public.device_keys enable row level security;
-- Tidak ada policy untuk akses anon. Hanya server dengan Supabase secret key yang membaca/menulis.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.sensors, public.sensor_readings, public.alerts, public.device_keys to service_role;
grant usage, select on all sequences in schema public to service_role;

insert into public.sensors (id,name,metric,icon,unit,min_value,max_value,latest_value,status,is_online,last_seen) values
 ('water-a','Water Level A','Ketinggian Air','water_drop','cm',20,80,42,'normal',true,now()),
 ('water-b','Water Level B','Ketinggian Air','water_drop','cm',25,80,18,'warning',true,now()),
 ('water-temp','Temperature Water Sensor','Suhu Air Nutrisi','thermometer','°C',18,30,25.4,'normal',true,now()),
 ('room-temp','Temperature Ruangan','Suhu Udara','device_thermostat','°C',20,30,31.2,'warning',true,now()),
 ('tds','TDS','Konsentrasi Nutrisi','science','ppm',600,1200,876,'normal',true,now()),
 ('sht20','SHT20','Kelembapan Udara','humidity_percentage','%',55,85,68,'normal',true,now())
on conflict (id) do nothing;

insert into public.sensor_readings(sensor_id,value)
select id,latest_value from public.sensors where latest_value is not null
and not exists (select 1 from public.sensor_readings r where r.sensor_id=public.sensors.id);

insert into public.alerts(sensor_id,severity,message)
select 'water-b','warning','Ketinggian air di bawah batas minimum'
where not exists (select 1 from public.alerts where sensor_id='water-b' and resolved_at is null);
insert into public.alerts(sensor_id,severity,message)
select 'room-temp','warning','Suhu ruangan melewati batas aman'
where not exists (select 1 from public.alerts where sensor_id='room-temp' and resolved_at is null);
