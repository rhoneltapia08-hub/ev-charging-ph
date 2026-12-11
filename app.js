{
'use strict';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const COL={free:'#0f9d62',paid:'#e39b12',unconfirmed:'#8a96a0'};
const LBL={free:'Free',paid:'Paid',unconfirmed:'Price unconfirmed'};
const store={get(k,d){try{const v=localStorage.getItem('chargeph.'+k);return v?JSON.parse(v):d}catch(e){return d}},set(k,v){try{localStorage.setItem('chargeph.'+k,JSON.stringify(v))}catch(e){}}};
const wide=()=>innerWidth>=760;

let S=[],cities=[],me=null,meMarker=null,view={v:'list'},pickFor=null,placeMarker=null,wpMarkers=[];
const F=new Set(store.get('f',[])),C=new Set(store.get('c',[]));
const pins=new Set(store.get('pins',[]));
let route=store.get('route2',{o:null,d:null,stops:[]}); // o null = start from your current location
let routeGeo=null,routeInfo=null,routeSeq=0,geoFail=false;

/* ---------- geometry ([lat, lon] everywhere inside the app) ---------- */
const R=6371e3,rad=x=>x*Math.PI/180;
function dist(a,b){const dLa=rad(b[0]-a[0]),dLo=rad(b[1]-a[1]);const h=Math.sin(dLa/2)**2+Math.cos(rad(a[0]))*Math.cos(rad(b[0]))*Math.sin(dLo/2)**2;return 2*R*Math.asin(Math.sqrt(h))}
const km=m=>m<950?Math.round(m/10)*10+' m':(m/1000).toFixed(m<20000?1:0)+' km';
const hm=s=>{const h=Math.floor(s/3600),m=Math.round(s%3600/60);return h?`${h} h ${m} min`:`${m} min`};
function alongLine(line,p){
  const k=Math.cos(rad(p[0]))*111320,q=[p[1]*k,p[0]*110540];let best={d:Infinity,s:0},acc=0;
  for(let i=0;i<line.length-1;i++){const a=[line[i][1]*k,line[i][0]*110540],b=[line[i+1][1]*k,line[i+1][0]*110540];
    const vx=b[0]-a[0],vy=b[1]-a[1],L2=vx*vx+vy*vy||1;let t=((q[0]-a[0])*vx+(q[1]-a[1])*vy)/L2;t=Math.max(0,Math.min(1,t));
    const d=Math.hypot(a[0]+t*vx-q[0],a[1]+t*vy-q[1]),seg=Math.sqrt(L2);
    if(d<best.d)best={d,s:acc+t*seg};acc+=seg}
  return best;
}
function bearing(a,b){const y=Math.sin(rad(b[1]-a[1]))*Math.cos(rad(b[0])),x=Math.cos(rad(a[0]))*Math.sin(rad(b[0]))-Math.sin(rad(a[0]))*Math.cos(rad(b[0]))*Math.cos(rad(b[1]-a[1]));return(Math.atan2(y,x)*180/Math.PI+360)%360}
const LL=p=>[p[1],p[0]];

/* ---------- helpers ---------- */
const key=s=>s.n+'|'+s.y+'|'+s.x;
const isPinned=i=>pins.has(key(S[i]));
function match(s,i){
  if(F.has('free')||F.has('paid')){if(!((F.has('free')&&s.t==='free')||(F.has('paid')&&s.t==='paid')))return false}
  if(F.has('dc')&&!s.dc)return false;
  if(F.has('pinned')&&!isPinned(i))return false;
  if(C.size&&!s.k.some(k=>C.has(k)))return false;
  return true;
}
const priceShort=s=>s.t==='free'?'Free':s.pr?s.pr.split(' · ')[0]:s.t==='paid'?'Paid':'No rate';
function toast(t){const el=$('#toast');el.textContent=t;el.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>el.hidden=true,2800)}
function save(){store.set('f',[...F]);store.set('c',[...C]);store.set('pins',[...pins]);store.set('route',route.d?route:null);store.set('route2',route)}
const pad=()=>wide()?{left:430,top:40,right:40,bottom:40}:{top:130,bottom:Math.round(innerHeight*.48),left:20,right:20};
const nopad={top:0,bottom:0,left:0,right:0};

