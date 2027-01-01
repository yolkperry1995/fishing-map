'use strict';
/* 苏州钓鱼地图：坐标统一存 GCJ-02（高德坐标系），地图底图高德瓦片免 Key。
   共享数据走 Supabase 免费层 REST（config.js 填项目 URL + anon key）；
   未配置或接口不可用时自动降级 localStorage 本地模式。 */
const SUZHOU = { lat: 31.30, lon: 120.58 };
let spots = [], markers = [], picked = null, addMode = false, shared = false;

const map = L.map('map').setView([31.32, 120.62], 11);
L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
  { subdomains: ['1','2','3','4'], maxZoom: 18, attribution: '© 高德地图' }).addTo(map);
let pickMarker = null;

function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
/* WGS-84 -> GCJ-02 */
function wgs2gcj(lat, lon){
  const a=6378245.0, ee=0.00669342162296594323;
  const tLat=(x,y)=>{let r=-100+2*x+3*y+0.2*y*y+0.1*x*y+0.2*Math.sqrt(Math.abs(x));
    r+=(20*Math.sin(6*x*Math.PI)+20*Math.sin(2*x*Math.PI))*2/3;
    r+=(20*Math.sin(y*Math.PI)+40*Math.sin(y/3*Math.PI))*2/3;
    r+=(160*Math.sin(y/12*Math.PI)+320*Math.sin(y*Math.PI/30))*2/3;return r;};
  const tLon=(x,y)=>{let r=300+x+2*y+0.1*x*x+0.1*x*y+0.1*Math.sqrt(Math.abs(x));
    r+=(20*Math.sin(6*x*Math.PI)+20*Math.sin(2*x*Math.PI))*2/3;
    r+=(20*Math.sin(x*Math.PI)+40*Math.sin(x/3*Math.PI))*2/3;
    r+=(150*Math.sin(x/12*Math.PI)+300*Math.sin(x/30*Math.PI))*2/3;return r;};
  let dLat=tLat(lon-105,lat-35), dLon=tLon(lon-105,lat-35);
  const rad=lat/180*Math.PI; let magic=Math.sin(rad); magic=1-ee*magic*magic;
  const sq=Math.sqrt(magic);
  dLat=(dLat*180)/((a*(1-ee))/(magic*sq)*Math.PI);
  dLon=(dLon*180)/(a/sq*Math.cos(rad)*Math.PI);
  return {lat:lat+dLat, lon:lon+dLon};
}
async function sha256(s){
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
}

/* ---------- 数据层 ---------- */
const LS_KEY='fishing-spots-local';
const CFG=window.FISHING_CONFIG||{};
const SB=(CFG.supabaseUrl&&CFG.supabaseAnonKey)?CFG:null;
async function sb(path, opts){
  const r=await fetch(SB.supabaseUrl.replace(/\/$/,'')+path,{
    ...opts, headers:{'apikey':SB.supabaseAnonKey,'Authorization':'Bearer '+SB.supabaseAnonKey,
      'Content-Type':'application/json',...(opts&&opts.headers)}});
  if(!r.ok) throw new Error('supabase '+r.status);
  const t=await r.text(); return t?JSON.parse(t):null;
}
async function loadSpots(){
  if(SB){
    try{
      spots=await sb('/rest/v1/spots?select=id,name,fish,note,owner,lat,lon,created_at&order=id.desc&limit=500');
      shared=true;
    }catch(e){ shared=false; spots=JSON.parse(localStorage.getItem(LS_KEY)||'[]'); }
  }else{
    shared=false;
    spots=JSON.parse(localStorage.getItem(LS_KEY)||'[]');
  }
  document.getElementById('mode').textContent=shared?'好友共享模式':'本地模式（共享后端未接通）';
  renderSpots();
}
async function addSpot(spot){
  if(shared){
    const rows=await sb('/rest/v1/spots',{method:'POST',
      headers:{'Prefer':'return=representation'},body:JSON.stringify(spot)});
    spots.unshift(rows[0]);
  }
  else{ spot.id='local-'+Date.now(); spots.unshift(spot); localStorage.setItem(LS_KEY,JSON.stringify(spots)); }
  renderSpots();
}
async function deleteSpot(spot, code){
  const hash=await sha256(code);
  if(shared){
    const ok=await sb('/rest/v1/rpc/delete_spot',{method:'POST',
      body:JSON.stringify({p_id:spot.id,p_code_hash:hash})});
    if(ok!==true) throw new Error('口令不对');
  }
  else{
    if(spot.code_hash!==hash) throw new Error('口令不对');
    localStorage.setItem(LS_KEY,JSON.stringify(spots.filter(s=>s.id!==spot.id)));
  }
  spots=spots.filter(s=>s.id!==spot.id); renderSpots();
}

