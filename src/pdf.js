/* PDF export: A4, 20 cm dial at true scale + instructions for the selected place */
var PDFX=(function(){
  var LIBS=['https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js','https://cdn.jsdelivr.net/npm/svg2pdf.js@2.9.0/dist/svg2pdf.umd.min.js'];
  function loadScript(u){return new Promise(function(res,rej){var s=document.createElement('script');s.src=u;s.onload=res;s.onerror=function(){rej(new Error('could not load '+u.split('/')[4]));};document.head.appendChild(s);});}
  var ready=null;
  function libs(){ if(!ready) ready=(window.jspdf?Promise.resolve():loadScript(window.PDF_LIBS?window.PDF_LIBS[0]:LIBS[0])).then(function(){return window.svg2pdf?null:loadScript(window.PDF_LIBS?window.PDF_LIBS[1]:LIBS[1]);}); return ready; }
  // keep to WinAnsi characters (standard PDF fonts)
  function safe(s){ return String(s).replace(/→/g,'->').replace(/≥/g,'>=').replace(/≤/g,'<=').replace(/[^\u0000-ÿ–—’“”•…€]/g,function(c){var d=c.normalize('NFD').replace(/[̀-ͯ]/g,'');return /^[\u0000-ÿ]+$/.test(d)?d:'?';}); }
  function prepSvg(body){
    var host=document.createElement('div'); host.style.cssText='position:absolute;left:-9999px;top:0;width:800px;height:800px';
    host.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200" width="200" height="200">'+body+'</svg>';
    document.body.appendChild(host);
    var svg=host.firstChild;
    Array.prototype.slice.call(svg.querySelectorAll('text')).forEach(function(t){
      t.textContent=safe(t.textContent);
      if(t.getAttribute('dominant-baseline')==='central'){t.removeAttribute('dominant-baseline'); var fs=parseFloat(t.getAttribute('font-size')||'3'); t.setAttribute('y',(parseFloat(t.getAttribute('y')||'0')+fs*0.35).toFixed(2));}
      if(t.getAttribute('paint-order')==='stroke'){
        var halo=t.cloneNode(true); halo.setAttribute('fill','none'); halo.removeAttribute('paint-order'); halo.setAttribute('stroke-linejoin','round');
        t.parentNode.insertBefore(halo,t); t.removeAttribute('stroke'); t.removeAttribute('stroke-width'); t.removeAttribute('paint-order');
      }
    });
    return {svg:svg,host:host};
  }
  function make(p,dialBody){
    return libs().then(function(){
      var J=window.jspdf.jsPDF, doc=new J({unit:'mm',format:'a4'}), x=prepSvg(dialBody);
      return doc.svg(x.svg,{x:5,y:6,width:200,height:200}).then(function(){ document.body.removeChild(x.host); return doc; });
    }).then(function(doc){
      var ink=[29,27,23], acc=[181,69,43], mute=[122,114,98];
      var hasDst=SunDial.rings(p.lat,p.lng,new Date().getFullYear(),p.tz).some(function(r){return r.dst;});
      var maxAlt=Math.min(90,90-Math.abs(p.lat)+23.44), minH=100*Math.tan(maxAlt*Math.PI/180)/10;
      var place=safe(p.name+(p.cc?', '+p.ccName:''));
      var y=218;
      doc.setFont('helvetica','bold'); doc.setFontSize(14); doc.setTextColor.apply(doc,ink); doc.text('Sundial — '+place,15,y);
      doc.setFont('helvetica','normal'); doc.setFontSize(8); doc.setTextColor.apply(doc,mute);
      doc.text(Math.abs(p.lat).toFixed(2)+'°'+(p.lat>=0?'N':'S')+'  '+Math.abs(p.lng).toFixed(2)+'°'+(p.lng>=0?'E':'W')+'  ·  '+p.tz,195,y,{align:'right'});
      y+=3.5; doc.setDrawColor(203,191,166); doc.setLineWidth(0.3); doc.line(15,y,195,y); y+=5.5;
      var stickTxt=p.stick?((p.stick/10)+' cm above the dial (min. '+minH.toFixed(1)+' cm: the shadow must pass the rim even when the sun is highest), plus 2–3 cm to anchor: rod about '+(p.stick/10+3)+' cm, Ø 5 mm or less. Exactly vertical — check with a spirit level on two sides.')
        :('The sun passes (nearly) overhead here, so no stick keeps the shadow past the rim at noon on those days. Use a tall rod (e.g. 40 cm), Ø 5 mm or less, exactly vertical; read the shadow direction.');
      var steps=[
        ['Print','Print at 100% ("Actual size", not "Fit to page"). The bar must measure 50 mm.'],
        ['Build','Glue on a rigid board, cut the 20 cm circle, drill the centre cross, fix the rod.'],
        ['Stick',stickTxt],
        ['Place','Level, in full sun. Red arrow to true south'+(p.decl!=null?'; with a compass use the blue dashed "compass S" line ('+Math.abs(p.decl).toFixed(1)+'° '+(p.decl<0?'E':'W')+' of true S)':'')+'. Best check: at solar noon the shadow runs along the red solar-noon line.'],
        ['Read','Find today: '+(p.order?p.order.centre+' at the centre, '+p.order.rim+' at the rim, the 1st of each month '+p.order.first:'1 Jan at the centre, 31 Dec at the rim, the 1st of each month innermost')+'. Read the hour line where the shadow crosses today. Numbers are local clock time.'],
      ];
      if(hasDst) steps.push(['Clock change','Months marked * include summer time. In the month the clocks change, readings are 1 h off for the days on the other side of the change.']);
      doc.setFontSize(8.2);
      steps.forEach(function(s,i){
        doc.setFont('helvetica','bold'); doc.setTextColor.apply(doc,acc); doc.text(s[0],15,y);
        doc.setFont('helvetica','normal'); doc.setTextColor.apply(doc,ink);
        var lines=doc.splitTextToSize(safe(s[1]), i===0?66:120); doc.text(lines,40,y,{lineHeightFactor:1.3});
        if(i===0){ doc.setLineWidth(0.6); doc.setDrawColor.apply(doc,ink); doc.line(113,y-1,163,y-1); doc.setLineWidth(0.4); doc.line(113,y-3,113,y+1); doc.line(163,y-3,163,y+1); doc.setFontSize(7); doc.text('50 mm',138,y+4,{align:'center'}); doc.setFontSize(8.2); }
        y+=lines.length*3.8+2.4;
      });
      // stick sketch
      var top=230, base=282, sx=184;
      doc.setFillColor(239,232,216); doc.setDrawColor(138,130,115); doc.setLineWidth(0.25); doc.rect(170,base,26,4,'FD');
      doc.setFillColor.apply(doc,ink); doc.rect(sx-0.9,top,1.8,base+3-top,'F');
      doc.setDrawColor.apply(doc,acc); doc.setLineWidth(0.3); doc.line(175,top,175,base); doc.line(173,top,sx-1.5,top);
      doc.setFillColor.apply(doc,acc); doc.triangle(175,top,174,top+2.2,176,top+2.2,'F'); doc.triangle(175,base,174,base-2.2,176,base-2.2,'F');
      doc.setFont('helvetica','bold'); doc.setFontSize(10); doc.setTextColor.apply(doc,acc); doc.text(p.stick?(p.stick/10)+' cm':'tall',173.6,(top+base)/2,{angle:90,align:'center'});
      doc.setFontSize(7.5); doc.setTextColor.apply(doc,ink); doc.text('Stick',183,top-4,{align:'center'});
      doc.setFont('helvetica','normal'); doc.setFontSize(6.5); doc.setTextColor(90,83,69); doc.text('Ø <= 5 mm',sx+2.2,top+3); doc.text('dial',sx+2.2,base-2); doc.text('+2–3 cm',sx+2.2,base+7.5);
      doc.setFontSize(5.5); doc.setTextColor(138,130,115); doc.text('not to scale',183,base+12,{align:'center'});
      // footer + temperature key
      doc.setFontSize(6.8); doc.setTextColor.apply(doc,mute);
      var foot='Orange line = sunrise, purple = sunset, red = solar noon. Lines are exact for every day.';
      doc.text(foot,15,Math.min(y+0.5,291));
      if(p.temps){
        var lab=['<11°','11–14°','14–17°','17–20°','20–23°','>=23°'], x0=128, sw=11, yb=208.5;
        doc.text('Avg temp',x0-2,yb+2.6,{align:'right'});
        SunDial.PAINT.forEach(function(c,i){var r=parseInt(c.substr(1,2),16),g=parseInt(c.substr(3,2),16),b=parseInt(c.substr(5,2),16);
          doc.setFillColor(r,g,b); doc.setDrawColor(138,130,115); doc.setLineWidth(0.15); doc.rect(x0+i*sw,yb,sw,3.2,'FD'); doc.setFontSize(5.6); doc.text(lab[i],x0+i*sw+sw/2,yb+5.6,{align:'center'});});
        doc.setFontSize(6.2); doc.text(safe('Band colours: average monthly temperature — '+p.tsrc),15,Math.min(y+4,294));
      }
      return doc.output('arraybuffer');
    });
  }
  return {make:make};
})();