/* ---------- map ---------- */
const RASTER={version:8,sources:{osm:{type:'raster',tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],tileSize:256,maxzoom:19,attribution:'© OpenStreetMap contributors'}},layers:[{id:'osm',type:'raster',source:'osm'}]};
let map,mapReady;
async function initMap(){
  let style=RASTER;
  try{const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),6000);
    const s=await fetch('https://tiles.openfreemap.org/styles/liberty',{signal:ctl.signal}).then(r=>{if(!r.ok)throw 0;return r.json()});clearTimeout(t);style=s}catch(e){}
  try{map=new maplibregl.Map({container:'map',style,center:[122,12.4],zoom:wide()?5:4.6,maxPitch:60,attributionControl:{compact:true},dragRotate:true,touchPitch:true,pitchWithRotate:true})}
  catch(e){$('#map').innerHTML='<p style="padding:140px 20px;text-align:center">This browser can\'t show the map (WebGL is off). Try Chrome or Safari.</p>';throw e}
  map.touchZoomRotate.enableRotation();
  if(wide())map.addControl(new maplibregl.NavigationControl({showCompass:false}),'bottom-right');
  mapReady=new Promise(r=>map.once('load',r));
  await mapReady;
  map.addSource('st',{type:'geojson',data:{type:'FeatureCollection',features:[]}});
  map.addLayer({id:'st',type:'circle',source:'st',paint:{
    'circle-color':['match',['get','t'],'free',COL.free,'paid',COL.paid,COL.unconfirmed],
    'circle-radius':['interpolate',['linear'],['zoom'],5,['case',['get','dc'],5,4],12,['case',['get','dc'],9,7],16,['case',['get','dc'],12,10]],
    'circle-stroke-color':['case',['get','p'],'#0b5cff',['get','dc'],'#1f2328','#ffffff'],
    'circle-stroke-width':['case',['get','p'],3,2],'circle-pitch-alignment':'map'}});
  map.addSource('route',{type:'geojson',data:{type:'FeatureCollection',features:[]}});
  map.addLayer({id:'route-casing',type:'line',source:'route',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':'#0a3fb0','line-width':['interpolate',['linear'],['zoom'],8,6,16,14]}},'st');
  map.addLayer({id:'route-line',type:'line',source:'route',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':'#2f80ff','line-width':['interpolate',['linear'],['zoom'],8,3.5,16,9]}},'st');
  map.on('click',e=>{
    const f=map.queryRenderedFeatures([[e.point.x-14,e.point.y-14],[e.point.x+14,e.point.y+14]],{layers:['st']});
    if(f.length){openStation(f[0].properties.i,false);return}
    $('#results').hidden=true;if(!wide()&&sheet.dataset.s!=='peek'&&!N.on)setSheet('peek');
  });
  map.on('mouseenter','st',()=>map.getCanvas().style.cursor='pointer');map.on('mouseleave','st',()=>map.getCanvas().style.cursor='');
  map.on('rotate',updCompass);map.on('pitch',updCompass);
  let mt;map.on('moveend',()=>{clearTimeout(mt);mt=setTimeout(()=>{if(view.v==='list')render()},150)});
  for(const ev of ['dragstart','rotatestart','pitchstart','zoomstart'])map.on(ev,e=>{if(N.on&&e.originalEvent){N.follow=false;$('#nRecenter').hidden=false}});
}
function drawStations(){
  if(!map||!map.getSource('st'))return;
  map.getSource('st').setData({type:'FeatureCollection',features:S.map((s,i)=>match(s,i)?{type:'Feature',geometry:{type:'Point',coordinates:[s.x,s.y]},properties:{i,t:s.t,dc:!!s.dc,p:isPinned(i)}}:null).filter(Boolean)});
}
function setRouteLine(geo){if(map&&map.getSource('route'))map.getSource('route').setData(geo&&geo.length>1?{type:'Feature',geometry:{type:'LineString',coordinates:geo.map(LL)},properties:{}}:{type:'FeatureCollection',features:[]})}
function htmlMarker(html,ll,opts={}){const el=document.createElement('div');el.innerHTML=html;return new maplibregl.Marker({element:el.firstChild,...opts}).setLngLat(LL(ll)).addTo(map)}

/* ---------- compass: tap to choose N / E / S / W (and heading-up while driving) ---------- */
const DIRS=['N','NE','E','SE','S','SW','W','NW'];
function updCompass(){if(!map)return;const b=map.getBearing();$('#needle').style.transform=`rotate(${-b}deg)`;$('#cdir').textContent=DIRS[Math.round(((b%360)+360)%360/45)%8]}
$('#compass').addEventListener('click',()=>{const m=$('#cmenu');m.hidden=!m.hidden;$('#cHead').hidden=!N.on;$('#cHead').classList.toggle('on',N.on&&N.headUp)});
$('#cmenu').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;$('#cmenu').hidden=true;
  if(b.dataset.b==='head'){N.headUp=true;N.follow=true;$('#nRecenter').hidden=true;if(N.last)camera(N.last);toast('Heading up: the map turns with your car');return}
  const deg=+b.dataset.b;if(N.on)N.headUp=false;map.easeTo({bearing:deg,pitch:deg===0&&!N.on?0:map.getPitch(),duration:500});
  toast({0:'North up',90:'Facing east',180:'Facing south',270:'Facing west'}[deg])});

/* ---------- bottom sheet ---------- */
const sheet=$('#sheet');
function setSheet(s){sheet.dataset.s=s}
(()=>{let y0=null,t0=0,h=0,start=0;const g=$('#grab');
 const cur=()=>new DOMMatrix(getComputedStyle(sheet).transform).m42;
 g.addEventListener('pointerdown',e=>{y0=e.clientY;start=cur();h=sheet.offsetHeight;t0=Date.now();sheet.classList.add('drag');g.setPointerCapture(e.pointerId)});
 g.addEventListener('pointermove',e=>{if(y0===null)return;sheet.style.transform=`translateY(${Math.max(0,Math.min(h-60,start+e.clientY-y0))}px)`});
 g.addEventListener('pointerup',e=>{if(y0===null)return;const dy=e.clientY-y0,y=cur();sheet.classList.remove('drag');sheet.style.transform='';y0=null;
  if(Math.abs(dy)<6&&Date.now()-t0<300){setSheet({peek:'half',half:'full',full:'peek'}[sheet.dataset.s]);return}
  const pos=[['full',0],['half',innerHeight*.44],['peek',h-150]];pos.sort((a,b)=>Math.abs(a[1]-y)-Math.abs(b[1]-y));setSheet(pos[0][0])});
})();

/* ---------- views ---------- */
function show(v,s){view=v;render();if(s)setSheet(s)}
function render(){const b=$('#sheetBody');
  b.innerHTML=view.v==='detail'?detailHTML(view.i):view.v==='route'?routeHTML():view.v==='place'?placeHTML(view.p):listHTML();b.scrollTop=0}
function ref(){if(me)return me;if(!map)return[12.4,122];const c=map.getCenter();return[c.lat,c.lng]}
function inView(){if(!map)return[];const bd=map.getBounds(),r=ref();
  return S.map((s,i)=>i).filter(i=>match(S[i],i)&&bd.contains([S[i].x,S[i].y])).map(i=>({i,d:dist(r,[S[i].y,S[i].x])})).sort((a,b)=>a.d-b.d)}
function near(p,n){return S.map((s,i)=>({i,d:dist(p,[s.y,s.x])})).filter(x=>match(S[x.i],x.i)).sort((a,b)=>a.d-b.d).slice(0,n)}
const stRow=(i,d)=>{const s=S[i];return `<button class="st" data-open="${i}"><i class="dot ${s.t}"></i><b>${isPinned(i)?'★ ':''}${esc(s.n)}</b><span class="pr">${esc(priceShort(s))}</span><span class="mut">${d!=null?km(d)+' · ':''}${esc(s.c)} · ${esc(s.o||'Independent')}${s.dc?' · ⚡ DC':''}</span></button>`};
function listHTML(){
  const L=inView(),n=L.length,nf=L.filter(x=>S[x.i].t==='free').length;
  return `<div class="row between"><div><h2>${n?n+' charger'+(n>1?'s':'')+' here':'No chargers here'}</h2><div class="mut">${n?`${nf} free · nearest to ${me?'you':'the map centre'} first`:'Move the map, search a city or clear filters.'}</div></div>${F.size||C.size?'<button class="btn sm" data-act="clearf">Clear filters</button>':''}</div>`
  +(n?L.slice(0,60).map(x=>stRow(x.i,x.d)).join('')+(n>60?'<p class="mut">Showing the 60 closest. Zoom in to see the rest.</p>':''):'<p class="empty">Try zooming out, or search a city such as Cebu or Davao.</p>')
  +'<p class="src" style="margin-top:16px">Data: DOE EVCS Locator (June 2026), Open Charge Map, operator sites, compiled by Expressway.ph. "Unconfirmed" means no rate was listed. Map © OpenStreetMap contributors, OpenFreeMap.</p>';
}
function detailHTML(i){
  const s=S[i],p=isPinned(i),inR=route.stops.includes(i),d=me?dist(me,[s.y,s.x]):null;
  const pr=s.t==='free'?'Free':s.pr||(s.t==='paid'?'Paid, rate not listed':'Price not confirmed');
  return `<div class="row between"><div class="row"><span class="tag ${s.t}">${LBL[s.t]}</span>${s.dc?'<span class="tag dc">⚡ DC fast</span>':''}</div><button class="back" data-act="back" aria-label="Close">✕</button></div>
  <h2 style="margin-top:8px">${esc(s.n)}</h2><div class="mut">${esc(s.a)}${s.a?', ':''}${esc(s.c)}${d!=null?' · '+km(d)+' away':''}</div>
  <div class="price">${esc(pr)}</div>${s.no?`<div class="note">${esc(s.no)}</div>`:''}
  <div class="acts">
   <button class="act pri" data-act="go" data-i="${i}"><span class="i">➤</span>Go now</button>
   <button class="act" data-act="dirs" data-i="${i}"><span class="i">↱</span>Directions</button>
   <button class="act ${p?'on':''}" data-pin="${i}"><span class="i">${p?'★':'☆'}</span>${p?'Pinned':'Pin'}</button>
   <button class="act ${inR?'on':''}" data-addstop="${i}"><span class="i">${inR?'✓':'＋'}</span>${inR?'Stop added':'Add stop'}</button>
  </div>
  <dl>${s.o?`<dt>Operator</dt><dd>${esc(s.o)}</dd>`:''}<dt>Connectors</dt><dd>${esc(s.k.join(', ')||'Not listed')}</dd>${s.kw?`<dt>Power</dt><dd>${esc(s.kw)} kW</dd>`:''}<dt>Charge points</dt><dd>${esc(s.np)}</dd><dt>Region</dt><dd>${esc(s.r)}</dd></dl>
  <p class="src">Source: <a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.s)}</a>. Check the operator's app before you go.</p>`;
}
function placeHTML(p){
  const nb=near([p.lat,p.lon],6);
  return `<div class="row between"><div><h2>${esc(p.name)}</h2>${p.sub?`<div class="mut">${esc(p.sub)}</div>`:''}</div><button class="back" data-act="back" aria-label="Close">✕</button></div>
  <div class="row" style="margin:14px 0"><button class="btn pri" data-act="goplace">➤ Go now</button><button class="btn" data-act="dirsplace">↱ Directions</button></div>
  <h3 style="margin:14px 0 0;font-size:15px">Chargers near here</h3>${nb.map(x=>stRow(x.i,x.d)).join('')}`;
}
function fromLabel(){return route.o?route.o.name:'Your location'}
function routeHTML(){
  const d=route.d;
  const ctl=k=>`<button data-mv="${k}" data-dir="-1" aria-label="Move up" ${k?'':'disabled'}>↑</button><button data-mv="${k}" data-dir="1" aria-label="Move down" ${k<route.stops.length-1?'':'disabled'}>↓</button><button data-rm="${k}" aria-label="Remove stop">✕</button>`;
  let h=`<div class="row between"><h2>${d?'Your trip':'Where to?'}</h2><button class="back" data-act="back" aria-label="Close">✕</button></div><ul class="stops">
   <li class="stop o"><span class="n">◎</span><div><b>${esc(fromLabel())}</b>${route.o?'':'<div class="mut">Start</div>'}</div><div class="ctl"><button class="lnk" data-act="pick" data-for="o">${route.o?'Use my location':'Change'}</button></div></li>`;
  route.stops.forEach((i,k)=>{const s=S[i];h+=`<li class="stop c"><span class="n">${k+1}</span><div><b>${esc(s.n)}</b><div class="mut">Charging stop · ${esc(priceShort(s))}${s.dc?' · ⚡ DC':''}</div></div><div class="ctl">${ctl(k)}</div></li>`});
  h+=d?`<li class="stop d"><span class="n">⚑</span><div><b>${esc(d.name)}</b><div class="mut">Destination</div></div><div class="ctl"><button class="lnk" data-act="pick" data-for="d">Change</button></div></li>`
      :`<li class="stop d"><span class="n">⚑</span><button class="pick" data-act="pick" data-for="d">Search a destination</button><span></span></li>`;
  h+='</ul>';
  if(!d)return h+'<p class="mut">Type a city, place or charger. You can also tap any charger on the map and choose Directions.</p>';
  if(routeInfo)h+=`<div class="sum"><b>${hm(routeInfo.t)}</b><span>${km(routeInfo.m)}${routeInfo.approx?' in a straight line (road route not available right now)':''}</span></div>`;
  else h+=`<p class="mut">${!route.o&&!me?(geoFail?'Your location is off. Turn on location for this site, or tap Change next to the start to pick one.':'Finding your location…'):'Working out the route…'}</p>`;
  h+=`<div class="row" style="margin:10px 0"><button class="btn pri big" data-act="startnav">➤ Start</button>${routeInfo&&!routeInfo.approx?'<button class="btn" data-act="simnav">Preview drive</button>':''}<button class="btn" data-act="addstopsearch">＋ Add stop</button></div>`;
  const sg=suggestions();
  if(routeInfo)h+=`<div class="sug"><b>Chargers along the way</b><div class="mut">Within 3 km of your road${F.size||C.size?', matching your filters':''}. Tap ＋ to add a stop.</div>`+
    (sg.length?sg.map(x=>`<div class="row between" style="padding:8px 0;border-top:1px solid var(--line);flex-wrap:nowrap"><button class="st" style="border:0;padding:0" data-open="${x.i}"><i class="dot ${S[x.i].t}"></i><b>${esc(S[x.i].n)}</b><span class="pr">${esc(priceShort(S[x.i]))}</span><span class="mut">${km(x.s)} into the trip · ${esc(S[x.i].c)}${S[x.i].dc?' · ⚡ DC':''}</span></button><button class="btn sm" data-addstop="${x.i}" aria-label="Add stop">＋</button></div>`).join(''):'<p class="mut">None found near this route. Try clearing filters.</p>')+'</div>';
  return h+`<button class="btn sm" data-act="clearroute" style="margin-top:8px">Clear trip</button>`;
}
const origin=()=>route.o?[route.o.lat,route.o.lon]:me;
function pts(){const a=[],o=origin();if(o)a.push(o);route.stops.forEach(i=>a.push([S[i].y,S[i].x]));if(route.d)a.push([route.d.lat,route.d.lon]);return a}
function suggestions(){
  const line=routeGeo||pts();if(line.length<2)return[];
  const out=[];S.forEach((s,i)=>{if(route.stops.includes(i)||!match(s,i))return;const a=alongLine(line,[s.y,s.x]);if(a.d<3000)out.push({i,s:a.s,d:a.d})});
  out.sort((a,b)=>a.s-b.s);if(out.length<=10)return out;
  const total=out[out.length-1].s||1,pick=[];
  for(let k=0;k<10;k++){const seg=out.filter(x=>x.s>=total*k/10&&x.s<=total*(k+1)/10);if(!seg.length)continue;seg.sort((a,b)=>(S[b.i].dc-S[a.i].dc)||(a.d-b.d));pick.push(seg[0])}
  return pick;
}
function sortStops(){const line=routeGeo||pts();if(line.length<2)return;route.stops.sort((a,b)=>alongLine(line,[S[a].y,S[a].x]).s-alongLine(line,[S[b].y,S[b].x]).s)}

/* ---------- routing ---------- */
const MAN=st=>{const m=st.maneuver,mod=m.modifier||'',nm=st.name||st.ref||'',onto=nm?' onto '+nm:'';
  const dir={left:'left',right:'right','slight left':'slightly left','slight right':'slightly right','sharp left':'sharp left','sharp right':'sharp right',uturn:'around',straight:'straight'}[mod]||mod;
  const side=mod.includes('left')?' on the left':mod.includes('right')?' on the right':'';let t;
  switch(m.type){case 'depart':t='Head out'+(nm?' on '+nm:'');break;case 'arrive':t='Arrive at your stop';break;
   case 'turn':case 'end of road':t=(m.type==='end of road'?'At the end of the road, turn ':'Turn ')+dir+onto;if(mod==='uturn')t='Make a U-turn'+onto;if(mod==='straight')t='Go straight'+onto;break;
   case 'merge':t='Merge'+(side?(mod.includes('left')?' left':' right'):'')+onto;break;
   case 'on ramp':t='Take the ramp'+side+onto;break;case 'off ramp':t='Take the exit'+side+onto;break;
   case 'fork':t='Keep '+(mod.includes('left')?'left':'right')+' at the fork'+onto;break;
   case 'roundabout':case 'rotary':case 'roundabout turn':t='At the roundabout, take the '+(['','1st','2nd','3rd','4th','5th','6th'][m.exit]||(m.exit||'')+'th')+' exit'+onto;break;
   default:t=(mod&&mod!=='straight'?'Bear '+dir:'Continue')+onto}
  const ic=m.type==='arrive'?'⚑':m.type==='roundabout'||m.type==='rotary'?'↻':{left:'←',right:'→','slight left':'↖','slight right':'↗','sharp left':'↰','sharp right':'↱',uturn:'↶'}[mod]||'↑';
  return{t:t.replace(/\s+/g,' ').trim(),ic}};
async function fetchRoute(p,steps){
  const u='https://router.project-osrm.org/route/v1/driving/'+p.map(a=>a[1].toFixed(5)+','+a[0].toFixed(5)).join(';')+'?overview=full&geometries=geojson'+(steps?'&steps=true':'');
  const ctl=new AbortController(),to=setTimeout(()=>ctl.abort(),12000);
  const j=await fetch(u,{signal:ctl.signal}).then(r=>r.json()).finally(()=>clearTimeout(to));
  if(j.code!=='Ok')throw new Error(j.code);
  const r=j.routes[0],out={geo:r.geometry.coordinates.map(c=>[c[1],c[0]]),m:r.distance,t:r.duration,steps:[],legEnds:[]};
  if(steps){let cum=0;r.legs.forEach(l=>{l.steps.forEach(st=>{const x=MAN(st);out.steps.push({cum,len:st.distance,t:x.t,ic:x.ic,type:st.maneuver.type});cum+=st.distance});out.legEnds.push(cum)})}
  return out;
}
function drawWaypoints(){
  wpMarkers.forEach(m=>m.remove());wpMarkers=[];if(!map)return;
  if(route.o)wpMarkers.push(htmlMarker('<div class="wp o">A</div>',[route.o.lat,route.o.lon]));
  route.stops.forEach((i,k)=>wpMarkers.push(htmlMarker(`<div class="wp c">${k+1}</div>`,[S[i].y,S[i].x])));
  if(route.d)wpMarkers.push(htmlMarker('<div class="wp d">⚑</div>',[route.d.lat,route.d.lon]));
}
async function calcRoute(fit){
  routeInfo=null;routeGeo=null;setRouteLine(null);drawWaypoints();save();
  if(!route.d){if(view.v==='route')render();return}
  if(!origin()){if(view.v==='route')render();locate(()=>calcRoute(fit),true);return}
  const seq=++routeSeq,p=pts();if(view.v==='route')render();
  try{const r=await fetchRoute(p,false);if(seq!==routeSeq)return;routeGeo=r.geo;routeInfo={m:r.m,t:r.t}}
  catch(e){if(seq!==routeSeq)return;let m=0;for(let i=0;i<p.length-1;i++)m+=dist(p[i],p[i+1]);routeInfo={m,t:m/1000/45*3600,approx:true}}
  setRouteLine(routeGeo||p);
  if(fit&&map){const b=new maplibregl.LngLatBounds();(routeGeo||p).forEach(x=>b.extend(LL(x)));map.fitBounds(b,{padding:pad(),bearing:0,pitch:0,duration:700,maxZoom:15})}
  if(view.v==='route')render();
}
function setDest(p){route.d=p;if(view.v!=='route')show({v:'route'},'half');calcRoute(true)}

/* ---------- search ---------- */
let qt,nomSeq=0;
function searchLocal(q){q=q.toLowerCase();
  return{cs:cities.filter(c=>c.name.toLowerCase().includes(q)).slice(0,5),ss:S.map((s,i)=>i).filter(i=>(S[i].n+' '+S[i].o+' '+S[i].a).toLowerCase().includes(q)).slice(0,8)}}
function showResults(q,places){
  const r=$('#results');if(!q&&!pickFor){r.hidden=true;return}
  const {cs,ss}=q?searchLocal(q):{cs:[],ss:[]};let h='';
  if(pickFor==='o')h+=`<button class="res" data-pickme="1"><span class="ic">◎</span><span><b>Your location</b><small>Start from where you are</small></span></button>`;
  h+=cs.map(c=>`<button class="res" data-city="${esc(c.name)}"><span class="ic">🏙</span><span><b>${esc(c.name)}</b><small>${c.n} charger${c.n>1?'s':''} · ${esc(c.r)}</small></span></button>`).join('');
  h+=ss.map(i=>`<button class="res" data-open="${i}"><span class="ic"><i class="dot ${S[i].t}"></i></span><span><b>${esc(S[i].n)}</b><small>${esc(priceShort(S[i]))} · ${esc(S[i].c)}</small></span></button>`).join('');
  h+=(places||[]).map(p=>`<button class="res" data-place="${esc(p.lat)},${esc(p.lon)}" data-name="${esc(p.name)}" data-sub="${esc(p.sub)}"><span class="ic">📍</span><span><b>${esc(p.name)}</b><small>${esc(p.sub)}</small></span></button>`).join('');
  if(!h&&q)h='<div class="res mut">Searching…</div>';
  r.innerHTML=h;r.hidden=!h;
}
async function nominatim(q){const seq=++nomSeq;
  try{const j=await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=ph&limit=5&q=${encodeURIComponent(q)}`).then(r=>r.json());
    if(seq!==nomSeq||$('#q').value.trim()!==q)return;
    showResults(q,j.map(p=>{const a=p.display_name.split(', ');return{lat:+p.lat,lon:+p.lon,name:a[0],sub:a.slice(1,3).join(', ')}}))}catch(e){}}
$('#q').addEventListener('input',e=>{const q=e.target.value.trim();$('#qx').hidden=!q;showResults(q);clearTimeout(qt);if(q.length>2)qt=setTimeout(()=>nominatim(q),500)});
$('#q').addEventListener('focus',()=>showResults($('#q').value.trim()));
$('#qx').addEventListener('click',()=>{$('#q').value='';$('#qx').hidden=true;endPick();showResults('')});
function endSearch(){$('#q').value='';$('#qx').hidden=true;$('#results').hidden=true;$('#q').blur()}
function endPick(){pickFor=null;$('#q').placeholder='EV ARCA Charge: search a city or charger'}
function startPick(f){pickFor=f;$('#q').placeholder=f==='o'?'Search a start point':f==='stop'?'Search a charger to add':'Where to?';$('#q').value='';$('#q').focus();showResults('');if(!wide())setSheet('peek')}
function choosePoint(p){const f=pickFor;endPick();endSearch();
  if(f==='o'){route.o=p}else if(f==='stop'&&p.i!=null){if(!route.stops.includes(p.i))route.stops.push(p.i);sortStops()}else route.d=p;
  show({v:'route'},'half');calcRoute(true)}

/* ---------- location ---------- */
function locate(then,quiet){
  if(!navigator.geolocation){if(!quiet)toast("Location isn't available on this device");return}
  $('#locate').classList.add('on');
  navigator.geolocation.getCurrentPosition(pos=>{geoFail=false;me=[pos.coords.latitude,pos.coords.longitude];
    if(!meMarker)meMarker=htmlMarker('<div class="me"></div>',me);else meMarker.setLngLat(LL(me));
    if(then)then();else map.flyTo({center:LL(me),zoom:14,padding:pad(),duration:700})
  },()=>{geoFail=true;$('#locate').classList.remove('on');if(view.v==='route')render();toast("Couldn't get your location. Allow location access for this site, or tap Change to pick a start.")},{enableHighAccuracy:true,timeout:10000,maximumAge:30000});
}

/* ---------- actions ---------- */
function openStation(i,fly=true){
  if(pickFor){choosePoint(pickFor==='stop'?{i}:{t:'station',name:S[i].n,lat:S[i].y,lon:S[i].x});return}
  endSearch();show({v:'detail',i},'half');
  if(fly)map.flyTo({center:[S[i].x,S[i].y],zoom:Math.max(map.getZoom(),15),padding:pad(),duration:700});
}
const stPoint=i=>({t:'station',name:S[i].n,lat:S[i].y,lon:S[i].x});
document.addEventListener('click',e=>{
  const t=e.target.closest('button,[data-open]');if(!t||t.closest('#cmenu,#nav'))return;
  const ds=t.dataset;
  if(ds.open!=null){e.preventDefault();openStation(+ds.open);return}
  if(ds.f){F.has(ds.f)?F.delete(ds.f):F.add(ds.f);t.classList.toggle('on');save();drawStations();render();return}
  if(ds.c){C.has(ds.c)?C.delete(ds.c):C.add(ds.c);t.classList.toggle('on');save();drawStations();render();return}
  if(ds.pin!=null){const k=key(S[+ds.pin]);pins.has(k)?pins.delete(k):(pins.add(k),toast('Pinned. Find it with the ★ Pinned filter.'));save();drawStations();render();return}
  if(ds.addstop!=null){const i=+ds.addstop,k=route.stops.indexOf(i);
    if(k>=0){route.stops.splice(k,1);toast('Stop removed')}else{route.stops.push(i);sortStops();toast(route.d?'Charging stop added':'Stop added. Now choose where you are going.')}
    show({v:'route'},'half');if(!route.d)startPick('d');calcRoute(false);return}
  if(ds.mv!=null){const k=+ds.mv,j=k+ +ds.dir;[route.stops[k],route.stops[j]]=[route.stops[j],route.stops[k]];calcRoute(false);return}
  if(ds.rm!=null){route.stops.splice(+ds.rm,1);calcRoute(false);return}
  if(ds.city){const c=cities.find(x=>x.name===ds.city);const p={t:'place',name:c.name,sub:c.r,lat:c.lat,lon:c.lon};
    if(pickFor){choosePoint(p);return}
    endSearch();map.fitBounds([[c.b[1],c.b[0]],[c.b[3],c.b[2]]],{padding:pad(),maxZoom:14,duration:700});show({v:'place',p},'half');return}
  if(ds.place){const [lat,lon]=ds.place.split(',').map(Number);const p={t:'place',name:ds.name,sub:ds.sub,lat,lon};
    if(pickFor){choosePoint(p);return}
    endSearch();if(placeMarker)placeMarker.remove();placeMarker=htmlMarker('<div class="wp d">●</div>',[lat,lon]);
    map.flyTo({center:[lon,lat],zoom:14,padding:pad(),duration:700});show({v:'place',p},'half');return}
  if(ds.pickme){endPick();endSearch();route.o=null;show({v:'route'},'half');calcRoute(true);return}
  switch(ds.act){
    case 'back':if(view.v==='route'||view.v==='place'){}show({v:'list'},'peek');break;
    case 'clearf':F.clear();C.clear();document.querySelectorAll('.chip.on').forEach(c=>c.classList.remove('on'));save();drawStations();render();break;
    case 'pick':if(ds.for==='o'&&route.o){route.o=null;calcRoute(true);break}startPick(ds.for);break;
    case 'addstopsearch':startPick('stop');break;
    case 'go':route={o:null,d:stPoint(+ds.i),stops:[]};startNav(false);break;
    case 'dirs':setDest(stPoint(+ds.i));break;
    case 'goplace':route={o:null,d:{...view.p},stops:[]};startNav(false);break;
    case 'dirsplace':setDest({...view.p});break;
    case 'startnav':startNav(false);break;
    case 'simnav':startNav(true);break;
    case 'clearroute':route={o:null,d:null,stops:[]};calcRoute(false);break;
  }
});
$('#locate').addEventListener('click',()=>locate());
$('#routeBtn').addEventListener('click',()=>{show({v:'route'},'half');if(!me)locate(()=>{if(route.d)calcRoute(true)},true);if(!route.d)startPick('d')});

/* ---------- in-app turn-by-turn navigation ---------- */
const N={on:false,sim:false,watch:null,timer:null,r:null,s:0,off:0,rerouting:false,follow:true,headUp:true,spoken:new Set(),left:[],dest:null,marker:null,done:null,wake:null,last:null,head:0,passed:0};
let muted=store.get('mute',false);
const setMute=()=>{$('#nMute').textContent=muted?'🔇':'🔊';$('#nMute').setAttribute('aria-pressed',String(!muted))};setMute();
$('#nMute').addEventListener('click',()=>{muted=!muted;store.set('mute',muted);setMute();if(muted&&window.speechSynthesis)speechSynthesis.cancel();else say('Voice guidance on')});
$('#nEnd').addEventListener('click',()=>endNav());
$('#nRecenter').addEventListener('click',()=>{N.follow=true;$('#nRecenter').hidden=true;if(N.last)camera(N.last)});
function say(t){if(muted||!window.speechSynthesis)return;try{speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(t);u.lang='en-US';speechSynthesis.speak(u)}catch(e){}}
async function keepAwake(){try{if('wakeLock' in navigator&&!N.wake){N.wake=await navigator.wakeLock.request('screen');N.wake.addEventListener('release',()=>N.wake=null)}}catch(e){}}
document.addEventListener('visibilitychange',()=>{if(N.on&&document.visibilityState==='visible')keepAwake()});
const fmtD=m=>m<1000?(m<100?Math.round(m/10)*10:Math.round(m/50)*50)+' m':(m/1000).toFixed(m<10000?1:0)+' km';
const clock=d=>d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const sayD=m=>m<1000?(Math.round(m/50)*50||50)+' meters':(m/1000).toFixed(1).replace('.0','')+' kilometers';
function pointAt(line,s){let acc=0;for(let i=0;i<line.length-1;i++){const d=dist(line[i],line[i+1]);if(acc+d>=s){const t=(s-acc)/(d||1);return[line[i][0]+t*(line[i+1][0]-line[i][0]),line[i][1]+t*(line[i+1][1]-line[i][1]),bearing(line[i],line[i+1])]}acc+=d}const l=line[line.length-1];return[l[0],l[1],0]}
function camera(p){map.easeTo({center:LL(p),zoom:17,bearing:N.headUp?N.head:0,pitch:N.headUp?55:0,padding:{top:Math.round(innerHeight*.42),bottom:90,left:0,right:0},duration:900,essential:true})}
const navPoints=from=>[from,...N.left.map(i=>[S[i].y,S[i].x]),[N.dest.lat,N.dest.lon]];
async function startNav(sim){
  if(!route.d){startPick('d');return}
  const go=async from=>{
    N.sim=sim;N.left=route.stops.slice();N.dest=route.d;
    toast(sim?'Preview drive: the trip plays on screen':'Getting directions…');
    try{N.r=await fetchRoute(navPoints(from),true)}catch(e){toast('Navigation needs an internet connection to the routing service. Try again in a moment.');return}
    Object.assign(N,{on:true,passed:0,s:0,off:0,spoken:new Set(),follow:true,headUp:true,done:null,head:N.r.geo.length>1?bearing(N.r.geo[0],N.r.geo[1]):0,last:null});
    document.body.classList.add('navigating');$('#nav').hidden=false;$('#nRecenter').hidden=true;$('#cmenu').hidden=true;
    wpMarkers.forEach(m=>m.remove());drawWaypoints();setRouteLine(N.r.geo);
    if(!N.marker){const el=document.createElement('div');el.className='car';el.innerHTML='<svg viewBox="0 0 24 24"><path d="M12 2l7 19-7-4-7 4z"/></svg>';N.marker=new maplibregl.Marker({element:el,rotationAlignment:'map',pitchAlignment:'map'})}
    N.marker.setLngLat(LL(from)).setRotation(N.head).addTo(map);
    keepAwake();
    const first=N.r.steps[1]||N.r.steps[0];
    say(`Starting navigation to ${N.dest.name}. ${hm(N.r.t)}, ${sayD(N.r.m)}. ${first?first.t:''}`);
    onFix(from,N.head,true);
    if(sim){let s=0;const step=()=>{if(!N.on||N.done)return;s+=Math.max(25,Math.min(120,N.r.m/400));const p=pointAt(N.r.geo,s);onFix([p[0],p[1]],p[2]);N.timer=setTimeout(step,900)};N.timer=setTimeout(step,1500)}
    else N.watch=navigator.geolocation.watchPosition(pos=>onFix([pos.coords.latitude,pos.coords.longitude],pos.coords.heading),()=>toast('Lost GPS signal. It will reconnect.'),{enableHighAccuracy:true,maximumAge:1000,timeout:20000});
  };
  if(sim){const p=origin();if(!p){locate(()=>startNav(true));return}go(p);return}
  if(!navigator.geolocation){toast("Navigation needs your phone's location");return}
  locate(()=>{if(route.o){toast('Driving starts from where you are now');route.o=null;save()}go(me)});
}
function onFix(p,heading,first){
  if(!N.on||N.done)return;
  if(heading==null||isNaN(heading)||heading===0&&N.last)heading=N.last&&dist(N.last,p)>4?bearing(N.last,p):N.head;
  N.head=heading;N.last=p;if(!N.sim){me=p;if(meMarker)meMarker.setLngLat(LL(p))}
  N.marker.setLngLat(LL(p)).setRotation(heading);
  if(N.follow)camera(p);
  const a=alongLine(N.r.geo,p);
  if(a.d>60&&!N.sim){if(++N.off>=3&&!N.rerouting)reroute(p)}else{N.off=0;N.s=Math.max(N.s-30,a.s)}
  if(N.left.length&&dist(p,[S[N.left[0]].y,S[N.left[0]].x])<70){const i=N.left.shift();N.passed++;say(`You've reached your charging stop, ${S[i].n}.`);toast('Charging stop reached: '+S[i].n)}
  if(!first&&(dist(p,[N.dest.lat,N.dest.lon])<40||N.s>N.r.m-25)){arrive();return}
  update();
}
function update(){
  const s=N.s,st=N.r.steps,passedArrive=x=>x.type==='arrive'&&N.r.legEnds.findIndex(e=>Math.abs(e-x.cum)<2)<N.passed;
  let k=st.findIndex(x=>x.cum>s+5&&x.type!=='depart'&&!passedArrive(x));if(k<0)k=st.length-1;
  const nx=st[k],d=Math.max(0,nx.cum-s);
  $('#nIc').textContent=nx.ic;$('#nDist').textContent=fmtD(d);$('#nInst').textContent=nx.t;
  const after=st.slice(k+1).find(x=>!passedArrive(x));$('#nThen').textContent=after&&after.cum-nx.cum<150?'Then '+after.ic+' '+after.t:'';
  const rem=Math.max(0,N.r.m-s),t=N.r.t*rem/N.r.m;
  $('#nEta').textContent=clock(new Date(Date.now()+t*1000));$('#nRem').textContent=`${hm(t)} · ${fmtD(rem)}`;
  const ns=N.left[0],sEl=$('#nStop');
  if(ns!=null){sEl.hidden=false;sEl.innerHTML=`<i class="dot ${S[ns].t}"></i> Next charge: <b>${esc(S[ns].n)}</b> · ${fmtD(Math.max(0,alongLine(N.r.geo,[S[ns].y,S[ns].x]).s-s))}`}else sEl.hidden=true;
  const prevLen=k>0?st[k].cum-st[k-1].cum:9999;
  if(d<=600&&d>250&&prevLen>800&&!N.spoken.has(k+'f')){N.spoken.add(k+'f');say(`In ${sayD(d)}, ${nx.t}`)}
  if(d<=90&&!N.spoken.has(k+'n')){N.spoken.add(k+'n');say(nx.t)}
}
async function reroute(p){
  N.rerouting=true;toast('Rerouting…');say('Rerouting');
  try{N.r=await fetchRoute(navPoints(p),true);Object.assign(N,{passed:0,s:0,off:0,spoken:new Set()});setRouteLine(N.r.geo);update()}catch(e){toast("Couldn't reroute. Check your connection.")}
  N.rerouting=false;
}
function arrive(){
  N.done=true;clearTimeout(N.timer);
  $('#nIc').textContent='⚑';$('#nDist').textContent='Arrived';$('#nInst').textContent=N.dest.name;$('#nThen').textContent='';$('#nRem').textContent='Tap End to finish';$('#nEta').textContent='You have arrived';$('#nStop').hidden=true;
  say(`You have arrived at ${N.dest.name}`);
}
function endNav(){
  N.on=false;N.done=null;clearTimeout(N.timer);if(N.watch!=null)navigator.geolocation.clearWatch(N.watch);N.watch=null;
  if(N.wake){N.wake.release().catch(()=>{});N.wake=null}
  if(window.speechSynthesis)speechSynthesis.cancel();
  if(N.marker)N.marker.remove();
  document.body.classList.remove('navigating');$('#nav').hidden=true;$('#cmenu').hidden=true;
  map.easeTo({pitch:0,bearing:0,padding:nopad,duration:400});
  show({v:'route'},'half');calcRoute(true);
}

/* ---------- install as an app ---------- */
let installEvt=null;
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const isIOS=/iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const ib=$('#installBtn');
if(!standalone()&&isIOS)ib.hidden=false;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvt=e;if(!standalone())ib.hidden=false});
window.addEventListener('appinstalled',()=>{ib.hidden=true;installEvt=null;toast('EV ARCA Charge is installed. Open it from your home screen.')});
ib.addEventListener('click',async()=>{
  if(installEvt){installEvt.prompt();const c=await installEvt.userChoice.catch(()=>null);if(c&&c.outcome==='accepted')ib.hidden=true;installEvt=null;return}
  $('#sheetBody').innerHTML=`<div class="row between"><h2>Install EV ARCA Charge</h2><button class="back" data-act="back" aria-label="Close">✕</button></div>
  ${isIOS?'<ol style="padding-left:20px;line-height:1.9"><li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button at the bottom.</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>'
  :'<ol style="padding-left:20px;line-height:1.9"><li>Open this page in <b>Chrome</b>.</li><li>Tap the <b>⋮</b> menu at the top right.</li><li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li></ol>'}
  <p class="mut">The app then opens full screen from its own icon.</p>`;setSheet('half');
});

