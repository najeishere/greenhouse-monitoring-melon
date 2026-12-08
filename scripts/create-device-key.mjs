import { randomBytes, createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
try{for(const line of fs.readFileSync(path.join(root,'.env'),'utf8').split(/\r?\n/)){const m=line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2].replace(/^(['"])(.*)\1$/,'$2')}}catch{}
const [sensorId,label='microcontroller']=process.argv.slice(2);
const url=process.env.SUPABASE_URL?.replace(/\/$/,'');const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
if(!sensorId||!url||!key){console.error('Usage: npm run device:key -- <sensor-id> [label]');process.exit(1)}
let projectUrl;try{projectUrl=new URL(url)}catch{console.error('SUPABASE_URL bukan URL yang valid. Salin Project URL dari dashboard Supabase.');process.exit(1)}
if(projectUrl.hostname.includes('your_project_ref')||projectUrl.hostname.includes('YOUR_PROJECT_REF')){console.error('SUPABASE_URL masih berupa placeholder. Ganti dengan Project URL project Supabase kamu, misalnya https://abcdefgh.supabase.co.');process.exit(1)}
const token=randomBytes(32).toString('base64url'),key_hash=createHash('sha256').update(token).digest('hex');
// Re-running the same sensor/label rotates its key, which makes accidental exposure recoverable.
const revokeUrl=new URL(`${url}/rest/v1/device_keys`);revokeUrl.searchParams.set('sensor_id',`eq.${sensorId}`);revokeUrl.searchParams.set('label',`eq.${label}`);revokeUrl.searchParams.set('revoked_at','is.null');
let revokeResponse;try{revokeResponse=await fetch(revokeUrl,{method:'PATCH',headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify({revoked_at:new Date().toISOString()})})}catch(error){console.error(`Gagal menghubungi Supabase untuk rotasi key (${error.cause?.code||error.message}).`);process.exit(1)}
if(!revokeResponse.ok){console.error(`Supabase menolak pencabutan key lama (${revokeResponse.status}): ${await revokeResponse.text()}`);process.exit(1)}
let response;try{response=await fetch(`${url}/rest/v1/device_keys`,{method:'POST',headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify({sensor_id:sensorId,label,key_hash})})}catch(error){console.error(`Tidak bisa menghubungi Supabase (${error.cause?.code||error.message}). Periksa SUPABASE_URL di .env dan koneksi internet.`);process.exit(1)}
if(!response.ok){const detail=await response.text();console.error(`Supabase menolak permintaan (${response.status}): ${detail}`);process.exit(1)}
console.log(`Device key untuk ${sensorId} (${label}):\n${token}\n\nSimpan sekarang. Key mentah tidak disimpan di database.`);
