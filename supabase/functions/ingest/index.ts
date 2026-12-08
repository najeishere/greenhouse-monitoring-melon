import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': 'null',
  'Access-Control-Allow-Headers': 'content-type, x-device-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
})
async function readBodyLimited(req: Request, maxBytes: number): Promise<string | null> {
  if (!req.body) return ''
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
  const contentLength = Number(req.headers.get('content-length') || 0)
  if (contentLength > 12_000) return json({ error: 'payload_too_large' }, 413)

  const token = req.headers.get('x-device-key') || ''
  if (token.length < 32 || token.length > 128) return json({ error: 'invalid_device_key' }, 401)

  let body: { readings?: unknown; recorded_at?: unknown }
  try {
    const raw = await readBodyLimited(req, 12_000)
    if (raw === null) return json({ error: 'payload_too_large' }, 413)
    body = JSON.parse(raw)
  } catch {
    return json({ error: 'invalid_json' }, 400)
  }
  if (!body || typeof body !== 'object') return json({ error: 'invalid_payload' }, 400)
  if (!Array.isArray(body.readings) || body.readings.length < 1 || body.readings.length > 30) {
    return json({ error: 'readings_must_be_array_of_1_to_30_items' }, 400)
  }
  const timestamp = body.recorded_at === undefined ? Date.now() : Date.parse(String(body.recorded_at))
  if (!Number.isFinite(timestamp) || timestamp > Date.now() + 5 * 60_000) return json({ error: 'invalid_recorded_at' }, 400)
  const recordedAt = new Date(timestamp).toISOString()
  const receivedAt = new Date().toISOString()
  const readings = body.readings as Array<{ sensor_id?: unknown; value?: unknown }>
  const ids: string[] = []
  for (const item of readings) {
    if (!item || typeof item.sensor_id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(item.sensor_id) ||
        typeof item.value !== 'number' || !Number.isFinite(item.value) || Math.abs(item.value) > 1_000_000) {
      return json({ error: 'invalid_reading' }, 400)
    }
    ids.push(item.sensor_id)
  }
  if (new Set(ids).size !== ids.length) return json({ error: 'duplicate_sensor_id' }, 400)

  const url = Deno.env.get('SUPABASE_URL')
  const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}')
  const serviceKey = secretKeys.default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) return json({ error: 'server_configuration_error' }, 500)
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const keyHash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))]
    .map((b) => b.toString(16).padStart(2, '0')).join('')
  const { data: keys, error: keyError } = await db.from('device_keys').select('id,device_id,sensor_id,label')
    .eq('key_hash', keyHash).is('revoked_at', null).limit(1)
  if (keyError) return json({ error: 'database_error' }, 500)
  const deviceKey = keys?.[0]
  if (!deviceKey?.device_id) return json({ error: 'invalid_device_key' }, 401)

  const { data: sensors, error: sensorError } = await db.from('sensors')
    .select('id,name,metric,unit,min_value,max_value').eq('device_id', deviceKey.device_id).in('id', ids)
  if (sensorError) return json({ error: 'database_error' }, 500)
  if (!sensors || sensors.length !== ids.length) return json({ error: 'sensor_not_assigned_to_device' }, 403)

  const byId = new Map(sensors.map((sensor) => [sensor.id, sensor]))
  const inserts = readings.map((item) => ({ sensor_id: item.sensor_id as string, value: item.value as number, recorded_at: recordedAt }))
  const { error: insertError } = await db.from('sensor_readings').insert(inserts)
  if (insertError) return json({ error: 'database_error' }, 500)

  for (const reading of readings) {
    const sensor = byId.get(reading.sensor_id as string)!
    const value = reading.value as number
    const outside = value < sensor.min_value || value > sensor.max_value
    const status = outside ? 'warning' : 'normal'
    const { error: updateError } = await db.from('sensors').update({
      latest_value: value, status, is_online: true, last_seen: receivedAt,
    }).eq('id', sensor.id).eq('device_id', deviceKey.device_id)
    if (updateError) return json({ error: 'database_error' }, 500)

    const { data: activeAlerts, error: alertReadError } = await db.from('alerts').select('id')
      .eq('sensor_id', sensor.id).is('resolved_at', null).limit(1)
    if (alertReadError) return json({ error: 'database_error' }, 500)
    if (outside && !activeAlerts?.length) {
      const message = value < sensor.min_value ? `${sensor.metric} di bawah batas minimum` : `${sensor.metric} melewati batas maksimum`
      const { error } = await db.from('alerts').insert({ sensor_id: sensor.id, severity: 'warning', message, created_at: recordedAt })
      if (error) return json({ error: 'database_error' }, 500)
    } else if (!outside && activeAlerts?.length) {
      const { error } = await db.from('alerts').update({ resolved_at: recordedAt }).eq('sensor_id', sensor.id).is('resolved_at', null)
      if (error) return json({ error: 'database_error' }, 500)
    }
  }
  await db.from('devices').update({ last_seen: receivedAt }).eq('id', deviceKey.device_id)
  return json({ accepted: true, count: readings.length, recorded_at: recordedAt })
})