/* ---------- 渲染 ---------- */
function amapNav(s){
  return 'https://uri.amap.com/navigation?to='+s.lon+','+s.lat+','+encodeURIComponent(s.name)+'&mode=car&callnative=1';
}
function renderSpots(){
  markers.forEach(m=>map.removeLayer(m)); markers=[];
  document.getElementById('spot-count').textContent='（'+spots.length+' 个）';
  const list=document.getElementById('spot-list');
  if(!spots.length){ list.innerHTML='<p class="muted">还没有钓点，标第一个吧 🎣</p>'; return; }
  list.innerHTML=spots.map(s=>
    '<div class="spot"><h3>🎣 '+esc(s.name)+'</h3>'+
    '<div class="meta">'+(s.fish?'目标鱼：'+esc(s.fish)+' · ':'')+(s.note?esc(s.note)+' · ':'')+
    esc(s.owner)+' 添加</div>'+
    '<div class="actions"><a href="'+amapNav(s)+'" target="_blank" rel="noopener">高德导航</a>'+
    '<button data-locate="'+s.id+'">地图上看</button>'+
    '<button class="del" data-del="'+s.id+'">删除</button></div></div>').join('');
  spots.forEach(s=>{
    const m=L.marker([s.lat,s.lon]).addTo(map)
      .bindPopup('<b>'+esc(s.name)+'</b><br>'+esc(s.fish||'')+' '+esc(s.note||'')+'<br>'+esc(s.owner)+' 添加');
    markers.push(m);
  });
  list.querySelectorAll('[data-locate]').forEach(b=>b.onclick=()=>{
    const s=spots.find(x=>String(x.id)===b.dataset.locate);
    if(s){ map.setView([s.lat,s.lon],15); window.scrollTo({top:document.querySelector('.map-card').offsetTop-8,behavior:'smooth'}); }
  });
  list.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{
    const s=spots.find(x=>String(x.id)===b.dataset.del);
    const code=prompt('输入添加「'+s.name+'」时设的删除口令：');
    if(!code) return;
    try{ await deleteSpot(s,code); alert('已删除'); }
    catch(e){ alert('删除失败：口令不对或网络问题'); }
  });
}

/* ---------- 选点 ---------- */
function setPicked(lat,lon){
  picked={lat:+lat.toFixed(6),lon:+lon.toFixed(6)};
  document.getElementById('f-coord').value=picked.lat+', '+picked.lon;
  if(pickMarker) map.removeLayer(pickMarker);
  pickMarker=L.marker([lat,lon]).addTo(map).bindPopup('新钓点位置').openPopup();
}
const btnAdd=document.getElementById('btn-add-mode');
btnAdd.onclick=()=>{ addMode=!addMode; btnAdd.classList.toggle('active',addMode);
  btnAdd.textContent=addMode?'👆 现在点地图选位置':'➕ 点地图选钓点'; };
map.on('click',e=>{ if(addMode){ setPicked(e.latlng.lat,e.latlng.lng);
  addMode=false; btnAdd.classList.remove('active'); btnAdd.textContent='➕ 点地图选钓点'; }});
document.getElementById('btn-locate').onclick=()=>{
  if(!navigator.geolocation){ alert('这个浏览器不支持定位'); return; }
  navigator.geolocation.getCurrentPosition(p=>{
    const g=wgs2gcj(p.coords.latitude,p.coords.longitude);
    setPicked(g.lat,g.lon); map.setView([g.lat,g.lon],15);
  },()=>alert('定位失败，请允许定位权限，或点地图选位置'),{enableHighAccuracy:true,timeout:10000});
};
document.getElementById('add-form').onsubmit=async e=>{
  e.preventDefault();
  if(!picked){ alert('先在地图上选位置'); return; }
  const owner=document.getElementById('f-owner').value.trim();
  localStorage.setItem('fishing-owner',owner);
  const spot={ name:document.getElementById('f-name').value.trim(),
    fish:document.getElementById('f-fish').value.trim(),
    note:document.getElementById('f-note').value.trim(),
    owner, lat:picked.lat, lon:picked.lon,
    code_hash:await sha256(document.getElementById('f-code').value) };
  try{ await addSpot(spot); alert('标好了 🎣'); e.target.reset();
    document.getElementById('f-owner').value=owner; picked=null;
    document.getElementById('f-coord').value='';
    if(pickMarker){map.removeLayer(pickMarker);pickMarker=null;}
  }catch(err){ alert('添加失败，请检查网络再试'); }
};
document.getElementById('f-owner').value=localStorage.getItem('fishing-owner')||'';

