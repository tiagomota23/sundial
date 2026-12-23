(function(){
var YEAR=new Date().getFullYear();   // the year drawn; kept current by refreshYear
var LIS_T=[11.1,12.1,14.3,15.8,18.4,21.3,23.1,23.8,22.1,18.7,14.4,11.8], BODE_T=[9,10,12,14,17,19,22,22,21,17,12,10];
var PRESETS=[
  {name:'Lisboa',cc:'PT',lat:38.7223,lng:-9.1393,tz:'Europe/Lisbon',temps:LIS_T,tsrc:'IPMA normals 1991–2020'},
  {name:'Castelo de Bode',cc:'PT',lat:39.545,lng:-8.320,tz:'Europe/Lisbon',temps:BODE_T,tsrc:'approx. averages for Tomar'}
];
var regionName=(function(){try{var dn=new Intl.DisplayNames(['en'],{type:'region'});return function(c){try{return dn.of(c)||c;}catch(e){return c;}};}catch(e){return function(c){return c;};}})();
var rows=null, norm=null;
function load(){ if(rows) return; rows=CITIES.split(';').map(function(s){var a=s.split('|');return {name:a[0],cc:a[1],lat:+a[2],lng:+a[3],pop:+a[4],tz:TZS[+a[5]]};}); norm=rows.map(function(r){return fold(r.name);}); }
function fold(s){return s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();}
function search(q){
  load(); var parts=q.split(','), n=fold(parts[0].trim()), c=parts[1]?fold(parts[1].trim()):'';
  if(n.length<2) return [];
  var ex=[],a=[],b=[];
  for(var i=0;i<rows.length&&(ex.length+a.length<15);i++){
    var nm=norm[i]; if(nm.indexOf(n)<0) continue;
    if(c){var r=rows[i]; if(fold(r.cc).indexOf(c)!==0 && fold(regionName(r.cc)).indexOf(c)!==0) continue;}
    if(nm===n) ex.push(rows[i]); else if(nm.indexOf(n)===0) a.push(rows[i]); else if(b.length<15) b.push(rows[i]);
  }
  return ex.concat(a,b).slice(0,15);
}
function nearest(lat,lng){
  load(); var best=null,bd=1e9,big=null,bp=-1, cl=Math.cos(lat*Math.PI/180);
  for(var i=0;i<rows.length;i++){var dy=rows[i].lat-lat, dx=(rows[i].lng-lng)*cl, d=dx*dx+dy*dy; if(d<bd){bd=d;best=rows[i];} if(d<0.05&&rows[i].pop>bp){bp=rows[i].pop;big=rows[i];}}
  return big?{city:big,km:0}:{city:best, km:Math.sqrt(bd)*111};
}
var $=function(id){return document.getElementById(id);};
var cur=null, cache={};
// Inside Claude the artifact capabilities save files and estimate temperatures; anywhere else (the web app,
// or this file opened directly) the browser downloads the PDF itself and temperatures come from ERA5 data.
var IN_CLAUDE=!!(window.claude&&window.claude.use);
var webDl={save:function(o){
  var url=URL.createObjectURL(new Blob([o.data],{type:'application/pdf'})), a=document.createElement('a');
  a.href=url; a.download=o.filename; a.rel='noopener'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){URL.revokeObjectURL(url);},60000); return Promise.resolve();
}};
var dlP=IN_CLAUDE?window.claude.use('downloads').catch(function(){return null;}):Promise.resolve(webDl);
dlP.then(function(dl){ if(dl) $('pdf').style.display=''; });
$('pdf').onclick=function(){
  var p=cur, btn=this, msg=$('pdfmsg'); if(!p) return;
  btn.disabled=true; msg.textContent='Building the PDF…'; refreshYear(p.tz);
  var body=dialFor(p).body;
  p.ccName=p.cc?regionName(p.cc):''; p.order=SunDial.orderText(YEAR,ORD);
  Promise.all([dlP,PDFX.make(p,body)]).then(function(r){
    if(!r[0]) throw {message:'downloads are not available in this view'};
    msg.textContent=IN_CLAUDE?'Confirm the download…':'Saving…';
    return r[0].save({filename:'sundial-'+(p.name.normalize('NFD').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'').toLowerCase()||'place')+'.pdf',data:r[1]});
  }).then(function(){msg.textContent='Saved. Print at 100% (actual size).';},function(e){
    msg.textContent=(e&&e.code==='declined')?'Download cancelled.':(e&&e.code==='rate_limited')?'A download prompt is already open — try again in a moment.':'Couldn’t make the PDF: '+((e&&e.message)||'error');
  }).then(function(){btn.disabled=false;});
};
function showCircle(){try{return localStorage.getItem('sundial-circle')!=='off';}catch(e){return true;}}
function circleBtn(){$('circ').setAttribute('aria-checked',showCircle()?'true':'false');}
$('circ').onclick=function(){try{localStorage.setItem('sundial-circle',showCircle()?'off':'on');}catch(e){} circleBtn(); if(cur) draw();};
circleBtn();
// month order: inner month (0–11) and direction (+1 increasing outward, −1 decreasing).
// Default (recomputed each load and place): this month in the OUTER ring, increasing — inner = next month.
// Only an explicit choice in the ⚙︎ Month order window is stored ('sundial-order-v2').
var ORD_EXPL=null;
try{
  var ov=localStorage.getItem('sundial-order-v2');
  if(ov){var o=JSON.parse(ov); if(o&&o.inner>=0&&o.inner<12) ORD_EXPL={inner:o.inner|0,dir:o.dir<0?-1:1};}
  else{ // one-time migration: the old keys were written only by an explicit choice in the selector
    var oi=parseInt(localStorage.getItem('sundial-inner'),10);
    if(oi>=0&&oi<12){ORD_EXPL={inner:oi,dir:localStorage.getItem('sundial-dir')==='dec'?-1:1}; localStorage.setItem('sundial-order-v2',JSON.stringify(ORD_EXPL));}
    localStorage.removeItem('sundial-inner'); localStorage.removeItem('sundial-dir');
  }
}catch(e){}
function monthIn(tz){try{return +new Intl.DateTimeFormat('en-GB',{timeZone:tz||undefined,month:'numeric'}).format(new Date())-1;}catch(e){return new Date().getMonth();}}
function yearIn(tz){try{return +new Intl.DateTimeFormat('en-GB',{timeZone:tz||undefined,year:'numeric'}).format(new Date());}catch(e){return new Date().getFullYear();}}
// The year at the place, checked on every draw: a page left open over New Year moves to the new year's dial.
function refreshYear(tz){var y=yearIn(tz); if(y!==YEAR){YEAR=y; orderUI();}}
function defOrd(tz){return {inner:(monthIn(tz)+1)%12,dir:1};}
var ORD=ORD_EXPL||defOrd();
function refreshOrd(tz){ORD=ORD_EXPL||defOrd(tz);}
function orderUI(){
  $('inner').value=String(ORD.inner); $('dir').value=ORD.dir>0?'inc':'dec';
  var t=SunDial.orderText(YEAR,ORD);
  $('ordtxt').textContent=t.centre+' at the centre → '+t.rim+' at the rim';
  $('cfgsum').textContent=t.centre+' by the stick → '+t.rim+' at the rim'+(ORD_EXPL?' (your choice).':' (default: this month at the rim).');
  $('cfgresetrow').hidden=!ORD_EXPL;
  $('first').textContent=t.first;
}
function setOrder(){
  ORD=ORD_EXPL={inner:+$('inner').value, dir:$('dir').value==='dec'?-1:1};
  try{localStorage.setItem('sundial-order-v2',JSON.stringify(ORD_EXPL));}catch(e){}
  orderUI(); if(cur) draw();
}
$('inner').innerHTML=SunDial.MONTHS.map(function(n,i){return '<option value="'+i+'">'+n+'</option>';}).join('');
$('inner').onchange=setOrder; $('dir').onchange=setOrder; orderUI();
function cfgClose(){$('cfgov').classList.remove('open');}
$('cfg').onclick=function(){$('cfgov').classList.add('open');};
$('cfgreset').onclick=function(){ORD_EXPL=null; try{localStorage.removeItem('sundial-order-v2');}catch(e){} refreshOrd(cur&&cur.tz); orderUI(); if(cur){draw(); scrDraw();}};
$('cfgx').onclick=cfgClose; $('cfgok').onclick=cfgClose;
$('cfgov').addEventListener('click',function(e){if(e.target===this) cfgClose();});
document.addEventListener('keydown',function(e){if(e.key==='Escape') cfgClose();});
function dialFor(p){var k=placeKey(p); if(!cache[k]) cache[k]=SunDial.svg({lat:p.lat,lng:p.lng,year:YEAR,tz:p.tz,place:p.name,temps:p.temps,decl:p.decl,stick:p.stick,inner:ORD.inner,dir:ORD.dir}); return cache[k];}
function placeKey(p){return p.name+'|'+p.lat.toFixed(3)+'|'+p.lng.toFixed(3)+'|'+ORD.inner+'|'+ORD.dir+'|'+YEAR;}
function setPlace(p,save){
  if(!p.tz){try{p.tz=tzlookup(p.lat,p.lng);}catch(e){p.tz='UTC';}}
  var pre=PRESETS.filter(function(x){return Math.abs(x.lat-p.lat)<0.02&&Math.abs(x.lng-p.lng)<0.02;})[0];
  if(pre){p.temps=pre.temps;p.tsrc=pre.tsrc;}
  p.decl=declAt(p.lat,p.lng,new Date());
  p.stick=SunDial.stickFor(p.lat);
  cur=p; $('results').innerHTML=''; $('q').value=''; refreshOrd(p.tz); refreshYear(p.tz); orderUI(); if(typeof SCR!=='undefined'&&SCR){SCR.sunOff=null; var so=$('scrsunok'); if(so) so.hidden=true;}
  if(save){try{localStorage.setItem('sundial-place',JSON.stringify({name:p.name,cc:p.cc,lat:p.lat,lng:p.lng,tz:p.tz}));}catch(e){}}
  document.querySelectorAll('.preset').forEach(function(b){b.classList.toggle('on',PRESETS[+b.dataset.i]&&placeKey(PRESETS[+b.dataset.i])===placeKey(p));});
  info(); draw();
  if(!p.temps) getTemps(p,false);
}
var samplerP=null;
function sampler(){ if(!samplerP){ samplerP=(window.claude&&window.claude.use)?window.claude.use('sample').catch(function(){return null;}):Promise.resolve(null);} return samplerP; }
function tKey(p){return (IN_CLAUDE?'sundial-temps:':'sundial-temps-era5:')+p.lat.toFixed(2)+','+p.lng.toFixed(2);}
function applyTemps(p,t,src){ p.temps=t; p.tsrc=src; p.tstate='ok'; Object.keys(cache).forEach(function(k){if(k.indexOf(p.name+'|'+p.lat.toFixed(3)+'|'+p.lng.toFixed(3)+'|')===0) delete cache[k];}); if(cur===p){info();draw();} }
function claudeTemps(p){
  return sampler().then(function(s){
    if(!s) throw {message:'not available in this view'};
    var where=p.name+(p.cc?', '+regionName(p.cc):'')+' (lat '+p.lat.toFixed(3)+', lon '+p.lng.toFixed(3)+')';
    var prompt='You are a climatology reference. For the location '+where+', give the long-term average (climate normal, ideally 1991-2020) MEAN daily air temperature for each month, January to December, in degrees Celsius, one decimal. '+
      'Use the nearest representative weather station or established climate tables for that place; account for altitude and coast vs inland. '+
      'Reply with JSON only, no prose: {"temps":[12 numbers Jan..Dec],"basis":"short name of the station or source you relied on"}';
    return s.json(prompt,{modelTier:'default'});
  }).then(function(v){
    var t=v&&v.temps;
    if(!Array.isArray(t)||t.length!==12||t.some(function(x){return typeof x!=='number'||!isFinite(x)||x<-60||x>50;})) throw {message:'unexpected answer'};
    return {t:t.map(function(x){return Math.round(x*10)/10;}), src:'Claude estimate'+(v.basis?' based on '+String(v.basis).slice(0,80):'')+' — approximate'};
  });
}
// Web app: 1991–2020 monthly means of daily mean temperature from the ERA5 reanalysis (Open-Meteo, free, no key)
function era5Temps(p){
  var u='https://archive-api.open-meteo.com/v1/archive?latitude='+p.lat.toFixed(3)+'&longitude='+p.lng.toFixed(3)+
    '&start_date=1991-01-01&end_date=2020-12-31&daily=temperature_2m_mean&timezone=GMT';
  return fetch(u).then(function(r){ if(!r.ok) throw {message:'climate service error '+r.status}; return r.json(); }).then(function(d){
    var tm=d&&d.daily&&d.daily.time, v=d&&d.daily&&d.daily.temperature_2m_mean;
    if(!Array.isArray(tm)||!Array.isArray(v)||tm.length!==v.length) throw {message:'unexpected climate data'};
    var sum=[0,0,0,0,0,0,0,0,0,0,0,0], n=sum.slice();
    for(var i=0;i<tm.length;i++){ if(typeof v[i]!=='number'||!isFinite(v[i])) continue; var m=+String(tm[i]).substr(5,2)-1; if(m>=0&&m<12){sum[m]+=v[i]; n[m]++;} }
    if(n.some(function(c){return c<300;})) throw {message:'not enough climate data for this place'};
    return {t:sum.map(function(x,i){return Math.round(x/n[i]*10)/10;}), src:'ERA5 reanalysis 1991–2020 via Open-Meteo'};
  });
}
function getTemps(p,retry){
  try{var c=JSON.parse(localStorage.getItem(tKey(p))||'null'); if(c&&c.t&&c.t.length===12){applyTemps(p,c.t,c.src);return;}}catch(e){}
  p.tstate='loading'; if(cur===p) info();
  (IN_CLAUDE?claudeTemps(p):era5Temps(p)).then(function(r){
    try{localStorage.setItem(tKey(p),JSON.stringify({t:r.t,src:r.src}));}catch(e){}
    applyTemps(p,r.t,r.src);
  }).catch(function(err){
    p.tstate='error'; p.terr=(err instanceof TypeError)?'offline or climate service unreachable':(err&&err.code==='not_granted')?'permission not given':(err&&err.code==='rate_limited')?'too many requests, wait a moment':((err&&err.message)||'lookup failed').slice(0,60);
    if(cur===p) info();
  });
}
function fmtLat(v,pos,neg){return Math.abs(v).toFixed(2)+'°'+(v>=0?pos:neg);}
function info(){
  var p=cur, h='';
  var full=p.name+(p.cc?', '+regionName(p.cc):''); $('title').textContent=full; document.title='Sundial · '+p.name;
  h+='<b>'+esc(p.name)+(p.cc?', '+esc(regionName(p.cc)):'')+'</b> · '+fmtLat(p.lat,'N','S')+' '+fmtLat(p.lng,'E','W')+' · '+esc(p.tz);
  h+='<br>Stick: '+(p.stick?'<b>'+(p.stick/10)+' cm</b> above the dial (shadow always past the rim)':'<b>the sun passes (nearly) overhead here</b> — around noon on those days the shadow stays inside the rim; any tall stick (e.g. 40 cm) still gives the direction');
  if(p.decl!=null) h+='<br>Compass south: '+Math.abs(p.decl).toFixed(1)+'° '+(p.decl<0?'east':'west')+' of true south';
  h+='<br>Band colours: '+(p.temps?'average monthly temperature ('+esc(p.tsrc)+')':(p.tstate==='loading'?'looking up average temperatures…':(p.tstate==='error'?'temperatures unavailable ('+esc(p.terr||'')+') <button class="link" id="tretry">try again</button>':'neutral')));
  $('info').innerHTML=h;
  var rb=$('tretry'); if(rb) rb.onclick=function(){getTemps(cur,true);};
}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
function draw(){
  refreshYear(cur.tz);
  var p=cur, b=dialFor(p), now=new Date(), s=SunDial.sunPos(now,p.lat,p.lng);
  var fT=new Intl.DateTimeFormat('en-GB',{timeZone:p.tz,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  var m=+new Intl.DateTimeFormat('en-GB',{timeZone:p.tz,month:'numeric'}).format(now)-1;
  var ring=b.rings[m], tR=(ring.ri+ring.ro)/2, extra='';
  // current month: thicker hour lines + outline of the band
  var base='<circle id="monthband" data-m="'+m+'" cx="0" cy="0" r="'+tR.toFixed(2)+'" fill="none" stroke="#1d1b17" stroke-width="'+(ring.ro-ring.ri).toFixed(2)+'" opacity=".2"/>';


  var H=p.stick||400, txt;
  if(s.alt>0.5){
    var len=H/Math.tan(s.alt*Math.PI/180), L=Math.min(len,100), RC=6, circ=showCircle()&&L>=tR-RC;
    var xy=function(a,c){var e1=SunDial.P(s.shadow,a),e2=SunDial.P(s.shadow,c);return 'x1="'+e1[0].toFixed(2)+'" y1="'+e1[1].toFixed(2)+'" x2="'+e2[0].toFixed(2)+'" y2="'+e2[1].toFixed(2)+'"';};
    var seg=function(a,c){return '<line '+xy(a,c)+' stroke="#000" stroke-width="5" stroke-linecap="butt" opacity=".12"/><line '+xy(a,c)+' stroke="#000" stroke-width="3" stroke-linecap="butt" opacity=".5"/>';};
    var tip=function(){var t=SunDial.P(s.shadow,L);return len<=100?'<circle cx="'+t[0].toFixed(2)+'" cy="'+t[1].toFixed(2)+'" r="1.5" fill="#000" opacity=".5"/>':'';};
    if(!circ){ extra+=seg(0,L)+tip(); }
    else{
      var rc=Math.min(tR,L), c=SunDial.P(s.shadow,rc), cx=c[0].toFixed(2), cy=c[1].toFixed(2);
      if(rc-RC>0) extra+=seg(0,rc-RC);
      if(L>rc+RC){ extra+=seg(rc+RC,L)+tip(); }
      // reading circle: the dial shows clearly inside it, with a light trace of the shadow
      extra+='<g id="rcircle"><defs><clipPath id="lc"><circle cx="'+cx+'" cy="'+cy+'" r="'+RC+'"/></clipPath></defs>';
      extra+='<circle cx="'+cx+'" cy="'+cy+'" r="'+(RC+1.2)+'" fill="#000" opacity=".18"/>';
      extra+='<circle cx="'+cx+'" cy="'+cy+'" r="'+RC+'" fill="#fffdf8"/>';
      extra+='<g clip-path="url(#lc)"><use href="#dialbody"/><line '+xy(0,L)+' stroke="#000" stroke-width="3" opacity=".13"/></g>';
      extra+='<circle cx="'+cx+'" cy="'+cy+'" r="'+RC+'" fill="none" stroke="#1d1b17" stroke-width="0.9"/></g>';
    }
    extra+='<circle cx="0" cy="0" r="2.6" fill="#3a3630"/><circle cx="-0.7" cy="-0.7" r="0.9" fill="#8a8273"/>';
    txt='Sun '+s.alt.toFixed(1)+'° high, shadow pointing '+Math.round(s.shadow)+'° from north. '+(circ?'Read the hour inside the circle on the shadow, in the middle of this month’s <b>'+ring.name+'</b> band.':'Read the hour where the shadow crosses this month’s <b>'+ring.name+'</b> band.');
  } else {
    // night: a plain gray line where the shadow would point (opposite the sun)
    var n2=SunDial.P(s.shadow,98);
    extra+='<line id="nightline" x1="0" y1="0" x2="'+n2[0].toFixed(2)+'" y2="'+n2[1].toFixed(2)+'" stroke="#8a8273" stroke-width="0.8" stroke-linecap="round"/>';
    if(showCircle()){ var nc=SunDial.P(s.shadow,tR); extra+='<circle id="nightcircle" cx="'+nc[0].toFixed(2)+'" cy="'+nc[1].toFixed(2)+'" r="6" fill="none" stroke="#8a8273" stroke-width="0.9"/>'; }
    txt='The sun is down. The gray line points away from the sun; the gray circle sits in this month’s darker <b>'+ring.name+'</b> band.';
  }
  $('d').innerHTML='<g id="dialbody">'+b.body+base+'</g>'+extra; $('now').innerHTML=txt;
}
// ---- Screen dial: the phone lies flat with a long edge against a vertical stick; the opposite direction points true north
// (south in the southern hemisphere). Only that half of the dial is drawn, filling the screen.
var SCR={open:false, shadow:false, lock:null, head:null, timer:null, listening:null};
// Portrait: stick at the left-edge midpoint, north (south in the southern hemisphere) to the right edge.
// Landscape: stick at the bottom-edge midpoint, north (south) straight up. dirA = that direction, clockwise from screen-up.
function scrLayout(p){
  var W=window.innerWidth, H=window.innerHeight, land=W>H, N=p.lat>=0;
  var rot=land?(N?0:180):(N?90:-90), dirA=land?0:90, edgeH=N?0:180;
  return {land:land, rot:rot, dirA:dirA, target:((edgeH-dirA)%360+360)%360, edge:N?'north':'south', half:N?'N':'S',
    side:land?(N?335:155):(N?288:108), R:land?Math.min(H,W/2):Math.min(W,H/2), cx:land?W/2:0, cy:land?H:H/2, W:W, H:H,
    edgeName:land?'top edge':'right edge', arrow:land?'↑':'→'};
}
function scrAngle(){var a=null; try{if(screen.orientation&&typeof screen.orientation.angle==='number') a=screen.orientation.angle;}catch(e){} if(a==null&&typeof window.orientation==='number') a=window.orientation; return ((a||0)%360+360)%360;}
// ---- Today mode (screen dial): one ray per hour of today's legal clock time, sunrise/sunset/noon rays, no month bands
function todayYMD(tz){var o={}; new Intl.DateTimeFormat('en-GB',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).forEach(function(x){o[x.type]=x.value;}); return [+o.year,+o.month-1,+o.day];}
function todayBody(p){
  var d=todayYMD(p.tz), out=[], ink='#1d1b17', acc='#b5452b', f=function(n){return n.toFixed(2);};
  var at=function(h){return SunDial.clockToDate(d[0],d[1],d[2],h,p.tz);}, sun=function(h){return SunDial.sunPos(at(h),p.lat,p.lng);};
  out.push('<circle cx="0" cy="0" r="100" fill="#fffdf8" stroke="'+ink+'" stroke-width="0.4"/>');
  out.push('<circle cx="0" cy="0" r="95" fill="#f6f1e6" stroke="#8a8273" stroke-width="0.25"/>');
  var ray=function(b,r0,r1,attrs){var a=SunDial.P(b,r0), c=SunDial.P(b,r1); return '<line x1="'+f(a[0])+'" y1="'+f(a[1])+'" x2="'+f(c[0])+'" y2="'+f(c[1])+'" '+attrs+'/>';};
  // sunrise / sunset: where the apparent altitude crosses 0 (minute steps), solar noon: shadow straight N or S
  var rise=null, set=null, prev=sun(0).alt;
  for(var m=1;m<=1440;m++){var a=sun(m/60).alt; if(prev<=0&&a>0&&rise==null) rise=m/60; if(prev>0&&a<=0) set=m/60; prev=a;}
  if(rise!=null) out.push(ray(sun(rise).shadow,6,95,'id="todayrise" stroke="#d9822b" stroke-width="0.9"'));
  if(set!=null) out.push(ray(sun(set).shadow,6,95,'id="todayset" stroke="#7d55a8" stroke-width="0.9"'));
  var noonB=SunDial.sunPos(at(12),p.lat,p.lng).dec<p.lat?0:180;
  out.push(ray(noonB,6,95,'id="todaynoon" stroke="'+acc+'" stroke-width="0.7"'));
  var labs=[];
  for(var h=0;h<24;h+=0.5){ var s=sun(h); if(s.alt<=0) continue;
    if(h%1===0){ out.push(ray(s.shadow,6,95,'class="todayray" data-h="'+h+'" stroke="'+ink+'" stroke-width="0.45"')); var q=SunDial.P(s.shadow,88.5); labs.push('<text class="todaylab" x="'+f(q[0])+'" y="'+f(q[1])+'" font-size="3.6" font-weight="bold" text-anchor="middle" dominant-baseline="central" fill="'+ink+'" stroke="#f6f1e6" stroke-width="1.2" paint-order="stroke" font-family="Helvetica,Arial,sans-serif">'+h+'</text>'); }
    else out.push(ray(s.shadow,6,95,'class="todayhalf" stroke="'+ink+'" stroke-width="0.25" stroke-dasharray="1.6 1.2" opacity=".7"'));
  }
  // marks kept from the dial: true-south arrow, letters, compass-S line
  out.push('<line x1="0" y1="10" x2="0" y2="88" stroke="'+acc+'" stroke-width="0.9"/><path d="M0 95 L-3.2 86.5 L3.2 86.5 Z" fill="'+acc+'"/>');
  [['N',0,-97.5],['E',97.5,0],['W',-97.5,0],['S',0,97.5]].forEach(function(a){out.push('<text x="'+a[1]+'" y="'+a[2]+'" font-size="3.2" text-anchor="middle" dominant-baseline="central" fill="#8a8273" font-family="Helvetica,Arial,sans-serif">'+a[0]+'</text>');});
  if(p.decl!=null){var m1=SunDial.P(180+p.decl,10), m2=SunDial.P(180+p.decl,99); out.push('<line x1="'+f(m1[0])+'" y1="'+f(m1[1])+'" x2="'+f(m2[0])+'" y2="'+f(m2[1])+'" stroke="#2f5d8a" stroke-width="0.35" stroke-dasharray="2 1"/>');}
  out.push('<circle cx="0" cy="0" r="2.5" fill="none" stroke="'+ink+'" stroke-width="0.3"/>');
  return out.concat(labs).join('');
}
function scrDraw(){
  if(!SCR.open||!cur) return;
  refreshYear(cur.tz);
  var p=cur, L=scrLayout(p), W=L.W, H=L.H, k=L.R/100;
  var key=placeKey(p)+'|scr'+L.rot; if(!cache[key]) cache[key]=SunDial.svg({lat:p.lat,lng:p.lng,year:YEAR,tz:p.tz,place:p.name,temps:p.temps,decl:p.decl,stick:p.stick,inner:ORD.inner,dir:ORD.dir,side:L.side,rot:L.rot,screen:true});
  $('scr').classList.toggle('land',L.land);
  var now=new Date(), s=SunDial.sunPos(now,p.lat,p.lng), extra='';
  // computed shadow, when shown: dark by day; at night the gray line pointing away from the sun (as on the main dial)
  if(SCR.sunMode&&s.alt>0.5){var e0=SunDial.P(s.shadow,100), xy0='x1="0" y1="0" x2="'+e0[0].toFixed(2)+'" y2="'+e0[1].toFixed(2)+'"';
    extra+='<line '+xy0+' stroke="#fff" stroke-width="6" stroke-linecap="round"/><line id="scrsunline" '+xy0+' stroke="#000" stroke-width="3" stroke-linecap="round"/>';}
  else if(SCR.shadow){var e=SunDial.P(s.shadow,100), day=s.alt>0.5; extra='<line id="scrshadow" data-night="'+(day?0:1)+'" x1="0" y1="0" x2="'+e[0].toFixed(2)+'" y2="'+e[1].toFixed(2)+'" stroke="'+(day?'#000':'#8a8273')+'" stroke-width="'+(day?2.5:1.6)+'" opacity="'+(day?'.45':'1')+'" stroke-linecap="round"/>';}
  var svg=$('scrsvg'); svg.setAttribute('width',W); svg.setAttribute('height',H); svg.setAttribute('viewBox','0 0 '+W+' '+H);
  // scrpos: stick point + scale; scrrot: live follow-compass rotation; scrdial: the layout's fixed rotation
  var body=cache[key].body;
  if(SCR.today){ var tk=placeKey(p)+'|today|'+todayYMD(p.tz).join('-'); if(!cache[tk]) cache[tk]=todayBody(p); body=cache[tk]; }   // new key each day: recomputed after midnight
  $('scrmyear').classList.toggle('on',!SCR.today); $('scrmtoday').classList.toggle('on',SCR.today);
  var g='<g id="scrpos" transform="translate('+L.cx.toFixed(1)+' '+L.cy.toFixed(1)+') scale('+k.toFixed(4)+')"><g id="scrrot"><g id="scrdial" transform="rotate('+L.rot+')">'+body+extra+'</g></g></g>';
  // stick point: half-circle notch on the long edge plus a cross
  var cx=L.cx, cy=L.cy;
  g+=L.land?'<g stroke="#1d1b17" fill="none" stroke-width="2"><path d="M'+(cx-16)+' '+cy+' A16 16 0 0 1 '+(cx+16)+' '+cy+'"/><path d="M'+cx+' '+cy+' V'+(cy-26)+' M'+(cx-8)+' '+(cy-8)+' H'+(cx+8)+'"/></g>'
           :'<g stroke="#1d1b17" fill="none" stroke-width="2"><path d="M0 '+(cy-16)+' A16 16 0 0 1 0 '+(cy+16)+'"/><path d="M0 '+cy+' H26 M8 '+(cy-8)+' V'+(cy+8)+'"/></g>';
  g+='<circle id="scrstick" cx="'+cx+'" cy="'+cy+'" r="4" fill="#b5452b"/>';
  svg.innerHTML=g;
  // keep every label upright on the screen
  SCR.labels=Array.prototype.map.call(svg.querySelectorAll('#scrdial text'),function(t){return [t,t.getAttribute('x'),t.getAttribute('y')];});
  SCR.baseRot=L.rot; scrApplyRot();
  $('scrfnote').textContent='Follow: the dial turns with the compass. Hold: it keeps its current rotation. Turn the phone until the box turns green: the screen then shows exactly the '+L.edge+' half.';
  var d=p.decl;
  $('scrnt').innerHTML='<b>true '+L.half+' '+L.arrow+'</b> point the '+L.edgeName+' '+L.edge+(d!=null?'<br><small>compass: true '+L.half+' is '+Math.abs(d).toFixed(1)+'° '+((L.half==='N')===(d>=0)?'W':'E')+' of magnetic '+L.half+'</small>':'');
  var hidden=cache[key].rings.filter(function(r){return p.lat>=0?r.dec>p.lat:r.dec<p.lat;}).map(function(r){return r.name;});
  $('scrnote').textContent=hidden.length?'In '+hidden.join(', ')+' the noon shadow falls on the half not shown.':'';
  $('scrnote').hidden=!hidden.length;
  $('scrsh').textContent=SCR.shadow?'Hide computed shadow':'Show computed shadow';
  $('scrsunbtn').hidden=!(s.alt>=5)||SCR.sunMode;   // the sun must be clearly up
  $('scr').style.setProperty('--barh',$('scrbar').offsetHeight+'px');   // measured last: the buttons above change the bar's height
  if(SCR.sunMode&&s.alt<5) sunCancel();
}
// ---- Follow compass: the drawn dial turns about the stick so its N stays on true north.
// rotation = +diff (clockwise on screen): a phone turned diff° anticlockwise from the ideal sees the world turned diff° clockwise.
function scrApplyRot(){
  var r=$('scrrot'); if(!r) return;
  r.setAttribute('transform','rotate('+SCR.rot.toFixed(2)+')');
  var a=-((SCR.baseRot||0)+SCR.rot);   // keep every label upright on the screen
  (SCR.labels||[]).forEach(function(l){l[0].setAttribute('transform','rotate('+a.toFixed(2)+' '+l[1]+' '+l[2]+')');});
}
function scrRotTo(t,force){
  var d=((t-SCR.rotTarget)%360+540)%360-180; if(!force&&Math.abs(d)<0.5) return;   // ignore tiny changes (no jitter)
  SCR.rotTarget=t; if(SCR.anim) return;
  var step=function(){ var e=((SCR.rotTarget-SCR.rot)%360+540)%360-180;
    if(Math.abs(e)<0.05){SCR.rot=SCR.rotTarget; SCR.anim=null; scrApplyRot(); return;}
    SCR.rot+=e*0.3; scrApplyRot(); SCR.anim=requestAnimationFrame(step); };
  SCR.anim=requestAnimationFrame(step);
}
function scrFollowUI(){
  $('scrmfollow').classList.toggle('on',!SCR.hold); $('scrmhold').classList.toggle('on',SCR.hold);
  $('scrmfollow').setAttribute('aria-pressed',SCR.hold?'false':'true'); $('scrmhold').setAttribute('aria-pressed',SCR.hold?'true':'false');
}
$('scrnx').onclick=function(){ $('scrn').hidden=true; $('scrnopen').hidden=false; };
$('scrnopen').onclick=function(){ $('scrn').hidden=false; $('scrnopen').hidden=true; };
// Dial: Follow (turns with the compass) | Hold (keeps the current rotation)
// Light: dim the drawn dial with a black layer (the stick's shadow shows better when the screen emits less light)
function scrLight(l){ l=[100,70,40,10].indexOf(l)>=0?l:100; SCR.light=l; $('scrdim').style.opacity=String((1-l/100).toFixed(2)); $('scr').classList.toggle('dark',l<50);
  Array.prototype.forEach.call($('scrlight').querySelectorAll('button'),function(b){b.classList.toggle('on',+b.dataset.l===l);}); }
try{scrLight(+(localStorage.getItem('sundial-scrlight')||100));}catch(e){scrLight(100);}
Array.prototype.forEach.call($('scrlight').querySelectorAll('button'),function(b){b.onclick=function(){scrLight(+b.dataset.l); try{localStorage.setItem('sundial-scrlight',String(SCR.light));}catch(e){}};});
// ---- Align by the sun: Hold at rotation 0, bold computed shadow; the user turns the phone until the stick's real
// shadow lies on it, then Done. The phone is then truly aligned, and the compass error is kept as sunOff.
function sunStart(){
  SCR.sunPrev={hold:SCR.hold, rot:SCR.rotTarget};
  SCR.sunMode=true; SCR.hold=true; scrFollowUI(); scrRotTo(0,true);
  $('scrsunp').hidden=false; clearInterval(SCR.sunTimer); SCR.sunTimer=setInterval(scrDraw,5000); scrDraw();
}
function sunEnd(){ SCR.sunMode=false; clearInterval(SCR.sunTimer); $('scrsunp').hidden=true; }
function sunCancel(){ if(!SCR.sunMode) return; var pv=SCR.sunPrev||{hold:false,rot:0}; sunEnd(); SCR.hold=pv.hold; scrFollowUI(); scrRotTo(pv.rot,true); scrDraw(); }
function sunDone(){
  var L=scrLayout(cur), msg='Aligned by the sun ✓';
  if(SCR.lastRawTop!=null){ SCR.sunOff=((L.target-SCR.lastRawTop)%360+540)%360-180; msg+=' — compass was off by '+Math.abs(SCR.sunOff).toFixed(0)+'°'; }
  sunEnd(); SCR.hold=true; scrFollowUI(); scrRotTo(0,true);
  $('scrsunok').textContent=msg; $('scrsunok').hidden=false; scrDraw();
}
$('scrsunbtn').onclick=sunStart; $('scrsundone').onclick=sunDone; $('scrsuncancel').onclick=sunCancel;
// Show: Year (the full dial) | Today (today's hour rays only); remembered
try{SCR.today=localStorage.getItem('sundial-scrmode')==='today';}catch(e){SCR.today=false;}
$('scrmyear').onclick=function(){SCR.today=false; try{localStorage.setItem('sundial-scrmode','year');}catch(e){} scrDraw();};
$('scrmtoday').onclick=function(){SCR.today=true; try{localStorage.setItem('sundial-scrmode','today');}catch(e){} scrDraw();};
$('scrmfollow').onclick=function(){ SCR.hold=false; scrFollowUI(); };
$('scrmhold').onclick=function(){ SCR.hold=true; scrFollowUI(); };
function scrOpen(){
  if(!cur) return; SCR.open=true; $('scr').hidden=false; document.documentElement.style.overflow='hidden';
  try{history.pushState({scr:1},'');}catch(e){}
  var el=$('scr'); try{var fs=el.requestFullscreen||el.webkitRequestFullscreen; if(fs){var r=fs.call(el); if(r&&r.catch) r.catch(function(){});}}catch(e){}
  SCR.rot=0; SCR.rotTarget=0; SCR.hold=false; SCR.sunOff=null; SCR.sunMode=false; $('scrsunp').hidden=true; $('scrsunok').hidden=true; $('scraid').dataset.sunoff=''; if(SCR.anim){cancelAnimationFrame(SCR.anim); SCR.anim=null;}
  $('scrfrow').hidden=true; scrFollowUI();
  SCR.wasAligned=false; $('scrnx').hidden=true; $('scrn').hidden=false; $('scrnopen').hidden=true; $('scrnopen').classList.remove('green');
  scrWake(); scrDraw(); compStart(false); viewSeg(); scrLocate();
}
// Safari remembers a refusal for as long as the page is open, even after the user allows location. A new empty frame
// starts without that memory, so after a refusal the next request goes through one.
var geoFrame=null, geoRefused=false;
function getPosition(ok,fail,opt){
  var g=navigator.geolocation;
  if(geoRefused){ try{ if(geoFrame) geoFrame.remove(); geoFrame=document.createElement('iframe'); geoFrame.hidden=true; geoFrame.title='location'; document.body.appendChild(geoFrame); g=geoFrame.contentWindow.navigator.geolocation||g; }catch(e){} }
  g.getCurrentPosition(function(pos){geoRefused=false; ok(pos);},function(err){if(err&&err.code===1) geoRefused=true; fail(err);},opt);
}
// Screen dial uses the current location: drawn at once with the selected place, redrawn when a fix arrives
function scrLocate(){
  var id=SCR.locId=(SCR.locId||0)+1, line=$('scrloc'), done=false;
  var fail=function(){ if(done||id!==SCR.locId||!SCR.open) return; done=true; clearTimeout(g);
    line.innerHTML='Location unavailable — showing '+esc(cur.name)+'. <button id="scrlocretry" class="scr-link">Try again</button>'; line.hidden=false;
    $('scrlocretry').onclick=scrLocate; };
  line.textContent='Finding your location…'; line.hidden=false;
  var g=setTimeout(fail,8500);
  if(!navigator.geolocation){fail();return;}
  try{ getPosition(function(pos){
      if(done||id!==SCR.locId||!SCR.open) return; done=true; clearTimeout(g);
      var la=pos.coords.latitude, lo=pos.coords.longitude;
      if(!cur||Math.abs(cur.lat-la)>1e-4||Math.abs(cur.lng-lo)>1e-4){ placeFromCoords(la,lo); SCR.head=null; SCR.recent=[]; SCR.sunOff=null; $('scrsunok').hidden=true; scrDraw(); }
      line.textContent='Using your location: '+cur.name; line.hidden=false;
    },fail,{timeout:8000,maximumAge:600000}); }catch(e){fail();}
}
function scrClose(fromPop){
  if(!SCR.open) return; SCR.open=false; $('scr').hidden=true; document.documentElement.style.overflow='';
  try{if(document.fullscreenElement&&document.exitFullscreen) document.exitFullscreen().catch(function(){});}catch(e){}
  try{if(SCR.wake) SCR.wake.release().catch(function(){});}catch(e){} SCR.wake=null;
  compStop(); viewSeg(); SCR.sunOff=null; SCR.sunMode=false; clearInterval(SCR.sunTimer);
  if(!fromPop){try{if(history.state&&history.state.scr) history.back();}catch(e){}}
}
function scrWake(){try{if(navigator.wakeLock&&navigator.wakeLock.request) navigator.wakeLock.request('screen').then(function(l){SCR.wake=l;},function(){});}catch(e){}}
document.addEventListener('visibilitychange',function(){if(SCR.open&&document.visibilityState==='visible') scrWake();});
window.addEventListener('popstate',function(){if(SCR.open) scrClose(true);});
window.addEventListener('resize',function(){if(SCR.open) scrDraw();});
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&SCR.open) scrClose(false);});
$('scrbtn').onclick=scrOpen; $('dialbtn').onclick=function(){scrClose(false);};
function viewSeg(){$('dialbtn').classList.toggle('on',!SCR.open); $('scrbtn').classList.toggle('on',SCR.open);} $('scrx').onclick=function(){scrClose(false);};
$('scrsh').onclick=function(){SCR.shadow=!SCR.shadow; scrDraw();};
// ---- Compass aid: live "turn left/right" towards the layout's target heading (top of the phone pointing true W, or E)
function compHandler(abs){
  return function(e){
    var mag=null, acc=null;
    if(typeof e.webkitCompassHeading==='number'&&isFinite(e.webkitCompassHeading)){ mag=e.webkitCompassHeading;   // iPhone/iPad: magnetic heading of the device's top
      if(typeof e.webkitCompassAccuracy==='number') acc=e.webkitCompassAccuracy; }                                  // ± degrees; negative = not calibrated
    else if((abs||e.absolute===true)&&typeof e.alpha==='number'&&isFinite(e.alpha)) mag=((360-e.alpha)%360+360)%360;   // Android: absolute alpha
    if(mag==null) return;
    compReading(mag, e.beta, e.gamma, acc);
  };
}
// arc arrow = "turn the PHONE this way", seen from above: it runs clockwise on screen when diff > 0
// (the screen top's heading must grow), anticlockwise when diff < 0. It depends only on diff, never on the
// dial's own rotation. The arc is centred over the top and GROWS as the phone nears alignment:
// sweep = 275° − 1.5·|diff| (≥ 15°). The head reaches ~25° past the arc's end, so the visible gap from the
// tip back to the start stays ≥ 60°; nothing is drawn in the gap. Only |diff| ≤ 2° draws the closed circle.
// phone outline drawn as the phone lies on screen: tall in portrait, wide in landscape, with a short
// bar on the device's real top edge (screen-orientation angle 0: top, 90: left, 180: bottom, 270: right)
function phoneIcon(c){
  var a=scrAngle(), wide=a===90||a===270, w=wide?20:12, h=wide?12:20, x=c-w/2, y=c-h/2, bar;
  if(a===90) bar='M'+(x+2.5)+' '+(c-2)+' V'+(c+2); else if(a===270) bar='M'+(x+w-2.5)+' '+(c-2)+' V'+(c+2);
  else if(a===180) bar='M'+(c-2)+' '+(y+h-2.5)+' H'+(c+2); else bar='M'+(c-2)+' '+(y+2.5)+' H'+(c+2);
  return '<rect id="scrphone" data-wide="'+(wide?1:0)+'" x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="'+bar+'" stroke="currentColor" stroke-width="1.4"/>';
}
// aligned: the arc closes into a full circle around the phone outline
function fullRing(){
  var c=28, r=21;
  return '<svg id="scrarc" data-sweep="360" data-dir="full" width="56" height="56" viewBox="0 0 56 56">'+
    '<circle id="scrarcline" cx="'+c+'" cy="'+c+'" r="'+r+'" fill="none" stroke="currentColor" stroke-width="4"/>'+
    phoneIcon(c)+'</svg>';
}
function arcArrow(diff){
  var sw=Math.max(15,275-1.5*Math.abs(diff)), dir=diff>0?1:-1, r=21, c=28, rad=Math.PI/180;
  var a0=-90-dir*sw/2, a1=-90+dir*sw/2;   // SVG angles grow clockwise on screen (y down)
  var p=function(a,rr){return [c+(rr||r)*Math.cos(a*rad), c+(rr||r)*Math.sin(a*rad)];}, s0=p(a0), s1=p(a1);
  var t=[-Math.sin(a1*rad)*dir, Math.cos(a1*rad)*dir], tip=[s1[0]+t[0]*9,s1[1]+t[1]*9], b1=p(a1,r-7), b2=p(a1,r+7);
  var f=function(q){return q[0].toFixed(2)+' '+q[1].toFixed(2);};
  return '<svg id="scrarc" data-sweep="'+sw.toFixed(1)+'" data-dir="'+(dir>0?'cw':'ccw')+'" width="56" height="56" viewBox="0 0 56 56">'+

    phoneIcon(c)+
    '<path id="scrarcline" d="M'+f(s0)+' A'+r+' '+r+' 0 '+(sw>180?1:0)+' '+(dir>0?1:0)+' '+f(s1)+'" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>'+
    '<path id="scrarchead" d="M'+f(tip)+' L'+f(b1)+' L'+f(b2)+' Z" fill="currentColor"/></svg>';
}
function compReading(mag,beta,gamma,acc){
  if(!SCR.open||!cur) return;
  clearTimeout(SCR.timer); SCR.timer=null; $('scrcomp').hidden=true;
  var decl=cur.decl||0, tr=((mag+decl)%360+360)%360, a=tr*Math.PI/180;
  if(SCR.head==null) SCR.head={x:Math.cos(a),y:Math.sin(a)}; else {SCR.head.x+=0.25*(Math.cos(a)-SCR.head.x); SCR.head.y+=0.25*(Math.sin(a)-SCR.head.y);}
  // stability: spread of the last 16 raw readings (circular standard deviation)
  SCR.recent=(SCR.recent||[]).concat([[Math.cos(a),Math.sin(a)]]).slice(-16);
  var mx=0,my=0; SCR.recent.forEach(function(v){mx+=v[0];my+=v[1];}); var Rl=Math.hypot(mx,my)/SCR.recent.length, spread=Math.sqrt(-2*Math.log(Math.max(Rl,1e-9)))*180/Math.PI;
  // h: true heading of the device's natural top; the screen's top points h + screen-orientation angle
  // sunOff (set by "Align by the sun"): correction added to the compass-derived screen-top heading,
  // = target − raw heading at the moment the real shadow matched the computed one (negative when the compass read too high)
  var ang=scrAngle(), h=(Math.atan2(SCR.head.y,SCR.head.x)*180/Math.PI+360)%360, L=scrLayout(cur), rawTop=(h+ang)%360, top=((rawTop+(SCR.sunOff||0))%360+360)%360;
  SCR.lastRawTop=rawTop;
  var diff=((L.target-top)%360+540)%360-180;   // + = turn clockwise (right) seen from above
  var aid=$('scraid'); aid.hidden=false;
  var cal=SCR.needCal||(acc!=null&&(acc<0||acc>15))||(SCR.recent.length>=10&&spread>15);
  $('scrcal').hidden=!cal; aid.classList.toggle('cal',cal);
  $('scracc').textContent=acc!=null&&acc>=0?'compass ±'+Math.round(acc)+'°':'';
  $('scrdiag').textContent='magnetic '+mag.toFixed(1)+'° · accuracy '+(acc==null?'n/a':(acc<0?'invalid':'±'+acc.toFixed(0)+'°'))+' · declination '+(decl>=0?'+':'')+decl.toFixed(1)+'° · true '+tr.toFixed(1)+'° (smoothed '+h.toFixed(1)+'°) · screen angle '+ang+'°'+(typeof window.orientation==='number'?' (window.orientation '+window.orientation+'°)':'')+' · screen top '+top.toFixed(1)+'° · target '+L.target+'° · diff '+(diff>=0?'+':'')+diff.toFixed(1)+'° · spread '+spread.toFixed(1)+'°'+(SCR.sunOff!=null?' · sun offset '+(SCR.sunOff>=0?'+':'')+SCR.sunOff.toFixed(1)+'°':'');
  aid.dataset.diff=diff.toFixed(2); aid.dataset.heading=h.toFixed(2); aid.dataset.target=String(L.target); aid.dataset.sunoff=SCR.sunOff==null?'':SCR.sunOff.toFixed(2);
  $('scrfrow').hidden=false;
  var flat=!(typeof beta==='number'&&typeof gamma==='number'&&(Math.abs(beta)>15||Math.abs(gamma)>15));
  if(!SCR.hold&&!cal&&flat) scrRotTo(diff);   // calibration flagged or tilted: hold the last good rotation
  if(typeof beta==='number'&&typeof gamma==='number'&&(Math.abs(beta)>15||Math.abs(gamma)>15)){SCR.aligned=false; $('scrn').classList.remove('green'); aid.classList.remove('ok'); $('scrarrow').textContent='▭'; $('scrturn').textContent='lay the phone flat'; aid.setAttribute('aria-label','lay the phone flat'); return;}
  // aligned: enter within ±2°, leave beyond ±3° (no flicker at the edge); the whole box turns green
  var ok=Math.abs(diff)<=(SCR.aligned?3:2); SCR.aligned=ok&&!cal; aid.classList.toggle('ok',SCR.aligned); $('scrn').classList.toggle('green',SCR.aligned); $('scrnopen').classList.toggle('green',SCR.aligned);
  if(SCR.aligned&&!SCR.wasAligned){ SCR.wasAligned=true; $('scrnx').hidden=false; }   // once aligned, the box can be closed
  $('scrarrow').innerHTML=(Math.abs(diff)<=2&&!cal)?fullRing():arcArrow(diff);   // closed ring only when truly aligned
  $('scrturn').textContent=ok?'aligned':Math.round(Math.abs(diff))+'°';
  aid.setAttribute('aria-label',ok?'aligned':('turn '+(diff>0?'clockwise':'anticlockwise')+' '+Math.round(Math.abs(diff))+' degrees')); aid.dataset.turn=ok?'ok':(diff>0?'cw':'ccw');
}
window.addEventListener('compassneedscalibration',function(e){ if(!SCR.open) return; SCR.needCal=true; SCR.aligned=false; $('scrn').classList.remove('green'); $('scrcal').hidden=false; $('scraid').classList.add('cal'); try{e.preventDefault();}catch(x){} });
function compListen(){
  compStop(true); SCR.head=null; SCR.recent=[]; SCR.needCal=false; SCR.aligned=false; $('scrn').classList.remove('green'); $('scrcal').hidden=true; SCR.listening=[];
  [['deviceorientationabsolute',true],['deviceorientation',false]].forEach(function(x){var fn=compHandler(x[1]); window.addEventListener(x[0],fn); SCR.listening.push([x[0],fn]);});
  SCR.timer=setTimeout(function(){ compStop(true); $('scraid').hidden=true; if(SCR.asked) $('scrcomp').hidden=true; },3000);
}
function compStop(keepUI){
  (SCR.listening||[]).forEach(function(x){window.removeEventListener(x[0],x[1]);}); SCR.listening=null;
  clearTimeout(SCR.timer); SCR.timer=null; if(!keepUI) $('scraid').hidden=true;
}
function compStart(){
  $('scraid').hidden=true; SCR.asked=false;
  var DOE=window.DeviceOrientationEvent; if(!DOE){ $('scrcomp').hidden=true; return; }
  // iPhone/iPad need a tap to allow the sensor; elsewhere readings simply arrive (or not, and the aid stays hidden)
  $('scrcomp').hidden=typeof DOE.requestPermission!=='function';
  compListen();
}
$('scrdiagbtn').onclick=function(){var d=$('scrdiag'); d.hidden=!d.hidden; this.textContent=d.hidden?'ⓘ details':'ⓘ hide details';};
$('scrcomp').onclick=function(){
  var DOE=window.DeviceOrientationEvent;
  SCR.asked=true;
  try{DOE.requestPermission().then(function(r){ if(r==='granted') compListen(); else $('scrcomp').hidden=true; },function(){ $('scrcomp').hidden=true; });}catch(e){$('scrcomp').hidden=true;}
};
// search UI
var tmr;
function openOv(){$('locov').classList.add('open');}
function closeOv(){$('locov').classList.remove('open');$('coordbox').style.display='none';$('geomsg').innerHTML='';}
$('locx').onclick=closeOv;
$('locov').addEventListener('click',function(e){if(e.target===this) closeOv();});
document.addEventListener('keydown',function(e){if(e.key==='Escape') closeOv();});
$('coord').addEventListener('keydown',function(e){if(e.key==='Enter') $('coordgo').click();});
$('q').addEventListener('focus',closeOv);
$('q').addEventListener('input',function(){clearTimeout(tmr);var q=this.value;tmr=setTimeout(function(){
  var r=search(q), box=$('results');
  box.innerHTML=r.map(function(c,i){return '<button data-i="'+i+'">'+esc(c.name)+'<span>'+esc(regionName(c.cc))+(c.pop?' · '+(c.pop>=1000?(c.pop/1000).toFixed(1)+' M':c.pop+' k'):'')+'</span></button>';}).join('')||(q.trim().length>=2?'<div class="none">No match. Try another spelling, or paste coordinates below.</div>':'');
  box.querySelectorAll('button').forEach(function(btn){btn.onclick=function(){setPlace(r[+btn.dataset.i],true);};});
},120);});
document.querySelectorAll('.preset').forEach(function(b){b.onclick=function(){var p=PRESETS[+b.dataset.i];setPlace({name:p.name,cc:p.cc,lat:p.lat,lng:p.lng,tz:p.tz},true);};});
var geoReq=0, geoPerm=null;
function placeFromCoords(la,lo){var n=nearest(la,lo); setPlace({name:(n.city&&n.km<25?'Near '+n.city.name:'My location'),cc:n.city&&n.km<25?n.city.cc:'',lat:la,lng:lo},true);}
function askLocation(){
  var id=++geoReq, msg=$('geomsg'); openOv(); $('coordbox').style.display='flex'; $('coord').placeholder='Paste here, e.g. 38.7223, -9.1393'; msg.textContent='Asking your browser for your location… You can also paste coordinates below.';
  var settled=false; var guard=setTimeout(function(){fallback('No answer from the browser about your location.');},5000);
  var fallback=function(why,denied){
    if(settled||id!==geoReq) return; settled=true; clearTimeout(guard);
    var tz=null; try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone;}catch(e){}
    load(); var guess=null; if(tz){var ti=TZS.indexOf(tz); for(var i=0;i<rows.length;i++){if(rows[i].tz===tz){guess=rows[i];break;}}}
    msg.innerHTML=esc(why)+(denied?'<br>Allow location for this site in your browser or phone settings first, then press Try again.':'')+'<br><button id="georetry" class="retry">Try again</button>'+'<br><b>Instead, paste your coordinates below.</b> iPhone: open Apple Maps, tap your blue dot, swipe up and tap the coordinates to copy them. Android: in Google Maps, long-press your blue dot and copy the numbers shown at the top.'+(guess?'<br>Or <button id="tzguess" class="link">use '+esc(guess.name)+'</button> (main city in your time zone).':'');
    $('coordbox').style.display='flex'; $('coord').placeholder='Paste here, e.g. 38.7223, -9.1393';
    $('georetry').onclick=askLocation;
    var g=$('tzguess'); if(g) g.onclick=function(){closeOv();setPlace(guess,true);};
  };
  if(!navigator.geolocation){fallback('Location is not available in this browser.');return;}
  try{
    getPosition(function(pos){
      if(settled||id!==geoReq) return; settled=true; clearTimeout(guard);
      var la=pos.coords.latitude, lo=pos.coords.longitude, n=nearest(la,lo);
      closeOv();
      placeFromCoords(la,lo);
    },function(err){var denied=err&&err.code===1; fallback(denied?'Location access is blocked for this page.':'Your location couldn’t be read here (this page runs in a sandbox that may block it).',denied);},{timeout:10000,maximumAge:600000});
  }catch(e){fallback('Your location couldn’t be read here.');}
  // retry by itself when the user allows location while the pop-up shows the fallback
  if(!geoPerm&&navigator.permissions&&navigator.permissions.query){
    try{navigator.permissions.query({name:'geolocation'}).then(function(st){geoPerm=st;
      st.onchange=function(){if(st.state==='granted'&&$('locov').classList.contains('open')&&$('georetry')) askLocation();};
    },function(){});}catch(e){}
  }
}
$('geo').onclick=askLocation;
$('coordgo').onclick=function(){
  if(!$('coord').value.trim()){$('geomsg').innerHTML='<b>Type or paste your coordinates first</b> — the grey example in the box is only a hint.';$('coord').focus();return;}
  var m=$('coord').value.match(/(-?\d+(?:[.,]\d+)?)\s*°?\s*([NS])?[\s,;]+(-?\d+(?:[.,]\d+)?)\s*°?\s*([EWO])?/i);
  if(!m){$('geomsg').textContent='Couldn’t read that. Use decimal degrees, e.g. 38.7223, -9.1393';return;}
  var la=parseFloat(m[1].replace(',','.')), lo=parseFloat(m[3].replace(',','.'));
  if(m[2]&&/s/i.test(m[2])) la=-Math.abs(la); if(m[4]&&/[wo]/i.test(m[4])) lo=-Math.abs(lo);
  if(Math.abs(la)>90||Math.abs(lo)>180){$('geomsg').textContent='Latitude must be within ±90 and longitude within ±180.';return;}
  var n=nearest(la,lo); closeOv();
  setPlace({name:(n.city&&n.km<25?'Near '+n.city.name:la.toFixed(3)+', '+lo.toFixed(3)),cc:n.city&&n.km<25?n.city.cc:'',lat:la,lng:lo},true);
};
var start=PRESETS[0];
try{var sv=JSON.parse(localStorage.getItem('sundial-place')||'null'); if(sv&&typeof sv.lat==='number') start=sv;}catch(e){}
setPlace({name:start.name,cc:start.cc,lat:start.lat,lng:start.lng,tz:start.tz},false);
setInterval(function(){draw(); scrDraw();},30000);
})();
