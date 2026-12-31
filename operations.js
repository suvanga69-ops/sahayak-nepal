let queueFilter='All reports', searchText='';
function addDialPad(form){
  const pad=document.createElement('div');
  pad.className='dialpad';
  for(const digit of ['1','2','3','4','5','6','7','8','9','Clear','0','⌫']){
    const key=document.createElement('button');
    key.type='button';key.textContent=digit;
    key.onclick=()=>{
      const input=form.querySelector('input');
      if(digit==='Clear')input.value='';
      else if(digit==='⌫')input.value=input.value.slice(0,-1);
      else if(input.value.length<4)input.value+=digit;
    };
    pad.append(key);
  }
  form.querySelector('button').before(pad);
}
function fieldDesk(record){
  const title=app.querySelector('h1');
  const hero=document.createElement('div');
  hero.className='hero';
  hero.innerHTML='<canvas aria-hidden="true" width="650" height="180"></canvas><small>FIELD OPERATIONS &nbsp; / &nbsp; ग्रामीण नगरपालिका</small><h1>Response overview</h1><p>Rural hill municipality · Training exercise</p>';
  title.nextElementSibling.remove();title.replaceWith(hero);
  const ctx=hero.querySelector('canvas').getContext('2d');
  for(let layer=0;layer<4;layer++){
    ctx.beginPath();ctx.moveTo(0,180);
    for(let x=0;x<=650;x+=3){
      const y=35+layer*28+22*Math.sin(x/75+layer)+16*Math.cos(x/35-layer)+4*Math.sin(x/9+layer);
      ctx.lineTo(x,y);
    }
    ctx.lineTo(650,180);ctx.closePath();ctx.fillStyle=['#7caa92','#538671','#376f60','#21574e'][layer];ctx.fill();
  }
  const filters={
    'All reports':()=>true,
    'High priority':x=>x.priority==='High'&&x.status<3,
    'Awaiting location':x=>!x.coords&&!x.ward&&x.status<3,
    'Assigned':x=>x.status===2
  };
  const stats=document.createElement('div');stats.className='stats';hero.after(stats);
  const queue=app.querySelector('.grid section');
  const toolbar=document.createElement('div');
  toolbar.innerHTML='<input type="search" id="search" aria-label="Search incidents" placeholder="Search hazard, ward, case ID or report…"><p id="matches" role="status"></p>';
  queue.classList.add('incident-queue');
  queue.querySelector('h2').after(toolbar);
  const search=$('search');search.value=searchText;
  function filterQueue(){
    let count=0;
    queue.querySelectorAll('article').forEach(card=>{
      const id=card.querySelector('[data-id]').dataset.id;
      const x=reports.find(item=>item.id===id);
      const haystack=[hazards[x.hazard][0],x.note,x.id,x.ward&&'ward '+x.ward,x.source,x.assigned].join(' ').toLowerCase();
      card.hidden=!(filters[queueFilter](x)&&haystack.includes(searchText.trim().toLowerCase()));
      if(!card.hidden)count++;
    });
    $('matches').textContent=count?count+' matching · priority order':'No matching reports. Try another filter or search.';
    for(const button of stats.children)button.setAttribute('aria-pressed',button.dataset.filter===queueFilter);
  }
  for(const [name,test] of Object.entries(filters)){
    const button=document.createElement('button');button.dataset.filter=name;
    button.innerHTML='<span>'+name+'</span><strong>'+String(reports.filter(test).length).padStart(2,'0')+'</strong>';
    button.onclick=()=>{queueFilter=name;filterQueue()};stats.append(button);
  }
  search.oninput=()=>{searchText=search.value;filterQueue()};filterQueue();
  const detail=$('detail');
  const stagesBar=document.createElement('div');stagesBar.className='stages';
  stagesBar.innerHTML=stages.map((s,i)=>'<span class="'+(record.status>=i?'done':'')+'">'+s+'</span>').join('');
  detail.querySelector('h2').after(stagesBar);
  const actionGroup=document.createElement('div');
  actionGroup.className='case-actions';
  const priorityLabel=$('priority').closest('label');
  const resourceLabel=$('resource').closest('label');
  priorityLabel.before(actionGroup);
  actionGroup.append(priorityLabel,resourceLabel);
  const advance=$('advance');
  if(advance)actionGroup.append(advance);
  const historyTitle=[...detail.querySelectorAll('h3')].find(h=>h.textContent==='Case history');
  if(historyTitle){
    const history=document.createElement('div');history.className='case-history';
    while(historyTitle.nextElementSibling)history.append(historyTitle.nextElementSibling);
    historyTitle.after(history);
  }
  queue.querySelectorAll('article').forEach(card=>{
    const button=card.querySelector('[data-id]');
    const item=reports.find(x=>x.id===button.dataset.id);
    button.setAttribute('aria-pressed',item.id===record.id);
    const meta=document.createElement('small');meta.className='case-meta';
    meta.textContent=(item.ward?'Ward '+item.ward:'Location pending')+' · '+item.id.slice(0,8);
    card.append(meta);
  });
  const notes=document.createElement('form');notes.className='handoff';
  notes.innerHTML='<label>Shift handover note<textarea required maxlength="700" placeholder="Record a field update for the next responder"></textarea></label><button>Save case note</button>';
  notes.onsubmit=e=>{
    e.preventDefault();const note=notes.querySelector('textarea').value.trim();if(!note)return;
    record.history.push(new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})+' · '+note);save();desk();
  };
  detail.append(notes);
}