/* ---------- load ---------- */
document.querySelectorAll('.chip').forEach(c=>{if(F.has(c.dataset.f)||C.has(c.dataset.c))c.classList.add('on')});
render();
Promise.all([initMap(),fetch('stations.json').then(r=>r.json())]).then(([,data])=>{
  S=data;
  const by={};S.forEach(s=>{const k=s.c+'|'+s.r;(by[k]=by[k]||[]).push(s)});
  cities=Object.entries(by).filter(([k])=>!k.startsWith('Unlisted')).map(([k,a])=>({name:k.split('|')[0],r:k.split('|')[1],n:a.length,lat:a.reduce((t,s)=>t+s.y,0)/a.length,lon:a.reduce((t,s)=>t+s.x,0)/a.length,
    b:[Math.min(...a.map(s=>s.y)),Math.min(...a.map(s=>s.x)),Math.max(...a.map(s=>s.y)),Math.max(...a.map(s=>s.x))]})).sort((a,b)=>b.n-a.n);
  route.stops=route.stops.filter(i=>i<S.length);
  drawStations();updCompass();render();
  locate(()=>{if(route.d)calcRoute(false);render()},true);
  if(route.d)calcRoute(false);
}).catch(e=>{console.error(e);$('#sheetBody').innerHTML='<p class="empty">Could not load the map or stations. Check your connection and reload.</p>'});
if('serviceWorker' in navigator&&location.protocol==='https:'){try{navigator.serviceWorker.register('sw.js').catch(()=>{})}catch(e){}}
}
