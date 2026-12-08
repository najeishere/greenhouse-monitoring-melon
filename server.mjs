import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';

const root = path.dirname(fileURLToPath(import.meta.url));
try { for (const line of fs.readFileSync(path.join(root,'.env'),'utf8').split(/\r?\n/)) { const m=line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if(m&&!process.env[m[1]])process.env[m[1]]=m[2].replace(/^(['"])(.*)\1$/,'$2'); } } catch {}
const port = Number(process.env.PORT || 3000);
const dataFile = path.join(root, 'data', 'state.json');
const initial = [
  ['water-a','Water Level A','Ketinggian Air','water_drop','cm',42,20,80],
  ['water-b','Water Level B','Ketinggian Air','water_drop','cm',18,25,80],
  ['water-temp','Temperature Water Sensor','Suhu Air Nutrisi','thermometer','°C',25.4,18,30],
  ['room-temp','Temperature Ruangan','Suhu Udara','device_thermostat','°C',31.2,20,30],
  ['tds','TDS','Konsentrasi Nutrisi','science','ppm',876,600,1200],
  ['sht20','SHT20','Kelembapan Udara','humidity_percentage','%',68,55,85],
];
const makeState = () => ({
  sensors: initial.map(([id,name,metric,icon,unit,value,min,max],i) => ({ id,name,metric,icon,unit,value,min,max,status:i===1||i===3?'warning':'normal',online:true,lastSeen:new Date().toISOString(),history:Array.from({length:24},(_,n)=>({time:new Date(Date.now()-(23-n)*3600000).toISOString(),value:Number((value+(Math.random()-.5)*(unit==='cm'?8:unit==='°C'?2:unit==='ppm'?80:10)).toFixed(1))})) })),
  alerts: [
    {id:randomUUID(),sensorId:'water-b',severity:'warning',message:'Ketinggian air di bawah batas minimum',createdAt:new Date(Date.now()-35*60000).toISOString(),resolvedAt:null},
    {id:randomUUID(),sensorId:'room-temp',severity:'warning',message:'Suhu ruangan melewati batas aman',createdAt:new Date(Date.now()-82*60000).toISOString(),resolvedAt:null},
  ],
});
fs.mkdirSync(path.dirname(dataFile),{recursive:true});
let state = fs.existsSync(dataFile) ? JSON.parse(fs.readFileSync(dataFile,'utf8')) : makeState();
const save = () => fs.writeFileSync(dataFile,JSON.stringify(state,null,2));
if (!fs.existsSync(dataFile)) save();
const clients = new Set();
const rateWindows = new Map();
function isRateLimited(req,scope,limit,windowMs){const ip=req.socket.remoteAddress||'unknown',key=`${scope}:${ip}`,now=Date.now(),entry=rateWindows.get(key);if(!entry||entry.until<=now){rateWindows.set(key,{count:1,until:now+windowMs});return false}entry.count++;return entry.count>limit}
const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/,'');
const supabaseKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabasePublishableKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
const useSupabase = Boolean(supabaseUrl && supabaseKey);
const secureCookie = process.env.NODE_ENV === 'production';
const dashboardEmails = new Set((process.env.DASHBOARD_ALLOWED_EMAILS||'').split(',').map(email=>email.trim().toLowerCase()).filter(Boolean));
const canAccessDashboard = user => Boolean(user?.email&&dashboardEmails.has(user.email.toLowerCase()));
async function db(table,query='',method='GET',payload){
  const response=await fetch(`${supabaseUrl}/rest/v1/${table}${query?`?${query}`:''}`,{method,signal:AbortSignal.timeout(8000),headers:{apikey:supabaseKey,Authorization:`Bearer ${supabaseKey}`,'Content-Type':'application/json',Prefer:'return=representation'},...(payload===undefined?{}:{body:JSON.stringify(payload)})});
  const raw=await response.text();let data;try{data=raw?JSON.parse(raw):[]}catch{data=raw}
  if(!response.ok)throw Error(data?.message||data?.error||`Supabase request failed (${response.status})`);return data;
}
function cookies(req){return Object.fromEntries((req.headers.cookie||'').split(';').map(v=>v.trim()).filter(Boolean).map(v=>{const i=v.indexOf('=');return [v.slice(0,i),decodeURIComponent(v.slice(i+1))]}))}
function setSessionCookie(res,value,maxAge=60*60*24*30){res.setHeader('Set-Cookie',`melon_session=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secureCookie?'; Secure':''}`)}
async function authRequest(route,payload,token){
  const response=await fetch(`${supabaseUrl}/auth/v1/${route}`,{method:payload?'POST':'GET',signal:AbortSignal.timeout(8000),headers:{apikey:supabasePublishableKey,'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(payload?{body:JSON.stringify(payload)}:{})});
  const text=await response.text();let data;try{data=text?JSON.parse(text):{}}catch{data={}};return {response,data};
}
async function requireDashboardSession(req,res){
  if(!useSupabase||!supabasePublishableKey){json(res,503,{error:'Supabase Auth belum dikonfigurasi di server'});return null}
  const raw=cookies(req).melon_session;if(!raw){json(res,401,{error:'Silakan masuk kembali'});return null}
  let session;try{session=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'))}catch{json(res,401,{error:'Sesi tidak valid'});return null}
  if(!session.access_token||!session.refresh_token){json(res,401,{error:'Sesi tidak valid'});return null}
  if(Date.now()>Number(session.expires_at||0)-30000){
    const refreshed=await authRequest('token?grant_type=refresh_token',{refresh_token:session.refresh_token});
    if(!refreshed.response.ok){setSessionCookie(res,'',0);json(res,401,{error:'Sesi berakhir, silakan masuk kembali'});return null}
    session={access_token:refreshed.data.access_token,refresh_token:refreshed.data.refresh_token||session.refresh_token,expires_at:Date.now()+Number(refreshed.data.expires_in||3600)*1000};
    setSessionCookie(res,Buffer.from(JSON.stringify(session)).toString('base64url'));
  }
  const verified=await authRequest('user',null,session.access_token);
  if(!verified.response.ok){setSessionCookie(res,'',0);json(res,401,{error:'Sesi tidak valid, silakan masuk kembali'});return null}
  if(!canAccessDashboard(verified.data)){setSessionCookie(res,'',0);json(res,403,{error:'Akun ini belum diizinkan untuk dashboard'});return null}
  return verified.data;
}
const mapSensor=s=>({id:s.id,name:s.name,metric:s.metric,icon:s.icon,unit:s.unit,value:Number(s.latest_value??0),min:Number(s.min_value),max:Number(s.max_value),status:s.status,online:s.is_online,lastSeen:s.last_seen,history:[]});
async function supabaseSnapshot(){
  const [rows,alerts,readings]=await Promise.all([db('sensors','select=*&order=name.asc'),db('alerts','select=*&order=created_at.desc&limit=100'),db('sensor_readings','select=sensor_id,value,recorded_at&order=recorded_at.desc&limit=1000')]);
  const sensors=rows.map(mapSensor);for(const reading of readings){const sensor=sensors.find(s=>s.id===reading.sensor_id);if(sensor&&sensor.history.length<100)sensor.history.push({time:reading.recorded_at,value:Number(reading.value)})}sensors.forEach(s=>s.history.reverse());
  return {sensors,alerts:alerts.map(a=>({...a,sensorId:a.sensor_id,createdAt:a.created_at,resolvedAt:a.resolved_at})),updatedAt:new Date().toISOString(),connected:true};
}
const json = (res,status,data) => { res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin'});res.end(JSON.stringify(data)); };
const body = req => new Promise((resolve,reject)=>{let raw='',size=0,failed=false;req.on('data',d=>{size+=d.length;if(size>16384){failed=true;reject(Error('Payload terlalu besar'));req.resume();return}if(!failed)raw+=d});req.on('end',()=>{if(failed)return;try{resolve(raw?JSON.parse(raw):{})}catch(e){reject(e)}})});
const safeSensor = s => ({...s,history:s.history.slice(-100)});
function snapshot(){return {sensors:state.sensors.map(safeSensor),alerts:state.alerts,updatedAt:new Date().toISOString(),connected:true}}
async function broadcast(){const data=`event: snapshot\ndata: ${JSON.stringify(useSupabase?await supabaseSnapshot():snapshot())}\n\n`;for(const c of clients)c.write(data)}
function updateSensor(s){
  if(!s.online)return;
  const amplitude=s.unit==='cm'?2:s.unit==='°C'?.5:s.unit==='ppm'?14:2;
  const next=Number((s.value+(Math.random()-.49)*amplitude).toFixed(1));s.value=next;s.lastSeen=new Date().toISOString();
  s.status=next<s.min||next>s.max?'warning':'normal';
  s.history.push({time:s.lastSeen,value:next});if(s.history.length>500)s.history.shift();
  const current=state.alerts.find(a=>a.sensorId===s.id&&!a.resolvedAt);
  if(s.status==='warning'&&!current)state.alerts.unshift({id:randomUUID(),sensorId:s.id,severity:'warning',message:`${s.metric} di luar batas aman`,createdAt:s.lastSeen,resolvedAt:null});
  if(s.status==='normal'&&current)current.resolvedAt=s.lastSeen;
}
setInterval(()=>{if(useSupabase){if(clients.size)broadcast().catch(console.error);return}state.sensors.forEach(updateSensor);save();broadcast().catch(console.error)},5000).unref();
setInterval(()=>{const now=Date.now();for(const [key,value] of rateWindows)if(value.until<now)rateWindows.delete(key)},60*1000).unref();
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(req.method==='OPTIONS'){res.writeHead(204,{'Allow':'GET,POST,PATCH,OPTIONS'});return res.end()}
  try{
    if(url.pathname==='/api/health')return json(res,200,{ok:true,service:'greenhouse-monitoring',timestamp:new Date().toISOString()});
    if(req.headers.origin&&req.headers.host&&new URL(req.headers.origin).host!==req.headers.host)return json(res,403,{error:'Origin tidak diizinkan'});
    if(url.pathname==='/api/login'&&req.method==='POST'){
      if(isRateLimited(req,'login',8,5*60*1000))return json(res,429,{error:'Terlalu banyak percobaan masuk. Coba lagi beberapa menit.'});
      const {email,password}=await body(req);if(!useSupabase||!supabasePublishableKey)return json(res,503,{error:'Tambahkan SUPABASE_PUBLISHABLE_KEY ke .env untuk mengaktifkan login'});if(!dashboardEmails.size)return json(res,503,{error:'Tambahkan email yang diizinkan ke DASHBOARD_ALLOWED_EMAILS di .env'});
      const result=await authRequest('token?grant_type=password',{email:String(email||'').trim(),password:String(password||'')});
      if(!result.response.ok)return json(res,401,{error:'Email atau kata sandi tidak cocok'});
      if(!canAccessDashboard(result.data.user))return json(res,403,{error:'Akun ini belum diizinkan untuk dashboard'});
      const session={access_token:result.data.access_token,refresh_token:result.data.refresh_token,expires_at:Date.now()+Number(result.data.expires_in||3600)*1000};
      setSessionCookie(res,Buffer.from(JSON.stringify(session)).toString('base64url'));
      return json(res,200,{user:{id:result.data.user?.id,email:result.data.user?.email}});
    }
    if(url.pathname==='/api/logout'&&req.method==='POST'){setSessionCookie(res,'',0);return json(res,200,{ok:true})}
    if(url.pathname==='/api/config')return json(res,200,{storage:useSupabase?'supabase':'demo',ingestPath:'/api/ingest'});
    if(url.pathname==='/api/session'){const user=await requireDashboardSession(req,res);if(!user)return;return json(res,200,{user:{id:user.id,email:user.email}})}
    if(url.pathname==='/api/events'){
      const user=await requireDashboardSession(req,res);if(!user)return;
      const current=useSupabase?await supabaseSnapshot():snapshot();res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Content-Type-Options':'nosniff'});res.write(`event: snapshot\ndata: ${JSON.stringify(current)}\n\n`);clients.add(res);req.on('close',()=>clients.delete(res));return;
    }
    if(url.pathname==='/api/ingest'&&req.method==='POST'){
      if(isRateLimited(req,'ingest',600,60*1000))return json(res,429,{error:'Terlalu banyak data masuk dari alamat ini'});
      const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');if(!token)return json(res,401,{error:'Kirim device key melalui Authorization: Bearer <device-key>'});
      const {value,recorded_at}=await body(req);if(!Number.isFinite(Number(value)))return json(res,400,{error:'Field value wajib berupa angka'});
      if(!useSupabase)return json(res,503,{error:'Set SUPABASE_URL dan SUPABASE_SECRET_KEY sebelum mengaktifkan device ingest'});
      const keyHash=createHash('sha256').update(token).digest('hex');
      const keys=await db('device_keys',`select=sensor_id&key_hash=eq.${keyHash}&revoked_at=is.null&limit=1`);if(!keys.length)return json(res,401,{error:'Device key tidak valid atau sudah dicabut'});
      const rows=await db('sensors',`select=*&id=eq.${encodeURIComponent(keys[0].sensor_id)}&limit=1`);if(!rows.length)return json(res,404,{error:'Sensor untuk device key tidak ditemukan'});
      const sensor=rows[0],n=Number(value),date=recorded_at?new Date(recorded_at):new Date();if(!Number.isFinite(date.getTime())||date.getTime()>Date.now()+5*60*1000)return json(res,400,{error:'recorded_at harus timestamp ISO-8601 yang valid dan tidak boleh jauh di masa depan'});const timestamp=date.toISOString();if(n< -100000||n>1000000)return json(res,400,{error:'Nilai di luar rentang yang didukung'});
      const status=n<Number(sensor.min_value)||n>Number(sensor.max_value)?'warning':'normal';
      await db('sensor_readings','','POST',{sensor_id:sensor.id,value:n,recorded_at:timestamp});
      await db('sensors',`id=eq.${encodeURIComponent(sensor.id)}`,'PATCH',{latest_value:n,last_seen:timestamp,is_online:true,status});
      const active=await db('alerts',`select=id&sensor_id=eq.${encodeURIComponent(sensor.id)}&resolved_at=is.null&limit=1`);
      if(status==='warning'&&!active.length)await db('alerts','','POST',{sensor_id:sensor.id,severity:'warning',message:`${sensor.metric} di luar batas aman`,created_at:timestamp});
      if(status==='normal'&&active.length)await db('alerts',`id=eq.${active[0].id}`,'PATCH',{resolved_at:timestamp});
      broadcast();return json(res,202,{accepted:true,sensor_id:sensor.id,status,recorded_at:timestamp});
    }
    if(url.pathname.startsWith('/api/')){const user=await requireDashboardSession(req,res);if(!user)return}
    if(url.pathname==='/api/overview')return json(res,200,useSupabase?await supabaseSnapshot():snapshot());
    if(url.pathname==='/api/sensors')return json(res,200,useSupabase?(await supabaseSnapshot()).sensors:state.sensors.map(safeSensor));
    if(url.pathname.startsWith('/api/sensors/')){
      const id=url.pathname.split('/')[3],sensor=state.sensors.find(s=>s.id===id);
      if(useSupabase){const snap=await supabaseSnapshot();const remote=snap.sensors.find(s=>s.id===id);if(!remote)return json(res,404,{error:'Sensor tidak ditemukan'});if(req.method==='PATCH'){const update=await body(req);await db('sensors',`id=eq.${encodeURIComponent(id)}`,'PATCH',{...(update.min!==undefined?{min_value:Number(update.min)}:{}),...(update.max!==undefined?{max_value:Number(update.max)}:{})});return json(res,200,(await supabaseSnapshot()).sensors.find(s=>s.id===id))}const hours=Math.max(1,Math.min(168,Number(url.searchParams.get('hours')||24)));remote.history=remote.history.filter(p=>Date.now()-new Date(p.time).getTime()<=hours*3600000);return json(res,200,remote)}
      if(!sensor)return json(res,404,{error:'Sensor tidak ditemukan'});
      if(req.method==='PATCH'){
        const update=await body(req);if(update.min!==undefined)sensor.min=Number(update.min);if(update.max!==undefined)sensor.max=Number(update.max);
        sensor.status=sensor.value<sensor.min||sensor.value>sensor.max?'warning':'normal';save();broadcast();
      }
      const hours=Math.max(1,Math.min(168,Number(url.searchParams.get('hours')||24)));
      return json(res,200,{...safeSensor(sensor),history:sensor.history.filter(p=>Date.now()-new Date(p.time).getTime()<=hours*3600000)});
    }
    if(url.pathname==='/api/alerts'){
      if(useSupabase){const snap=await supabaseSnapshot(),filter=url.searchParams.get('status');return json(res,200,snap.alerts.filter(a=>filter==='active'?!a.resolvedAt:filter==='recovered'?!!a.resolvedAt:true).map(a=>({...a,sensor:snap.sensors.find(s=>s.id===a.sensorId)?.name})))}
      const filter=url.searchParams.get('status');return json(res,200,state.alerts.filter(a=>filter==='active'?!a.resolvedAt:filter==='recovered'?!!a.resolvedAt:true).map(a=>({...a,sensor:state.sensors.find(s=>s.id===a.sensorId)?.name})));
    }
    if(url.pathname.startsWith('/api/alerts/')&&req.method==='PATCH'){
      if(useSupabase){const id=url.pathname.split('/')[3],updated=await db('alerts',`id=eq.${encodeURIComponent(id)}`,'PATCH',{resolved_at:new Date().toISOString()});if(!updated.length)return json(res,404,{error:'Alert tidak ditemukan'});broadcast();return json(res,200,updated[0])}
      const alert=state.alerts.find(a=>a.id===url.pathname.split('/')[3]);if(!alert)return json(res,404,{error:'Alert tidak ditemukan'});alert.resolvedAt=new Date().toISOString();save();broadcast();return json(res,200,alert);
    }
    if(url.pathname==='/api/history'){
      if(useSupabase){const filter=url.searchParams.get('sensor'),from=Number(url.searchParams.get('from')||Date.now()-86400000),to=Number(url.searchParams.get('to')||Date.now()),query=`select=sensor_id,value,recorded_at&recorded_at=gte.${new Date(from).toISOString()}&recorded_at=lte.${new Date(to).toISOString()}&order=recorded_at.desc&limit=5000${filter?`&sensor_id=eq.${encodeURIComponent(filter)}`:''}`;const [readings,sensors]=await Promise.all([db('sensor_readings',query),db('sensors','select=id,name,min_value,max_value')]);return json(res,200,readings.map(p=>({sensor:sensors.find(s=>s.id===p.sensor_id)?.name,sensorId:p.sensor_id,value:Number(p.value),time:p.recorded_at})).reverse())}
      const id=url.searchParams.get('sensor');const from=Number(url.searchParams.get('from')||Date.now()-86400000);const to=Number(url.searchParams.get('to')||Date.now());
      return json(res,200,state.sensors.filter(s=>!id||s.id===id).flatMap(s=>s.history.filter(p=>{const t=new Date(p.time).getTime();return t>=from&&t<=to}).map(p=>({sensor:s.name,sensorId:s.id,...p}))));
    }
    const publicPath=path.join(root,'public');const requested=decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname);
    const file=path.resolve(publicPath,'.'+requested);if(file!==publicPath&&!file.startsWith(publicPath+path.sep))return json(res,403,{error:'Forbidden'});
    fs.readFile(file,(err,content)=>{if(err){res.writeHead(404,{'X-Content-Type-Options':'nosniff'});return res.end('Not found')}const ext=path.extname(file);res.writeHead(200,{'Content-Type':ext==='.css'?'text/css':ext==='.js'?'text/javascript':ext==='.html'?'text/html':'application/octet-stream','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin'});res.end(content)});
  }catch(error){console.error(error);json(res,500,{error:'Permintaan gagal diproses'})}
});
function listenOnAvailablePort(candidate,attempt=0){
  const onError=error=>{
    server.off('listening',onListening);
    if(error.code==='EADDRINUSE'&&attempt<20){console.warn(`Port ${candidate} sedang dipakai; mencoba port ${candidate+1}...`);listenOnAvailablePort(candidate+1,attempt+1);return}
    console.error(error);process.exit(1);
  };
  const onListening=()=>{server.off('error',onError);console.log(`Greenhouse Melon dashboard: http://localhost:${candidate}`)};
  server.once('error',onError);server.once('listening',onListening);server.listen(candidate);
}
listenOnAvailablePort(port);
