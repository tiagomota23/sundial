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
  function dayR(y,doy){return R_OUT-(doy/yearLen(y))*(R_OUT-R_IN);}
  function doyOf(y,m,d){return (Date.UTC(y,m,d)-Date.UTC(y,0,1))/dayMs;}
  function stdOffset(year,tz){return Math.min(offsetMin(Date.UTC(year,0,15,12),tz),offsetMin(Date.UTC(year,6,15,12),tz));}
  // Stick height (mm) so the shadow always passes the 100 mm rim; null if the sun can be (almost) overhead
  function stickFor(lat){var maxAlt=Math.min(90,90-Math.abs(lat)+23.44); if(maxAlt>=85) return null; return Math.ceil(100*Math.tan(maxAlt*rad)/10)*10+10;}
  function rings(lat,lng,year,tz){
    var std=stdOffset(year,tz);
    return MONTHS.map(function(name,m){
      var noon=clockToDate(year,m,15,12,tz);
      return {m:m,name:name,utcOff:offsetMin(noon.valueOf(),tz),dst:offsetMin(noon.valueOf(),tz)>std,dec:sunPos(noon,lat,lng).dec,
        r1:dayR(year,doyOf(year,m,1)),r0:dayR(year,doyOf(year,m+1,1))};
    });
  }
  function P(bearing,r){var a=bearing*rad;return [r*Math.sin(a),-r*Math.cos(a)];}
  function f(n){return n.toFixed(2);}
  function xml(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');}
  function svg(opts){
    var lat=opts.lat,lng=opts.lng,year=opts.year,tz=opts.tz,place=opts.place||'',temps=opts.temps;
    var R=rings(lat,lng,year,tz), out=[], ink='#1d1b17', accent='#b5452b', N=yearLen(year), std=stdOffset(year,tz);
    var north=lat>=0, side=north?157:23;     // label column on the side shadows avoid most
    out.push('<circle cx="0" cy="0" r="100" fill="#fffdf8" stroke="'+ink+'" stroke-width="0.4"/>');
    R.forEach(function(r){ r.temp=temps?temps[r.m]:null; r.col=temps?tcolor(temps[r.m]):NEUTRAL[r.m%2];
      out.push('<circle cx="0" cy="0" r="'+f(r.r1)+'" fill="'+r.col+'" stroke="#8a8273" stroke-width="0.15"/>'); });
    out.push('<circle cx="0" cy="0" r="'+R_IN+'" fill="#fffdf8" stroke="#8a8273" stroke-width="0.25"/>');
    // hour curves at whole/half hours of standard time
    for(var H=0;H<24;H+=0.5){
      var d='', pen=false;
      for(var t=0;t<=N;t+=1){
        var inst=new Date(Date.UTC(year,0,1)+t*dayMs+(H-std/60)*3600e3);
        var s=sunPos(inst,lat,lng);
        if(s.alt<1){pen=false;continue;}
        var p=P(s.shadow,dayR(year,t));
        d+=(pen?'L':'M')+f(p[0])+' '+f(p[1]); pen=true;
      }
      if(d) out.push('<path d="'+d+'" fill="none" stroke="'+ink+'" stroke-width="'+(H%1===0?0.32:0.14)+'"'+(H%1===0?'':' stroke-dasharray="1 0.8" opacity=".7"')+' stroke-linejoin="round"/>');
    }
    // sunrise, sunset and solar-noon lines (shadow direction at those moments, every day)
    var srD='',ssD='',nD='',pen1=false,pen2=false,prevNb=null,srLab=null,ssLab=null,nLab=null, h0=-0.833*rad, phi=lat*rad;
    for(var t=0;t<=N;t+=1){
      var dd=sunPos(new Date(Date.UTC(year,0,1,12)+t*dayMs-lng/15*3600e3),lat,lng).dec*rad, r=dayR(year,t+0.5);
      var c=(Math.sin(dd)-Math.sin(phi)*Math.sin(h0))/(Math.cos(phi)*Math.cos(h0));
      if(c>=-1&&c<=1){
        var A=Math.acos(c)/rad, p1=P(A+180,r), p2=P(180-A,r);
        srD+=(pen1?'L':'M')+f(p1[0])+' '+f(p1[1]); ssD+=(pen1?'L':'M')+f(p2[0])+' '+f(p2[1]); pen1=true;
        if(t===80){srLab=P(A+180,r+3.2); ssLab=P(180-A,r+3.2);}
      } else pen1=false;
      var nb=dd<phi?0:180, pn=P(nb,r);
      nD+=((prevNb===nb)?'L':'M')+f(pn[0])+' '+f(pn[1]); prevNb=nb;
      if(t===20) nLab=P(nb,r);
    }
    out.push('<path d="'+srD+'" fill="none" stroke="#d9822b" stroke-width="0.7" stroke-linejoin="round"/>');
    out.push('<path d="'+ssD+'" fill="none" stroke="#7d55a8" stroke-width="0.7" stroke-linejoin="round"/>');
    out.push('<path d="'+nD+'" fill="none" stroke="'+accent+'" stroke-width="0.55"/>');
    function lab(p,txt,col,anchor){ if(p) out.push('<text x="'+f(p[0])+'" y="'+f(p[1])+'" font-size="2.4" font-weight="bold" text-anchor="'+anchor+'" dominant-baseline="central" fill="'+col+'" stroke="#fffdf8" stroke-width="0.8" paint-order="stroke" font-family="Helvetica,Arial,sans-serif">'+txt+'</text>'); }
    lab(srLab,'sunrise','#d9822b',srLab&&srLab[0]<0?'end':'start'); lab(ssLab,'sunset','#7d55a8',ssLab&&ssLab[0]<0?'end':'start');
    if(nLab) lab([nLab[0]-2,nLab[1]],'solar noon',accent,'end');
    // labels: legal clock time at mid-month (aligned with the standard-time curves)
    R.forEach(function(r){
      var tm=doyOf(year,r.m,15), shift=(r.utcOff-std)/60;
      for(var H=0;H<24;H++){
        var inst=new Date(Date.UTC(year,r.m,15)+(H-std/60)*3600e3), s=sunPos(inst,lat,lng);
        if(s.alt<1) continue;
        var hl=((H+shift)%24+24)%24, lab=(hl%1===0)?String(hl):(Math.floor(hl)+':'+String(Math.round((hl%1)*60)).padStart(2,'0'));
        var c=P(s.shadow,dayR(year,tm+0.5));
        out.push('<text x="'+f(c[0])+'" y="'+f(c[1])+'" font-size="2.3" text-anchor="middle" dominant-baseline="central" fill="'+ink+'" stroke="'+r.col+'" stroke-width="0.9" paint-order="stroke" font-family="Helvetica,Arial,sans-serif">'+lab+'</text>');
      }
    });
    // solar-noon dots: shadow points away from the sun at local noon
    R.forEach(function(r){
      var c=P(r.dec<lat?0:180,(r.r0+r.r1)/2);
      out.push('<circle cx="'+f(c[0])+'" cy="'+f(c[1])+'" r="1.05" fill="'+accent+'" stroke="#fffdf8" stroke-width="0.3"/>');
    });
    R.forEach(function(r){
      var c=P(side,(r.r0+r.r1)/2);
      out.push('<text x="'+f(c[0])+'" y="'+f(c[1])+'" font-size="2.6" font-weight="bold" text-anchor="middle" dominant-baseline="central" fill="'+accent+'" stroke="'+r.col+'" stroke-width="0.8" paint-order="stroke" font-family="Helvetica,Arial,sans-serif">'+r.name+(r.dst?'*':'')+(r.temp!=null?' '+Math.round(r.temp)+'°':'')+'</text>');
    });
    // true-south arrow
    out.push('<line x1="0" y1="'+(R_IN+2)+'" x2="0" y2="88" stroke="'+accent+'" stroke-width="0.9"/>');
    out.push('<path d="M0 95 L-3.2 86.5 L3.2 86.5 Z" fill="'+accent+'"/>');
    [['N',0,-96.5],['E',96.8,0],['W',-96.8,0]].forEach(function(a){out.push('<text x="'+a[1]+'" y="'+a[2]+'" font-size="3.2" text-anchor="middle" dominant-baseline="central" fill="#8a8273" font-family="Helvetica,Arial,sans-serif">'+a[0]+'</text>');});
    out.push('<text x="5.5" y="92" font-size="4" font-weight="bold" fill="'+accent+'" font-family="Helvetica,Arial,sans-serif">S</text>');
    // compass (magnetic) south = true south + declination (negative = west)
    if(opts.decl!=null){
      var mb=180+opts.decl, m1=P(mb,R_IN+2), m2=P(mb,99), ml=P(mb,91), sideX=opts.decl<0?-1:1;
      // label inside the January band beside the compass line; between line and arrow when the line is far out, so it never reaches the rim, the arrow or the month labels
      var mx=ml[0], la=(mx<=-21||(mx>8&&mx<21))?'start':'end', lx=Math.abs(mx)<=8?Math.min(mx,0)-5.5:(la==='start'?mx+3:mx-3);
      out.push('<line x1="'+f(m1[0])+'" y1="'+f(m1[1])+'" x2="'+f(m2[0])+'" y2="'+f(m2[1])+'" stroke="#2f5d8a" stroke-width="0.35" stroke-dasharray="2 1"/>');
      out.push('<text x="'+f(lx)+'" y="'+f(ml[1]-1.2)+'" font-size="2.3" font-weight="bold" text-anchor="'+la+'" fill="#2f5d8a" stroke="#fffdf8" stroke-width="0.8" paint-order="stroke" font-family="Helvetica,Arial,sans-serif">compass S</text>');
      out.push('<text x="'+f(lx)+'" y="'+f(ml[1]+1.6)+'" font-size="1.9" text-anchor="'+la+'" fill="#2f5d8a" stroke="#fffdf8" stroke-width="0.7" paint-order="stroke" font-family="Helvetica,Arial,sans-serif">'+Math.abs(opts.decl).toFixed(1)+'° '+(opts.decl<0?'E':'W')+' of true S</text>');
    }
    var stick=opts.stick;
    out.push('<circle cx="0" cy="0" r="2.5" fill="none" stroke="'+ink+'" stroke-width="0.3"/>');
    out.push('<path d="M-5 0H-3M3 0H5M0 -5V-3M0 3V5" stroke="'+ink+'" stroke-width="0.3"/>');
    out.push('<text x="0" y="-11" font-size="2.6" text-anchor="middle" fill="#8a8273" font-family="Helvetica,Arial,sans-serif">'+xml(place)+'</text>');
    out.push('<text x="0" y="-7.5" font-size="2.1" text-anchor="middle" fill="#8a8273" font-family="Helvetica,Arial,sans-serif">'+(stick?'stick '+(stick/10)+' cm, vertical':'vertical stick')+'</text>');
    if(R.some(function(r){return r.dst;})) out.push('<text x="0" y="10" font-size="2.1" text-anchor="middle" fill="#8a8273" font-family="Helvetica,Arial,sans-serif">* summer time</text>');
    out.push('<text x="0" y="13.2" font-size="2.1" text-anchor="middle" fill="#8a8273" font-family="Helvetica,Arial,sans-serif">1 Jan at rim → 31 Dec here</text>');
    return {body:out.join('\n'), rings:R};
  }
  // Whole-hour line segments for one month only (used to highlight the current month)
  function monthHours(opts,m){
    var lat=opts.lat,lng=opts.lng,year=opts.year,tz=opts.tz, std=stdOffset(year,tz), out=[];
    var t0=doyOf(year,m,1), t1=doyOf(year,m+1,1);
    for(var H=0;H<24;H++){
      var d='',pen=false;
      for(var t=t0;t<=t1;t+=0.25){
        var inst=new Date(Date.UTC(year,0,1)+Math.floor(t)*dayMs+(H-std/60)*3600e3);
        var s=sunPos(inst,lat,lng);
        if(s.alt<1){pen=false;continue;}
        var p=P(s.shadow,dayR(year,Math.min(t,t1)));
        d+=(pen?'L':'M')+f(p[0])+' '+f(p[1]); pen=true;
      }
      if(d) out.push(d);
    }
    return out;
  }
  function todayR(date,tz){var p={};fmtFor(tz).formatToParts(date).forEach(function(x){p[x.type]=x.value;});var y=+p.year;return dayR(y,doyOf(y,+p.month-1,+p.day)+0.5);}
  return {svg:svg, sunPos:sunPos, rings:rings, P:P, todayR:todayR, monthHours:monthHours, tcolor:tcolor, PAINT:PAINT, TBINS:TBINS, stickFor:stickFor};
})();
if (typeof module!=='undefined') module.exports=SunDial;