/* ---------- 天气与钓鱼指数（Open-Meteo） ---------- */
function hourScore(h){
  // 气压(1010-1025佳)+3h趋势、风速、温度、降雨概率、时段加权，0-100
  let s=50;
  s+=Math.max(-15,Math.min(15,(h.pressure-1015)*1.5));
  s+=Math.max(-12,Math.min(12,h.pTrend*4));
  s+=h.wind<=8?12:h.wind<=15?6:h.wind<=25?-5:-18;
  s+=h.temp>=15&&h.temp<=28?12:h.temp>=8?5:h.temp>=0?-5:-15;
  s-=h.rain*0.35;
  if((h.hour>=5&&h.hour<=8)||(h.hour>=16&&h.hour<=19)) s+=8;
  if(h.hour>=22||h.hour<=3) s+=2; // 夜钓
  return Math.max(0,Math.min(100,Math.round(s)));
}
async function loadWeather(){
  const url='https://api.open-meteo.com/v1/forecast?latitude='+SUZHOU.lat+'&longitude='+SUZHOU.lon+
    '&hourly=temperature_2m,precipitation_probability,surface_pressure,wind_speed_10m'+
    '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,sunrise,sunset'+
    '&timezone=Asia%2FShanghai&forecast_days=7';
  const d=await (await fetch(url)).json();
  const H=d.hourly, now=new Date();
  const hours=H.time.map((t,i)=>({time:t,hour:+t.slice(11,13),temp:H.temperature_2m[i],
    rain:H.precipitation_probability[i]??0,pressure:H.surface_pressure[i],wind:H.wind_speed_10m[i],
    pTrend:i>=3?H.surface_pressure[i]-H.surface_pressure[i-3]:0}));
  hours.forEach(h=>h.score=hourScore(h));
  const today=hours.slice(0,24);
  const best=today.reduce((a,b)=>b.score>a.score?b:a);
  const cur=hours.find(h=>new Date(h.time)>=now)||today[now.getHours()];
  document.getElementById('wx-date').textContent=d.daily.time[0]+' 苏州';
  document.getElementById('wx-score').textContent=best.score;
  const grade=best.score>=75?'极佳':best.score>=60?'良好':best.score>=45?'一般':'较差';
  document.getElementById('wx-summary').textContent=
    '今日'+grade+'，最佳时段 '+best.hour+':00 前后（'+best.score+'分）· 日出 '+d.daily.sunrise[0].slice(11,16)+' 日落 '+d.daily.sunset[0].slice(11,16);
  document.getElementById('wx-grid').innerHTML=
    '<div>气压<b>'+Math.round(cur.pressure)+' hPa</b></div>'+
    '<div>风速<b>'+Math.round(cur.wind)+' km/h</b></div>'+
    '<div>温度<b>'+Math.round(cur.temp)+'°C</b></div>'+
    '<div>降雨概率<b>'+Math.round(cur.rain)+'%</b></div>';
  document.getElementById('wx-hours').innerHTML=today.filter((_,i)=>i%2===0).map(h=>
    '<div>'+h.hour+'时<b>'+h.score+'</b>'+Math.round(h.temp)+'°</div>').join('');
  document.getElementById('wx-days').innerHTML=d.daily.time.map((t,i)=>{
    const dayHours=hours.slice(i*24,i*24+24);
    const ds=Math.max(...dayHours.map(h=>h.score));
    return '<div><span>'+t.slice(5)+'</span><span>'+Math.round(d.daily.temperature_2m_min[i])+'~'+
      Math.round(d.daily.temperature_2m_max[i])+'°C · 雨'+Math.round(d.daily.precipitation_probability_max[i]??0)+
      '% · 风≤'+Math.round(d.daily.wind_speed_10m_max[i])+'</span><b>'+ds+'分</b></div>';
  }).join('');
}
loadSpots();
loadWeather().catch(()=>{document.getElementById('wx-summary').textContent='天气加载失败，检查网络后刷新';});
