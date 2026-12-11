{
'use strict';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const COL={free:'#0f9d62',paid:'#e39b12',unconfirmed:'#8a96a0'};
const LBL={free:'Free',paid:'Paid',unconfirmed:'Price unconfirmed'};
const store={get(k,d){try{const v=localStorage.getItem('chargeph.'+k);return v?JSON.parse(v):d}catch(e){return d}},set(k,v){try{localStorage.setItem('chargeph.'+k,JSON.stringify(v))}catch(e){}}};

let S=[],markers=[],cities=[],me=null,meMarker=null,view={v:'list'},pickFor=null,placeMarker=null;
const F=new Set(store.get('f',[])),C=new Set(store.get('c',[]));
const pins=new Set(store.get('pins',[]));
let route=store.get('route',{o:null,d:null,stops:[]});
let routeGeo=null,routeLayer=L.layerGroup(),routeInfo=null,routeSeq=0;

/* ---------- map ---------- */
const map=L.map('map',{zoomControl:false,preferCanvas:true,minZoom:5,maxZoom:19,zoomSnap:.5,worldCopyJump:false}).setView([12.6,122],5.5);
map.attributionControl.setPrefix(false);
L.control.zoom({position:'topright'}).addTo(map);
const pane=map.createPane('outline');pane.style.zIndex=150;
fetch('ph.json').then(r=>r.json()).then(g=>L.geoJSON(g,{pane:'outline',interactive:false,style:{color:'#c9bf9f',weight:1,fillColor:'#f2efe6',fillOpacity:1}}).addTo(map)).catch(()=>{});
L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',{subdomains:'abcd',maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://carto.com/attributions">CARTO</a>'}).addTo(map);
routeLayer.addTo(map);

/* ---------- geometry ---------- */
const R=6371e3,rad=x=>x*Math.PI/180;
function dist(a,b){const dLa=rad(b[0]-a[0]),dLo=rad(b[1]-a[1]);const h=Math.sin(dLa/2)**2+Math.cos(rad(a[0]))*Math.cos(rad(b[0]))*Math.sin(dLo/2)**2;return 2*R*Math.asin(Math.sqrt(h))}
const km=m=>m<950?Math.round(m/10)*10+' m':(m/1000).toFixed(m<20000?1:0)+' km';
const hm=s=>{const h=Math.floor(s/3600),m=Math.round(s%3600/60);return h?`${h} h ${m} min`:`${m} min`};
function alongLine(line,p){ // line: [[lat,lon]...]; returns {d: metres off line, s: metres along}
  const k=Math.cos(rad(p[0]))*111320,q=[p[1]*k,p[0]*110540];let best={d:Infinity,s:0},acc=0;
  for(let i=0;i<line.length-1;i++){const a=[line[i][1]*k,line[i][0]*110540],b=[line[i+1][1]*k,line[i+1][0]*110540];
    const vx=b[0]-a[0],vy=b[1]-a[1],L2=vx*vx+vy*vy||1;let t=((q[0]-a[0])*vx+(q[1]-a[1])*vy)/L2;t=Math.max(0,Math.min(1,t));
    const dx=a[0]+t*vx-q[0],dy=a[1]+t*vy-q[1],d=Math.hypot(dx,dy),seg=Math.sqrt(L2);
    if(d<best.d)best={d,s:acc+t*seg};acc+=seg}
  return best;
}

/* ---------- helpers ---------- */
const key=s=>s.n+'|'+s.y+'|'+s.x;
const isPinned=i=>pins.has(key(S[i]));
const ref=()=>me||[map.getCenter().lat,map.getCenter().lng];
function match(s,i){
  if(F.has('free')||F.has('paid')){if(!((F.has('free')&&s.t==='free')||(F.has('paid')&&s.t==='paid')))return false}
  if(F.has('dc')&&!s.dc)return false;
  if(F.has('pinned')&&!isPinned(i))return false;
  if(C.size&&!s.k.some(k=>C.has(k)))return false;
  return true;
}
function priceShort(s){return s.t==='free'?'Free':s.pr?s.pr.split(' · ')[0]:s.t==='paid'?'Paid':'No rate'}
function toast(t){const el=$('#toast');el.textContent=t;el.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>el.hidden=true,2600)}
function save(){store.set('f',[...F]);store.set('c',[...C]);store.set('pins',[...pins]);store.set('route',route)}
const gmaps=(lat,lon)=>`https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=driving`;
const waze=(lat,lon)=>`https://waze.com/ul?ll=${lat},${lon}&navigate=yes`;

