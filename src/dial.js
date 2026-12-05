/* Horizontal sundial with a VERTICAL stick at the centre — any place on Earth.
   Units: millimetres. Dial radius 100 mm (20 cm).
   Months in calendar order: 1 Jan at the rim, 31 Dec next to the stick. Radius is a continuous
   function of the date, so each hour line is one unbroken curve, exact for every day.
   Hour labels are legal clock time in the place's time zone (DST included per month). */
var SunDial = (function(){
  var PI=Math.PI, rad=PI/180, dayMs=864e5, J1970=2440588, J2000=2451545, e=rad*23.4397;
  function toDays(d){return d.valueOf()/dayMs-0.5+J1970-J2000;}
  function sunPos(date,lat,lng){
    var lw=rad*-lng, phi=rad*lat, d=toDays(date);
    var M=rad*(357.5291+0.98560028*d);
    var L=M+rad*(1.9148*Math.sin(M)+0.02*Math.sin(2*M)+0.0003*Math.sin(3*M))+rad*102.9372+PI;
    var dec=Math.asin(Math.sin(e)*Math.sin(L));
    var ra=Math.atan2(Math.sin(L)*Math.cos(e),Math.cos(L));
    var H=rad*(280.16+360.9856235*d)-lw-ra;
    var alt=Math.asin(Math.sin(phi)*Math.sin(dec)+Math.cos(phi)*Math.cos(dec)*Math.cos(H));
    var az=Math.atan2(Math.sin(H),Math.cos(H)*Math.sin(phi)-Math.tan(dec)*Math.cos(phi));
    // az: from south, positive west  ==  shadow bearing from north, positive east
    var refr=alt>-0.01?(0.0002967/Math.tan(alt+0.00312536/(alt+0.08901179))):0;
    return {alt:(alt+refr)/rad, shadow:((az/rad)+360)%360, dec:dec/rad};
  }
  var FMT={};
  function fmtFor(tz){ if(!FMT[tz]) FMT[tz]=new Intl.DateTimeFormat('en-GB',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}); return FMT[tz]; }
  function offsetMin(utcMs,tz){
    var p={}; fmtFor(tz).formatToParts(new Date(utcMs)).forEach(function(x){p[x.type]=x.value;});
    var asUTC=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute);
    return Math.round((asUTC-Math.floor(utcMs/60000)*60000)/60000);
  }
  function clockToDate(y,m,d,hours,tz){
    var guess=Date.UTC(y,m,d,0,0)+hours*3600e3;
    return new Date(guess-offsetMin(guess,tz)*60e3);
  }
  var MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var R_IN=20, R_OUT=95;
  // temperature colour bins (fixed for every place): 6 paint colours, 3 °C steps
  var PAINT=['#c9d9ea','#d3e4d3','#e6eacb','#f3e3bb','#f5d3b0','#f1bfa2'];
  var NEUTRAL=['#efe8d8','#f8f3e6'];
  var TBINS=[11,14,17,20,23];
  function tbin(t){for(var i=0;i<TBINS.length;i++) if(t<TBINS[i]) return i; return TBINS.length;}
  function tcolor(t){return PAINT[tbin(t)];}
  function yearLen(y){return (Date.UTC(y+1,0,1)-Date.UTC(y,0,1))/dayMs;}
  function doyOf(y,m,d){return (Date.UTC(y,m,d)-Date.UTC(y,0,1))/dayMs;}
  // Month order: ring k from the stick holds month (inner + dir*k) mod 12; inside each ring time runs outward
  // in the direction of the sequence, so every hour curve is one line from the stick to the rim.
  // u = days from the stick end of the sequence (0..N); radius grows linearly with u.
  function order(o){o=o||{};var i=+o.inner; return {inner:(i>=0&&i<12)?Math.floor(i):0, dir:o.dir<0?-1:1};}
  function Seq(y,o){
    o=order(o); var N=yearLen(y), start=doyOf(y,o.inner,1), end=doyOf(y,o.inner+1,1);
    return {N:N, inner:o.inner, dir:o.dir,
      rAt:function(u){return R_IN+u/N*(R_OUT-R_IN);},
      doyAt:function(u){var d=o.dir>0?start+u:end-u; if(d>N) d-=N; if(d<0) d+=N; return d;},
      uOf:function(doy){var u=o.dir>0?doy-start:end-doy; if(u<0) u+=N; if(u>N) u-=N; return u;}};
  }
  // Plain wording of the order, e.g. {centre:'1 Jan', rim:'31 Dec', first:'innermost'}
  function orderText(y,o){
    o=order(o); var last=function(m){return new Date(Date.UTC(y,m+1,0)).getUTCDate();}, before=(o.inner+11)%12, after=(o.inner+1)%12;
    return o.dir>0?{centre:'1 '+MONTHS[o.inner], rim:last(before)+' '+MONTHS[before], first:'innermost'}
                  :{centre:last(o.inner)+' '+MONTHS[o.inner], rim:'1 '+MONTHS[after], first:'outermost'};
  }
  function stdOffset(year,tz){return Math.min(offsetMin(Date.UTC(year,0,15,12),tz),offsetMin(Date.UTC(year,6,15,12),tz));}
  // Stick height (mm) so the shadow always passes the 100 mm rim; null if the sun can be (almost) overhead
  function stickFor(lat){var maxAlt=Math.min(90,90-Math.abs(lat)+23.44); if(maxAlt>=85) return null; return Math.ceil(100*Math.tan(maxAlt*rad)/10)*10+10;}
  // One entry per month (index = month). r1 = radius of the 1st, r0 = radius of the month's end, ri/ro = inner/outer edge.
  function rings(lat,lng,year,tz,ord){
    var std=stdOffset(year,tz), q=Seq(year,ord), edge=[], cum=0;
    for(var k=0;k<12;k++){var m=((q.inner+q.dir*k)%12+12)%12, len=doyOf(year,m+1,1)-doyOf(year,m,1); edge[m]={k:k,ri:q.rAt(cum),ro:q.rAt(cum+len)}; cum+=len;}
    return MONTHS.map(function(name,m){
      var noon=clockToDate(year,m,15,12,tz), e=edge[m];
      return {m:m,name:name,k:e.k,utcOff:offsetMin(noon.valueOf(),tz),dst:offsetMin(noon.valueOf(),tz)>std,dec:sunPos(noon,lat,lng).dec,
        ri:e.ri,ro:e.ro,r1:q.dir>0?e.ri:e.ro,r0:q.dir>0?e.ro:e.ri};
    });
  }
  function P(bearing,r){var a=bearing*rad;return [r*Math.sin(a),-r*Math.cos(a)];}
  function f(n){return n.toFixed(2);}
  function xml(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');}
  function svg(opts){
    var lat=opts.lat,lng=opts.lng,year=opts.year,tz=opts.tz,place=opts.place||'',temps=opts.temps;
    var ord=order(opts), q=Seq(year,ord), R=rings(lat,lng,year,tz,ord), out=[], ink='#1d1b17', accent='#b5452b', N=yearLen(year), std=stdOffset(year,tz);
    function rOf(doy){return q.rAt(q.uOf(doy));}
    var north=lat>=0, side=opts.side!=null?opts.side:(north?157:23);     // label column on the side shadows avoid most (screen dial overrides it)
    out.push('<circle cx="0" cy="0" r="100" fill="#fffdf8" stroke="'+ink+'" stroke-width="0.4"/>');
    R.forEach(function(r){ r.temp=temps?temps[r.m]:null; r.col=temps?tcolor(temps[r.m]):NEUTRAL[r.k%2]; });
    R.slice().sort(function(a,b){return b.ro-a.ro;}).forEach(function(r){
      out.push('<circle cx="0" cy="0" r="'+f(r.ro)+'" fill="'+r.col+'" stroke="#8a8273" stroke-width="0.15"/>'); });
    out.push('<circle cx="0" cy="0" r="'+R_IN+'" fill="#fffdf8" stroke="#8a8273" stroke-width="0.25"/>');
    // free-space bookkeeping for label placement: curve points and boxes already taken
    var pts=[], boxes=[];
    function bx(x0,y0,x1,y1){return {x0:Math.min(x0,x1),y0:Math.min(y0,y1),x1:Math.max(x0,x1),y1:Math.max(y0,y1)};}
    // opts.rot (screen dial): the whole dial is drawn rotated by rot degrees and each label counter-rotated, so a label's box runs along the dial's y axis
    var ROT=opts.rot||0, RX=[Math.cos(ROT*rad),-Math.sin(ROT*rad)], DY=[Math.sin(ROT*rad),Math.cos(ROT*rad)];   // screen-right / screen-down in dial coordinates
    function textBox(x,y,txt,fs,anchor,bold){var w=String(txt).length*fs*(bold?0.6:0.56)+0.6, h=fs*0.8+0.6;
      if(ROT){var a0=anchor==='end'?-w:anchor==='start'?0:-w/2, xs=[], ys=[];
        [a0,a0+w].forEach(function(t){[-h/2,h/2].forEach(function(u){xs.push(x+RX[0]*t+DY[0]*u); ys.push(y+RX[1]*t+DY[1]*u);});});
        return bx(Math.min.apply(null,xs),Math.min.apply(null,ys),Math.max.apply(null,xs),Math.max.apply(null,ys));}
      var x0=anchor==='end'?x-w:anchor==='start'?x:x-w/2; return bx(x0-0.3,y-h/2,x0+w-0.3,y+h/2);}
    function inDisc(b){var far=Math.max(Math.hypot(b.x0,b.y0),Math.hypot(b.x1,b.y0),Math.hypot(b.x0,b.y1),Math.hypot(b.x1,b.y1));
      var nx=Math.max(b.x0,Math.min(0,b.x1)), ny=Math.max(b.y0,Math.min(0,b.y1)); return far<=R_OUT-0.4&&Math.hypot(nx,ny)>=R_IN+0.4;}
    function hits(b,list){for(var i=0;i<list.length;i++){var o=list[i]; if(b.x0<o.x1&&b.x1>o.x0&&b.y0<o.y1&&b.y1>o.y0) return true;} return false;}
    function onCurve(b,P2){for(var i=0;i<P2.length;i++){var x=P2[i][0],y=P2[i][1]; if(x>b.x0&&x<b.x1&&y>b.y0&&y<b.y1) return true;} return false;}
    // hour curves at whole/half hours of standard time
    for(var H=0;H<24;H+=0.5){
      var d='', pen=false;
      for(var u=0;u<=N;u+=1){
        var inst=new Date(Date.UTC(year,0,1)+q.doyAt(u)*dayMs+(H-std/60)*3600e3);
        var s=sunPos(inst,lat,lng);
        if(s.alt<1){pen=false;continue;}
        var p=P(s.shadow,q.rAt(u)); if(H%1===0) pts.push(p);
        d+=(pen?'L':'M')+f(p[0])+' '+f(p[1]); pen=true;
      }
      if(d) out.push('<path d="'+d+'" fill="none" stroke="'+ink+'" stroke-width="'+(H%1===0?0.32:0.14)+'"'+(H%1===0?'':' stroke-dasharray="1 0.8" opacity=".7"')+' stroke-linejoin="round"/>');
    }
    // sunrise, sunset and solar-noon lines (shadow direction at those moments, every day)
    var srD='',ssD='',nD='',pen1=false,prevNb=null, srL=[], ssL=[], nL=[], edgePts=[], h0=-0.833*rad, phi=lat*rad;
    for(var u=0;u<=N;u+=1){
      var t=q.doyAt(u), dd=sunPos(new Date(Date.UTC(year,0,1,12)+t*dayMs-lng/15*3600e3),lat,lng).dec*rad, r=q.rAt(Math.max(0,Math.min(N,u+0.5*q.dir)));
      var c=(Math.sin(dd)-Math.sin(phi)*Math.sin(h0))/(Math.cos(phi)*Math.cos(h0));
      if(c>=-1&&c<=1){
        var A=Math.acos(c)/rad, p1=P(A+180,r), p2=P(180-A,r);
        srD+=(pen1?'L':'M')+f(p1[0])+' '+f(p1[1]); ssD+=(pen1?'L':'M')+f(p2[0])+' '+f(p2[1]); pen1=true;
        srL.push({u:u,p:p1}); ssL.push({u:u,p:p2}); edgePts.push(p1,p2);
      } else pen1=false;
      var nb=dd<phi?0:180, pn=P(nb,r);
      nD+=((prevNb===nb)?'L':'M')+f(pn[0])+' '+f(pn[1]); prevNb=nb; nL.push({u:u,p:pn}); edgePts.push(pn);
    }
    out.push('<path d="'+srD+'" fill="none" stroke="#d9822b" stroke-width="0.7" stroke-linejoin="round"/>');
    out.push('<path d="'+ssD+'" fill="none" stroke="#7d55a8" stroke-width="0.7" stroke-linejoin="round"/>');
    out.push('<path d="'+nD+'" fill="none" stroke="'+accent+'" stroke-width="0.55"/>');
    // fixed marks: south arrow, its S, and the month/temperature column
    boxes.push(bx(-1.2,R_IN,1.2,88),bx(-3.6,86,3.6,96),bx(5,88.5,9.5,93.5));
    var monthLabs=R.map(function(r){var c=P(side,(r.ri+r.ro)/2), txt=r.name+(r.dst?'*':'')+(r.temp!=null?' '+Math.round(r.temp)+'°':''); boxes.push(textBox(c[0],c[1],txt,2.6,'middle',true)); return {c:c,txt:txt,r:r};});
    R.forEach(function(r){var c=P(r.dec<lat?0:180,(r.ri+r.ro)/2); boxes.push(bx(c[0]-1.4,c[1]-1.4,c[0]+1.4,c[1]+1.4));});
    // labels: legal clock time at mid-month (aligned with the standard-time curves). A label is kept inside the
    // band edge of the disc and dropped when the sunrise or sunset line runs through it.
    var hourLabs=[];
    R.forEach(function(r){
      var tm=doyOf(year,r.m,15), shift=(r.utcOff-std)/60;
      for(var H=0;H<24;H++){
        var inst=new Date(Date.UTC(year,r.m,15)+(H-std/60)*3600e3), s=sunPos(inst,lat,lng);
        if(s.alt<1) continue;
        var hl=((H+shift)%24+24)%24, txt=(hl%1===0)?String(hl):(Math.floor(hl)+':'+String(Math.round((hl%1)*60)).padStart(2,'0'));
        var rr=rOf(tm+0.5), c=P(s.shadow,rr), b=textBox(c[0],c[1],txt,2.3,'middle');
        for(var it=0;it<8&&!inDisc(b);it++){ rr+=(rr>(R_IN+R_OUT)/2?-0.3:0.3); c=P(s.shadow,rr); b=textBox(c[0],c[1],txt,2.3,'middle'); }
        var core=textBox(c[0],c[1],txt,1.6,'middle');
        if(onCurve(core,edgePts.filter(function(e){return Math.abs(e[0]-c[0])<4&&Math.abs(e[1]-c[1])<4;}))) continue;
        hourLabs.push({c:c,txt:txt,col:r.col}); boxes.push(b);
      }
    });
    hourLabs.forEach(function(L){out.push('<text x="'+f(L.c[0])+'" y="'+f(L.c[1])+'" font-size="2.3" text-anchor="middle" dominant-baseline="central" fill="'+ink+'" stroke="'+L.col+'" stroke-width="0.9" paint-order="stroke" font-family="Helvetica,Arial,sans-serif">'+L.txt+'</text>');});
    // solar-noon dots: shadow points away from the sun at local noon
    R.forEach(function(r){
      var c=P(r.dec<lat?0:180,(r.ri+r.ro)/2);
      out.push('<circle cx="'+f(c[0])+'" cy="'+f(c[1])+'" r="1.05" fill="'+accent+'" stroke="#fffdf8" stroke-width="0.3"/>');
    });
    monthLabs.forEach(function(L){
      out.push('<text x="'+f(L.c[0])+'" y="'+f(L.c[1])+'" font-size="2.6" font-weight="bold" text-anchor="middle" dominant-baseline="central" fill="'+accent+'" stroke="'+L.r.col+'" stroke-width="0.8" paint-order="stroke" font-family="Helvetica,Arial,sans-serif">'+L.txt+'</text>');
    });
    // true-south arrow
    out.push('<line x1="0" y1="'+(R_IN+2)+'" x2="0" y2="88" stroke="'+accent+'" stroke-width="0.9"/>');
    out.push('<path d="M0 95 L-3.2 86.5 L3.2 86.5 Z" fill="'+accent+'"/>');
    [['N',0,-96.5],['E',96.8,0],['W',-96.8,0]].forEach(function(a){out.push('<text x="'+a[1]+'" y="'+a[2]+'" font-size="3.2" text-anchor="middle" dominant-baseline="central" fill="#8a8273" font-family="Helvetica,Arial,sans-serif">'+a[0]+'</text>');});
    out.push('<text x="5.5" y="92" font-size="4" font-weight="bold" fill="'+accent+'" font-family="Helvetica,Arial,sans-serif">S</text>');
    // compass (magnetic) south = true south + declination (negative = west)
    if(opts.decl!=null){
      var mb=180+opts.decl, m1=P(mb,R_IN+2), m2=P(mb,99), ml=P(mb,91), sideX=opts.decl<0?-1:1;
      // label in the outermost band beside the compass line; between line and arrow when the line is far out, so it never reaches the rim, the arrow or the month labels
      var mx=ml[0], la=(mx<=-21||(mx>8&&mx<21))?'start':'end', lx=Math.abs(mx)<=8?Math.min(mx,0)-5.5:(la==='start'?mx+3:mx-3);
      out.push('<line x1="'+f(m1[0])+'" y1="'+f(m1[1])+'" x2="'+f(m2[0])+'" y2="'+f(m2[1])+'" stroke="#2f5d8a" stroke-width="0.35" stroke-dasharray="2 1"/>');
      out.push('<text x="'+f(lx)+'" y="'+f(ml[1]-1.2)+'" font-size="2.3" font-weight="bold" text-anchor="'+la+'" fill="#2f5d8a" stroke="#fffdf8" stroke-width="0.8" paint-order="stroke" font-family="Helvetica,Arial,sans-serif">compass S</text>');
      out.push('<text x="'+f(lx)+'" y="'+f(ml[1]+1.6)+'" font-size="1.9" text-anchor="'+la+'" fill="#2f5d8a" stroke="#fffdf8" stroke-width="0.7" paint-order="stroke" font-family="Helvetica,Arial,sans-serif">'+Math.abs(opts.decl).toFixed(1)+'° '+(opts.decl<0?'E':'W')+' of true S</text>');
      boxes.push(textBox(lx,ml[1]-1.2,'compass S',2.3,la,true),textBox(lx,ml[1]+1.6,'0.0° E of true S',1.9,la));
    }
    // sunrise / sunset / solar-noon labels: the free spot next to their line nearest the preferred day
    function placeLab(list,uWant,txt,col,sides){
      var cand=list.filter(function(e,i){return i%2===0;}).sort(function(a,b){return Math.abs(a.u-uWant)-Math.abs(b.u-uWant);});
      var allPts=pts.concat(edgePts);
      for(var i=0;i<cand.length;i++){
        var x=cand[i].p[0], y=cand[i].p[1], out1=x<0?-1:1, opts2;
        if(ROT){ opts2=[[x+RX[0]*1.4,y+RX[1]*1.4,'start'],[x-RX[0]*1.4,y-RX[1]*1.4,'end'],[x-DY[0]*3,y-DY[1]*3,'middle'],[x+DY[0]*3,y+DY[1]*3,'middle']]; }
        else { opts2=[[x+out1*1.4,y,out1<0?'end':'start'],[x-out1*1.4,y,out1<0?'start':'end']];
          if(sides!=='lr') opts2.push([x,y-2.4,'middle'],[x,y+2.4,'middle']); }
        for(var j=0;j<opts2.length;j++){
          var o=opts2[j], b=textBox(o[0],o[1],txt,2.4,o[2],true);
          if(inDisc(b)&&!hits(b,boxes)&&!onCurve(b,allPts)){boxes.push(b); return o;}
        }
      }
      return null;
    }
    function lab(o,txt,col){ if(o) out.push('<text x="'+f(o[0])+'" y="'+f(o[1])+'" font-size="2.4" font-weight="bold" text-anchor="'+o[2]+'" dominant-baseline="central" fill="'+col+'" stroke="#fffdf8" stroke-width="0.8" paint-order="stroke" font-family="Helvetica,Arial,sans-serif">'+txt+'</text>'); }
    lab(placeLab(nL,N-20,'solar noon',accent,'lr'),'solar noon',accent);
    lab(placeLab(srL,N-80,'sunrise','#d9822b'),'sunrise','#d9822b');
    lab(placeLab(ssL,N-80,'sunset','#7d55a8'),'sunset','#7d55a8');
    var stick=opts.stick;
    out.push('<circle cx="0" cy="0" r="2.5" fill="none" stroke="'+ink+'" stroke-width="0.3"/>');
    out.push('<path d="M-5 0H-3M3 0H5M0 -5V-3M0 3V5" stroke="'+ink+'" stroke-width="0.3"/>');
    if(!opts.screen){
    out.push('<text x="0" y="-11" font-size="2.6" text-anchor="middle" fill="#8a8273" font-family="Helvetica,Arial,sans-serif">'+xml(place)+'</text>');
    out.push('<text x="0" y="-7.5" font-size="2.1" text-anchor="middle" fill="#8a8273" font-family="Helvetica,Arial,sans-serif">'+(stick?'stick '+(stick/10)+' cm, vertical':'vertical stick')+'</text>');
    if(R.some(function(r){return r.dst;})) out.push('<text x="0" y="10" font-size="2.1" text-anchor="middle" fill="#8a8273" font-family="Helvetica,Arial,sans-serif">* summer time</text>');
    var ot=orderText(year,ord);
    out.push('<text x="0" y="13.2" font-size="2.1" text-anchor="middle" fill="#8a8273" font-family="Helvetica,Arial,sans-serif">'+ot.centre+' here → '+ot.rim+' at rim</text>');
    }
    return {body:out.join('\n'), rings:R};
  }
  // Whole-hour line segments for one month only (used to highlight the current month)
  function monthHours(opts,m){
    var lat=opts.lat,lng=opts.lng,year=opts.year,tz=opts.tz, std=stdOffset(year,tz), out=[], ring=rings(lat,lng,year,tz,opts)[m];
    var t0=doyOf(year,m,1), t1=doyOf(year,m+1,1);
    for(var H=0;H<24;H++){
      var d='',pen=false;
      for(var t=t0;t<=t1;t+=0.25){
        var inst=new Date(Date.UTC(year,0,1)+Math.floor(t)*dayMs+(H-std/60)*3600e3);
        var s=sunPos(inst,lat,lng);
        if(s.alt<1){pen=false;continue;}
        var p=P(s.shadow,ring.r1+(Math.min(t,t1)-t0)/(t1-t0)*(ring.r0-ring.r1));
        d+=(pen?'L':'M')+f(p[0])+' '+f(p[1]); pen=true;
      }
      if(d) out.push(d);
    }
    return out;
  }
  function todayR(date,tz,ord){var p={};fmtFor(tz).formatToParts(date).forEach(function(x){p[x.type]=x.value;});var y=+p.year;return Seq(y,ord).rAt(Seq(y,ord).uOf(doyOf(y,+p.month-1,+p.day)+0.5));}
  return {svg:svg, sunPos:sunPos, clockToDate:clockToDate, rings:rings, orderText:orderText, MONTHS:MONTHS, P:P, todayR:todayR, monthHours:monthHours, tcolor:tcolor, PAINT:PAINT, TBINS:TBINS, stickFor:stickFor};
})();
if (typeof module!=='undefined') module.exports=SunDial;
