const {run}=require('./test-site.cjs'),assert=require('node:assert/strict');
let step='start';
function pass(s){console.log('PASS',s);step=s}
run(async({base,browser,accounts,live})=>{
  const context=await browser.newContext({viewport:{width:1366,height:900},geolocation:{latitude:27.81,longitude:85.11},permissions:['geolocation']});
  const issues=[];
  function watch(p){
    p.setDefaultTimeout(live?23000:12000);
    p.on('pageerror',e=>issues.push(e.name+' '+e.message.slice(0,80)));
    p.on('response',r=>{if(r.status()>=500&&r.url().startsWith(base))issues.push('Server error '+r.status())});
    return p;
  }
  const resident=watch(await context.newPage()),admin=watch(await context.newPage()),partner=watch(await context.newPage());
  await resident.setViewportSize({width:360,height:780});
  const visible=(p,sel)=>p.locator(sel).first().waitFor({state:'visible'});
  const match=async(p,sel,needle)=>p.locator(sel).filter({hasText:needle}).first().waitFor({state:'visible'});
  const snap=async(p,key)=>{if(!live&&process.env.QA_SCREENSHOTS)await p.screenshot({path:require('node:path').join(process.env.QA_SCREENSHOTS,key+'.png')})};
  const fit=async p=>{const width=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);assert.ok(width<=1,'overflow '+width)};
  const signIn=async(p,path,name)=>{
    await p.goto(base+'/signin?role='+(path==='/admin'?'admin':'partner'),{timeout:90000});await visible(p,'#signin');
    await p.fill('input[name=name]',name);await p.fill('input[name=password]',accounts[name]);
    await p.click('#signin button');await visible(p,'#signout');assert.equal(new URL(p.url()).pathname,path);
  };
  await resident.goto(base+'/web',{timeout:90000});
  assert.equal(await resident.locator('a[href="/admin"]').count(),0);
  assert.equal(await resident.locator('.public-hero').evaluate(x=>getComputedStyle(x).borderRadius),'20px');
  await fit(resident);await snap(resident,'home');
  await resident.click('.public-actions .primary');
  for(let i=0;i<9;i++){
    await resident.selectOption('[name=hazard]',String(i));
    assert.match(await resident.innerText('#prompt'),/\S+.*\/.*[?a-z]/);
  }
  await resident.selectOption('[name=hazard]','1');
  await resident.selectOption('[name=ward]','3');
  await resident.selectOption('[name=urgent]','yes');
  const ref='QA training flood '+Date.now().toString().slice(-7);
  await resident.fill('[name=note]',ref);
  await resident.fill('[name=people]','4');
  await resident.fill('[name=contact]','9800000000');
  await resident.fill('[name=help]','Demo transport');
  if(!live){
    await resident.route('**/api/report',async route=>{
      await route.fetch();
      await route.abort('failed');
    },{times:1});
    await resident.click('#report button.primary');
    await match(resident,'#report [role=alert]','Connection lost');
    assert.equal(await resident.inputValue('[name=note]'),ref);
  }
  await resident.click('#report button.primary');await visible(resident,'a[href^="/track#"]');
  await resident.click('a[href^="/track#"]');await match(resident,'#case-status','Received');
  assert.equal(await resident.locator('#share').count(),0);
  pass('mobile web report, nine prompts, private tracking before verification');
  await signIn(admin,'/admin','municipal.admin');
  await signIn(partner,'/partners','hill.ngo');
  await admin.reload(); await visible(admin,'#search');
  await admin.fill('#search',ref);
  assert.equal(await admin.locator('#case-list button').count(),1);
  await match(admin,'#detail','High');await match(admin,'#detail','Ward 3');
  await snap(admin,'desk');
  await admin.click('#verify');await visible(resident,'#share');
  await fit(resident);
  pass('concurrent staff logins, urgency, ward, automatic location request');
  if(!live){
    await resident.context().clearPermissions();
    await resident.click('#share');
    await match(resident,'#gps-status','unavailable');
    await resident.click('#decline');
    await match(resident,'#case-status','Declined');
    await match(admin,'#detail','Declined');
    await admin.click('#renew-location');await visible(resident,'#share');
    await context.grantPermissions(['geolocation']);
  }
  await resident.click(live?'#demo':'#share');
  await match(resident,'#case-status','Location received');
  await visible(admin,'#search-partners');
  assert.match(await admin.getAttribute('#detail a.action','href'),/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=27.81%2C85.11/);
  await admin.click('#search-partners');
  await visible(admin,'#assignment');
  await match(admin,'#workflow','25 km');
  assert.equal(await admin.locator('#assignment option').count(),2);
  await admin.selectOption('#assignment select','hill.ngo');
  await admin.click('#assignment button');
  await match(admin,'#detail','Sent to partner');
  await match(partner,'.inbox section',ref);
  const card=partner.locator('.inbox section').filter({hasText:ref});
  await card.getByText(/9800000000/).waitFor();
  await card.getByText(/Ward 3/).waitFor();
  await snap(partner,'partner');
  pass('location, Maps pin, search, assignment, complete partner report');
  await card.locator('textarea').fill('Test team ready');
  await resident.fill('#followup textarea','Water falling');
  await resident.click('#followup button');
  await match(partner,'.inbox','Water falling');
  assert.equal(await card.locator('textarea').inputValue(),'Test team ready');
  await card.locator('button').click();
  await match(admin,'#detail','Test team ready');
  await match(resident,'#timeline','Test team ready');
  await card.locator('select').selectOption({label:'Assistance complete'});
  await card.locator('textarea').fill('Training complete');
  await card.locator('button').click();
  await match(admin,'#detail','Training complete');
  await visible(admin,'#close-case');await admin.fill('#close-case textarea','Training reviewed');
  await admin.click('#close-case button');
  await match(resident,'#case-status','Closed');
  await match(partner,'.inbox','Training reviewed');
  assert.equal(await resident.isVisible('#followup'),false);
  assert.equal(await card.locator('form').count(),0);
  pass('draft retention, resident and partner updates, read-only closure');
  await admin.click('#signout');await visible(admin,'#signin');
  await partner.reload();await visible(partner,'#signout');
  await partner.click('#signout');await visible(partner,'#signin');
  pass('independent sign-out across panels');
  await resident.setViewportSize({width:320,height:720});
  await resident.goto(base+'/phone');
  await resident.click('.dialpad button:text-is("1")');await resident.click('.dialpad button:text-is("Clear")');
  for(const key of '7000')await resident.click('.dialpad button:text-is("'+key+'")');
  await resident.click('#dial .primary');
  for(let i=0;i<9;i++){
    await resident.click('[data-key="'+i+'"]');
    assert.match(await resident.innerText('#caller-question'),/\S+.*\/.*[?a-z]/);
  }
  await resident.click('[data-key="2"]');await fit(resident);
  const phone='QA training phone '+Date.now().toString().slice(-7);
  await resident.fill('#caller-contact','9811111111');await resident.fill('#caller-note',phone);
  await resident.click('#call-fields button');
  await match(resident,'#handset','Simulated SMS');
  await resident.click('#handset a');
  await match(resident,'#case-status','Earthquake');
  await signIn(admin,'/admin','shift.admin');
  await admin.fill('#search',phone);await match(admin,'#detail','IVR');
  await admin.click('#verify');await visible(resident,'#manual input,summary');
  await resident.click('summary');await resident.fill('#manual input','27,');await resident.click('#manual button');
  await match(resident,'#gps-status','valid latitude');
  await resident.fill('#manual input','27.84, 85.12');await resident.click('#manual button');
  await match(resident,'#case-status','Manual pin');await fit(resident);
  await admin.click('#search-partners');
  await admin.selectOption('#assignment select','valley.ingo');
  await admin.click('#assignment button');
  await signIn(partner,'/partners','valley.ingo');
  await partner.setViewportSize({width:360,height:820});await admin.setViewportSize({width:360,height:820});
  const second=partner.locator('.inbox section').filter({hasText:phone});
  await second.waitFor();
  await fit(partner);await fit(admin);
  await second.locator('select').selectOption({label:'Unable to help'});
  await second.locator('textarea').fill('Training return');
  await second.locator('button').click();
  await match(admin,'#detail','Training return');
  await admin.click('#close-case button');await match(resident,'#case-status','Closed');
  pass('phone keypad, SMS, pin validation, shift admin, INGO return and closure');
  await admin.click('#signout');await partner.click('#signout');
  assert.deepEqual(issues,[]);
  pass('no page exceptions or server errors');
},{browser:true}).catch(e=>{
  console.error('Failure after',step,e.name,e.message.split('Call log:')[0].replace(/[a-f0-9]{30,}/gi,'[hidden]').slice(0,250));
  console.error(e.stack.split('\n').filter(x=>x.includes('check-browser.cjs:')).join('\n'));process.exitCode=1;
});
