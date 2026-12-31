const httpFetch=globalThis.fetch;
let count=0;
globalThis.fetch=async(url,options)=>{
  if(!url.startsWith('https://'))return httpFetch(url,options);
  const body=JSON.parse(options.body);
  const fail=()=>Response.json({},{status:503});
  if(url==='https://api.openai.com/v1/responses'){
    count++;
    if(options.headers.Authorization!=='Bearer mock-ai'||!body.input.includes('flood')||JSON.stringify(body).includes('9800000000'))return fail();
    await new Promise(resolve=>setTimeout(resolve,220));
    if(count===2)return fail();
    return Response.json({output:[{content:[{text:count===3?'bad response':'["Flood NGO","Rescue INGO"]'}]}]});
  }
  if(url!=='https://places.googleapis.com/v1/places:searchText'||options.headers['X-Goog-Api-Key']!=='mock-places'||body.locationBias?.circle?.radius!==25000||body.locationBias.circle.center.latitude!==27.81)return fail();
  if(count===2||count===3&&body.textQuery.startsWith('international'))return fail();
  const place=(id,latitude)=>({id,displayName:{text:id},location:{latitude,longitude:85.11}});
  return Response.json({places:[place('Nearby',27.83),place('Far',29),{id:'Missing coordinates'},place('Nearby',27.83)]});
};