/* ---------- markers ---------- */
function styleFor(i){const s=S[i],p=isPinned(i);return{radius:s.dc?8:6.5,color:p?'#0b5cff':s.dc?'#1f2328':'#fff',weight:p?3.5:s.dc?2.5:2,fillColor:COL[s.t],fillOpacity:1}}
function drawMarkers(){markers.forEach((m,i)=>{const on=match(S[i],i);if(on){m.setStyle(styleFor(i));if(!map.hasLayer(m))m.addTo(map)}else if(map.hasLayer(m))map.removeLayer(m)})}

/* ---------- bottom sheet ---------- */
const sheet=$('#sheet');
function setSheet(s){sheet.dataset.s=s}
(()=>{let y0=null,t0=0,h=0,start=0;const g=$('#grab');
 const cur=()=>{const m=new DOMMatrix(getComputedStyle(sheet).transform);return m.m42};
 g.addEventListener('pointerdown',e=>{y0=e.clientY;start=cur();h=sheet.offsetHeight;t0=Date.now();sheet.classList.add('drag');g.setPointerCapture(e.pointerId)});
 g.addEventListener('pointermove',e=>{if(y0===null)return;const y=Math.max(0,Math.min(h-60,start+e.clientY-y0));sheet.style.transform=`translateY(${y}px)`});
 g.addEventListener('pointerup',e=>{if(y0===null)return;const dy=e.clientY-y0,y=cur();sheet.classList.remove('drag');sheet.style.transform='';y0=null;
  if(Math.abs(dy)<6&&Date.now()-t0<300){setSheet({peek:'half',half:'full',full:'peek'}[sheet.dataset.s]);return}
  const vh=innerHeight;const pos=[['full',0],['half',vh*.44],['peek',h-150]];pos.sort((a,b)=>Math.abs(a[1]-y)-Math.abs(b[1]-y));setSheet(pos[0][0])});
})();

/* ---------- views ---------- */
function show(v,sheetState){view=v;render();if(sheetState)setSheet(sheetState)}
function render(){
  const b=$('#sheetBody');
  if(view.v==='detail')b.innerHTML=detailHTML(view.i);
  else if(view.v==='route')b.innerHTML=routeHTML();
  else b.innerHTML=listHTML();
  b.scrollTop=0;
}
function inView(){const bd=map.getBounds().pad(.05);const r=ref();
  return S.map((s,i)=>i).filter(i=>match(S[i],i)&&bd.contains([S[i].y,S[i].x])).map(i=>({i,d:dist(r,[S[i].y,S[i].x])})).sort((a,b)=>a.d-b.d)}
