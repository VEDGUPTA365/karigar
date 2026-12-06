/* Karigar's two-workshop opening. Portraits come from the supplied project deck.
 * All animation, textures and playback work locally, including the standalone file. */
(() => {
  'use strict';
  const SEEN = 'karigar.opening.thread-clay.v2';
  const LENGTH = 7550;
  const imageFor = name => window.KarigarIllustrations?.[name] || '/reference/' + name + '.webp';
  const limit = n => Math.max(0, Math.min(1, n));
  const ease = n => { const t = limit(n); return t * t * (3 - 2 * t); };
  const interval = (t, a, b) => ease((t - a) / (b - a));
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  let active = null;
  let played = false;

  const labels = {
    en: {
      description: 'Opening film. A tailor stitches a border around the page. A potter shapes its centre. The finished cloth opens onto Karigar.',
      skip: 'Skip opening', enter: 'Enter Karigar', brand: 'Karigar', journal: 'The living craft journal',
      place: ['Prayagraj · Uttar Pradesh', 'Jaipur · Rajasthan'],
      title: [['The first', 'stitch.'], ['A shape', 'in the clay.']],
      credit: ['Irfan Ansari · Textile studio', 'Mohan Lal · Pottery studio'],
      scene: ['Threadwork', 'The potter’s wheel', 'The craft journal']
    },
    hi: {
      description: 'प्रारंभिक दृश्य। दर्ज़ी पन्ने के किनारों को सिलता है। कुम्हार बीच में मिट्टी को आकार देता है। फिर कारीगर का पन्ना खुलता है।',
      skip: 'सीधे आगे बढ़ें', enter: 'कारीगर खोलें', brand: 'कारीगर', journal: 'जीवित शिल्प की पत्रिका',
      place: ['प्रयागराज · उत्तर प्रदेश', 'जयपुर · राजस्थान'],
      title: [['पहला', 'टाँका।'], ['मिट्टी', 'ले आकार।']],
      credit: ['इरफ़ान अंसारी · सिलाई कार्यशाला', 'मोहन लाल · मिट्टी की कार्यशाला'],
      scene: ['सिलाई', 'कुम्हार का चाक', 'शिल्प पत्रिका']
    }
  };

  function geometry(w, h, sec, stage) {
    const mobile = w <= 650 && h > w;
    const scale = stage === 0 ? 1.012 + .055 * interval(sec, 0, 3.2) : 1.05 - .065 * interval(sec, 2.5, 6.1);
    const width = (mobile ? Math.max(w * 1.04, h * .48) : Math.max(w * .63, h * .69)) * scale;
    const height = width * 1450 / 967;
    const focus = stage === 0 ? .51 : .57;
    const aimX = mobile ? (.51 + .02 * Math.cos(sec * .35)) * w : (stage === 0 ? .734 : .685 - .022 * interval(sec, 3.1, 5.95)) * w;
    const aimY = mobile ? h * .34 : h * .51;
    return { x: aimX - width * focus, y: aimY - height * (mobile ? .42 : .455), width, height };
  }

  const vertex = 'attribute vec2 point;varying vec2 uv;void main(){uv=vec2(point.x*.5+.5,.5-point.y*.5);gl_Position=vec4(point,0.,1.);}';
  const fragment = [
    'precision mediump float;',
    'varying vec2 uv;',
    'uniform sampler2D tailor; uniform sampler2D potter;',
    'uniform vec4 clothFrame; uniform vec4 clayFrame;',
    'uniform float time; uniform float blend; uniform float shaping;',
    'float oval(vec2 p,vec2 c,vec2 radius){vec2 d=(p-c)/radius;return exp(-dot(d,d)*1.75);}',
    'vec3 ground(vec2 p){return mix(vec3(.077,.127,.136),vec3(.219,.206,.168),.33+.5*p.x);}',
    'float edge(vec2 p){return smoothstep(-.002,.07,p.x)*(1.-smoothstep(.993,1.004,p.x))*smoothstep(-.003,.026,p.y)*(1.-smoothstep(.97,1.002,p.y));}',
    'void main(){',
    'vec2 a=(uv-clothFrame.xy)/clothFrame.zw; vec2 b=(uv-clayFrame.xy)/clayFrame.zw;',
    'vec2 feed=a;',
    'feed.x+=.004*sin(11.*time+15.*a.x)*oval(a,vec2(.64,.553),vec2(.24,.090));',
    'feed.y+=.005*sin(12.*time)*oval(a,vec2(.511,.505),vec2(.034,.100));',
    'feed.y+=.004*sin(6.*time)*oval(a,vec2(.61,.525),vec2(.13,.052));',
    'vec2 clay=b; float body=oval(b,vec2(.584,.578),vec2(.145,.166));',
    'clay.y-=(.684-b.y)*.27*(1.-shaping)*body;',
    'clay.x+=(b.x-.584)*(.32*(1.-shaping)+.047*sin(time*3.5+b.y*15.))*body;',
    'clay.y+=.005*sin(time*4.)*oval(b,vec2(.626,.486),vec2(.12,.082));',
    'clay.x+=.004*sin(time*3.)*oval(b,vec2(.49,.535),vec2(.09,.09));',
    'vec3 ta=texture2D(tailor,clamp(feed,0.,1.)).rgb;',
    'vec3 po=texture2D(potter,clamp(clay,0.,1.)).rgb;',
    'vec2 spin=(b-vec2(.58,.685))/vec2(.31,.060);',
    'float disc=(1.-smoothstep(.80,.92,dot(spin,spin)))*smoothstep(.48,.74,dot(spin,spin));',
    'po+=vec3(.034,.021,.008)*disc*(.5+.5*sin(9.*atan(spin.y,spin.x)-time*5.));',
    'vec3 paper=ground(uv); vec3 col=mix(mix(paper,ta,edge(a)),mix(paper,po,edge(b)),blend);',
    'col=mix(vec3(dot(col,vec3(.299,.587,.114))),col,.91);',
    'gl_FragColor=vec4(col,1.);}'
  ].join('\n');

  // Image deformations follow the needle, turning wheel and moving clay on the original paintings.
  function portraitFilm(canvas, images) {
    let gl;
    try { gl = canvas.getContext('webgl', { alpha:false, antialias:false, depth:false, powerPreference:'low-power' }); } catch (_) { return null; }
    if (!gl) return null;
    const resources = [];
    const release = () => {
      for (const [type, resource] of resources.reverse()) gl['delete' + type](resource);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
    try {
      function shader(type, source) {
        const result = gl.createShader(type);resources.push(['Shader',result]);
        gl.shaderSource(result,source);gl.compileShader(result);
        if (!gl.getShaderParameter(result,gl.COMPILE_STATUS)) throw Error('Portrait shader unavailable');
        return result;
      }
      const program = gl.createProgram();resources.push(['Program',program]);
      gl.attachShader(program,shader(gl.VERTEX_SHADER,vertex));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fragment));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error('Portrait composition unavailable');
      gl.useProgram(program);
      const buffer=gl.createBuffer();resources.push(['Buffer',buffer]);
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
      const attribute=gl.getAttribLocation(program,'point');
      gl.enableVertexAttribArray(attribute);gl.vertexAttribPointer(attribute,2,gl.FLOAT,false,0,0);
      const uniforms={};
      for(const name of ['tailor','potter','clothFrame','clayFrame','time','blend','shaping']) uniforms[name]=gl.getUniformLocation(program,name);
      for(const [i,image] of images.entries()) {
        const texture=gl.createTexture();resources.push(['Texture',texture]);
        gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,texture);
        for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE);
        for(const filter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,filter,gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,image);gl.uniform1i(uniforms[i?'potter':'tailor'],i);
      }
      return {
        draw(w,h,t,b,a,c) {
          gl.viewport(0,0,canvas.width,canvas.height);
          gl.uniform4f(uniforms.clothFrame,a.x/w,a.y/h,a.width/w,a.height/h);
          gl.uniform4f(uniforms.clayFrame,c.x/w,c.y/h,c.width/w,c.height/h);
          gl.uniform1f(uniforms.time,t);gl.uniform1f(uniforms.blend,b);gl.uniform1f(uniforms.shaping,interval(t,2.95,5.8));
          gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
        },
        release
      };
    } catch (_) {release();return null;}
  }

  // Some offline browsers disable WebGL for file URLs. An image-strip renderer
  // still lifts and shapes the photographed clay on the wheel in those browsers.
  function paintedFilm(canvas, images) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const drawStrip = (im, box, sx, sy, sw, sh, dx, dy, dw, dh) => {
      if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return;
      ctx.drawImage(im, sx * im.width, sy * im.height, sw * im.width, sh * im.height,
        box.x + dx * box.width, box.y + dy * box.height, dw * box.width + .45, dh * box.height + .45);
    };
    function clayLayer(im, box, t) {
      ctx.drawImage(im,box.x,box.y,box.width,box.height);
      const progress = interval(t, 2.95, 5.8);
      const xs = [.38,.465,.515,.58,.647,.704,.790];
      const rowCount=24,top=.404,bottom=.738,dy=(bottom-top)/rowCount;
      function shiftY(y, weight) {
        const influence = Math.exp(-Math.pow((y-.546)/.108,2)*1.65);
        return y + (.675-y)*.245*(1-progress)*influence*weight;
      }
      function shiftX(x,y) {
        const influence=Math.exp(-Math.pow((y-.58)/.112,2)*1.6-Math.pow((x-.58)/.132,2)*1.6);
        return x-(x-.58)*influence*(.30*(1-progress)+.025*Math.sin(t*3.1+y*15));
      }
      for(let r=0;r<rowCount;r++) {
        const y=top+r*dy;
        for(let j=0;j<xs.length-1;j++) {
          const left=xs[j],right=xs[j+1],weight=Math.exp(-Math.pow(((left+right)*.5-.58)/.138,2)*1.6);
          const x=shiftX(left,y),yy=shiftY(y,weight);
          drawStrip(im,box,left,y,right-left,dy,x,yy,shiftX(right,y)-x,shiftY(y+dy,weight)-yy);
        }
      }
    }
    return {
      draw(w,h,t,blend,a,c) {
        ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
        ctx.fillStyle='#25302d';ctx.fillRect(0,0,w,h);
        if(blend<1)ctx.drawImage(images[0],a.x,a.y,a.width,a.height);
        if(blend>0){ctx.save();ctx.globalAlpha=blend;clayLayer(images[1],c,t);ctx.restore()}
      },
      release(){}
    };
  }

  function needle(ctx, x, y, angle, size) {
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);
    ctx.shadowColor='#302720';ctx.shadowBlur=3;ctx.fillStyle='#ebd7b1';
    ctx.beginPath();ctx.moveTo(size*.26,0);ctx.lineTo(-size*.60,-1.4);
    ctx.quadraticCurveTo(-size*.88,-2.3,-size*.92,0);
    ctx.quadraticCurveTo(-size*.89,2.1,-size*.60,1.3);ctx.closePath();ctx.fill();
    ctx.strokeStyle='#624f3e';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(-size*.82,0);ctx.lineTo(-size*.69,0);ctx.stroke();ctx.restore();
  }

  // Each stitch is a short diagonal crossing the material. The loose length narrows as it is drawn through.
  function stitchRun(ctx,x0,x1,y,progress,direction,origin) {
    const length=Math.abs(x1-x0),span=length*limit(progress),pitch=12;
    const sign=x1>x0?1:-1;
    const head=x0+sign*span;
    ctx.save();ctx.lineJoin='round';ctx.lineCap='round';ctx.lineWidth=1.6;
    for(let d=0;d<span;d+=pitch) {
      const over=Math.min(pitch*.72,span-d),x=x0+sign*d,angle=(d/pitch%2===0?1:-1)*direction;
      ctx.beginPath();ctx.moveTo(x,y-angle*2.5);ctx.lineTo(x+sign*over,y+angle*2.5*over/(pitch*.72));
      ctx.strokeStyle=d>span-40?'#f5cca0':'#cfa477';ctx.stroke();
    }
    if(progress>.015&&progress<.995){
      const a=limit(progress),lift=23+10*Math.sin(progress*8);
      ctx.beginPath();ctx.moveTo(head,y);
      ctx.bezierCurveTo(head-sign*80,y-direction*lift,head-sign*54,y-direction*lift*2.35,head-sign*140,y-direction*lift*1.75);
      if(origin)ctx.quadraticCurveTo((head+origin.x)/2,Math.min(y,origin.y)-27,origin.x,origin.y);
      ctx.strokeStyle='rgba(238,183,116,.76)';ctx.lineWidth=1.2;ctx.stroke();
      needle(ctx,head+2*sign,y+Math.sin(a*110)*2,sign>0?-.12:Math.PI+.12,30);
    }
    ctx.restore();
  }

  function pottery(ctx,g,t,w,h) {
    const enter=interval(t,2.96,3.62)*(1-interval(t,5.65,6.41));
    if(enter<=0)return;
    const trace=interval(t,3.15,5.35),phase=interval(t,3.0,5.79),cx=g.x+.584*g.width;
    const pos=(rx,ry)=>[g.x+rx*g.width,g.y+(ry+.029*(1-phase)*limit((.69-ry)/.18))*g.height];
    const coords=[[.478,.670],[.468,.657],[.463,.632],[.468,.606],[.480,.584],[.498,.558],[.510,.535],[.516,.508],[.510,.497],[.498,.492],[.526,.492],[.561,.491],[.610,.491],[.646,.492],[.666,.493],[.658,.502],[.657,.518],[.662,.539],[.675,.560],[.695,.580],[.708,.607],[.713,.633],[.711,.654],[.700,.672],[.667,.677],[.610,.680],[.553,.679],[.506,.675],[.478,.670]].map(p=>pos(...p));
    ctx.save();ctx.globalAlpha=enter*.76;ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=Math.max(1.2,Math.min(2,w/780));ctx.strokeStyle='#f1bd7e';
    ctx.beginPath();ctx.moveTo(...coords[0]);const count=trace*(coords.length-1);
    for(let i=1;i<=Math.floor(count);i++)ctx.lineTo(...coords[i]);
    if(count>0&&count<coords.length-1){const a=coords[Math.floor(count)],b=coords[Math.floor(count)+1],f=count%1;ctx.lineTo(a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f);}
    ctx.stroke();
    const wheelY=g.y+g.height*.691;
    for(let i=0;i<3;i++){
      ctx.strokeStyle='rgba(244,198,138,'+(.6-i*.13)+')';ctx.lineWidth=1;
      ctx.beginPath();const start=(t*1.4+i*2.05)%(Math.PI*2);ctx.ellipse(cx,wheelY+i,g.width*(.192+i*.035),g.height*(.024+i*.004),-.018,start,start+.9+phase*.55);ctx.stroke();
    }
    // The highlight travels from the base to the rim as the clay rises between the maker's hands.
    const y=.657-phase*.158, widening=.066+.048*Math.sin(phase*Math.PI+.35);
    ctx.strokeStyle='rgba(255,215,160,.85)';ctx.beginPath();
    ctx.ellipse(cx,g.y+y*g.height,g.width*widening,Math.max(2,g.height*.006),0,.24,Math.PI-.2);ctx.stroke();ctx.restore();
  }

  function marks(ctx,w,h,t,a,c) {
    ctx.clearRect(0,0,w,h);
    const mobile=w<=650&&h>w,pad=mobile?15:23;
    const cloth=1-interval(t,2.93,3.75);
    if(cloth>0) {
      ctx.save();ctx.globalAlpha=cloth;
      const progress=interval(t,.15,2.86);
      const origin={x:a.x+.511*a.width,y:a.y+.537*a.height};
      stitchRun(ctx,pad,w-pad,pad+3,progress,-1,null);
      stitchRun(ctx,w-pad,pad,h-pad-3,progress,1,origin);
      if(t<2.96) {
        const bob=Math.sin(t*15)*4;ctx.strokeStyle='rgba(247,216,175,.86)';ctx.lineWidth=1.1;
        ctx.beginPath();ctx.moveTo(origin.x,origin.y-19+bob);ctx.lineTo(origin.x,origin.y+1+bob);ctx.stroke();
      }
      ctx.restore();
    }
    pottery(ctx,c,t,w,h);
  }

  function markSeen(){played=true;try{sessionStorage.setItem(SEEN,'1')}catch(_){}}
  function seen(){try{return played||sessionStorage.getItem(SEEN)==='1'}catch(_){return played}}
  function skip(){if(active)active.stop()}
  function play(options={}) {
    if(active)return;
    const reduced=motionPreference.matches;
    if(reduced&&options.auto){markSeen();return;}
    const hi=(document.documentElement.lang||'en').toLowerCase().startsWith('hi'),l=hi?labels.hi:labels.en;
    const previous=document.activeElement,dialog=document.createElement('dialog');
    dialog.id='karigar-opening';dialog.lang=hi?'hi':'en';
    dialog.setAttribute('aria-label',l.description);
    dialog.innerHTML='<div class="ko-stage" aria-hidden="true"><img class="ko-fallback" alt=""><canvas class="ko-film"></canvas><div class="ko-tone"></div><div class="ko-shadowlight"></div><div class="ko-noise"></div><div class="ko-rule"></div><canvas class="ko-sewing"></canvas></div>'+
      '<div class="ko-head"><span class="ko-brand" aria-hidden="true">'+l.brand+'<b>.</b></span><button class="ko-skip" type="button">'+(reduced?l.enter:l.skip)+'</button></div>'+
      '<div class="ko-callout" aria-hidden="true"><div class="ko-location"></div><h2 class="ko-title"><span></span><em></em></h2></div>'+
      '<div class="ko-placement" aria-hidden="true"><span class="ko-plate"></span></div>'+
      '<div class="ko-end" aria-hidden="true"><div class="ko-end-title">'+l.brand+'<b>.</b></div><div class="ko-end-sub">'+l.journal+'</div></div>'+
      '<div class="ko-foot" aria-hidden="true"><span class="ko-progress"><i></i><i></i><i></i></span><span class="ko-scene-name"></span></div>';
    const find=selector=>dialog.querySelector(selector);
    let film=find('.ko-film');
    const overlay=find('.ko-sewing'),context=overlay.getContext('2d'),skipButton=find('.ko-skip'),fallback=find('.ko-fallback'),copy=find('.ko-callout'),terminal=find('.ko-end');
    const bars=Array.from(dialog.querySelectorAll('.ko-progress i'));
    const previousOverflow=document.body.style.overflow;
    let player=null,request=0,timer=0,done=false,chapter=-1,w=0,h=0,dpr=1;
    function stop() {
      if(done)return;done=true;active=null;cancelAnimationFrame(request);clearTimeout(timer);
      window.removeEventListener('hashchange',stop);
      motionPreference.removeEventListener?.('change',onMotion);
      if(player)player.release();
      if(dialog.open&&typeof dialog.close==='function')dialog.close();
      dialog.remove();document.body.style.overflow=previousOverflow;
      if(previous&&previous!==document.body&&previous.isConnected)previous.focus({preventScroll:true});
      else document.querySelector('main')?.focus({preventScroll:true});
    }
    function onMotion(){if(motionPreference.matches)stop()}
    active={stop};markSeen();document.body.append(dialog);
    document.body.style.overflow='hidden';
    try{dialog.showModal()}catch(_){dialog.setAttribute('open','');dialog.style.zIndex='2147483000'}
    skipButton.addEventListener('click',stop);dialog.addEventListener('cancel',e=>{e.preventDefault();stop()});
    window.addEventListener('hashchange',stop);motionPreference.addEventListener?.('change',onMotion);
    skipButton.focus({preventScroll:true});
    const pictures=['tailor','potter'].map(name=>{const im=new Image();im.src=imageFor(name);return im});
    fallback.src=pictures[0].src;film.style.visibility='hidden';terminal.style.zIndex='3';find('.ko-head').style.zIndex='5';
    function scene(n) {
      if(n===chapter)return;chapter=n;
      find('.ko-scene-name').textContent=l.scene[n];
      if(n<2){find('.ko-location').textContent=l.place[n];find('.ko-title span').textContent=l.title[n][0];find('.ko-title em').textContent=l.title[n][1];find('.ko-plate').textContent=l.credit[n];fallback.src=pictures[n].src;}
    }
    scene(0);
    if(reduced){scene(2);terminal.style.opacity='1';copy.hidden=true;find('.ko-placement').hidden=true;find('.ko-foot').hidden=true;return;}
    Promise.all(pictures.map(im=>im.decode?im.decode():new Promise((yes,no)=>{if(im.complete&&im.naturalWidth)yes();else{im.onload=yes;im.onerror=no}}))).then(()=>{
      if(done)return;player=portraitFilm(film,pictures);
      if(!player){const surface=document.createElement('canvas');surface.className='ko-film';surface.width=film.width;surface.height=film.height;film.replaceWith(surface);film=surface;player=paintedFilm(film,pictures)}
      if(player)film.style.visibility='visible';
    }).catch(()=>{ /* The painted still and animated stitches remain available. */ });
    let start=null;
    function frame(ts) {
      if(done)return;
      if(start===null)start=ts;
      const elapsed=ts-start,t=elapsed/1000;
      if(elapsed>=LENGTH){stop();return}
      const nw=dialog.clientWidth,nh=dialog.clientHeight;
      if(nw!==w||nh!==h){w=nw;h=nh;dpr=Math.min(window.devicePixelRatio||1,1.65,1850/Math.max(1,w),1500/Math.max(1,h));
        for(const surface of [film,overlay]){surface.width=Math.max(1,Math.round(w*dpr));surface.height=Math.max(1,Math.round(h*dpr));}}
      if(!w||!h){request=requestAnimationFrame(frame);return;}
      const a=geometry(w,h,t,0),c=geometry(w,h,t,1),blend=interval(t,2.68,3.38);
      const n=t<3.03?0:t<5.94?1:2;scene(n);
      if(player)player.draw(w,h,t,blend,a,c);
      else {const box=n===0?a:c;Object.assign(fallback.style,{left:box.x+'px',top:box.y+'px',width:box.width+'px',height:box.height+'px'});}
      if(context){context.setTransform(dpr,0,0,dpr,0,0);marks(context,w,h,t,a,c)}
      const ink=n===0?1-interval(t,2.66,3.02):n===1?interval(t,3.03,3.44)*(1-interval(t,5.65,5.98)):0;
      copy.style.opacity=String(ink);copy.style.transform='translateY('+((1-ink)*11)+'px)';
      find('.ko-placement').style.opacity=String(ink);terminal.style.opacity=String(interval(t,5.73,6.28));
      const split=interval(t,6.73,7.53);dialog.style.setProperty('--ko-open',(-2+split*54)+'%');
      if(split>0){dialog.classList.add('ko-parting');dialog.style.opacity=String(1-split*.8);}
      const boundaries=[0,3.03,5.94,7.55];bars.forEach((b,i)=>b.style.setProperty('--ko-p',limit((t-boundaries[i])/(boundaries[i+1]-boundaries[i]))));
      request=requestAnimationFrame(frame);
    }
    request=requestAnimationFrame(frame);timer=setTimeout(stop,LENGTH+2200);
  }

  window.KarigarOpening={play,skip};
  document.addEventListener('click',event=>{if(event.target.closest?.('[data-karigar-replay]')){event.preventDefault();play()}});
  function boot(){if(!seen()&&['','#home','#/'].includes(location.hash))play({auto:true})}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
