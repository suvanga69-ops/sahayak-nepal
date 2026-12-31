const http=require('node:http'), fs=require('node:fs'), path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {randomBytes,randomUUID,scryptSync,timingSafeEqual,createHash}=require('node:crypto');
if(fs.existsSync(path.join(__dirname,'.env.local')))process.loadEnvFile(path.join(__dirname,'.env.local'));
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
const sessions=new Map(), failures=new Map(),searching=new Set();
setInterval(()=>{
  for(const store of [sessions,failures])for(const [key,value] of store)if(value.until<=Date.now())store.delete(key);
},300000).unref();
db.exec('CREATE INDEX IF NOT EXISTS case_token ON cases(token)');
const activeRequest=r=>r?.phase==='Location requested'&&r.locationState==='Requested'&&Date.parse(r.locationRequestedAt)>Date.now()-86400000;
const field=(v,limit=1500)=>typeof v==='string'?v.trim().slice(0,limit):'';
const progress={
  'Sent to partner':['Accepted','In progress','Assistance complete','Unable to help'],
  'Accepted':['Accepted','In progress','Assistance complete','Unable to help'],
  'In progress':['In progress','Assistance complete','Unable to help']
};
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
  const row=db.prepare('SELECT body FROM cases WHERE token=?').get(tokenHash(token));
  return row?JSON.parse(row.body):null;
}
function locationState(r){
  return r.locationState==='Requested'&&!activeRequest(r)?'Request expired':r.locationState||'Pending verification';
}
function publicCase(r){
  return {id:r.id,locSource:r.locSource,version:r.version,hazard:r.hazard,source:r.source,phase:r.phase||'Received',locationState:locationState(r),partnerStatus:r.partnerStatus||'',partnerName:r.partnerName||'',updates:r.updates||[],created:r.created,coords:r.coords||null,accuracy:r.accuracy??null};
}
async function discovery(r){
  const registered=partnerNames().map(o=>({...o,km:distance(r.coords,o.coords),registered:true})).filter(o=>o.km<=25).sort((a,b)=>a.km-b.km);
  const steps=[{at:now(),text:'Search center '+r.coords.join(', ')+' · 25 km radius'},{at:now(),text:'Checked '+partnerNames().length+' registered NGO and INGO accounts'}];
  let external=[],mode='Registered partner simulation',completed=0;
  let terms=['NGO disaster relief','international NGO humanitarian aid'];
  if(process.env.OPENAI_API_KEY){
    try{
      const answer=await fetch('https://api.openai.com/v1/responses',{method:'POST',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json','Authorization':'Bearer '+process.env.OPENAI_API_KEY},body:JSON.stringify({model:process.env.OPENAI_MODEL||'gpt-4.1-mini',input:'Return exactly two concise Google Places search queries as a JSON array for NGOs and INGOs suited to this Nepal disaster: '+['landslide','flood','earthquake','wildfire','storm','avalanche','drought','lightning','other natural hazard'][r.hazard]+'. Do not invent organization names.'})});
      if(!answer.ok)throw Error('AI service '+answer.status);
      const result=await answer.json(),text=(result.output||[]).flatMap(x=>x.content||[]).map(x=>x.text||'').join('');
      const parsed=JSON.parse(text.slice(text.indexOf('['),text.lastIndexOf(']')+1));
      if(!Array.isArray(parsed)||parsed.length!==2||!parsed.every(x=>typeof x==='string'&&x.trim()&&x.length<90))throw Error('Invalid AI query response');
      terms=parsed;steps.push({at:now(),text:'AI chose search terms: '+terms.join(' · ')});
    }catch(error){steps.push({at:now(),text:'AI query generation unavailable · using disaster relief terms'})}
  }else steps.push({at:now(),text:'AI key absent · using disaster relief search terms'});
  if(process.env.GOOGLE_PLACES_API_KEY){

    for(const term of terms){
      try{
        const response=await fetch('https://places.googleapis.com/v1/places:searchText',{method:'POST',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/json','X-Goog-Api-Key':process.env.GOOGLE_PLACES_API_KEY,'X-Goog-FieldMask':'places.id,places.displayName,places.location'},body:JSON.stringify({textQuery:term,locationBias:{circle:{center:{latitude:r.coords[0],longitude:r.coords[1]},radius:25000}},pageSize:10})});
        if(!response.ok)throw Error('Places API '+response.status);
        const places=(await response.json()).places||[];
        if(!Array.isArray(places))throw Error('Invalid Places response');
        completed++;
        external.push(...places.filter(p=>p?.id&&p.location&&p.displayName?.text).map(p=>({name:p.displayName?.text||'Unnamed place',id:p.id,coords:[p.location.latitude,p.location.longitude],registered:false})).filter(p=>coordsOK(p.coords)&&distance(r.coords,p.coords)<=25));
        steps.push({at:now(),text:'Google Places searched “'+term+'” · '+places.length+' results'});
      }catch(error){steps.push({at:now(),text:'Google Places search unavailable · '+error.message})}
    }
    mode=completed===2?'Google Places live':completed?'Google Places · partial results':'Registered partners · Google Places unavailable';
  }else steps.push({at:now(),text:'Live Places key absent · showing registered simulation partners'});
  const unique=[...new Map(external.map(p=>[p.id,p])).values()].map(p=>({...p,km:distance(r.coords,p.coords)})).sort((a,b)=>a.km-b.km);
  steps.push({at:now(),text:registered.length+' registered partners eligible · '+unique.length+' live discoveries require registration'});
  return {at:now(),mode,steps,registered,external:unique};
}
const getCase=id=>JSON.parse(db.prepare('SELECT body FROM cases WHERE id=?').get(id)?.body||'null');
const writeCase=r=>db.prepare('UPDATE cases SET body=? WHERE id=?').run(JSON.stringify(r),r.id);
const coordsOK=v=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)&&Math.abs(v[0])<=90&&Math.abs(v[1])<=180;
const allowed=['base.css','public.css','admin.css','field.css','app.js','operations.js','network.js','tracking.js','signin.js'];
const publicPaths=new Set(['/','/web','/phone','/track']);
const shells={public:'public.html',admin:'admin.html',partner:'partner.html'};
const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
  res.setHeader('Cache-Control','no-store');
  const send=(code,obj)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(obj))};
  try{
    const url=new URL(req.url,'http://localhost'),p=url.pathname.replace(/\/$/,'')||'/';
    if(!['GET','HEAD','POST'].includes(req.method))return send(405,{error:'Method not allowed'});
    if(!p.startsWith('/api/')){
      if(req.method==='POST')return send(405,{error:'Method not allowed'});
      if(url.pathname!==p&&['/web','/phone','/track','/admin','/partners','/signin'].includes(p)){res.writeHead(308,{Location:p});return res.end()}
      if(p==='/healthz'){res.writeHead(200,{'Content-Type':'text/plain'});return res.end('ok')}
      if(p==='/signin'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(fs.readFileSync(path.join(__dirname,'signin.html')))}
      if(['/','/web','/phone','/track','/admin','/partners'].includes(p)){
        const shell=publicPaths.has(p)?shells.public:p==='/admin'?shells.admin:shells.partner;
        let html=fs.readFileSync(path.join(__dirname,shell),'utf8').replace('<link rel="stylesheet" href="field.css">','<link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/field.css">');
        if(p==='/admin'||p==='/partners')html=html.replace('<header>','<link rel="stylesheet" href="/admin.css"><header>');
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
      if(req.headers['content-type']?.split(';')[0].trim()!=='application/json'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))return send(403,{error:'Invalid request origin'});
      let bytes=0,parts=[];for await(const part of req){bytes+=part.length;if(bytes>16000)return send(413,{error:'Report too large'});parts.push(part)}
      try{body=JSON.parse(Buffer.concat(parts).toString())}catch{return send(400,{error:'Invalid JSON'})}
      if(!body||typeof body!=='object'||Array.isArray(body))return send(400,{error:'Invalid request'});
    }
    const partnerRoute=p==='/api/inbox'||p==='/api/partner/update'||(p==='/api/logout'&&body.panel==='partner');
    const selectedCookie=partnerRoute?'partner_session':'admin_session';
    const cookies=Object.fromEntries((req.headers.cookie||'').split(/;\s*/).map(pair=>pair.split('=')));
    const sid=cookies[selectedCookie];
    const session=sessions.get(sid), user=session?.until>Date.now()?session:null;
    const post=req.method==='POST';
    if(p==='/api/track'){
      const r=findTracking(post?field(body.token):url.searchParams.get('token'));
      return r?send(200,publicCase(r)):send(404,{error:'Tracking link unavailable'});
    }
    if(p==='/api/login'&&post){
      const key=req.socket.remoteAddress+'|'+field(body.name,50),attempt=failures.get(key);
      if(attempt?.until>Date.now()&&attempt.count>=10)return send(429,{error:'Too many attempts. Try again in five minutes.'});
      const u=db.prepare('SELECT * FROM users WHERE name=?').get(field(body.name,50));
      if(!u||!timingSafeEqual(scryptSync(String(body.password),u.salt,32),Buffer.from(u.hash,'hex'))){
        failures.set(key,{count:(attempt?.until>Date.now()?attempt.count:0)+1,until:Date.now()+300000});return send(401,{error:'Invalid login'});
      }
      if(body.panel&&body.panel!==u.role)return send(403,{error:'Please use an account for this panel.'});
      const cookieName=u.role+'_session';
      sessions.delete(cookies[cookieName]);
      failures.delete(key);const id=randomBytes(32).toString('hex');sessions.set(id,{name:u.name,role:u.role,until:Date.now()+8*3600000});
      res.setHeader('Set-Cookie',cookieName+'='+id+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800'+(process.env.COOKIE_SECURE==='1'?'; Secure':''));
      return send(200,{role:u.role});
    }
    if(p==='/api/logout'&&post){sessions.delete(sid);res.setHeader('Set-Cookie',selectedCookie+'=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict'+(process.env.COOKIE_SECURE==='1'?'; Secure':''));return send(200,{})}
    if(p==='/api/report'&&post){
      if(!Number.isInteger(body.hazard)||body.hazard<0||body.hazard>8||!['Web','IVR'].includes(body.source)||(body.coords!=null&&!coordsOK(body.coords)))return send(400,{error:'Invalid hazard or location'});
      const contact=field(body.contact,80),people=String(body.people??'').trim();
      if(!contact||!/[0-9०-९]/.test(contact))return send(400,{error:'Enter a contact number for follow-up.'});
      if(body.source==='Web'&&!field(body.note))return send(400,{error:'Describe the incident.'});
      if(people&&!/^\d{1,9}$/.test(people))return send(400,{error:'Use a whole number for people affected.'});
      if(body.ward&&!['1','2','3'].includes(String(body.ward)))return send(400,{error:'Choose an available ward.'});
      // Keep the original receipt if a weak connection drops after the insert.
      if(body.receipt!=null&&!/^[a-f0-9]{64}$/.test(body.receipt))return send(400,{error:'Invalid submission reference'});
      const id=randomUUID(),token=body.receipt?tokenHash('receipt:'+body.receipt):randomBytes(32).toString('hex');
      const existing=body.receipt&&findTracking(token);
      if(existing)return send(200,{id:existing.id,token});
      const r={id,hazard:body.hazard,source:body.source,coords:null,contact,people,priority:body.urgent==='yes'?'High':body.urgent==='no'?'Standard':'Needs review',status:0,phase:'Received',locationState:'Pending verification',history:['Report received'],updates:[],version:1,created:now()};
      r.ward=body.ward?String(body.ward):'';
      for(const k of ['note','help'])r[k]=field(body[k]);
      db.prepare('INSERT INTO cases VALUES(?,?,?)').run(id,tokenHash(token),JSON.stringify(r));return send(201,{id,token});
    }
    if(p==='/api/location'&&post){
      const r=findTracking(String(body.token));
      if(!r||r.id!==body.id||!activeRequest(r)||!coordsOK(body.coords))return send(400,{error:'Location request unavailable or expired'});
      r.coords=body.coords;r.accuracy=Number.isFinite(body.accuracy)&&body.accuracy>=0?body.accuracy:null;
      r.locSource=body.demo?'Simulated GPS':body.manual?'Manual pin':'Device location';r.phase='Location received';r.locationState='Received';r.version++;
      r.history.push('Location received · '+r.locSource);writeCase(r);return send(200,{});
    }
    if(p==='/api/location/decline'&&post){
      const r=findTracking(String(body.token));
      if(!r||r.id!==body.id||!activeRequest(r))return send(400,{error:'Location request unavailable'});
      r.locationState='Declined';r.history.push('Sender declined location sharing');r.version++;writeCase(r);return send(200,{});
    }
    if(p==='/api/sender/update'&&post){
      const r=findTracking(String(body.token)),note=field(body.note,700);
      if(!r||r.id!==body.id||!note)return send(400,{error:'Update unavailable'});
      if(r.phase==='Closed')return send(409,{error:'This case is closed.'});
      r.updates.push({by:'Sender',status:'Follow-up',note,at:now()});r.history.push('Sender follow-up · '+note);r.version++;writeCase(r);return send(200,{});
    }
    if(!user){
      const other=sessions.get(cookies[partnerRoute?'admin_session':'partner_session']);
      return send(other?.until>Date.now()?403:401,{error:'Please sign in'});
    }
    if(p==='/api/inbox'&&user.role==='partner'&&!post){
      const rows=db.prepare('SELECT cases.body, alerts.at FROM alerts JOIN cases ON cases.id=alerts.id WHERE org=? ORDER BY at DESC').all(user.name);
      return send(200,rows.map(row=>({...JSON.parse(row.body),at:row.at})).filter(r=>r.assigned===user.name)
        .map(({id,hazard,note,coords,at,contact,help,people,phase,partnerStatus,updates,ward,priority,source,locSource,accuracy,created,version})=>
          ({id,hazard,note,coords,at,contact,help,people,phase,partnerStatus,updates,ward,priority,source,locSource,accuracy,created,version})));
    }
    if(p==='/api/partner/update'&&post&&user.role==='partner'){
      const assigned=db.prepare('SELECT at FROM alerts WHERE id=? AND org=?').get(String(body.id),user.name);
      const r=getCase(String(body.id)),status=String(body.status),note=field(body.note,700);
      if(!assigned||!r||r.assigned!==user.name||!['Accepted','In progress','Assistance complete','Unable to help'].includes(status)||!note||r.phase==='Closed')return send(400,{error:'Partner update unavailable'});
      if(!progress[r.phase]?.includes(status)||(body.version!=null&&r.version!==body.version))return send(409,{error:'The case changed. Review its current status.'});
      r.partnerStatus=status;r.phase=status;r.updates.push({by:r.partnerName,status,note,at:now()});r.history.push(user.name+' · '+status+' · '+note);r.version++;writeCase(r);return send(200,{});
    }
    if(user.role!=='admin')return send(403,{error:'Municipal admin access required'});
    if(p==='/api/cases'&&!post)return send(200,db.prepare('SELECT body FROM cases ORDER BY rowid DESC').all().map(x=>{
      const item=JSON.parse(x.body);
      return {...item,locationState:locationState(item)};
    }));
    const r=getCase(String(body.id));
    if(!r||!post)return send(404,{error:'Case unavailable'});
    if(body.version!=null&&r.version!==body.version)return send(409,{error:'This case changed. Review it before continuing.'});
    if(p==='/api/verify'){
      if((r.phase||'Received')!=='Received')return send(409,{error:'Case already reviewed'});
      r.phase='Location requested';r.locationState='Requested';r.locationRequestedAt=now();r.history.push(user.name+' verified report and requested location');r.version++;writeCase(r);return send(200,{});
    }
    if(p==='/api/location/reissue'){
      if(!['Location requested','Location received','Partner search complete'].includes(r.phase)||r.assigned)return send(409,{error:'Case is not awaiting location'});
      r.phase='Location requested';r.coords=null;delete r.searchRun;delete r.locSource;delete r.accuracy;
      r.locationState='Requested';r.locationRequestedAt=now();r.history.push(user.name+' renewed location request');r.version++;writeCase(r);return send(200,{});
    }
    if(p==='/api/search'){
      if(!['Location received','Partner search complete','Unable to help'].includes(r.phase))return send(409,{error:'Partner search is unavailable at this stage'});
      if(!r.coords)return send(409,{error:'No sender location'});
      if(searching.has(r.id))return send(409,{error:'Search already in progress.'});
      searching.add(r.id);
      try{
        const result=await discovery(r),current=getCase(r.id);
        if(current.phase!==r.phase||JSON.stringify(current.coords)!==JSON.stringify(r.coords))return send(409,{error:'Case changed during search. Review the latest report.'});
        current.searchRun=result;
        if(current.phase!=='Unable to help')current.phase='Partner search complete';
        current.history.push('Organization search completed');current.version++;writeCase(current);
        return send(200,{search:result});
      }finally{searching.delete(r.id)}
    }
    if(p==='/api/assign'){
      const match=r.searchRun?.registered.find(x=>x.user===body.partner);
      if(!match||!['Partner search complete','Unable to help'].includes(r.phase))return send(409,{error:'Search and select an eligible registered partner'});
      if(r.assigned===match.user)return send(409,{error:'Choose another partner or close the case.'});
      db.prepare('INSERT OR REPLACE INTO alerts VALUES(?,?,?)').run(r.id,match.user,now());
      r.partnerName=match.name;r.assigned=match.user;r.phase='Sent to partner';r.partnerStatus='';r.updates.push({by:'Municipality',status:'Sent to partner',note:'Case sent to '+match.name,at:now()});r.history.push('Sent to '+match.name);r.version++;writeCase(r);return send(200,{});
    }
    if(p==='/api/close'){
      if(r.phase!=='Assistance complete'&&r.phase!=='Unable to help')return send(409,{error:'Wait for a final partner update'});
      r.phase='Closed';r.updates.push({by:'Municipality',status:'Closed',note:String(body.note||'Case reviewed and closed').slice(0,700),at:now()});r.history.push('Municipality closed case');r.version++;writeCase(r);return send(200,{});
    }
    send(404,{error:'Unknown action'});
  }catch(error){if(!res.headersSent)send(error.code==='ERR_INVALID_URL'?400:500,{error:'Unable to process request'})}
});
const host=process.env.HOST||'127.0.0.1';
const preferredPort=Number(process.env.PORT||8787);
function startServer(port){
  server.once('error',error=>{
    if(error.code==='EADDRINUSE'&&!process.env.PORT&&port<preferredPort+10)return startServer(port+1);
    throw error;
  });
  server.listen(port,host,()=>{
    const url=process.env.RENDER_EXTERNAL_URL?process.env.RENDER_EXTERNAL_URL+'/web':'http://'+(host==='0.0.0.0'?'127.0.0.1':host)+':'+server.address().port+'/web';
    console.log('Sahayak Nepal ready on port '+server.address().port+' · '+url);
    if(process.platform==='win32'&&process.argv.includes('--open'))require('node:child_process').spawn('explorer.exe',[url],{windowsHide:true}).unref();
  });
}
startServer(preferredPort);
