const {spawn}=require('node:child_process');
const {once}=require('node:events');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const cwd=path.resolve(__dirname,'..');
async function serve(data, opts={}){
  const proc=spawn(process.execPath,[...(opts.args||[]),'server.cjs'],{cwd,env:{
    ...process.env,HOST:'127.0.0.1',PORT:'0',SAHAYAK_DATA:data,COOKIE_SECURE:'0',
    OPENAI_API_KEY:'',GOOGLE_PLACES_API_KEY:'',GOOGLE_MAPS_JS_KEY:'',GOOGLE_MAPS_EMBED_KEY:'',
    SAHAYAK_ADMIN_PASSWORD:'',SAHAYAK_SHIFT_PASSWORD:'',SAHAYAK_NGO_PASSWORD:'',SAHAYAK_INGO_PASSWORD:'',
    ...opts.env
  }});
  proc.stderr.on('data',d=>process.stderr.write(d));
  const [line]=await once(proc.stdout,'data',{signal:AbortSignal.timeout(12000)});
  return {url:'http://127.0.0.1:'+String(line).match(/port (\d+)/)[1],
    async stop(){if(proc.exitCode==null&&proc.signalCode==null){const done=once(proc,'exit');proc.kill();await done}}};
}
async function run(fn,opts={}){
  const live=opts.browser&&process.argv.includes('--live');
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'sahayak-qa-'));
  let server,browser;
  try{
    if(!live)server=await serve(data,opts);
    const base=live?'https://sahayak-nepal-demo.onrender.com':server.url;
    let accounts;
    if(live){
      const c=JSON.parse(fs.readFileSync(path.join(cwd,'private/hosted-logins.json')));
      accounts={'municipal.admin':c.SAHAYAK_ADMIN_PASSWORD,'shift.admin':c.SAHAYAK_SHIFT_PASSWORD,'hill.ngo':c.SAHAYAK_NGO_PASSWORD,'valley.ingo':c.SAHAYAK_INGO_PASSWORD};
    }else accounts=Object.fromEntries(fs.readFileSync(path.join(data,'initial-logins.txt'),'utf8').trim().split('\n').map(l=>l.trim().split(/\s+/)));
    if(opts.browser)browser=await require('playwright-core').chromium.launch({channel:'msedge',headless:true});
    await fn({base,browser,accounts,live,data,server,serve});
  }finally{
    await browser?.close();await server?.stop();
    if(path.dirname(data)===os.tmpdir()&&path.basename(data).startsWith('sahayak-qa-')) fs.rmSync(data,{recursive:true,force:true,maxRetries:3});
  }
}
module.exports={run};
