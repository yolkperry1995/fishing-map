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

/* ---------- 天气与钓鱼指数（Open-Meteo，与 Muse 空间版 diao-yu-di-tu 完全一致） ---------- */
function lerp(points,x){
  if(x<=points[0][0]) return points[0][1];
  for(let i=1;i<points.length;i++){
    if(x<=points[i][0]){const [x0,y0]=points[i-1],[x1,y1]=points[i];
      return y0+(y1-y0)*(x-x0)/(x1-x0);}
  }
  return points[points.length-1][1];
}
function pressurePart(p,delta){
  if(p==null) return 11;
  const level=(p>=1013&&p<=1023)?13.5:p<1013?Math.max(0,13.5-(1013-p)*0.85):Math.max(0,13.5-(p-1023)*0.8);
  let trend;
  if(delta==null) trend=6.5;
  else if(delta>=0.3&&delta<=2) trend=8.5;
  else if(delta>2) trend=Math.max(3,8.5-(delta-2)*1.2);
  else if(delta>=-0.3) trend=7;
  else trend=Math.max(0,7+delta*2);
  return level+trend;
}
function windPart(w){ return w==null?10:lerp([[0,11],[3,16],[6,20],[10,19],[14,15],[18,10],[22,6],[28,3],[36,0]],w); }
function tempPart(t,range){
  const comfort=t==null?7:lerp([[-10,0],[-5,1],[0,2.5],[5,5],[10,8.5],[15,12.5],[20,14],[25,13],[30,9],[35,5],[40,1]],t);
  const rangeScore=range==null?4:lerp([[0,6],[5,6],[10,3.5],[15,1],[20,0.5]],range);
  return comfort+rangeScore;
}
function precipPart(prob,code){
  const probScore=prob==null?7.5:Math.max(0,10-prob*0.09);
  let codeScore;
  if(code==null) codeScore=5;
  else if(code===0||code===1) codeScore=7;
  else if(code===2) codeScore=6.5;
  else if(code===3) codeScore=6;
  else if(code===45||code===48) codeScore=3.5;
  else if(code>=51&&code<=57) codeScore=4;
  else if(code===61||code===80) codeScore=4;
  else if(code===63||code===81) codeScore=2.5;
  else if(code===65||code===82) codeScore=0;
  else if(code===66||code===67) codeScore=1;
  else if(code>=71&&code<=77) codeScore=1.5;
  else if(code===85||code===86) codeScore=1.5;
  else if(code>=95) codeScore=0;
  else codeScore=5;
  return probScore+codeScore;
}
function timePart(hour,sunriseMin,sunsetMin){
  if(sunriseMin==null||sunsetMin==null) return 9;
  const m=hour*60+30;
  const dawn=[sunriseMin-60,sunriseMin+120], dusk=[sunsetMin-120,sunsetMin+60];
  if((m>=dawn[0]&&m<=dawn[1])||(m>=dusk[0]&&m<=dusk[1])) return 13;
  if([dawn[0],dawn[1],dusk[0],dusk[1]].some(b=>Math.abs(m-b)<=60)) return 10.5;
  if(m<dawn[0]||m>dusk[1]) return 7;
  return 9;
}
function severeCap(h){
  let cap=100;
  if(h.code!=null&&h.code>=95) cap=Math.min(cap,15);
  if(h.code===65||h.code===82) cap=Math.min(cap,30);
  if(h.wind!=null&&h.wind>=32) cap=Math.min(cap,35);
  if(h.temp!=null){
    if(h.temp<=-5) cap=Math.min(cap,35);
    else if(h.temp<=0) cap=Math.min(cap,55);
    else if(h.temp<=2) cap=Math.min(cap,62);
    if(h.temp>=35) cap=Math.min(cap,40);
  }
  return cap;
}
function hourScore(h){
  const total=pressurePart(h.pressure,h.pDelta)+windPart(h.wind)+tempPart(h.temp,h.dayRange)
    +precipPart(h.rain,h.code)+timePart(h.hour,h.sunriseMin,h.sunsetMin);
  return Math.round(Math.max(0,Math.min(severeCap(h),total)));
}
function gradeOf(s){ return s>=80?'极佳':s>=65?'良好':s>=50?'一般':'较差'; }
function dayView(dayHours){
  let bestAvg=-1,bestStart=0;
  for(let i=0;i+2<dayHours.length;i++){
    const avg=(dayHours[i].score+dayHours[i+1].score+dayHours[i+2].score)/3;
    if(avg>bestAvg){bestAvg=avg;bestStart=i;}
  }
  const startHour=dayHours[bestStart].hour;
  const pad=n=>String(n).padStart(2,'0');
  return {index:Math.round(bestAvg),
    bestWindow:pad(startHour)+':00–'+pad((startHour+3)%24)+':00'};
}
async function loadWeather(){
  const url='https://api.open-meteo.com/v1/forecast?latitude='+SUZHOU.lat.toFixed(4)+'&longitude='+SUZHOU.lon.toFixed(4)+
    '&hourly=temperature_2m,relative_humidity_2m,precipitation_probability,weather_code,surface_pressure,wind_speed_10m,wind_direction_10m'+
    '&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max,wind_speed_10m_max'+
    '&timezone=Asia%2FShanghai&forecast_days=7';
  const d=await (await fetch(url)).json();
  const H=d.hourly;
  const dayInfo={};
  d.daily.time.forEach((t,i)=>{
    const sr=d.daily.sunrise[i], ss=d.daily.sunset[i];
    dayInfo[t]={range:(d.daily.temperature_2m_max[i]==null||d.daily.temperature_2m_min[i]==null)?null
        :d.daily.temperature_2m_max[i]-d.daily.temperature_2m_min[i],
      sunriseMin:sr?+sr.slice(11,13)*60+ +sr.slice(14,16):null,
      sunsetMin:ss?+ss.slice(11,13)*60+ +ss.slice(14,16):null,
      sunrise:sr?sr.slice(11,16):'', sunset:ss?ss.slice(11,16):''};
  });
  const hours=H.time.map((t,i)=>{
    const info=dayInfo[t.slice(0,10)]||{};
    return {time:t,date:t.slice(0,10),hour:+t.slice(11,13),temp:H.temperature_2m[i],
      rain:H.precipitation_probability[i],code:H.weather_code[i],pressure:H.surface_pressure[i],
      wind:H.wind_speed_10m[i],
      pDelta:(i>=3&&H.surface_pressure[i]!=null&&H.surface_pressure[i-3]!=null)
        ?H.surface_pressure[i]-H.surface_pressure[i-3]:null,
      dayRange:info.range,sunriseMin:info.sunriseMin,sunsetMin:info.sunsetMin};
  });
  hours.forEach(h=>h.score=hourScore(h));
  const shNow=new Date(Date.now()+8*3600*1000);
  const todayStr=shNow.toISOString().slice(0,10), curHour=shNow.getUTCHours();
  let dates=d.daily.time.slice();
  let startIdx=dates.indexOf(todayStr); if(startIdx<0) startIdx=0;
  dates=dates.slice(startIdx,startIdx+7);
  const byDate={}; hours.forEach(h=>{(byDate[h.date]=byDate[h.date]||[]).push(h);});
  const today=byDate[dates[0]]||[];
  const view=dayView(today);
  const cur=today.find(h=>h.hour===curHour)||today[0];
  const info0=dayInfo[dates[0]];
  document.getElementById('wx-date').textContent=dates[0]+' 苏州';
  document.getElementById('wx-score').textContent=view.index;
  document.getElementById('wx-summary').textContent=
    '今日'+gradeOf(view.index)+'，最佳时段 '+view.bestWindow+' · 此刻指数 '+cur.score+'（'+gradeOf(cur.score)+'）'+
    ' · 日出 '+info0.sunrise+' 日落 '+info0.sunset;
  document.getElementById('wx-grid').innerHTML=
    '<div>气压<b>'+Math.round(cur.pressure)+' hPa</b></div>'+
    '<div>风速<b>'+Math.round(cur.wind)+' km/h</b></div>'+
    '<div>温度<b>'+Math.round(cur.temp)+'°C</b></div>'+
    '<div>降雨概率<b>'+Math.round(cur.rain??0)+'%</b></div>';
  // 夜钓：今晚/明晚第一个未结束的夜晚，日落小时至23时平均
  let nightHtml='';
  for(let di=0;di<Math.min(2,dates.length);di++){
    if(di===0&&dates[0]===todayStr&&curHour>=23) continue;
    const info=dayInfo[dates[di]];
    if(info.sunsetMin==null) break;
    const startHour=Math.floor(info.sunsetMin/60);
    const nightHours=(byDate[dates[di]]||[]).filter(h=>h.hour>=startHour&&h.hour<=23);
    if(!nightHours.length) break;
    const avg=Math.round(nightHours.reduce((a,h)=>a+h.score,0)/nightHours.length);
    nightHtml=(di===0?'今晚':'明晚')+'夜钓·夜光漂 '+avg+'分（'+gradeOf(avg)+'）· 日落 '+info.sunset+' 起';
    break;
  }
  const nightEl=document.getElementById('wx-night');
  if(nightEl) nightEl.textContent=nightHtml;
  document.getElementById('wx-hours').innerHTML=today.map(h=>
    '<div>'+h.hour+'时<b>'+h.score+'</b>'+Math.round(h.temp)+'°</div>').join('');
  document.getElementById('wx-days').innerHTML=dates.map(t=>{
    const i=d.daily.time.indexOf(t);
    const v=dayView(byDate[t]||[]);
    return '<div><span>'+t.slice(5)+'</span><span>'+Math.round(d.daily.temperature_2m_min[i])+'~'+
      Math.round(d.daily.temperature_2m_max[i])+'°C · 雨'+Math.round(d.daily.precipitation_probability_max[i]??0)+
      '% · 风≤'+Math.round(d.daily.wind_speed_10m_max[i])+' · '+v.bestWindow+'</span><b>'+v.index+'分 '+gradeOf(v.index)+'</b></div>';
  }).join('');
}
loadSpots();
loadWeather().catch(()=>{document.getElementById('wx-summary').textContent='天气加载失败，检查网络后刷新';});
