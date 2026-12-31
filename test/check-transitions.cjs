const {run}=require('./test-site.cjs');
const assert=require('node:assert/strict');
run(async({base,accounts,server,data,serve})=>{
  let n=0;
  function check(name,actual,expected){
    if(actual!==expected){console.error('FAIL',name,actual,'expected',expected);n++}
    else console.log('PASS',name)
  }
  async function request(route,body,cookie){
    const res=await fetch(base+'/api/'+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},body:body&&JSON.stringify(body)});
    return {status:res.status,data:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};
  }
  const signIn=async name=>(await request('login',{name,password:accounts[name]})).cookie;
  const [admin,ngo,ingo]=await Promise.all(['shift.admin','hill.ngo','valley.ingo'].map(signIn));
  const sample={hazard:4,source:'Web',contact:'9800000000',note:'Training incident',urgent:'yes',ward:'1'};
  const report=async(overrides={})=>(await request('report',{...sample,...overrides})).data;
  const coords=[27.81,85.11];
  check('no public access to admin',(await request('cases')).status,401);
  check('missing contact',(await request('report',{...sample,contact:' '})).status,400);
  check('invalid people count',(await request('report',{...sample,people:'-1'})).status,400);
  check('empty web report',(await request('report',{...sample,note:'   '})).status,400);
  const retry={receipt:require('node:crypto').randomBytes(32).toString('hex')};
  const first=await report(retry),second=await report(retry);
  check('duplicate submission returns same private receipt',first.id===second.id&&first.token===second.token,true);
  await request('verify',{id:first.id},admin);
  check('invalid location outside coordinate range',(await request('location',{...first,coords:[95,20]})).status,400);
  const {DatabaseSync}=require('node:sqlite');
  const db=new DatabaseSync(require('node:path').join(data,'municipality.sqlite'));
  db.prepare("UPDATE cases SET body=json_set(body,'$.locationRequestedAt',?) WHERE id=?").run(new Date(Date.now()-90000000).toISOString(),first.id);
  db.close();
  check('sender sees expiry',(await request('track',{token:first.token})).data.locationState,'Request expired');
  check('municipality sees expiry',(await request('cases',null,admin)).data.find(x=>x.id===first.id).locationState,'Request expired');
  check('expired location denied',(await request('location',{...first,coords})).status,400);
  await request('location/reissue',{id:first.id},admin);
  check('renewed request accepts GPS',(await request('location',{...first,coords})).status,200);
  check('already submitted GPS cannot be replaced',(await request('location',{...first,coords})).status,400);
  check('stale admin action rejected',(await request('search',{id:first.id,version:1},admin)).status,409);
  check('wrong role on login',(await request('login',{name:'hill.ngo',password:accounts['hill.ngo'],panel:'admin'})).status,403);
  check('partner cannot close',(await request('close',{id:first.id},ngo)).status,403);
  const tracking=(await request('track',{token:first.token})).data;
  check('public status omits contact and history',['history','contact','assigned','searchRun'].some(k=>k in tracking),false);
  const a=await report();
  await request('verify',{id:a.id},admin);
  await request('location/decline',a);
  check('declined request needs renewal',(await request('location',{...a,coords})).status,400);
  const b=await report(),id=b.id;
  const act=(action,rest={},cookie=admin)=>request(action,{id,...rest},cookie);
  check('premature search',(await act('search')).status,409);
  await act('verify');await request('location',{...b,coords});
  assert.equal((await act('search')).data.search.registered.length,2);
  await act('assign',{partner:'hill.ngo'});
  const entry=(await request('inbox',null,ngo)).data.find(x=>x.id===id);
  check('partner sees priority',entry.priority,'High');
  check('partner sees ward',entry.ward,'1');
  const update=(status,cookie)=>act('partner/update',{status,note:'Test outcome'},cookie);
  await update('In progress',ngo);
  check('no backward status',(await update('Accepted',ngo)).status,409);
  await update('Unable to help',ngo);
  await act('assign',{partner:'valley.ingo'});
  check('prior partner loses contact access',(await request('inbox',null,ngo)).data.some(x=>x.id===id),false);
  check('prior partner cannot edit',(await update('Accepted',ngo)).status,400);
  await update('Assistance complete',ingo);
  check('final partner status stays final',(await update('In progress',ingo)).status,409);
  await update('Assistance complete',ingo);
  check('municipality can close',(await act('close')).status,200);
  check('no sender edits after close',(await request('sender/update',{...b,note:'late note'})).status,409);
  check('no admin search after close',(await act('search')).status,409);
  const c=await report({source:'IVR'});
  await request('verify',{id:c.id},admin);
  await request('location',{...c,coords:[26.55,87.28]});
  check('outside radius',(await request('search',{id:c.id},admin)).data.search.registered.length,0);
  check('unmatched case can request corrected location',(await request('location/reissue',{id:c.id},admin)).status,200);
  await server.stop();
  const next=await serve(data);
  try{
    base=next.url;
    check('SQLite tracking after restart',(await request('track?token='+b.token)).data.phase,'Closed');
    check('old sessions invalidated',(await request('cases',null,admin)).status,401);
  }finally{await next.stop()}
  if(n)throw Error(n+' failed checks');
}).catch(e=>{console.error(e.message);process.exitCode=1});
