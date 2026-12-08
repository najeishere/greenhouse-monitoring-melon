import { randomBytes, createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
for(const file of ['.env','.env.local'])try{for(const line of fs.readFileSync(path.join(root,file),'utf8').split(/\r?\n/)){const m=line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2].replace(/^(['"])(.*)\1$/,'$2')}}catch{}
const [deviceName,sensorArg]=process.argv.slice(2);
const sensorIds=[...new Set((sensorArg||'').split(',').map(x=>x.trim()).filter(Boolean))];
const url=process.env.SUPABASE_URL?.replace(/\/$/,'');const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
if(!deviceName||!sensorIds.length||!url||!key){console.error('Usage: npm run device:key -- <nama-mcu> <sensor-id-1,sensor-id-2,...>');process.exit(1)}
if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(deviceName)||sensorIds.some(id=>!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(id))){console.error('Nama MCU atau sensor berisi karakter yang tidak didukung.');process.exit(1)}
let base;try{base=new URL(url);if(!/^https?:$/.test(base.protocol)||/your_project_ref|YOUR_PROJECT_REF/i.test(base.hostname))throw Error()}catch{console.error('SUPABASE_URL belum berupa URL project Supabase yang valid.');process.exit(1)}
const rest=`${url}/rest/v1`;
async function request(table,{method='GET',query={},body,prefer='return=representation'}={}){
 const endpoint=new URL(`${rest}/${table}`);for(const [k,v] of Object.entries(query))endpoint.searchParams.set(k,v);
 let response;try{response=await fetch(endpoint,{method,headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json',Prefer:prefer},...(body===undefined?{}:{body:JSON.stringify(body)})})}catch(error){throw Error(`Gagal menghubungi Supabase (${error.cause?.code||error.message}).`)}
 const text=await response.text();let data;try{data=text?JSON.parse(text):null}catch{data=text}
 if(!response.ok)throw Error(`Supabase menolak ${method} ${table} (${response.status}): ${typeof data==='string'?data:JSON.stringify(data)}`);return data
}
try{
 const devices=await request('devices',{method:'POST',query:{on_conflict:'name'},body:{name:deviceName},prefer:'resolution=merge-duplicates,return=representation'});
 const deviceId=devices?.[0]?.id;if(!deviceId)throw Error('Supabase tidak mengembalikan ID perangkat.');
 const found=await request('sensors',{query:{select:'id',id:`in.(${sensorIds.join(',')})`},prefer:'return=representation'});
 if(new Set((found||[]).map(x=>x.id)).size!==sensorIds.length)throw Error(`Sensor tidak ditemukan di tabel sensors. Diminta: ${sensorIds.join(', ')}. Ditemukan: ${(found||[]).map(x=>x.id).join(', ')||'(tidak ada)'}`);
 await request('sensors',{method:'PATCH',query:{id:`in.(${sensorIds.join(',')})`},body:{device_id:deviceId}});
 // Revoke active keys from prior per-sensor setup and prior batch keys with this device label.
 await request('device_keys',{method:'PATCH',query:{label:`eq.${deviceName}`,revoked_at:'is.null',or:`(device_id.eq.${deviceId},sensor_id.in.(${sensorIds.join(',')}))`},body:{revoked_at:new Date().toISOString()},prefer:'return=minimal'});
 const token=randomBytes(32).toString('base64url');const key_hash=createHash('sha256').update(token).digest('hex');
 await request('device_keys',{method:'POST',body:{device_id:deviceId,key_hash,label:deviceName}});
 console.log(`Device key untuk ${deviceName} (${sensorIds.join(', ')}):\n${token}\n\nSimpan key ini di firmware dengan aman. Key mentah hanya ditampilkan sekali.`);
}catch(error){console.error(error.message);process.exit(1)}
