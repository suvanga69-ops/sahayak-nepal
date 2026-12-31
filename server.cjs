const http=require('node:http'), fs=require('node:fs'), path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {randomBytes,randomUUID,scryptSync,timingSafeEqual,createHash}=require('node:crypto');
const dataDir=process.env.SAHAYAK_DATA || path.join(__dirname,'private');
fs.mkdirSync(dataDir,{recursive:true});
const db=new DatabaseSync(path.join(dataDir,'municipality.sqlite'));
db.exec('CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY, salt TEXT, hash TEXT, role TEXT, org TEXT); CREATE TABLE IF NOT EXISTS cases(id TEXT PRIMARY KEY, token TEXT, body TEXT); CREATE TABLE IF NOT EXISTS alerts(id TEXT, org TEXT, at TEXT, PRIMARY KEY(id,org))');
const profiles=[
  ['municipal.admin','admin'],['shift.admin','admin'],
  ['hill.ngo','partner',{name:'Hill Relief Collective',type:'NGO',coords:[27.81,85.11]}],
  ['valley.ingo','partner',{name:'Valley International Relief',type:'INGO',coords:[27.84,85.12]}]
];
if(process.argv[2]==='add-partner'){
  const [name,type,label,lat,lon]=process.argv.slice(3);
  if(!/^[\w.-]{3,50}$/.test(name||'')||!['NGO','INGO'].includes(type)||!label||![lat,lon].every(x=>x&&Number.isFinite(Number(x)))||Math.abs(+lat)>90||Math.abs(+lon)>180)throw Error('Usage: node server.cjs add-partner username NGO|INGO "Organization name" latitude longitude');
  if(db.prepare('SELECT name FROM users WHERE name=?').get(name))throw Error('Username already exists');
  profiles.push([name,'partner',{name:label,type,coords:[+lat,+lon]}]);
}
const provisionedPasswords={
  'municipal.admin':process.env.SAHAYAK_ADMIN_PASSWORD,
  'shift.admin':process.env.SAHAYAK_SHIFT_PASSWORD,
  'hill.ngo':process.env.SAHAYAK_NGO_PASSWORD,
  'valley.ingo':process.env.SAHAYAK_INGO_PASSWORD
};
for(const [name,role,org] of profiles){
  if(db.prepare('SELECT name FROM users WHERE name=?').get(name))continue;
  const password=provisionedPasswords[name]||randomBytes(18).toString('base64url'),salt=randomBytes(16).toString('hex');
  db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(name,salt,scryptSync(password,salt,32).toString('hex'),role,JSON.stringify(org||null));
  if(!provisionedPasswords[name])fs.appendFileSync(path.join(dataDir,'initial-logins.txt'),name+'   '+password+'\n',{mode:0o600});
}
if(process.argv[2]==='add-partner'){console.log('Partner account created. See private/initial-logins.txt.');process.exit(0)}
const sessions=new Map(), failures=new Map();
const tokenHash=token=>createHash('sha256').update(token).digest('hex');
const now=()=>new Date().toISOString();
const partnerNames=()=>db.prepare("SELECT name,org FROM users WHERE role='partner'").all().map(x=>({user:x.name,...JSON.parse(x.org)}));
function distance(a,b){
  const rad=Math.PI/180,[lat1,lon1]=a,[lat2,lon2]=b;
  const value=Math.sin((lat1-lat2)*rad/2)**2+Math.cos(lat1*rad)*Math.cos(lat2*rad)*Math.sin((lon1-lon2)*rad/2)**2;
  return 12742*Math.asin(Math.sqrt(Math.min(1,value)));
}
function findTracking(token){
  if(!/^[a-f0-9]{64}$/.test(token||''))return null;
  const row=db.prepare('SELECT body FROM cases WHERE token=? OR token=?').get(tokenHash(token),token);
  return row?JSON.parse(row.body):null;
}
function publicCase(r){
  const expired=r.phase==='Location requested'&&r.locationRequestedAt&&Date.now()-Date.parse(r.locationRequestedAt)>86400000;
  return {id:r.id,hazard:r.hazard,source:r.source,phase:r.phase||'Received',locationState:expired?'Request expired':r.locationState||'Pending verification',partnerStatus:r.partnerStatus||'',partnerName:r.partnerName||'',updates:r.updates||[],created:r.created,coords:r.coords||null,accuracy:r.accuracy||null};
}
async function discovery(r){
  const registered=partnerNames().map(o=>({...o,km:distance(r.coords,o.coords),registered:true})).filter(o=>o.km<=25).sort((a,b)=>a.km-b.km);
  const steps=[{at:now(),text:'Search center '+r.coords.join(', ')+' · 25 km radius'},{at:now(),text:'Checked '+partnerNames().length+' registered NGO and INGO accounts'}];
  let external=[],mode='Registered partner simulation';
  let terms=['NGO disaster relief','international NGO humanitarian aid'];
  if(process.env.OPENAI_API_KEY){
    try{
      const answer=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+process.env.OPENAI_API_KEY},body:JSON.stringify({model:process.env.OPENAI_MODEL||'gpt-4.1-mini',input:'Return exactly two concise Google Places search queries as a JSON array for NGOs and INGOs suited to this Nepal disaster: '+['landslide','flood','earthquake','wildfire','storm','avalanche','drought','lightning','other natural hazard'][r.hazard]+'. Do not invent organization names.'})});
      if(!answer.ok)throw Error('AI service '+answer.status);
      const result=await answer.json(),text=(result.output||[]).flatMap(x=>x.content||[]).map(x=>x.text||'').join('');
      const parsed=JSON.parse(text.slice(text.indexOf('['),text.lastIndexOf(']')+1));
      if(!Array.isArray(parsed)||parsed.length!==2||!parsed.every(x=>typeof x==='string'&&x.length<90))throw Error('Invalid AI query response');
      terms=parsed;steps.push({at:now(),text:'AI chose search terms: '+terms.join(' · ')});
    }catch(error){steps.push({at:now(),text:'AI query generation unavailable · using disaster relief terms'})}
  }else steps.push({at:now(),text:'AI key absent · using disaster relief search terms'});
  if(process.env.GOOGLE_PLACES_API_KEY){
    mode='Google Places live';
    for(const term of terms){
      try{
        const response=await fetch('https://places.googleapis.com/v1/places:searchText',{method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':process.env.GOOGLE_PLACES_API_KEY,'X-Goog-FieldMask':'places.id,places.displayName,places.location'},body:JSON.stringify({textQuery:term,locationBias:{circle:{center:{latitude:r.coords[0],longitude:r.coords[1]},radius:25000}},pageSize:10})});
        if(!response.ok)throw Error('Places API '+response.status);
        const places=(await response.json()).places||[];
        external.push(...places.map(p=>({name:p.displayName?.text||'Unnamed place',id:p.id,coords:[p.location.latitude,p.location.longitude],registered:false})).filter(p=>p.coords.every(Number.isFinite)&&distance(r.coords,p.coords)<=25));
        steps.push({at:now(),text:'Google Places searched “'+term+'” · '+places.length+' results'});
      }catch(error){steps.push({at:now(),text:'Google Places search unavailable · '+error.message})}
    }
  }else steps.push({at:now(),text:'Live Places key absent · showing registered simulation partners'});
  const unique=[...new Map(external.map(p=>[p.id,p])).values()];
  steps.push({at:now(),text:registered.length+' registered partners eligible · '+unique.length+' live discoveries require registration'});
  return {at:now(),mode,steps,registered,external:unique};
}
const getCase=id=>JSON.parse(db.prepare('SELECT body FROM cases WHERE id=?').get(id)?.body||'null');
const writeCase=r=>db.prepare('UPDATE cases SET body=? WHERE id=?').run(JSON.stringify(r),r.id);
function near(r){
  if(!r.coords)return [];
  const rad=Math.PI/180;
  return db.prepare("SELECT name,org FROM users WHERE role='partner'").all().map(row=>{
    const org=JSON.parse(row.org),[a,b]=org.coords,[c,d]=r.coords;
    const h=Math.sin((a-c)*rad/2)**2+Math.cos(a*rad)*Math.cos(c*rad)*Math.sin((b-d)*rad/2)**2;
    const km=12742*Math.asin(Math.sqrt(Math.min(1,h)));
    return {...org,user:row.name,km,delivered:!!db.prepare('SELECT at FROM alerts WHERE id=? AND org=?').get(r.id,row.name)};
  }).filter(o=>o.km<=25).sort((a,b)=>a.km-b.km);
}
const coordsOK=v=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)&&Math.abs(v[0])<=90&&Math.abs(v[1])<=180;
const allowed=['base.css','public.css','admin.css','field.css','app.js','operations.js','network.js'];
const publicPaths=new Set(['/','/web','/phone','/track']);
const shells={public:'public.html',admin:'admin.html',partner:'partner.html'};
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost'),p=url.pathname;
  const send=(code,obj)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(obj))};
  try{
    if(!p.startsWith('/api/')){
      if(p==='/healthz'){res.writeHead(200,{'Content-Type':'text/plain'});return res.end('ok')}
      if(['/','/web','/phone','/track','/admin','/partners'].includes(p)){
        const shell=publicPaths.has(p)?shells.public:p==='/admin'?shells.admin:shells.partner;
        let html=fs.readFileSync(path.join(__dirname,shell),'utf8').replace('<link rel="stylesheet" href="field.css">','<link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/field.css">');
        if(p==='/admin')html=html.replace('<header>','<link rel="stylesheet" href="/admin.css"><header>');
        const demoNotice=publicPaths.has(p)?'Hackathon demo only · No emergency dispatch, live call, or SMS. Use sample contact details.':'Training dashboard · Cases and partner accounts are part of a hackathon simulation.';
        html=html.replace('</header>','</header><div class="demo-banner" role="note">'+demoNotice+'</div>');
        const embedKey=process.env.GOOGLE_MAPS_EMBED_KEY,jsKey=process.env.GOOGLE_MAPS_JS_KEY;
        const mapConfig=[['SAHAYAK_MAPS_EMBED_KEY',embedKey],['SAHAYAK_MAPS_JS_KEY',jsKey]].filter(([,key])=>key&&/^[A-Za-z0-9_-]+$/.test(key)).map(([name,key])=>'window.'+name+'='+JSON.stringify(key)+';').join('');
        if(mapConfig)html=html.replace('<script src="network.js"></script>','<script>'+mapConfig+'</script><script src="network.js"></script>');
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(html);
      }
      if(!allowed.includes(p.slice(1)))return send(404,{error:'Page unavailable'});
      res.writeHead(200,{'Content-Type':p.endsWith('css')?'text/css; charset=utf-8':'application/javascript; charset=utf-8','Cache-Control':'no-cache'});return res.end(fs.readFileSync(path.join(__dirname,p.slice(1))));
    }
    let body={};
    if(req.method==='POST'){
      if(req.headers['content-type']!=='application/json'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))return send(403,{error:'Invalid request origin'});
      let bytes=0,parts=[];for await(const part of req){bytes+=part.length;if(bytes>16000)return send(413,{error:'Report too large'});parts.push(part)}
      body=JSON.parse(Buffer.concat(parts).toString());
    }
    const sid=(req.headers.cookie||'').match(/(?:^|; )session=([a-f0-9]+)/)?.[1];
    const session=sessions.get(sid), user=session?.until>Date.now()?session:null;
    const post=req.method==='POST';
    if(p==='/api/track'&&!post){
      const r=findTracking(url.searchParams.get('token'));
      return r?send(200,publicCase(r)):send(404,{error:'Tracking link unavailable'});
    }
    if(p==='/api/login'&&post){
      const key=req.socket.remoteAddress,attempt=failures.get(key);
      if(attempt?.until>Date.now()&&attempt.count>=10)return send(429,{error:'Too many attempts. Try again in five minutes.'});
      const u=db.prepare('SELECT * FROM users WHERE name=?').get(String(body.name));
      if(!u||!timingSafeEqual(scryptSync(String(body.password),u.salt,32),Buffer.from(u.hash,'hex'))){
        failures.set(key,{count:(attempt?.until>Date.now()?attempt.count:0)+1,until:Date.now()+300000});return send(401,{error:'Invalid login'});
      }
      failures.delete(key);const id=randomBytes(32).toString('hex');sessions.set(id,{name:u.name,role:u.role,until:Date.now()+8*3600000});
      res.setHeader('Set-Cookie','session='+id+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800'+(process.env.COOKIE_SECURE==='1'?'; Secure':''));
      return send(200,{role:u.role});
    }
    if(p==='/api/logout'&&post){sessions.delete(sid);res.setHeader('Set-Cookie','session=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict');return send(200,{})}
    if(p==='/api/report'&&post){
      if(!Number.isInteger(body.hazard)||body.hazard<0||body.hazard>8||!['Web','IVR'].includes(body.source)||(body.coords!=null&&!coordsOK(body.coords)))return send(400,{error:'Invalid hazard or location'});
      const id=randomUUID(),token=randomBytes(32).toString('hex');
      const r={id,hazard:body.hazard,source:body.source,coords:null,priority:body.urgent==='yes'?'High':'Needs review',status:0,phase:'Received',locationState:'Pending verification',history:['Report received'],updates:[],version:1,created:now()};
      for(const k of ['ward','note','people','help','contact'])r[k]=String(body[k]||'').slice(0,1500);
      db.prepare('INSERT INTO cases VALUES(?,?,?)').run(id,tokenHash(token),JSON.stringify(r));return send(201,{id,token});
    }
    if(p==='/api/location'&&post){
      const r=findTracking(String(body.token));
      if(!r||r.id!==body.id||r.phase!=='Location requested'||Date.now()-Date.parse(r.locationRequestedAt||0)>86400000||!coordsOK(body.coords))return send(400,{error:'Location request unavailable or expired'});
      r.coords=body.coords;r.accuracy=Number.isFinite(body.accuracy)?body.accuracy:null;
      r.locSource=body.demo?'Simulated GPS':'Device location';r.phase='Location received';r.locationState='Received';r.version++;
      r.history.push('Location received · '+r.locSource);writeCase(r);return send(200,{});
    }
    if(p==='/api/location/decline'&&post){
      const r=findTracking(String(body.token));
      if(!r||r.id!==body.id||r.phase!=='Location requested')return send(400,{error:'Location request unavailable'});
      r.locationState='Declined';r.history.push('Sender declined location sharing');r.version++;writeCase(r);return send(200,{});
    }
    if(p==='/api/sender/update'&&post){
      const r=findTracking(String(body.token)),note=String(body.note||'').trim().slice(0,700);
      if(!r||r.id!==body.id||!note)return send(400,{error:'Update unavailable'});
      r.updates.push({by:'Sender',status:'Follow-up',note,at:now()});r.history.push('Sender follow-up · '+note);r.version++;writeCase(r);return send(200,{});
    }
    if(!user)return send(401,{error:'Please sign in'});
    if(p==='/api/inbox'&&user.role==='partner')return send(200,db.prepare('SELECT cases.body, alerts.at FROM alerts JOIN cases ON cases.id=alerts.id WHERE org=? ORDER BY at DESC').all(user.name).map(row=>({...JSON.parse(row.body),at:row.at})).map(({id,hazard,note,coords,at,contact,help,people,phase,partnerStatus,updates})=>({id,hazard,note,coords,at,contact,help,people,phase,partnerStatus,updates})));
    if(p==='/api/partner/update'&&post&&user.role==='partner'){
      const assigned=db.prepare('SELECT at FROM alerts WHERE id=? AND org=?').get(String(body.id),user.name);
      const r=getCase(String(body.id)),status=String(body.status),note=String(body.note||'').trim().slice(0,700);
      if(!assigned||!r||!['Accepted','In progress','Assistance complete','Unable to help'].includes(status)||!note||r.phase==='Closed')return send(400,{error:'Partner update unavailable'});
      r.partnerStatus=status;r.phase=status;r.updates.push({by:user.name,status,note,at:now()});r.history.push(user.name+' · '+status+' · '+note);r.version++;writeCase(r);return send(200,{});
    }
    if(user.role!=='admin')return send(403,{error:'Municipal admin access required'});
    if(p==='/api/cases'&&!post)return send(200,db.prepare('SELECT body FROM cases ORDER BY rowid DESC').all().map(x=>{const r=JSON.parse(x.body);return {...r,nearby:near(r)}}));
    const r=getCase(String(body.id));
    if(!r||!post)return send(404,{error:'Case unavailable'});
    if(p==='/api/verify'){
      if((r.phase||'Received')!=='Received')return send(409,{error:'Case already reviewed'});
      r.phase='Location requested';r.locationState='Requested';r.locationRequestedAt=now();r.history.push(user.name+' verified report and requested location');r.version++;writeCase(r);return send(200,{});
    }
    if(p==='/api/location/reissue'){
      if(r.phase!=='Location requested')return send(409,{error:'Case is not awaiting location'});
      r.locationState='Requested';r.locationRequestedAt=now();r.history.push(user.name+' renewed location request');r.version++;writeCase(r);return send(200,{});
    }
    if(p==='/api/search'){
      if(!['Location received','Partner search complete','Unable to help'].includes(r.phase))return send(409,{error:'Partner search is unavailable at this stage'});
      if(!r.coords)return send(409,{error:'No sender location'});
      r.searchRun=await discovery(r);r.phase='Partner search complete';r.history.push('Organization search completed');r.version++;writeCase(r);return send(200,{search:r.searchRun});
    }
    if(p==='/api/assign'){
      const match=r.searchRun?.registered.find(x=>x.user===body.partner);
      if(!match||!['Partner search complete','Unable to help'].includes(r.phase))return send(409,{error:'Search and select an eligible registered partner'});
      db.prepare('INSERT OR IGNORE INTO alerts VALUES(?,?,?)').run(r.id,match.user,now());
      r.partnerName=match.name;r.assigned=match.user;r.phase='Sent to partner';r.partnerStatus='';r.updates.push({by:'Municipality',status:'Sent to partner',note:'Case sent to '+match.name,at:now()});r.history.push('Sent to '+match.name);r.version++;writeCase(r);return send(200,{});
    }
    if(p==='/api/close'){
      if(r.phase!=='Assistance complete'&&r.phase!=='Unable to help')return send(409,{error:'Wait for a final partner update'});
      r.phase='Closed';r.updates.push({by:'Municipality',status:'Closed',note:String(body.note||'Case reviewed and closed').slice(0,700),at:now()});r.history.push('Municipality closed case');r.version++;writeCase(r);return send(200,{});
    }
    if(p==='/api/notify'){
      if(r.phase)return send(409,{error:'Use the verified partner search and assignment flow'});
      const orgs=near(r);for(const org of orgs)db.prepare('INSERT OR IGNORE INTO alerts VALUES(?,?,?)').run(r.id,org.user,new Date().toISOString());
      return send(200,{count:orgs.length});
    }
    if(p==='/api/update'){
      if(r.phase)return send(409,{error:'Use the verified case workflow'});
      if(body.version!==r.version)return send(409,{error:'Case changed. Review the refreshed record and retry.'});
      if(body.status===r.status+1&&body.status<=3){r.status++;r.assigned=String(body.assigned||r.assigned||'').slice(0,100)}
      if(['High','Needs review','Standard'].includes(body.priority))r.priority=body.priority;
      r.history.push(user.name+' · '+String(body.event||'Updated').slice(0,800));r.version++;writeCase(r);return send(200,{});
    }
    send(404,{error:'Unknown action'});
  }catch{if(!res.headersSent)send(400,{error:'Unable to process request'})}
});
const host=process.env.HOST||'127.0.0.1';
const preferredPort=Number(process.env.PORT||8787);
function startServer(port){
  server.once('error',error=>{
    if(error.code==='EADDRINUSE'&&!process.env.PORT&&port<preferredPort+10)return startServer(port+1);
    throw error;
  });
  server.listen(port,host,()=>{
    const url='http://127.0.0.1:'+server.address().port+'/web';
    console.log('Sahayak Nepal ready on port '+server.address().port+' · '+url);
    if(process.platform==='win32'&&process.argv.includes('--open'))require('node:child_process').spawn('explorer.exe',[url],{windowsHide:true}).unref();
  });
}
startServer(preferredPort);
