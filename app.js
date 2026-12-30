const hazards = [
  ['पहिरो / Landslide','कुन बाटो अवरुद्ध छ? / Which road is blocked?'],
  ['बाढी / Flood','पानी कहाँसम्म पुगेको छ? / Where has water reached?'],
  ['भूकम्प / Earthquake','कुन संरचनामा क्षति छ? / Which structure is damaged?'],
  ['डढेलो / Wildfire','धुवाँ कहाँ देखिन्छ? / Where is smoke visible?'],
  ['आँधी / Storm','के क्षति भएको छ? / What was damaged?'],
  ['हिमपहिरो / Avalanche','कुन क्षेत्र प्रभावित छ? / Which area is affected?'],
  ['खडेरी / Drought','कुन पानीको स्रोत प्रभावित छ? / Which water source is affected?'],
  ['चट्याङ / Lightning','घटना कहाँ भयो? / Where did it strike?'],
  ['अन्य / Other natural hazard','प्रकोप र असर लेख्नुहोस् / Describe the hazard and impact']
];
const wards = [[27.81,85.11],[27.83,85.13],[27.85,85.12]];
const resources = ['Ward 1 volunteer team','Ward 2 health post','Ward 3 shelter'];
const stages = ['New','Verified','Assigned','Resolved'];
const store = 'sahayak.demo.v1';
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function incident(hazard,source,fields={}) {
  return {id:crypto.randomUUID(),hazard,source,status:0,priority:'Needs review',ward:'',history:['Report received'],...fields};
}
const hosted=typeof networkStart==='function';
let reports = hosted?[]:JSON.parse(localStorage.getItem(store) || 'null') ?? [
  incident(0,'Web',{ward:'1',note:'Footpath above the school blocked by debris.',priority:'High'}),
  incident(1,'Web',{ward:'2',note:'Water approaching the footbridge.',priority:'Standard'}),
  incident(2,'Web',{ward:'3',note:'Cracks reported at the community hall.'})
];
function save(){if(hosted)return persistCase();localStorage.setItem(store,JSON.stringify(reports))}
if(!hosted)save();
let selected=reports[0]?.id, tab='desk', callStep='dial', callId='';
const app=$('app');
const pages={desk:'Responder desk',web:'निवेदन / Web report',call:'फोन / Phone simulator'};
function render(){
  $('nav').innerHTML=Object.entries(pages).map(([key,name])=>'<button data-tab="'+key+'" class="'+(key===tab?'active':'')+'">'+name+'</button>').join('');
  if(location.hash.startsWith('#gps=')) return locationPage();
  if(tab==='desk') return desk();
  if(tab==='web') return web();
  phone();
}
$('nav').onclick=e=>{if(!e.target.dataset.tab)return; tab=e.target.dataset.tab;location.hash='';render()};
const options=list=>list.map((s,i)=>'<option value="'+i+'">'+esc(s)+'</option>').join('');
function web(){
  app.innerHTML='<section class="public-hero"><div><div class="public-kicker"><span></span> Sahayak Nepal · सहायक नेपाल</div><h1>Report a disaster. Help can start sooner.</h1><p>Tell the municipal response team what happened, where it happened, and what people need. Your report goes into one shared response system.</p><div class="public-actions"><a class="action primary" href="#report-card">Report online</a><a class="action secondary" href="/phone">Call 7000</a></div><p class="public-caption">Free public service · Nepali and English · Works on mobile</p></div><div class="flow-card"><h2>What happens next</h2><div class="flow-row"><span class="flow-number">1</span><div><strong>You report</strong><small>Choose the hazard and share the location.</small></div></div><div class="flow-row"><span class="flow-number">2</span><div><strong>The municipality verifies</strong><small>A responder reviews the details and urgency.</small></div></div><div class="flow-row"><span class="flow-number">3</span><div><strong>Help is coordinated</strong><small>Local teams and relief partners receive the case.</small></div></div></div></section><section class="public-section"><div class="public-layout"><section class="report-card" id="report-card"><h2>घटना विवरण · Report an incident</h2><p class="form-intro">This takes about two minutes. You can use your phone’s location or enter a map pin.</p><form id="report"><label>प्रकोप · Hazard<select name="hazard">'+options(hazards.map(h=>h[0]))+'</select></label><label>वडा · Ward<select name="ward"><option>1</option><option>2</option><option>3</option></select></label><label><span id="prompt"></span><textarea name="note" required placeholder="Describe what you can see and who may need help."></textarea></label><label>प्रभावित व्यक्ति · People affected<input name="people" type="number" min="0" placeholder="Unknown"></label><label>आवश्यक सहयोग · Requested help<input name="help" placeholder="For example, rescue, shelter, food or medicine"></label><label>तत्काल सहयोग · Urgent assistance<select name="urgent"><option value="">I am not sure</option><option value="yes">Yes, urgent help is needed</option><option value="no">No immediate danger</option></select></label><button class="primary">पठाउनुहोस् · Submit report</button></form></section><aside><section class="info-card"><h3>Internet is weak?</h3><p>Call the Sahayak phone service and select the disaster type from the keypad. We will send a location link by SMS.</p><div class="call-box"><b>7000</b><span>Phone reporting<br><a href="/phone">Try the phone simulator</a></span></div><small>Available for flood, landslide, earthquake, wildfire and other natural hazards.</small></section><section class="info-card"><h3>What can you report?</h3><div class="hazard-list">'+hazards.map(h=>'<span>'+esc(h[0].split(' / ')[0])+'</span>').join('')+'</div></section></aside></div><div class="public-success"><div><strong>Location-aware</strong><small>Share a device GPS pin or map coordinates.</small></div><div><strong>One shared record</strong><small>Your report reaches municipal responders.</small></div><div><strong>Built for Nepal</strong><small>Simple language and low-bandwidth access.</small></div></div></section>';
  if(hosted)app.querySelector('.form-intro').textContent='This takes about two minutes. Save the private link after submitting. Location sharing appears after municipal verification.';
  const form=$('report'); const update=()=>{$('prompt').textContent=hazards[form.elements.hazard.value][1]};update();form.onchange=update;
  form.onsubmit=e=>{e.preventDefault();const f=Object.fromEntries(new FormData(form));const r=incident(+f.hazard,'Web',{...f,hazard:+f.hazard,priority:{yes:'High',no:'Standard'}[f.urgent]||'Needs review'}); reports.unshift(r);selected=r.id;save();tab='desk';render()};
  if(hosted)connectForm(form);
}
function phone(){
  app.innerHTML='<h1>फोनबाट रिपोर्ट</h1><section id="handset"><h2>Demo phone</h2></section>';const box=$('handset');
  if(callStep==='dial'){
    box.innerHTML+='<p>डेमो नम्बर डायल गर्नुहोस् / Dial demo extension <b>7000</b>.</p><form id="dial"><input aria-label="Demo extension" inputmode="numeric" required pattern="7000"><button class="primary">फोन गर्नुहोस् / Call</button></form>';
    addDialPad($('dial'));
    $('dial').onsubmit=e=>{e.preventDefault();callStep='menu';phone()};return;
  }
  if(callStep==='menu'){
    box.innerHTML+='<p>प्रकोप छान्नुहोस् / Press a keypad option.</p><div class="keys">'+hazards.map(([name],i)=>'<button data-key="'+i+'">'+(i+1)+' · '+name+'</button>').join('')+'</div>';
    if(hosted)box.querySelector('.keys').insertAdjacentHTML('beforebegin','<label>Contact number for follow-up<input id="caller-contact" type="tel" placeholder="Mobile number"></label><label>What happened?<textarea id="caller-note" placeholder="Brief incident description"></textarea></label><label>People affected<input id="caller-people" type="number" min="0" placeholder="Unknown"></label><label>Help needed<input id="caller-help" placeholder="For example, rescue or shelter"></label>');
    box.onclick=e=>{if(e.target.dataset.key===undefined)return;if(hosted)return createCall(+e.target.dataset.key,box);const r=incident(+e.target.dataset.key,'IVR');reports.unshift(r);callId=selected=r.id;save();callStep='sms';phone()};return;
  }
  box.innerHTML+='<p>Call ended · Simulated SMS inbox</p><article>सहायक नेपाल · प्रतिवेदन हेर्नुहोस्।<p>Save your private link to track this report. The location prompt appears after municipal verification.</p><a class="action" href="#gps='+callId+'">Open location link</a></article><button id="again">New demo call</button>';
  $('again').onclick=()=>{callStep='dial';phone()};
  if(hosted){box.querySelector('a').href='/track#'+callToken;box.querySelector('a').textContent='Open private tracking link';}
}
function locationPage(){
  const r=reports.find(x=>x.id===location.hash.slice(5));
  if(!r){app.innerHTML='<section>Report unavailable in this browser.</section>';return}
  app.innerHTML='<h1>स्थान साझा गर्नुहोस्</h1><section><h2>'+esc(hazards[r.hazard][0])+'</h2><p>Share this device’s current location if you are at the incident. The coordinates will be saved with this report in this browser.</p><button id="gps" class="primary">Share device location</button> <button id="sample">Use simulated Ward 1 location</button><p id="message" role="status"></p><button id="back">View incident</button></section>';
  const message=$('message');
  function attach(coords,label){r.coords=coords;r.locSource=label;r.history.push(label+' attached');save();message.textContent=label+' saved to this report.'}
  $('sample').onclick=()=>attach(wards[0],'Simulated GPS');
  $('gps').onclick=()=>{if(!navigator.geolocation){message.textContent='Device location unavailable. Report retained.';return}message.textContent='Waiting for location permission…';navigator.geolocation.getCurrentPosition(p=>attach([p.coords.latitude,p.coords.longitude],'Device location'),()=>{message.textContent='Could not obtain location. Retry or leave the report pending.'},{enableHighAccuracy:true,timeout:15000})};
  $('back').onclick=()=>{selected=r.id;tab='desk';location.hash='';render()};
}
function desk(){
  const r=reports.find(x=>x.id===selected)||reports[0];
  const rank=x=>({'High':0,'Needs review':1,'Standard':2}[x.priority]+(x.status===3?4:0));
  app.innerHTML='<h1>Municipal response desk</h1><p>Hill municipality drill · '+reports.filter(x=>x.status<3).length+' active reports</p><div class="grid"><section><h2>Incident queue</h2>'+[...reports].sort((a,b)=>rank(a)-rank(b)).map(x=>'<article class="'+(x.id===r.id?'selected':'')+'"><span class="tag '+(x.priority==='High'?'high':'')+'">'+x.priority+'</span> <small>'+stages[x.status]+' · '+x.source+'</small><p><button data-id="'+x.id+'">'+esc(hazards[x.hazard][0])+'</button></p>'+esc(x.note||'Awaiting responder review')+'</article>').join('')+'</section><section id="detail"></section></div>';
  app.querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>{selected=b.dataset.id;desk()});
  const pos=r.coords||wards[Number(r.ward)-1];
  const distance=p=>Math.hypot((p[1]-pos[1])*Math.cos(pos[0]*Math.PI/180),p[0]-pos[0])*111;
  const nearest=resources.map((name,i)=>({name,d:pos?distance(wards[i]):null})).sort((a,b)=>a.d-b.d);
  const detail=$('detail');
  detail.innerHTML='<small>CASE '+esc(r.id.slice(0,8))+'</small><h2>'+esc(hazards[r.hazard][0])+'</h2><p>'+esc(r.note||'No additional details supplied.')+'</p><p>People affected · '+esc(r.people||'Unknown')+'<br>Requested help · '+esc(r.help||'Unknown')+'<br>Location · '+esc(r.coords?r.locSource+' '+r.coords.map(n=>n.toFixed(5)).join(', '):r.ward?'Ward '+r.ward+' (approximate)':'Pending GPS')+'</p><div id="map" class="map" aria-label="Schematic incident and resource map"></div><small>Local schematic · ▲ Report · ● Demo resources</small><label>Review priority<select id="priority">'+['High','Needs review','Standard'].map(s=>'<option '+(s===r.priority?'selected':'')+'>'+s+'</option>').join('')+'</select></label><label>Resource suggestions<select id="resource">'+nearest.map(x=>'<option value="'+x.name+'">'+x.name+(x.d===null?'':' · '+x.d.toFixed(1)+' km')+'</option>').join('')+'</select></label><p>'+esc(r.assigned||'Unassigned')+'</p>'+(r.status<3?'<button id="advance" class="primary">'+['Verify report','Assign selected resource','Mark resolved'][r.status]+'</button>':'')+'<h3>Case history</h3>'+r.history.map(s=>'<div>· '+esc(s)+'</div>').join('');
  const points=wards.map((p,i)=>({p,label:'● W'+(i+1)}));if(pos)points.push({p:pos,label:'▲ Case'});
  const range=i=>points.map(x=>x.p[i]);const fraction=(p,i)=>(p[i]-Math.min(...range(i)))/(Math.max(...range(i))-Math.min(...range(i))||1);
  $('map').innerHTML=points.map(({p,label})=>'<span class="point" style="left:'+(15+70*fraction(p,1))+'%;top:'+(80-60*fraction(p,0)+(label==='▲ Case'?-11:0))+'%">'+label+'</span>').join('');
  $('priority').onchange=e=>{r.priority=e.target.value;r.history.push('Priority set to '+r.priority);save();desk()};
  if($('advance'))$('advance').onclick=()=>{if(r.status===1)r.assigned=$('resource').value;r.status++;r.history.push(stages[r.status]+(r.status===2?' · '+r.assigned:''));save();desk()};
  fieldDesk(r);
  if(hosted)partnerControls(r);
}
if(hosted)networkStart();else{
  window.onhashchange=render;render();
  const launch=document.createElement('section');
  launch.innerHTML='<strong>Shared municipal workspace</strong><p>Run start.cmd in this folder to connect the resident, admin and partner panels.</p><a class="action" href="http://127.0.0.1:8787/web">Open shared reporting site ↗</a>';
  app.before(launch);
}
