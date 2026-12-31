const form=document.getElementById('signin');
const error=document.getElementById('error');
const requested=new URLSearchParams(location.search).get('role');
if(requested==='partner'||requested==='admin')form.elements.panel.value=requested;

form.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=form.querySelector('button');
  button.disabled=true;
  error.textContent='';
  try{
    const data=Object.fromEntries(new FormData(form));
    const response=await fetch('/api/login',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(data)
    });
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Sign in failed');
    location.assign(result.role==='admin'?'/admin':'/partners');
  }catch(err){
    error.textContent=err.message||'Connection unavailable. Try again.';
    button.disabled=false;
  }
});
