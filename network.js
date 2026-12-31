let callToken='',snapshot='',refreshing=false,writing=false;
async function api(route,body){
  const options=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{};
  const res=await fetch('/api/'+route,{...options,cache:'no-store'});
  const data=await res.json();if(!res.ok)throw Object.assign(new Error(data.error),{status:res.status});return data;
}
function feedback(text){
  let el=document.getElementById('feedback');
  if(!el){el=document.createElement('p');el.id='feedback';el.setAttribute('role','status');app.before(el)}
  el.textContent=text;
}
function pin(coords){return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(coords.join(','))}
function mapLink(coords){return '<a class="action" target="_blank" rel="noopener noreferrer" href="'+pin(coords)+'">Open pin in Google Maps ↗</a>'}
let mapsJsLoading=false;
function renderMapsJs(){
  if(!window.google?.maps?.Map)return;
  document.querySelectorAll('[data-google-map]:not([data-ready])').forEach(el=>{
    el.dataset.ready='true';
    const center={lat:+el.dataset.lat,lng:+el.dataset.lon};
    const map=new google.maps.Map(el,{center,zoom:14});
    new google.maps.Circle({map,center,radius:100,strokeColor:'#c15d39',strokeWeight:3,fillColor:'#c15d39',fillOpacity:0.3});
  });
}
function loadMapsJs(){
  if(mapsJsLoading)return;
  mapsJsLoading=true;
  window.sahayakGoogleMapsReady=renderMapsJs;
  const script=document.createElement('script');
  script.async=true;
  script.src='https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(window.SAHAYAK_MAPS_JS_KEY)+'&loading=async&callback=sahayakGoogleMapsReady';
  document.head.append(script);
}
function mapPreview(coords){
  if(window.SAHAYAK_MAPS_JS_KEY){
    loadMapsJs();
    setTimeout(renderMapsJs,0);
    return '<div class="google-map" data-google-map data-lat="'+coords[0]+'" data-lon="'+coords[1]+'" role="img" aria-label="Google Map centered on the shared location">Loading map preview…</div>';
  }
  const key=window.SAHAYAK_MAPS_EMBED_KEY;
  if(!key)return '';
  const url='https://www.google.com/maps/embed/v1/view?key='+encodeURIComponent(key)+'&center='+encodeURIComponent(coords.join(','))+'&zoom=14';
  return '<iframe class="google-map" title="Google Map centered on the shared location" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" src="'+url+'" allowfullscreen></iframe>';
}
function gps(){return new Promise((resolve,reject)=>{
  if(!navigator.geolocation)return reject(new Error('Location unavailable. Enter coordinates or submit with your ward.'));
  navigator.geolocation.getCurrentPosition(p=>resolve({coords:[p.coords.latitude,p.coords.longitude],accuracy:p.coords.accuracy}),()=>reject(new Error('Location unavailable. Review your device permission.')),{enableHighAccuracy:true,timeout:15000});
})}
function connectForm(form){
  const contact=document.createElement('label');
  contact.innerHTML='सम्पर्क नम्बर · Contact number<input name="contact" type="tel" required autocomplete="tel" placeholder="Mobile number for follow-up">';
  form.querySelector('.primary').before(contact);
  form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('.primary');button.disabled=true;
    try{const f=Object.fromEntries(new FormData(form));const r=await api('report',{...f,hazard:+f.hazard,source:'Web'});
      app.innerHTML='<section><h1>Report received</h1><p>Municipal case '+esc(r.id.slice(0,8))+' is now in review.</p><p>Save this private link to check progress and share your location after verification.</p><a class="action" href="/track#'+r.token+'">Track this report</a> <a href="/web">Submit another report</a></section>';
    }catch(err){feedback(err.message);button.disabled=false}
  };
}
async function createCall(hazard,box){
  const contact=box.querySelector('#caller-contact')?.value||'';
  if(!contact.trim()){feedback('Enter a contact number so the municipality or partner can follow up.');box.querySelector('#caller-contact')?.focus();return}
  const note=box.querySelector('#caller-note')?.value||'';
  const people=box.querySelector('#caller-people')?.value||'';
  const help=box.querySelector('#caller-help')?.value||'';
  box.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{const result=await api('report',{hazard,source:'IVR',contact,note,people,help});callToken=result.token;callId=result.id;callStep='sms';phone()}catch(e){feedback(e.message);phone()}
}
async function trackingPage(){
  const token=location.hash.slice(1);
  if(!token){app.innerHTML='<section><h1>Track a report</h1><p>Open the private link you received after reporting.</p></section>';return}
  try{
    const r=await api('track?token='+encodeURIComponent(token));
    app.innerHTML='<section class="tracking"><small>CASE '+esc(r.id.slice(0,8))+'</small><h1>'+esc(hazards[r.hazard][0])+'</h1><p><b>Current status</b> · '+esc(r.phase)+'</p><p><b>Location</b> · '+esc(r.locationState)+(r.accuracy?' · accuracy ±'+Math.round(r.accuracy)+' m':'')+'</p>'+(r.coords?mapPreview(r.coords)+mapLink(r.coords):'')+(r.partnerName?'<p><b>Responding organization</b> · '+esc(r.partnerName)+'</p>':'')+'<div class="track-updates"><h2>Updates</h2>'+r.updates.map(u=>'<article><b>'+esc(u.status)+'</b> · '+esc(u.by)+'<p>'+esc(u.note)+'</p><small>'+esc(new Date(u.at).toLocaleString())+'</small></article>').join('')+'</div>'+(r.phase==='Location requested'&&r.locationState!=='Declined'&&r.locationState!=='Request expired'?'<div class="location-request"><h2>Share your location</h2><p>The municipality verified your report. Share your device location so it can search for nearby support.</p><button id="share" class="primary">Share device location</button> <button id="demo">Use training location</button> <button id="decline">Decline</button></div>':'')+'<form id="followup"><label>Send an update to the municipality<textarea name="note" required maxlength="700" placeholder="Describe a change in your situation"></textarea></label><button>Send update</button></form><p id="receipt" role="status"></p></section>';
    async function attach(demo){
      try{const location=demo?{coords:wards[0],accuracy:null}:await gps();await api('location',{id:r.id,token,coords:location.coords,demo,accuracy:location.accuracy});trackingPage()}catch(e){feedback(e.message)}
    }
    if($('share'))$('share').onclick=()=>attach(false);
    if($('demo'))$('demo').onclick=()=>attach(true);
    if($('decline'))$('decline').onclick=async()=>{try{await api('location/decline',{id:r.id,token});trackingPage()}catch(e){feedback(e.message)}};
    $('followup').onsubmit=async e=>{e.preventDefault();try{await api('sender/update',{id:r.id,token,note:e.target.elements.note.value});trackingPage()}catch(error){feedback(error.message)}};
  }catch(error){app.innerHTML='<section><h1>Tracking link unavailable</h1><p>'+esc(error.message)+'</p></section>'}
}
function login(){
  const admin=location.pathname==='/admin';
  app.innerHTML='<section><h1>'+(admin?'Municipal admin':'Partner inbox')+'</h1><form id="signin"><label>Username<input name="name" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><button class="primary">Sign in</button></form></section>';
  $('signin').onsubmit=async e=>{e.preventDefault();try{const u=await api('login',Object.fromEntries(new FormData(e.target)));location.href=u.role==='admin'?'/admin':'/partners'}catch(err){feedback(err.message)}};
}
async function refresh(force=false){
  if(refreshing||writing)return;refreshing=true;
  try{
    const admin=location.pathname==='/admin',items=await api(admin?'cases':'inbox');
    const next=JSON.stringify(items);if(next===snapshot&&!force)return;
    if(!force&&app.contains(document.activeElement)&&document.activeElement.matches('textarea,input,select'))return;
    snapshot=next;reports=items;
    if(admin)adminCases(items);
    else partnerInbox(items);
    if(!$('signout')){const b=document.createElement('button');b.id='signout';b.textContent='Sign out';b.onclick=async()=>{await api('logout',{});location.reload()};$('nav').append(b)}
  }catch(e){if(e.status===401||e.status===403){if(!$('signin'))login()}else feedback(e.message)}finally{refreshing=false}
}
async function persistCase(){
  if(writing)return;writing=true;
  const r=reports.find(x=>x.id===selected);
  try{await api('update',{id:r.id,version:r.version,status:r.status,priority:r.priority,assigned:r.assigned,event:r.history.at(-1)})}catch(e){feedback(e.message)}finally{writing=false;await refresh(true)}
}
function partnerControls(r){
  const panel=document.createElement('article');
  panel.innerHTML='<h3>Nearby partner alerts</h3><small>Training partners · 25 km radius · In-app inbox delivery</small><p>'+(r.coords?mapLink(r.coords):'Waiting for incident coordinates.')+'</p>'+
    (r.nearby||[]).map(o=>'<p>'+esc(o.name)+' · '+esc(o.type)+' · '+o.km.toFixed(1)+' km · '+(o.delivered?'Delivered':'Ready')+'</p>').join('');
  if(r.coords&&!r.nearby.length)panel.insertAdjacentHTML('beforeend','<p>No registered partners within range.</p>');
  if(r.nearby.some(o=>!o.delivered)){
    const b=document.createElement('button');b.className='primary';b.textContent='Notify nearby NGOs and INGOs';
    b.onclick=async()=>{b.disabled=true;try{await api('notify',{id:r.id});await refresh(true)}catch(e){feedback(e.message);b.disabled=false}};panel.append(b);
  }
  $('detail').querySelector('.map').before(panel);
}
function adminCases(items){
  if(!items.length){app.innerHTML='<section><h1>Response overview</h1><p>Waiting for the first incident.</p></section>';return}
  if(!items.some(x=>x.id===selected))selected=items[0].id;
  const r=items.find(x=>x.id===selected);
  app.innerHTML='<div class="hero"><small>MUNICIPAL RESPONSE · ग्रामीण नगरपालिका</small><h1>Response overview</h1><p>'+items.filter(x=>x.phase!=='Closed').length+' active cases</p></div><div class="grid"><section class="incident-queue"><h2>Incident queue</h2><input id="search" type="search" placeholder="Search hazard, ward or case ID"><div id="case-list"></div></section><section id="detail"><small>CASE '+esc(r.id.slice(0,8))+'</small><h2>'+esc(hazards[r.hazard][0])+'</h2><p><b>Status</b> · '+esc(r.phase||'Received')+'</p><p>'+esc(r.note||'No description supplied')+'</p><p><b>Contact</b> · '+esc(r.contact||'Not provided')+'<br><b>People affected</b> · '+esc(r.people||'Unknown')+'<br><b>Requested help</b> · '+esc(r.help||'Unknown')+'</p><p><b>Location</b> · '+esc(r.locationState||'Pending verification')+(r.coords?' · '+esc(r.coords.join(', ')):'')+'</p>'+(r.coords?mapPreview(r.coords)+mapLink(r.coords):'')+'<div id="workflow"></div><h3>Case history</h3><div class="case-history">'+(r.history||[]).map(h=>'<div>'+esc(h)+'</div>').join('')+'</div></section></div>';
  const list=$('case-list');
  function filter(){
    const term=$('search').value.toLowerCase();
    list.innerHTML=items.filter(x=>[hazards[x.hazard][0],x.note,x.id,x.ward,x.phase].join(' ').toLowerCase().includes(term)).map(x=>'<article class="'+(x.id===r.id?'selected':'')+'"><small>'+esc(x.phase||'Received')+' · '+esc(x.source)+'</small><p><button data-id="'+esc(x.id)+'">'+esc(hazards[x.hazard][0])+'</button></p><small>'+esc(x.note||'No details yet')+'</small></article>').join('')||'<p>No matching reports.</p>';
    list.querySelectorAll('[data-id]').forEach(button=>button.onclick=()=>{selected=button.dataset.id;adminCases(items)});
  }
  $('search').oninput=filter;filter();
  const box=$('workflow');
  const action=async(route,body={})=>{try{await api(route,{id:r.id,...body});await refresh(true)}catch(error){feedback(error.message)}};
  if(r.phase==='Received')box.innerHTML='<button id="verify" class="primary">Verify and request location</button>';
  if($('verify'))$('verify').onclick=()=>action('verify');
  if(r.phase==='Location requested')box.innerHTML='<article><h3>Awaiting sender location</h3><p>The private tracking link now offers location sharing. Contact the sender using the number above if needed.</p><button id="renew-location">Renew location request</button></article>';
  if($('renew-location'))$('renew-location').onclick=()=>action('location/reissue');
  if(r.phase==='Location received')box.innerHTML='<button id="search-partners" class="primary">Search nearby NGOs and INGOs</button>';
  if($('search-partners'))$('search-partners').onclick=()=>action('search');
  if(r.searchRun){
    const run=r.searchRun;
    box.insertAdjacentHTML('beforeend','<article><h3>Organization search · '+esc(run.mode)+'</h3><p>Search center '+esc(r.coords.join(', '))+' · 25 km</p><ol>'+run.steps.map(s=>'<li>'+esc(s.text)+'</li>').join('')+'</ol><h4>Registered partners in range</h4>'+run.registered.map(o=>'<p>'+esc(o.name)+' · '+esc(o.type)+' · '+o.km.toFixed(1)+' km · eligible</p>').join('')+(run.external.length?'<h4>Discovered, registration required</h4>'+run.external.map(o=>'<p>'+esc(o.name)+'</p>').join(''):'')+'</article>');
  }
  if(['Partner search complete','Unable to help'].includes(r.phase)&&r.searchRun?.registered.length){
    const form=document.createElement('form');form.innerHTML='<label>Select a registered partner<select name="partner">'+r.searchRun.registered.map(o=>'<option value="'+esc(o.user)+'">'+esc(o.name)+' · '+o.km.toFixed(1)+' km</option>').join('')+'</select></label><button class="primary">Send verified case</button>';
    form.onsubmit=e=>{e.preventDefault();action('assign',{partner:form.elements.partner.value})};box.append(form);
  }
  if(r.partnerName)box.insertAdjacentHTML('beforeend','<article><h3>Assigned partner</h3><p>'+esc(r.partnerName)+' · '+esc(r.partnerStatus||'Awaiting response')+'</p><h4>Partner updates</h4>'+(r.updates||[]).map(u=>'<p><b>'+esc(u.status)+'</b> · '+esc(u.by)+'<br>'+esc(u.note)+'</p>').join('')+'</article>');
  if(['Assistance complete','Unable to help'].includes(r.phase)){
    const form=document.createElement('form');form.innerHTML='<label>Municipal closing note<textarea name="note" placeholder="Outcome and next steps"></textarea></label><button class="primary">Close case</button>';
    form.onsubmit=e=>{e.preventDefault();action('close',{note:form.elements.note.value})};box.append(form);
  }
}
function partnerInbox(items){
  app.innerHTML='<h1>Partner cases</h1>'+(items.map(r=>'<article><small>CASE '+esc(r.id.slice(0,8))+' · '+esc(r.phase||'Sent to partner')+'</small><h2>'+esc(hazards[r.hazard][0])+'</h2><p>'+esc(r.note||'No description')+'</p><p><b>Sender contact</b> · '+esc(r.contact||'Not provided')+'<br><b>People affected</b> · '+esc(r.people||'Unknown')+'<br><b>Requested help</b> · '+esc(r.help||'Unknown')+'</p>'+ (r.coords?mapPreview(r.coords)+mapLink(r.coords):'')+'<h3>Progress</h3>'+(r.updates||[]).map(u=>'<p>'+esc(u.status)+' · '+esc(u.note)+'</p>').join('')+(r.phase==='Closed'?'':'<form data-id="'+esc(r.id)+'"><label>Status<select name="status"><option>Accepted</option><option>In progress</option><option>Assistance complete</option><option>Unable to help</option></select></label><label>Update for municipality<textarea name="note" required maxlength="700"></textarea></label><button class="primary">Send progress update</button></form>')+'</article>').join('')||'<section>No cases assigned yet.</section>');
  app.querySelectorAll('form[data-id]').forEach(form=>form.onsubmit=async e=>{e.preventDefault();try{await api('partner/update',{id:form.dataset.id,status:form.elements.status.value,note:form.elements.note.value});await refresh(true)}catch(error){feedback(error.message)}});
}
function networkStart(){
  $('nav').onclick=null;
  const path=location.pathname;
  const links=path==='/admin'?[['/admin','Response desk']]:path==='/partners'?[['/partners','Partner inbox']]:[['/web','Report online'],['/phone','Report by phone']];
  $('nav').innerHTML=links.map(([url,label])=>'<a class="action" href="'+url+'">'+label+'</a>').join(' ');
  if(path==='/phone')phone();
  else if(path==='/track'){window.onhashchange=trackingPage;trackingPage()}
  else if(path==='/admin'||path==='/partners'){refresh(true);setInterval(()=>refresh(),3500)}
  else web();
}
