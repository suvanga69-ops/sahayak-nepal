function gps(){return new Promise((resolve,reject)=>{
  if(!navigator.geolocation)return reject(new Error('Device location unavailable. You can enter a map pin below.'));
  navigator.geolocation.getCurrentPosition(p=>resolve({coords:[p.coords.latitude,p.coords.longitude],accuracy:p.coords.accuracy}),
    ()=>reject(new Error('Location unavailable. Check device permissions or enter a map pin below.')),{enableHighAccuracy:true,timeout:15000});
})}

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