function stRow(i,d){const s=S[i];return `<button class="st" data-open="${i}"><i class="dot ${s.t}"></i><b>${isPinned(i)?'★ ':''}${esc(s.n)}</b><span class="pr">${esc(priceShort(s))}</span><span class="mut">${d!=null?km(d)+' · ':''}${esc(s.c)} · ${esc(s.o||'Independent')}${s.dc?' · ⚡ DC':''}</span></button>`}
function listHTML(){
  const L=inView(),n=L.length;const nf=L.filter(x=>S[x.i].t==='free').length;
  const head=`<div class="row between"><div><h2>${n?n+' charger'+(n>1?'s':'')+' here':'No chargers here'}</h2><div class="mut">${n?`${nf} free · sorted by distance from ${me?'you':'map centre'}`:'Move the map, search a city or clear filters.'}</div></div>${F.size||C.size?'<button class="btn sm" data-act="clearf">Clear filters</button>':''}</div>`;
  return head+(n?L.slice(0,60).map(x=>stRow(x.i,x.d)).join('')+(n>60?`<p class="mut">Showing the 60 closest. Zoom in to see the rest.</p>`:''):'<p class="empty">Try zooming out, or search a city such as Cebu or Davao.</p>')
  +`<p class="src" style="margin-top:16px">Data: DOE EVCS Locator (June 2026), Open Charge Map, operator sites, compiled by Expressway.ph. Prices change: "unconfirmed" means no rate was listed.</p>`;
}
function detailHTML(i){
  const s=S[i],p=isPinned(i),inR=route.stops.includes(i),d=me?dist(me,[s.y,s.x]):null;
  const pr=s.t==='free'?'Free':s.pr||(s.t==='paid'?'Paid, rate not listed':'Price not confirmed');
  return `<div class="row between"><div class="row"><span class="tag ${s.t}">${LBL[s.t]}</span>${s.dc?'<span class="tag dc">⚡ DC fast</span>':''}</div><button class="back" data-act="back" aria-label="Back to list">✕</button></div>
  <h2 style="margin-top:8px">${esc(s.n)}</h2><div class="mut">${esc(s.a)}${s.a?', ':''}${esc(s.c)}${d!=null?' · '+km(d)+' away':''}</div>
  <div class="price">${esc(pr)}</div>${s.no?`<div class="note">${esc(s.no)}</div>`:''}
  <div class="acts">
   <a class="act pri" href="${gmaps(s.y,s.x)}" target="_blank" rel="noopener"><span class="i">➜</span>Directions</a>
   <a class="act" href="${waze(s.y,s.x)}" target="_blank" rel="noopener"><span class="i">🚗</span>Waze</a>
   <button class="act ${p?'on':''}" data-pin="${i}"><span class="i">${p?'★':'☆'}</span>${p?'Pinned':'Pin'}</button>
   <button class="act ${inR?'on':''}" data-addstop="${i}"><span class="i">${inR?'✓':'＋'}</span>${inR?'In route':'Add stop'}</button>
  </div>
  <dl>${s.o?`<dt>Operator</dt><dd>${esc(s.o)}</dd>`:''}<dt>Connectors</dt><dd>${esc(s.k.join(', ')||'Not listed')}</dd>${s.kw?`<dt>Power</dt><dd>${esc(s.kw)} kW</dd>`:''}<dt>Charge points</dt><dd>${esc(s.np)}</dd><dt>Region</dt><dd>${esc(s.r)}</dd></dl>
  <div class="row" style="margin:8px 0 12px"><button class="btn sm" data-act="setdest" data-i="${i}">Route here</button><button class="btn sm" data-act="setorig" data-i="${i}">Start from here</button></div>
  <p class="src">Source: <a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.s)}</a>. Check the operator's app before you go.</p>`;
}
function ptName(p){return !p?'':p.t==='me'?'Your location':p.name}
function routeHTML(){
  const o=route.o,d=route.d;
  const stop=(cls,n,label,sub,ctl)=>`<li class="stop ${cls}"><span class="n">${n}</span><div><b>${esc(label)}</b>${sub?`<div class="mut">${sub}</div>`:''}</div><div class="ctl">${ctl||''}</div></li>`;
  let h=`<div class="row between"><h2>Plan a route</h2><button class="back" data-act="back" aria-label="Close route planner">✕</button></div><ul class="stops">`;
  h+=o?stop('o','A',ptName(o),'',`<button data-act="pick" data-for="o" aria-label="Change start">✎</button>`):`<li class="stop o"><span class="n">A</span><button class="pick" data-act="pick" data-for="o">Choose a start point</button><span></span></li>`;
  route.stops.forEach((i,k)=>{const s=S[i];h+=stop('c',k+1,s.n,`${esc(priceShort(s))}${s.dc?' · ⚡ DC':''} · ${esc(s.c)}`,`<button data-mv="${k}" data-dir="-1" aria-label="Move up" ${k?'':'disabled'}>↑</button><button data-mv="${k}" data-dir="1" aria-label="Move down" ${k<route.stops.length-1?'':'disabled'}>↓</button><button data-rm="${k}" aria-label="Remove stop">✕</button>`)});
  h+=d?stop('d','B',ptName(d),'',`<button data-act="pick" data-for="d" aria-label="Change destination">✎</button>`):`<li class="stop d"><span class="n">B</span><button class="pick" data-act="pick" data-for="d">Choose a destination</button><span></span></li>`;
  h+='</ul>';
  if(o&&d){
    if(routeInfo)h+=`<div class="sum"><b>${hm(routeInfo.t)}</b><span>${km(routeInfo.m)}${routeInfo.approx?' straight-line, road route unavailable':''}</span></div>`;
    else h+='<p class="mut">Working out the route…</p>';
    h+=`<div class="row" style="margin:10px 0"><a class="btn pri" href="${gmapsRoute()}" target="_blank" rel="noopener">Start in Google Maps</a><a class="btn" href="${wazeNext()}" target="_blank" rel="noopener">Waze to next stop</a></div>`;
    const sg=suggestions();
    h+=`<div class="sug"><b>Chargers along your route</b><div class="mut">Within 3 km of the road${F.size||C.size?', matching your filters':''}. Tap ＋ to add a stop.</div>`+
      (sg.length?sg.map(x=>`<div class="row between" style="padding:8px 0;border-top:1px solid var(--line)"><button class="st" style="border:0;padding:0" data-open="${x.i}"><i class="dot ${S[x.i].t}"></i><b>${esc(S[x.i].n)}</b><span class="pr">${esc(priceShort(S[x.i]))}</span><span class="mut">${km(x.s)} into the trip · ${esc(S[x.i].c)}${S[x.i].dc?' · ⚡ DC':''}</span></button><button class="btn sm" data-addstop="${x.i}" aria-label="Add stop">＋</button></div>`).join(''):'<p class="mut">None found near this route. Try clearing filters.</p>')+'</div>';
    h+=`<button class="btn sm" data-act="clearroute" style="margin-top:8px">Clear route</button>`;
  }else h+='<p class="mut">Pick a start and a destination. You can use your location, a city, or any charger. Then add charging stops from the suggestions.</p>';
  return h;
}
function pts(){const a=[];if(route.o)a.push([route.o.lat,route.o.lon]);route.stops.forEach(i=>a.push([S[i].y,S[i].x]));if(route.d)a.push([route.d.lat,route.d.lon]);return a}
function gmapsRoute(){const o=route.o,d=route.d;let u=`https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${d.lat},${d.lon}`;
  if(o&&o.t!=='me')u+=`&origin=${o.lat},${o.lon}`;if(route.stops.length)u+='&waypoints='+encodeURIComponent(route.stops.slice(0,9).map(i=>S[i].y+','+S[i].x).join('|'));return u}
