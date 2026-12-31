let callToken='', snapshot='', refreshing=false, writing=false;
const panel=location.pathname==='/admin'?'admin':'partner';
const finalStates=['Assistance complete','Unable to help','Closed'];
const dateText=value=>esc(new Date(value).toLocaleString());
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function api(route,body){
  const options=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{};
  const res=await fetch('/api/'+route,{...options,cache:'no-store',signal:AbortSignal.timeout(35000)}).catch(()=>{
    throw new Error('Connection lost. Check your connection and try again.');
  });
  if(!res.headers.get('Content-Type')?.includes('application/json'))throw new Error('The demo is starting. Try again in a moment.');
  const data=await res.json();
  if(!res.ok)throw Object.assign(new Error(data.error),{status:res.status});
  return data;
}
function feedback(text){
  let el=$('feedback');
  if(!text){el?.remove();return}
  if(!el){el=document.createElement('p');el.id='feedback';el.setAttribute('role','alert');app.before(el)}
  el.textContent=text;
}
function pin(coords){return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(coords.join(','))}
function mapLink(coords){return '<a class="action" target="_blank" rel="noopener noreferrer" href="'+pin(coords)+'">Open pin in Google Maps ↗</a>'}
let mapsPromise;
function loadMapsJs(){
  if(!mapsPromise)mapsPromise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    const timer=setTimeout(reject,12000);
    window.sahayakGoogleMapsReady=()=>{clearTimeout(timer);resolve()};
    script.onerror=()=>{clearTimeout(timer);reject()};
    script.async=true;
    script.src='https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(window.SAHAYAK_MAPS_JS_KEY)+'&loading=async&callback=sahayakGoogleMapsReady';
    document.head.append(script);
  });
  return mapsPromise;
}
async function renderMapsJs(){
  const nodes=document.querySelectorAll('[data-google-map]');
  if(!nodes.length)return;
  try{
    await loadMapsJs();
    for(const el of nodes){
      if(!el.isConnected)continue;
      const center={lat:+el.dataset.lat,lng:+el.dataset.lon};
      const map=new google.maps.Map(el,{center,zoom:15});
      new google.maps.Circle({map,center,radius:35,strokeColor:'#ae4325',strokeWeight:3,fillColor:'#c15d39',fillOpacity:0.4});
    }
  }catch{for(const el of nodes)el.remove()}
}
function mapPreview(coords){
  if(window.SAHAYAK_MAPS_JS_KEY)return '<div class="google-map" data-google-map data-lat="'+coords[0]+'" data-lon="'+coords[1]+'" aria-label="Google Map centered on the shared location">Loading map preview…</div>';
  const key=window.SAHAYAK_MAPS_EMBED_KEY;
  if(!key)return '';
  const url='https://www.google.com/maps/embed/v1/view?key='+encodeURIComponent(key)+'&center='+encodeURIComponent(coords.join(','))+'&zoom=14';
  return '<iframe class="google-map" title="Google Map centered on the shared location" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" src="'+url+'" allowfullscreen></iframe>';
}
function gps(){return new Promise((resolve,reject)=>{
  if(!navigator.geolocation)return reject(new Error('Device location unavailable. You can enter a map pin below.'));
  navigator.geolocation.getCurrentPosition(p=>resolve({coords:[p.coords.latitude,p.coords.longitude],accuracy:p.coords.accuracy}),
    ()=>reject(new Error('Location unavailable. Check device permissions or enter a map pin below.')),{enableHighAccuracy:true,timeout:15000});
})}
function reportSender(){
  let prior,receipt;
  return body=>{
    const payload=JSON.stringify(body);
    if(prior!==payload){
      receipt=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
      prior=payload;
    }
    return api('report',{...body,receipt});
  };
}
function connectForm(form){
  const submitReport=reportSender();
  const contact=document.createElement('label');
  contact.innerHTML='सम्पर्क नम्बर · Contact number<input name="contact" type="tel" required maxlength="80" autocomplete="tel" placeholder="Mobile number for follow-up">';
  form.querySelector('.primary').before(contact);
  form.insertAdjacentHTML('beforeend','<small>Municipal staff and the assigned partner can see your contact details. Use sample data for this demo.</small><p role="alert"></p>');
  form.onsubmit=async e=>{
    e.preventDefault();
    const button=form.querySelector('.primary');
    if(button.disabled)return;
    button.disabled=true;
    try{
      const f=Object.fromEntries(new FormData(form));
      const r=await submitReport({...f,hazard:+f.hazard,source:'Web'});
      app.innerHTML='<section class="tracking"><h1>Report received</h1><p>Municipal case '+esc(r.id.slice(0,8))+' is now in review.</p><p>Save this private link to check progress and share your location after verification.</p><a class="action" href="/track#'+r.token+'">Track this report</a> <a href="/web">Submit another report</a></section>';
      window.scrollTo(0,0);
    }catch(err){form.querySelector('[role=alert]').textContent=err.message;button.disabled=false}
  };
}
function phoneIntake(box){
  const submitReport=reportSender();
  box.innerHTML+='<p>प्रकोप छान्नुहोस् / Choose the hazard first.</p><div class="keys">'+hazards.map(([name],i)=>'<button data-key="'+i+'" aria-pressed="false">'+(i+1)+' · '+esc(name)+'</button>').join('')+'</div>'+
    '<form id="call-fields" hidden><label>Contact number for follow-up<input name="contact" id="caller-contact" type="tel" required maxlength="80" autocomplete="tel" placeholder="Sample number"></label>'+
    '<label><span id="caller-question"></span><textarea name="note" id="caller-note" maxlength="1500" placeholder="Brief incident description"></textarea></label>'+
    '<label>People affected<input name="people" id="caller-people" type="number" min="0" max="999999999" placeholder="Unknown"></label>'+
    '<label>Help needed<input name="help" id="caller-help" maxlength="1500" placeholder="Rescue, shelter, supplies"></label>'+
    '<label>Urgent assistance<select name="urgent"><option value="">Unsure</option><option value="yes">Yes</option><option value="no">No</option></select></label>'+
    '<small>Municipal staff and the assigned partner can see your contact details.</small><p role="alert"></p><button class="primary">Send report &amp; end call</button></form>';
  const form=$('call-fields');
  let hazard;
  const keys=box.querySelectorAll('[data-key]');
  keys.forEach(key=>key.onclick=()=>{
    hazard=+key.dataset.key;
    keys.forEach(k=>k.setAttribute('aria-pressed',String(k===key)));
    $('caller-question').textContent=hazards[hazard][1];
    form.hidden=false;
    form.scrollIntoView({block:'nearest'});
  });
  form.onsubmit=async e=>{
    e.preventDefault();
    const buttons=box.querySelectorAll('button');
    if(form.querySelector('button').disabled)return;
    buttons.forEach(b=>b.disabled=true);
    try{
      const result=await submitReport({...Object.fromEntries(new FormData(form)),hazard,source:'IVR'});
      callToken=result.token;callId=result.id;callStep='sms';phone();window.scrollTo(0,0);
    }catch(e){form.querySelector('[role=alert]').textContent=e.message;buttons.forEach(b=>b.disabled=false)}
  };
}
function updates(r){
  return r.updates.map(u=>'<article><b>'+esc(u.status)+'</b> · '+esc(u.by)+'<p>'+esc(u.note)+'</p><small>'+dateText(u.at)+'</small></article>').join('')||'<p>Waiting for the next update.</p>';
}
function locationInfo(r){
  if(!r.coords)return '<p><b>Location</b> · '+esc(r.locationState)+'</p>';
  return '<p><b>Location</b> · '+esc(r.locSource||'Shared')+' · '+esc(r.coords.map(x=>x.toFixed(5)).join(', '))+(r.accuracy?' · ±'+Math.round(r.accuracy)+' m':'')+'</p>'+mapPreview(r.coords)+mapLink(r.coords);
}
let trackingEpoch=0,trackingTimer;
async function trackingPage(){
  const epoch=++trackingEpoch,token=location.hash.slice(1);
  clearTimeout(trackingTimer);feedback('');
  if(!token){app.innerHTML='<section><h1>Track a report</h1><p>Open the private link you received after reporting.</p></section>';return}
  app.innerHTML='<section class="tracking"><div id="case-status" aria-live="polite">Checking the latest status…</div><div id="request"></div><div id="timeline"></div>'+
    '<form id="followup" hidden><label>Send an update to the municipality<textarea name="note" required maxlength="700" placeholder="Describe a change in your situation"></textarea></label><button>Send update</button></form>'+
    '<p id="receipt" role="status"></p><button id="reload-case">Refresh status</button></section>';
  let current,loading=false,busy=false;
  function draw(r){
    const old=current;current=r;
    $('case-status').innerHTML='<small>CASE '+esc(r.id.slice(0,8))+'</small><h1>'+esc(hazards[r.hazard][0])+'</h1><p><b>Current status</b> · '+esc(r.phase)+'</p>'+locationInfo(r)+
      (r.partnerName?'<p><b>Responding organization</b> · '+esc(r.partnerName)+'</p>':'');
    renderMapsJs();
    $('timeline').innerHTML='<div class="track-updates"><h2>Updates</h2>'+updates(r)+'</div>';
    $('followup').hidden=r.phase==='Closed';
    if(old?.locationState===r.locationState)return;
    const box=$('request');
    box.innerHTML='';
    if(r.locationState==='Requested'){
      box.innerHTML='<div class="location-request"><h2>Share your location</h2><p>The municipality verified your report. If you are at the incident, share this device’s location. Otherwise, enter a pin from Google Maps.</p>'+
        '<button id="share" class="primary">Share device location</button> <button id="demo">Use training location</button> <button id="decline">Decline</button>'+
        '<details><summary>Enter a Google Maps pin</summary><form id="manual"><label>Latitude, longitude<input required type="text" maxlength="60" placeholder="27.8100, 85.1100"></label><button>Share pin</button></form></details><p id="gps-status" role="status"></p></div>';
      $('share').onclick=()=>submit('location',gps);
      $('demo').onclick=()=>submit('location',()=>({coords:wards[0],demo:true}));
      $('decline').onclick=()=>submit('location/decline',()=>({}));
      $('manual').onsubmit=e=>{
        e.preventDefault();
        const parts=e.currentTarget.querySelector('input').value.split(',').map(x=>x.trim());
        if(parts.length!==2||parts.some((s,i)=>!/^[-+]?\d+(?:\.\d+)?$/.test(s)||Math.abs(Number(s))>(i?180:90))){
          $('gps-status').textContent='Enter a valid latitude and longitude separated by a comma.';return;
        }
        submit('location',()=>({coords:parts.map(Number),manual:true}));
      };
    }else if(r.locationState==='Request expired'||r.locationState==='Declined'){
      box.innerHTML='<p>Ask the municipality to renew the request using the update form below.</p>';
    }
  }
  async function sync(){
    if(epoch!==trackingEpoch||loading||busy)return;
    clearTimeout(trackingTimer);loading=true;
    try{
      const r=await api('track',{token});
      if(epoch!==trackingEpoch||busy)return;
      feedback('');
      if(r.version!==current?.version||r.locationState!==current?.locationState)draw(r);
    }catch(e){
      if(epoch!==trackingEpoch)return;
      if(e.status===404){app.innerHTML='<section><h1>Tracking link unavailable</h1><p>This link is invalid or the demo has reset.</p></section>';return}
      feedback(e.message);
    }finally{
      loading=false;
      if(epoch===trackingEpoch&&$('reload-case')&&current?.phase!=='Closed'){
        trackingTimer=setTimeout(()=>document.hidden?scheduleWhenVisible():sync(),4000);
      }
    }
  }
  function scheduleWhenVisible(){
    if(epoch===trackingEpoch)trackingTimer=setTimeout(()=>document.hidden?scheduleWhenVisible():sync(),4000);
  }
  async function submit(route,payload){
    if(busy||!current)return;
    busy=true;const status=route==='sender/update'?$('receipt'):$('gps-status');
    app.querySelectorAll('button').forEach(b=>b.disabled=true);
    status.textContent=payload===gps?'Waiting for location permission…':'Sending…';
    try{
      const extra=await payload();
      if(epoch!==trackingEpoch)return;
      await api(route,{id:current.id,token,...extra});
      if(epoch!==trackingEpoch)return;
      if(route==='sender/update')$('followup').reset();
      status.textContent='Update sent.';
    }catch(e){status.textContent=e.message}
    finally{
      busy=false;
      if(epoch===trackingEpoch){
        app.querySelectorAll('button').forEach(b=>b.disabled=false);
        while(loading&&epoch===trackingEpoch)await pause(50);
        await sync();
      }
    }
  }
  $('reload-case').onclick=sync;
  $('followup').onsubmit=e=>{e.preventDefault();submit('sender/update',()=>({note:e.target.elements.note.value}))};
  await sync();
}
function login(){
  snapshot='';reports=[];selected=undefined;searchText='';queueFilter='All reports';
  $('signout')?.remove();
  app.innerHTML='<section><h1>'+(panel==='admin'?'Municipal admin':'Partner inbox')+'</h1><form id="signin"><label>Username<input name="name" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><button class="primary">Sign in</button></form></section>';
  $('signin').onsubmit=async e=>{
    e.preventDefault();
    const button=e.target.querySelector('button');
    button.disabled=true;
    try{
      await api('login',{...Object.fromEntries(new FormData(e.target)),panel});
      feedback('');await refresh(true);
    }catch(err){feedback(err.message)}
    finally{button.disabled=false}
  };
}
let refreshId=0;
async function refresh(force=false){
  if(!force&&(refreshing||writing||document.hidden))return;
  const id=++refreshId;refreshing=true;
  try{
    const items=await api(panel==='admin'?'cases':'inbox');
    if(id!==refreshId||writing)return;
    const next=JSON.stringify(items);
    if(next===snapshot&&!force)return;
    const drafts=new Map();
    for(const f of app.querySelectorAll('form[data-draft]')){
      if(f.dataset.sent)continue;
      drafts.set(f.dataset.draft,Object.fromEntries(new FormData(f)));
    }
    const focus=document.activeElement;
    const focusKey=focus?.closest('form')?.dataset.draft;
    const start=focus.selectionStart,end=focus.selectionEnd;
    snapshot=next;reports=items;
    if(panel==='admin')adminCases(items);
    else {partnerInbox(items);renderMapsJs()}
    for(const f of app.querySelectorAll('form[data-draft]')){
      const fields=drafts.get(f.dataset.draft);
      if(!fields)continue;
      for(const [name,value] of Object.entries(fields)){
        const input=f.elements.namedItem(name);
        if(input&&(!(input instanceof HTMLSelectElement)||Array.from(input.options).some(o=>o.value===value)))input.value=value;
      }
      if(focusKey===f.dataset.draft)restoreFocus(f.elements.namedItem(focus.name));
    }
    if(focus.id==='search')restoreFocus($('search'));
    function restoreFocus(input){
      if(!input)return;
      input.focus({preventScroll:true});
      if(start!=null)input.setSelectionRange(start,end);
    }
    if(!$('signout')){
      const b=document.createElement('button');b.id='signout';b.textContent='Sign out';
      b.onclick=async()=>{
        try{await api('logout',{panel});location.reload()}catch(e){feedback(e.message)}
      };
      $('nav').append(b);
    }
  }catch(e){
    if(id!==refreshId)return;
    if(e.status===401||e.status===403){if(!$('signin'))login()}
    else feedback(e.message);
  }finally{if(id===refreshId)refreshing=false}
}
async function act(r,route,body={},form){
  if(writing)return;
  writing=true;refreshId++;refreshing=false;feedback('');
  app.querySelectorAll('button').forEach(b=>b.disabled=true);
  if(route==='search'){
    const area=$('search-status');
    area.textContent='Searching within 25 km of the shared pin. Checking registered organizations and available search services…';
    area.setAttribute('aria-busy','true');
  }
  try{
    await api(route,{id:r.id,version:r.version,...body});
    if(form)form.dataset.sent='true';
  }catch(e){feedback(e.message)}
  finally{
    writing=false;
    app.querySelectorAll('button').forEach(b=>b.disabled=false);
    await refresh(true);
  }
}
function details(r){
  return '<p><span class="tag '+(r.priority==='High'?'high':'')+'">'+esc(r.priority)+'</span> · '+esc(r.source)+' · '+(r.ward?'Ward '+esc(r.ward):'Ward unknown')+' · '+dateText(r.created)+'</p>'+
    '<p>'+esc(r.note||'No description supplied')+'</p><p><b>Sender contact</b> · '+esc(r.contact||'Not provided')+'<br><b>People affected</b> · '+esc(r.people||'Unknown')+'<br><b>Requested help</b> · '+esc(r.help||'Unknown')+'</p>'+locationInfo(r);
}
function adminCases(items){
  const filters={
    'All reports':()=>true,
    'High priority':x=>x.priority==='High'&&x.phase!=='Closed',
    'Awaiting location':x=>x.phase==='Location requested',
    'To close':x=>['Assistance complete','Unable to help'].includes(x.phase)
  };
  const active=items.filter(r=>r.phase!=='Closed').length;
  app.innerHTML='<div class="hero"><small>MUNICIPAL RESPONSE · ग्रामीण नगरपालिका</small><h1>Response overview</h1><p>'+active+' active · '+(items.length-active)+' closed</p></div>'+
    '<div class="stats">'+Object.entries(filters).map(([key,test])=>'<button data-filter="'+key+'"><span>'+key+'</span><strong>'+items.filter(test).length+'</strong></button>').join('')+'</div>'+
    '<div class="grid"><section class="incident-queue"><h2>Incident queue</h2><input id="search" aria-label="Search reports" type="search" placeholder="Search hazard, ward or case ID"><div id="matches"></div><div id="case-list"></div></section><section id="detail"></section></div>';
  const list=$('case-list'),detail=$('detail');
  $('search').value=searchText;
  function filter(force=false){
    const term=searchText.trim().toLowerCase();
    const filtered=items.filter(filters[queueFilter]).filter(x=>[hazards[x.hazard][0],x.note,x.id,x.ward?'Ward '+x.ward:'',x.phase,x.source,x.priority].join(' ').toLowerCase().includes(term));
    app.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(queueFilter===b.dataset.filter)));
    $('matches').textContent=filtered.length+' of '+items.length+' reports';
    const r=filtered.find(x=>x.id===selected)||filtered[0];
    selected=r?.id;
    list.innerHTML=filtered.map(x=>'<article class="'+(x.id===selected?'selected':'')+'"><small>'+esc(x.phase)+' · '+esc(x.source)+' · '+esc(x.id.slice(0,8))+'</small><p><button data-id="'+esc(x.id)+'">'+esc(hazards[x.hazard][0])+'</button></p>'+
      (x.priority==='High'?'<span class="tag high">High priority</span> ':'')+'<small>'+esc((x.note||'No details yet').slice(0,100))+'</small></article>').join('')||'<p>'+(items.length?'No matching reports.':'Waiting for the first incident.')+'</p>';
    list.querySelectorAll('[data-id]').forEach(button=>button.onclick=()=>{
      selected=button.dataset.id;filter();if(matchMedia('(max-width:900px)').matches)detail.scrollIntoView({block:'start'});
    });
    if(!r){detail.hidden=true;detail.innerHTML='';delete detail.dataset.case;return}
    if(!force&&detail.dataset.case===r.id)return;
    detail.hidden=false;detail.dataset.case=r.id;
    detail.innerHTML='<small>CASE '+esc(r.id.slice(0,8))+'</small><h2>'+esc(hazards[r.hazard][0])+'</h2><p><b>Status</b> · '+esc(r.phase)+'</p>'+details(r)+
      '<div id="workflow"></div><h3>Updates</h3>'+updates(r)+'<h3>Case history</h3><div class="case-history">'+r.history.map(h=>'<div>'+esc(h)+'</div>').join('')+'</div>';
    workflow(r);renderMapsJs();
  }
  $('search').oninput=e=>{searchText=e.target.value;filter()};
  app.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{queueFilter=b.dataset.filter;filter()});
  filter(true);
}
function workflow(r){
  const box=$('workflow');
  const add=html=>box.insertAdjacentHTML('beforeend',html);
  const canSearch=['Location received','Partner search complete','Unable to help'].includes(r.phase);
  if(r.phase==='Received'){
    add('<button id="verify" class="primary">Verify and request location</button>');
    $('verify').onclick=()=>act(r,'verify');
  }
  if(r.phase==='Location requested'){
    const reason=r.locationState==='Request expired'?'The 24-hour request expired. Renew it to enable location sharing again.':
      r.locationState==='Declined'?'The sender declined. Renew if they ask to share again.':'The private tracking link offers location sharing for 24 hours.';
    add('<article><h3>Awaiting sender location</h3><p>'+reason+'</p><button id="renew-location">Renew location request</button></article>');
  }
  if(canSearch){
    add('<button id="search-partners" class="primary">'+(r.searchRun?'Search again':'Search nearby NGOs and INGOs')+'</button><p role="status" id="search-status"></p>');
    $('search-partners').onclick=()=>act(r,'search');
  }
  if(r.searchRun){
    const run=r.searchRun;
    const permitted=run.registered.filter(o=>o.user!==r.assigned);
    add('<article><h3>Organization search · '+esc(run.mode)+'</h3><small>'+dateText(run.at)+'</small><ol>'+run.steps.map(s=>'<li>'+esc(s.text)+'</li>').join('')+'</ol>'+
      '<h4>Registered partners in range</h4>'+run.registered.map(o=>'<p>'+esc(o.name)+' · '+esc(o.type)+' · '+o.km.toFixed(1)+' km</p>').join('')+
      (run.external.length?'<h4>Google Maps · Registration required</h4>'+run.external.map(o=>'<p><a target="_blank" rel="noopener noreferrer" href="'+pin(o.coords)+'&amp;query_place_id='+encodeURIComponent(o.id)+'">'+esc(o.name)+'</a> · '+Number(o.km).toFixed(1)+' km</p>').join(''):'')+'</article>');
    if(canSearch&&permitted.length){
      add('<form id="assignment" data-draft="assign-'+r.id+'"><label>Select a registered partner<select name="partner">'+permitted.map(o=>'<option value="'+esc(o.user)+'">'+esc(o.name)+' · '+o.km.toFixed(1)+' km</option>').join('')+'</select></label><button class="primary">Send verified case</button></form>');
      $('assignment').onsubmit=e=>{e.preventDefault();act(r,'assign',{partner:e.target.elements.partner.value},e.target)};
    }else if(canSearch){
      add('<p>No other registered partners are available within 25 km. Check the location with the sender, or retry after registering a partner.</p>');
      if(!r.assigned)add('<button id="renew-location">Request a corrected location</button>');
    }
  }
  if($('renew-location'))$('renew-location').onclick=()=>act(r,'location/reissue');
  if(r.partnerName)add('<article><h3>Assigned partner</h3><p>'+esc(r.partnerName)+' · '+esc(r.partnerStatus||'Awaiting response')+'</p></article>');
  if(['Assistance complete','Unable to help'].includes(r.phase)){
    add('<form id="close-case" data-draft="close-'+r.id+'"><label>Municipal closing note<textarea name="note" maxlength="700" placeholder="Outcome and next steps"></textarea></label><button class="primary">Close case</button></form>');
    $('close-case').onsubmit=e=>{e.preventDefault();act(r,'close',{note:e.target.elements.note.value},e.target)};
  }
}
function partnerInbox(items){
  app.innerHTML='<div class="hero"><small>NGO &amp; INGO RESPONSE</small><h1>Partner cases</h1><p>'+items.filter(r=>!finalStates.includes(r.phase)).length+' awaiting your update</p></div><div class="inbox">'+(items.map(r=>{
    const choices=['Accepted','In progress','Assistance complete','Unable to help'].filter(s=>r.phase!=='In progress'||s!=='Accepted');
    return '<section><small>CASE '+esc(r.id.slice(0,8))+' · '+esc(r.phase)+'</small><h2>'+esc(hazards[r.hazard][0])+'</h2><small>Assigned '+dateText(r.at)+'</small>'+details(r)+
      '<h3>Progress</h3>'+updates(r)+(finalStates.includes(r.phase)?'<p>'+(r.phase==='Closed'?'Closed by the municipality.':'Sent back for municipal review.')+'</p>':
        '<form data-id="'+esc(r.id)+'" data-draft="progress-'+esc(r.id)+'"><label>Status<select name="status">'+choices.map(s=>'<option>'+s+'</option>').join('')+'</select></label>'+
        '<label>Update for municipality and sender<textarea name="note" required maxlength="700"></textarea></label><button class="primary">Send progress update</button></form>')+'</section>';
  }).join('')||'<section>No cases assigned yet.</section>')+'</div>';
  app.querySelectorAll('form[data-id]').forEach(form=>form.onsubmit=e=>{
    e.preventDefault();act(items.find(r=>r.id===form.dataset.id),'partner/update',Object.fromEntries(new FormData(form)),form);
  });
}
function networkStart(){
  $('nav').onclick=null;
  const path=location.pathname;
  const links=path==='/admin'?[['/admin','Response desk']]:path==='/partners'?[['/partners','Partner inbox']]:[['/web','Report online'],['/phone','Report by phone']];
  $('nav').innerHTML=links.map(([url,label])=>'<a class="action" '+(path===url||(path==='/'&&url==='/web')?'aria-current="page" ':'')+'href="'+url+'">'+label+'</a>').join(' ');
  if(path==='/phone')phone();
  else if(path==='/track'){window.onhashchange=trackingPage;trackingPage()}
  else if(path==='/admin'||path==='/partners'){
    refresh(true);
    setInterval(()=>{if(!$('signin'))refresh()},3500);
    window.addEventListener('pageshow',e=>{if(e.persisted)refresh(true)});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!$('signin'))refresh()});
  }else web();
}