function wazeNext(){const i=route.stops[0];return i!=null?waze(S[i].y,S[i].x):waze(route.d.lat,route.d.lon)}
function suggestions(){
  const line=routeGeo||pts();if(line.length<2)return[];
  const out=[];S.forEach((s,i)=>{if(route.stops.includes(i)||!match(s,i))return;const a=alongLine(line,[s.y,s.x]);if(a.d<3000)out.push({i,s:a.s,d:a.d})});
  out.sort((a,b)=>a.s-b.s);
  if(out.length<=10)return out;
  // spread picks along the trip: split it into 10 equal stretches, best charger in each (DC fast first, then nearest the road)
  const total=out[out.length-1].s||1,pick=[];
  for(let k=0;k<10;k++){const seg=out.filter(x=>x.s>=total*k/10&&x.s<=total*(k+1)/10);if(!seg.length)continue;
    seg.sort((a,b)=>(S[b.i].dc-S[a.i].dc)||(a.d-b.d));pick.push(seg[0])}
  return pick;
}
function sortStops(){const line=routeGeo||pts();if(line.length<2)return;route.stops.sort((a,b)=>alongLine(line,[S[a].y,S[a].x]).s-alongLine(line,[S[b].y,S[b].x]).s)}

/* ---------- routing ---------- */
async function calcRoute(fit){
  routeLayer.clearLayers();routeInfo=null;routeGeo=null;
  const p=pts();
  const wp=(ll,cls,t)=>L.marker(ll,{icon:L.divIcon({className:'',html:`<div class="wp ${cls}">${t}</div>`,iconSize:[26,26],iconAnchor:[13,13]}),keyboard:false}).addTo(routeLayer);
  if(route.o)wp([route.o.lat,route.o.lon],'o','A');route.stops.forEach((i,k)=>wp([S[i].y,S[i].x],'c',k+1));if(route.d)wp([route.d.lat,route.d.lon],'d','B');
  save();
  if(!(route.o&&route.d)){if(view.v==='route')render();return}
  const seq=++routeSeq;
  if(view.v==='route')render();
  try{
    const u='https://router.project-osrm.org/route/v1/driving/'+p.map(a=>a[1].toFixed(5)+','+a[0].toFixed(5)).join(';')+'?overview=full&geometries=geojson';
    const ctl=new AbortController();setTimeout(()=>ctl.abort(),9000);
    const j=await fetch(u,{signal:ctl.signal}).then(r=>r.json());
    if(seq!==routeSeq)return;
    if(j.code!=='Ok')throw 0;
    routeGeo=j.routes[0].geometry.coordinates.map(c=>[c[1],c[0]]);routeInfo={m:j.routes[0].distance,t:j.routes[0].duration};
  }catch(e){
    if(seq!==routeSeq)return;
    let m=0;for(let i=0;i<p.length-1;i++)m+=dist(p[i],p[i+1]);routeInfo={m,t:m/1000/45*3600,approx:true};
  }
  L.polyline(routeGeo||p,{color:'#0b5cff',weight:6,opacity:.85,dashArray:routeGeo?null:'8 8'}).addTo(routeLayer).bringToBack();
  if(fit)map.fitBounds(L.latLngBounds(routeGeo||p).pad(.15),{paddingTopLeft:innerWidth>=760?[420,0]:[0,0]});
  if(view.v==='route')render();
}

/* ---------- search ---------- */
let qt,nomSeq=0;
function searchLocal(q){
  q=q.toLowerCase();
  const cs=cities.filter(c=>c.name.toLowerCase().includes(q)).slice(0,5);
  const ss=S.map((s,i)=>i).filter(i=>(S[i].n+' '+S[i].o+' '+S[i].a).toLowerCase().includes(q)).slice(0,8);
  return {cs,ss};
}
function showResults(q,places){
  const r=$('#results');
  if(!q&&!pickFor){r.hidden=true;return}
  const {cs,ss}=q?searchLocal(q):{cs:[],ss:[]};
  let h='';
  if(pickFor)h+=`<button class="res" data-pickme="1"><span class="ic">◎</span><span><b>Your location</b><small>Uses your phone's GPS</small></span></button>`;
  h+=cs.map(c=>`<button class="res" data-city="${esc(c.name)}"><span class="ic">🏙</span><span><b>${esc(c.name)}</b><small>${c.n} charger${c.n>1?'s':''} · ${esc(c.r)}</small></span></button>`).join('');
  h+=ss.map(i=>`<button class="res" data-open="${i}"><span class="ic"><i class="dot ${S[i].t}"></i></span><span><b>${esc(S[i].n)}</b><small>${esc(priceShort(S[i]))} · ${esc(S[i].c)}</small></span></button>`).join('');
  h+=(places||[]).map(p=>`<button class="res" data-place="${esc(p.lat)},${esc(p.lon)}" data-name="${esc(p.name)}"><span class="ic">📍</span><span><b>${esc(p.name)}</b><small>${esc(p.sub)}</small></span></button>`).join('');
  if(!h&&q)h='<div class="res mut">No match yet. Try a city name.</div>';
  r.innerHTML=h;r.hidden=!h;
}
async function nominatim(q){
  const seq=++nomSeq;
  try{const j=await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=ph&limit=5&q=${encodeURIComponent(q)}`).then(r=>r.json());
    if(seq!==nomSeq||$('#q').value.trim()!==q)return;
    showResults(q,j.map(p=>{const parts=p.display_name.split(', ');return{lat:+p.lat,lon:+p.lon,name:parts[0],sub:parts.slice(1,3).join(', ')}}));
  }catch(e){}
}
$('#q').addEventListener('input',e=>{const q=e.target.value.trim();$('#qx').hidden=!q;showResults(q);clearTimeout(qt);if(q.length>2)qt=setTimeout(()=>nominatim(q),600)});
$('#q').addEventListener('focus',()=>showResults($('#q').value.trim()));
$('#qx').addEventListener('click',()=>{$('#q').value='';$('#qx').hidden=true;endPick();showResults('')});
function endSearch(){$('#q').value='';$('#qx').hidden=true;$('#results').hidden=true;$('#q').blur()}
function endPick(){pickFor=null;$('#q').placeholder='Search a city, mall or charger'}
function choosePoint(p){route[pickFor]=p;endPick();endSearch();show({v:'route'},'half');calcRoute(true)}

/* ---------- actions ---------- */
function openStation(i,fly=true){
  if(pickFor){choosePoint({t:'station',name:S[i].n,lat:S[i].y,lon:S[i].x});return}
  endSearch();show({v:'detail',i},'half');
  if(fly){const z=Math.max(map.getZoom(),15);map.flyTo(offsetCenter([S[i].y,S[i].x],z),z,{duration:.6})}
}
function offsetCenter(ll,z){ // keep the point visible above the sheet / beside the panel
  const p=map.project(ll,z);if(innerWidth>=760)p.x-=210;else p.y+=innerHeight*.2;return map.unproject(p,z)}
function locate(then){
  if(!navigator.geolocation){toast("Location isn't available on this device");return}
  $('#locate').classList.add('on');
  navigator.geolocation.getCurrentPosition(pos=>{me=[pos.coords.latitude,pos.coords.longitude];
    if(!meMarker)meMarker=L.marker(me,{icon:L.divIcon({className:'',html:'<div class="me"></div>',iconSize:[18,18],iconAnchor:[9,9]}),keyboard:false,zIndexOffset:1000}).addTo(map);else meMarker.setLatLng(me);
    if(then)then();else{map.flyTo(me,14,{duration:.6})}
  },()=>{$('#locate').classList.remove('on');toast("Couldn't get your location. Allow location access, or search a place.")},{enableHighAccuracy:true,timeout:10000,maximumAge:60000});
}
document.addEventListener('click',e=>{
  const t=e.target.closest('button,[data-open]');if(!t)return;
  const ds=t.dataset;
  if(ds.open!=null){e.preventDefault();openStation(+ds.open);return}
  if(ds.f){F.has(ds.f)?F.delete(ds.f):F.add(ds.f);t.classList.toggle('on');save();drawMarkers();render();return}
  if(ds.c){C.has(ds.c)?C.delete(ds.c):C.add(ds.c);t.classList.toggle('on');save();drawMarkers();render();return}
  if(ds.pin!=null){const k=key(S[+ds.pin]);pins.has(k)?pins.delete(k):(pins.add(k),toast('Pinned. Find it with the ★ Pinned filter.'));save();drawMarkers();render();return}
  if(ds.addstop!=null){const i=+ds.addstop,k=route.stops.indexOf(i);
    if(k>=0){route.stops.splice(k,1);toast('Removed from your route')}else{route.stops.push(i);sortStops();toast(route.o&&route.d?'Added as a charging stop':'Added. Now pick a start and destination.')}
    if(view.v==='detail'&&!(route.o&&route.d)){calcRoute(false);render();return}
    show({v:'route'},'half');calcRoute(false);return}
  if(ds.mv!=null){const k=+ds.mv,j=k+ +ds.dir;[route.stops[k],route.stops[j]]=[route.stops[j],route.stops[k]];calcRoute(false);return}
  if(ds.rm!=null){route.stops.splice(+ds.rm,1);calcRoute(false);return}
  if(ds.city){const c=cities.find(x=>x.name===ds.city);
    if(pickFor){choosePoint({t:'place',name:c.name,lat:c.lat,lon:c.lon});return}
    endSearch();map.flyToBounds(c.b.pad(.2),{maxZoom:14,duration:.7,paddingTopLeft:innerWidth>=760?[420,0]:[0,0]});show({v:'list'},'half');return}
  if(ds.place){const [lat,lon]=ds.place.split(',').map(Number);
    if(pickFor){choosePoint({t:'place',name:ds.name,lat,lon});return}
    endSearch();if(placeMarker)placeMarker.remove();placeMarker=L.marker([lat,lon],{icon:L.divIcon({className:'',html:'<div class="wp d">●</div>',iconSize:[26,26],iconAnchor:[13,13]})}).addTo(map);
    map.flyTo([lat,lon],14,{duration:.7});show({v:'list'},'half');return}
  if(ds.pickme){locate(()=>choosePoint({t:'me',name:'Your location',lat:me[0],lon:me[1]}));return}
  switch(ds.act){
    case 'back':show({v:'list'},'peek');break;
    case 'clearf':F.clear();C.clear();document.querySelectorAll('.chip.on').forEach(c=>c.classList.remove('on'));save();drawMarkers();render();break;
    case 'pick':pickFor=ds.for;$('#q').placeholder=ds.for==='o'?'Search a start point':'Search a destination';$('#q').value='';$('#q').focus();showResults('');if(innerWidth<760)setSheet('peek');break;
    case 'setdest':case 'setorig':{const i=+ds.i;route[ds.act==='setdest'?'d':'o']={t:'station',name:S[i].n,lat:S[i].y,lon:S[i].x};
      if(ds.act==='setdest'&&!route.o&&me)route.o={t:'me',name:'Your location',lat:me[0],lon:me[1]};show({v:'route'},'half');calcRoute(true);break}
    case 'clearroute':route={o:null,d:null,stops:[]};calcRoute(false);break;
  }
});
$('#locate').addEventListener('click',()=>locate());
$('#routeBtn').addEventListener('click',()=>{show({v:'route'},'half');if(!route.o&&!me&&navigator.geolocation)locate(()=>{if(!route.o){route.o={t:'me',name:'Your location',lat:me[0],lon:me[1]};calcRoute(false)}})});
let mt;map.on('moveend',()=>{clearTimeout(mt);mt=setTimeout(()=>{if(view.v==='list')render()},120)});
map.on('click',()=>{$('#results').hidden=true;if(innerWidth<760&&sheet.dataset.s!=='peek')setSheet('peek')});

/* ---------- load ---------- */
document.querySelectorAll('.chip').forEach(c=>{if(F.has(c.dataset.f)||C.has(c.dataset.c))c.classList.add('on')});
fetch('stations.json').then(r=>r.json()).then(data=>{
  S=data;
  markers=S.map((s,i)=>L.circleMarker([s.y,s.x],styleFor(i)).on('click',ev=>{L.DomEvent.stopPropagation(ev);openStation(i,false)}));
  const by={};S.forEach(s=>{const k=s.c+'|'+s.r;(by[k]=by[k]||[]).push(s)});
  cities=Object.entries(by).filter(([k])=>!k.startsWith('Unlisted')).map(([k,a])=>({name:k.split('|')[0],r:k.split('|')[1],n:a.length,lat:a.reduce((t,s)=>t+s.y,0)/a.length,lon:a.reduce((t,s)=>t+s.x,0)/a.length,b:L.latLngBounds(a.map(s=>[s.y,s.x]))})).sort((a,b)=>b.n-a.n);
  route.stops=route.stops.filter(i=>i<S.length);
  drawMarkers();render();calcRoute(false);
}).catch(()=>{$('#sheetBody').innerHTML='<p class="empty">Could not load the stations. Check your connection and reload.</p>'});
if('serviceWorker' in navigator&&location.protocol==='https:'){try{navigator.serviceWorker.register('sw.js').catch(()=>{})}catch(e){}}
}
