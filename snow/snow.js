/*!
 * Sugrob Snow — standalone Canvas 2D snowfall.
 * <script defer src="./snow.js"></script>
 * Optional data-preset="calm|snow|storm", data-density="1", data-wind="0.35",
 * data-speed="1", data-enabled="true", data-interactive="true", data-repulsion="1",
 * data-fps="60", data-z-index="2147483646".
 * density: 0.1..2, wind: -2 (left)..2 (right), speed: 0.3..2, fps: 15..60.
 * The interactive option controls pointer, touch and native scroll response.
 * repulsion: 0..3 (1 = 100%). Zero disables pointer and touch forces only.
 * Explicit values override their weather preset. data-enabled="false" starts paused.
 * window.SugrobSnow.set({wind: -1}), .gust(x,y), .stop(), .start(), .destroy()
 * For custom virtual scroll ONLY, call .scrollBy(deltaY) in CSS pixels.
 * With reduced motion enabled the effect waits for an explicit .start().
 */
(function () {
  'use strict';
  if (window.SugrobSnow) return;
  const data = document.currentScript?.dataset || {};
  const presets = {
    calm:  { density: 0.52, wind: 0.08, speed: 0.72 },
    snow:  { density: 1, wind: 0.35, speed: 1 },
    storm: { density: 1.85, wind: 1.65, speed: 1.35 }
  };
  const opts = { ...presets.snow, fps: 60, enabled: true, interactive: true, repulsion: 1, zIndex: 2147483646 };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const PI = Math.PI, TAU = 2 * PI, rand = Math.random, sin = Math.sin;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('data-sugrob-snow', '');
  const style = canvas.style;
  const css = { position: 'fixed', inset: '0', width: '100%', height: '100%',
    'max-width': 'none', 'max-height': 'none', 'pointer-events': 'none',
    display: 'block', margin: 0, border: 0, padding: 0, 'box-sizing': 'border-box',
    transform: 'none', background: 'transparent', opacity: 1 };
  for (const key in css) style.setProperty(key, css[key], 'important');

  // A small shared sprite sheet. Lens blur and crystal geometry are baked once.
  const tile = 72;
  let atlas;
  function makeAtlas() {
    atlas = document.createElement('canvas');
    atlas.width = tile * 12;
    atlas.height = tile;
    const c = atlas.getContext('2d');
    for (let i = 0; i < 12; i++) {
      c.save();
      c.translate(tile * i + tile / 2, tile / 2);
      const glow = c.createRadialGradient(0,0,0,0,0,35);
      if (i < 3) {
        const a = i === 0 ? 1 : i === 1 ? 0.97 : 0.7;
        glow.addColorStop(0, 'rgba(255,255,255,'+a+')');
        glow.addColorStop(i ? .24 : .46, 'rgba(247,252,255,'+(a*.92)+')');
        glow.addColorStop(i ? .59 : .68, 'rgba(223,240,255,'+(i === 2 ? .35 : .68)+')');
        glow.addColorStop(.85, 'rgba(137,170,219,.1)');
      } else {
        glow.addColorStop(0, 'rgba(255,255,255,.92)');
        glow.addColorStop(.3, 'rgba(238,248,255,.48)');
        glow.addColorStop(.76, 'rgba(172,214,255,.12)');
      }
      glow.addColorStop(1, 'rgba(165,206,255,0)');
      c.fillStyle = glow;
      c.fillRect(-35,-35,70,70);
      c.fillStyle = '#fff';
      c.strokeStyle = '#faffff';
      c.lineCap = c.lineJoin = 'round';
      if (i >= 3 && i < 7) {
        // Irregular little clumps of powder.
        for (let k=0; k<10; k++) {
          const t = k*2.4 + i;
          c.beginPath();
          c.arc(Math.cos(t)*k*1.95, sin(t)*k*1.85, 6 + 4*(1+sin(t*3.1)), 0, TAU);
          c.fill();
        }
      } else if (i >= 7) {
        // Six-fold crystals, from broad plates to very fine dendrites.
        const n = i-7;
        c.shadowBlur = 3;
        c.shadowColor = 'rgba(120,176,224,.8)';
        c.beginPath();
        for (let k=0; k<6; k++) {
          c.moveTo(0,0);
          c.lineTo(0,-29);
          for (let side=-1; side<=1; side+=2) {
            c.moveTo(0,-17-n);
            c.lineTo(side*(9-n*.68),-25-n*.55);
            c.moveTo(0,-9);
            c.lineTo(side*(n%2 ? 11 : 7),n%2 ? -15 : -16);
            if (n>1) {
              c.moveTo(0,-14);
              c.lineTo(side*6,-20);
            }
            if (n%2===0) {
              c.moveTo(0,-12);
              c.lineTo(side*10.4,-6);
            }
          }
          c.rotate(PI/3);
        }
        c.lineWidth=4.1-n*.36;
        c.stroke();
        c.beginPath();
        c.arc(0,0,5+n*.45,0,TAU);
        c.fill();
      }
      c.restore();
    }
  }

  let w=0, h=0, ratio=1, quality=1, compact=false, attached=false, gone=false;
  let playing = !motion.matches, frame=0, due=0, last=0, clock=0, nextResize=true;
  let frames=0, sampleTime=0, cost=0, easy=0, maxFps=60;
  let density=1, wind=opts.wind, speed=opts.speed;
  const particles=[];
  let u,v,cols,rows,step,inv,life=0;
  const cursor = { x:0, y:0, prevX:0, prevY:0, t:-Infinity, dirty:false, id:-1 };
  const scrollers = new WeakMap();
  let pageY=window.scrollY, scrollDelta=0, lift=0;
  const handlers=[];
  function listen(el,name,fn) {
    el.addEventListener(name,fn,{passive:true,capture:true});
    handlers.push(()=>el.removeEventListener(name,fn,true));
  }

  function flake(p, seed) {
    // Retain the depth band on respawn. Faster flakes would otherwise vanish
    // from the population over time, leaving mostly slow distant snow.
    if(seed) p.band=rand();
    const z=p.band;
    let size, tileId, a, depth;
    if (z < .46) {
      size=1.6+rand()*2.2; tileId=0; a=.42+rand()*.45; depth=.23+rand()*.24;
    } else if (z < .78) {
      size=3.1+rand()*4; tileId=rand()<.52 ? 1 : 3+(rand()*4|0); a=.54+rand()*.43; depth=.48+rand()*.27;
    } else if (z < .91) {
      size=6+rand()*6.5; tileId=rand()<.62 ? 1 : 3+(rand()*4|0); a=.57+rand()*.38; depth=.74+rand()*.28;
    } else if (z < .966) {
      size=15+rand()*16; tileId=7+(rand()*5|0); a=.69+rand()*.29; depth=.84+rand()*.34;
    } else {
      size=15+rand()**2*44; tileId=2; a=.29+rand()*.51; depth=1.22+rand()*.47;
    }
    const scale=compact ? .82 : 1;
    p.x=rand()*w;
    p.y=seed ? rand()*h : -size*scale*.54;
    p.size=size*scale; p.depth=depth; p.src=tileId*tile;
    p.a=a; p.type=tileId; p.phase=rand()*TAU; p.roll=(rand()-.5)*2;
    p.flutter=.62+rand()*1.45; p.angle=rand()*TAU;
    p.fall=(32+depth*83)*(.75+rand()*.47)*scale;
    p.vx=wind*depth*66; p.vy=p.fall*speed;
    p.response=2.9+rand()*2.4;
    return p;
  }
  function particleCount() {
    // Slow the density growth on large screens and reserve headroom for storms.
    const area=w*h;
    const base=Math.min(660,64+Math.min(area/3050,330+area/15700));
    const target=Math.round(Math.min(860,base*density)*quality);
    for(let n=particles.length;n<target;n++) particles.push(flake({},true));
    if(particles.length>target) particles.length=target;
  }
  function resize() {
    const oldW=w, oldH=h;
    w=Math.max(1,window.innerWidth); h=Math.max(1,window.innerHeight);
    compact=w<650;
    // Keep the fill cost bounded even on retina and 4K displays.
    const budget=(opts.fps<=30 ? 1100000 : 1650000)*quality;
    const r=Math.min(window.devicePixelRatio || 1,1.5,Math.sqrt(budget/(w*h)),4096/w,4096/h);
    canvas.width=Math.max(1,Math.floor(w*r)); canvas.height=Math.max(1,Math.floor(h*r));
    ratio=canvas.width/w;
    if(oldW && (oldW!==w || oldH!==h)) {
      for (const p of particles) {p.x*=w/oldW; p.y*=h/oldH;}
    }
    if(!u || oldW!==w || oldH!==h) {
      step=Math.max(compact ? 21 : 30,w/62,h/50); inv=1/step;
      cols=Math.ceil(w*inv)+1; rows=Math.ceil(h*inv)+1;
      u=new Float32Array(cols*rows); v=new Float32Array(cols*rows);
      life=0; cursor.dirty=false; cursor.t=-Infinity;
    }
    particleCount(); nextResize=false;
  }

  // Local wind grid. A sweep injects forward flow with two counter-rotating
  // eddies at the sides. Only cells around the stroke need to be updated.
  function impulse(x,y,dx,dy,r,strength,burst,limit=1450) {
    const left=Math.max(0,Math.floor((x-r)*inv)), right=Math.min(cols-1,Math.ceil((x+r)*inv));
    const top=Math.max(0,Math.floor((y-r)*inv)), bottom=Math.min(rows-1,Math.ceil((y+r)*inv));
    for(let j=top;j<=bottom;j++) {
      for(let i=left;i<=right;i++) {
        const rx=(i*step-x)/r, ry=(j*step-y)/r, d=rx*rx+ry*ry;
        if(d>1) continue;
        const k=i+j*cols, f=(1-d)*(1-d)*strength;
        const cross=rx*dy-ry*dx;
        // The normal component pushes flakes away on both sides of the stroke.
        const fx=burst ? rx*3.8-ry*1.8 : dx+(5.2*ry+1.25*dy)*cross;
        const fy=burst ? ry*3.8+rx*1.8-.22 : dy-(5.2*rx+1.25*dx)*cross;
        u[k]=clamp(u[k]+fx*f,-limit,limit);
        v[k]=clamp(v[k]+fy*f,-limit,limit);
      }
    }
    life=2.25;
  }
  function gust(x=w*.5, y=h*.5, force=1) {
    if (!playing || !u || gone || document.hidden) return;
    if(!Number.isFinite(x+y+force))return;
    impulse(x,y,0,0,compact?128:211,clamp(force,0,2)*840,true);
  }
  function pointer(e) {
    if (!playing || !opts.interactive || !opts.repulsion || document.hidden) return;
    // On mobile the browser may cancel Pointer Events once native scrolling
    // starts. Passive Touch Events continue the same stroke without blocking it.
    const touch=e.touches;
    if(touch ? touch.length!==1 : !e.isPrimary)return;
    const point=touch ? touch[0] : e;
    const id=(touch || e.pointerType==='touch') ? 'touch' : e.pointerId;
    const t=performance.now();
    if (cursor.id!==id || t-cursor.t>160 || e.type==='pointerdown') {
      cursor.prevX=point.clientX; cursor.prevY=point.clientY;
      if(e.type==='pointerdown' && e.button===0) gust(point.clientX,point.clientY,.88*opts.repulsion);
    }
    cursor.x=point.clientX; cursor.y=point.clientY; cursor.t=t; cursor.id=id;
    cursor.dirty=true;
  }
  // Delta in CSS pixels. A positive offset moves content and snow upwards.
  function scrollBy(dy) {
    if (playing && opts.interactive && !document.hidden && Number.isFinite(dy)) {
      scrollDelta=clamp(scrollDelta+dy,-180,180);
    }
  }
  function scroll(e) {
    const target=e.target;
    if (target===document || target===window) {
      const y=window.scrollY;
      scrollBy(y-pageY);
      pageY=y;
    } else if (target?.nodeType===1) {
      const y=target.scrollTop;
      if(scrollers.has(target))scrollBy(y-scrollers.get(target));
      scrollers.set(target,y);
    }
  }
  function blow(dt) {
    lift=clamp(lift*Math.exp(-4.6*dt)-2.5*scrollDelta,-460,460);
    scrollDelta=0;
    if(cursor.dirty) {
      const dx=cursor.x-cursor.prevX, dy=cursor.y-cursor.prevY;
      const len=Math.sqrt(dx*dx+dy*dy);
      if(len>.25) {
        const pressure=Math.min(1,len/(dt*1350));
        const radius=(compact ? 82 : 132)*(1+pressure*.59);
        const samples=Math.min(10,Math.ceil(len/(radius*.34)));
        const amount=opts.repulsion*Math.min(900,len*(8+pressure*5))/samples;
        const limit=1450*Math.sqrt(opts.repulsion);
        for(let i=1;i<=samples;i++) {
          impulse(cursor.prevX+dx*i/samples,cursor.prevY+dy*i/samples,
            dx/len,dy/len,radius,amount,false,limit);
        }
      }
      cursor.prevX=cursor.x; cursor.prevY=cursor.y; cursor.dirty=false;
    }
    if(life<=0) return;
    life-=dt;
    const decay=life<=0 ? 0 : Math.exp(-3.15*dt);
    for(let i=0;i<u.length;i++) {u[i]*=decay;v[i]*=decay;}
  }

  function paint(dt) {
    clock+=dt;
    const t=clock;
    const easing=1-Math.exp(-dt*3.5);
    wind+=(opts.wind-wind)*easing; speed+=(opts.speed-speed)*easing;
    if(Math.abs(density-opts.density)>.001) {
      density+=(opts.density-density)*easing;
      if(Math.abs(density-opts.density)<.002)density=opts.density;
      particleCount();
    }
    blow(dt);
    const breeze=(sin(t*.72)+.47*sin(t*1.41+1.3));
    const sweep=Math.max(0,sin(t*.61)*.7+sin(t*.98)*.3);
    const air=wind*(69+18*breeze+91*sweep*sweep);
    const swirl=Math.min(1,Math.abs(wind))*.9+.32;
    const s=ratio;
    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    for(let i=0;i<particles.length;i++){
      const p=particles[i], z=p.depth;
      const phase=t*p.flutter+p.phase, flutter=sin(phase);
      const curl=sin(p.x*.006+p.y*.004-t*1.3+z*2.8);
      let vx=z*(air+swirl*(35*curl+18*sin(p.y*.012-t*.92))) + flutter*(7+z*19);
      let vy=p.fall*speed+z*(swirl*curl*17+10*flutter)+lift*(.26+.73*z);
      vx+=lift*z*.36*curl;
      let pull=p.response;
      if(life>0 && p.x>=0 && p.x<w && p.y>=0 && p.y<h) {
        const a=p.x*inv,b=p.y*inv;
        const ix=a|0, iy=b|0, k=iy*cols+ix,l=k+cols;
        const ax=a-ix, ay=b-iy;
        const aa=(1-ax)*(1-ay), ab=ax*(1-ay), ba=(1-ax)*ay, bb=ax*ay;
        const fx=u[k]*aa+u[k+1]*ab+u[l]*ba+u[l+1]*bb;
        const fy=v[k]*aa+v[k+1]*ab+v[l]*ba+v[l+1]*bb;
        vx+=fx*(.32+.68*z); vy+=fy*(.32+.68*z);
        pull+=Math.min(11,(Math.abs(fx)+Math.abs(fy))*.028);
      }
      p.vx+=(vx-p.vx)*pull*dt; p.vy+=(vy-p.vy)*pull*dt;
      p.x+=p.vx*dt; p.y+=p.vy*dt;
      const size=p.size, pad=size*.54;
      if(p.y>h+pad) {flake(p,false);continue;}
      if(p.y< -pad && p.vy<0) p.y=h+pad;
      if(p.x>w+pad) p.x-=w+2*pad;
      if(p.x< -pad) p.x+=w+2*pad;
      const x=p.x*s,y=p.y*s;
      const d=Math.max(1.7,size*s), r=d*.5;
      const sparkle=sin(p.phase*2+t*(1.1+z*.91));
      ctx.globalAlpha=Math.min(1,p.a*(.89+sparkle*.13+flutter*.045));
      if(p.type>=7) {
        p.angle+=dt*(p.roll+.37*flutter+.0012*p.vx);
        const co=Math.cos(p.angle), si=sin(p.angle);
        const tilt=.79+.2*flutter;
        ctx.setTransform(co,si,-si*tilt,co*tilt,x,y);
        ctx.drawImage(atlas,p.src,0,tile,tile,-r,-r,d,d);
        ctx.setTransform(1,0,0,1,0,0);
      } else if(p.type!==2 && Math.abs(p.vx)+Math.abs(p.vy)>245) {
        // Short motion blur only during a gust.
        const len=Math.sqrt(p.vx*p.vx+p.vy*p.vy);
        const co=p.vx/len,si=p.vy/len, span=d+Math.min(14*s,len*.009*s);
        ctx.setTransform(co,si,-si,co,x,y);
        ctx.drawImage(atlas,p.src,0,tile,tile,-span*.5,-r,span,d);
        ctx.setTransform(1,0,0,1,0,0);
      } else {
        ctx.drawImage(atlas,p.src,0,tile,tile,x-r,y-r,d,d);
      }
    }
  }

  // Sample the frame interval as well as work on the main thread. Hysteresis
  // prevents oscillating quality. No background loop while the tab is hidden.
  function adapt(now,spent) {
    cost+=spent; frames++;
    if(now-sampleTime<2000) return;
    const actual=1000*frames/(now-sampleTime);
    const slow=actual<Math.min(opts.fps,maxFps)*.77 || cost/frames>3.6;
    if(slow) {
      easy=0;
      if(quality>.6) {quality=Math.max(.56,quality-.22);nextResize=true;}
      else maxFps=30;
    } else if(cost/frames<1.6 && actual>=Math.min(opts.fps,maxFps)*.92) {
      if(++easy>=6 && quality<1) {
        quality=Math.min(1,quality+.11);nextResize=true;easy=0;
      }
    } else easy=0;
    frames=0; cost=0; sampleTime=now;
  }
  function tick(now) {
    if(!playing || document.hidden || gone){frame=0;return;}
    frame=requestAnimationFrame(tick);
    if(now<due-1.1 && !nextResize)return;
    const interval=1000/Math.min(opts.fps,maxFps);
    due=due && now-due<interval ? due+interval : now+interval;
    const dt=last ? clamp((now-last)/1000,.001,.064) : 1/60;
    last=now;
    if(nextResize) resize();
    const start=performance.now();
    paint(dt);
    adapt(now,performance.now()-start);
  }
  function clearPointer() {
    cursor.dirty=false;cursor.t=-Infinity;
    life=0;
    if(u){u.fill(0);v.fill(0);}
  }
  function sync() {
    if(!attached || gone)return;
    if(!playing || document.hidden) {
      if(frame) cancelAnimationFrame(frame);
      frame=0;
      if(!playing)style.setProperty('display','none','important');
      clearPointer();
      lift=scrollDelta=0;
    } else if(!frame) {
      if(!atlas)makeAtlas();
      style.setProperty('display','block','important');
      due=last=frames=cost=0;sampleTime=performance.now();
      frame=requestAnimationFrame(tick);
    }
  }
  function set(values={}) {
    if(gone || !values)return;
    if(Object.prototype.hasOwnProperty.call(presets,values.preset))Object.assign(opts,presets[values.preset]);
    const oldFps=opts.fps;
    for(const [key,min,max] of [['speed',.3,2],['density',.1,2],['wind',-2,2],['repulsion',0,3],['fps',15,60],['zIndex',-2147483647,2147483647]]) {
      const n=Number(values[key]);
      if(Number.isFinite(n))opts[key]=clamp(n,min,max);
    }
    for(const key of ['enabled','interactive']) {
      if(values[key]!=null)opts[key]=!['0','false','off'].includes(String(values[key]).toLowerCase());
    }
    if(!opts.interactive || !opts.repulsion)clearPointer();
    if(!opts.interactive)lift=scrollDelta=0;
    opts.fps=Math.round(opts.fps);
    style.setProperty('z-index',String(Math.round(opts.zIndex)),'important');
    if(opts.fps!==oldFps){
      nextResize=true;maxFps=60;due=0;
      frames=cost=easy=0;sampleTime=performance.now();
    }
    if(values.enabled!=null) {
      playing=opts.enabled && !motion.matches;
      sync();
    }
  }
  function start(){if(!gone){opts.enabled=playing=true;sync();}}
  function stop(){opts.enabled=playing=false;sync();}
  function destroy() {
    if(gone)return;
    stop();gone=true;
    handlers.forEach(fn=>fn());
    handlers.length=0;particles.length=0;
    canvas.remove();canvas.width=canvas.height=1;
    atlas=u=v=null;
    if(window.SugrobSnow===api)delete window.SugrobSnow;
  }
  function mount() {
    if(gone || attached)return;
    document.body.appendChild(canvas);attached=true;
    listen(window,'resize',()=>{nextResize=true;});
    listen(window,'pointermove',pointer);
    listen(window,'pointerdown',pointer);
    listen(window,'touchmove',pointer);
    listen(window,'scroll',scroll);
    listen(document,'visibilitychange',sync);
    listen(motion,'change',()=>{playing=opts.enabled && !motion.matches;sync();});
    sync();
  }
  const api=window.SugrobSnow={set,start,stop,destroy,gust,scrollBy,
    get state(){return {...opts,playing,particles:particles.length,fpsLimit:Math.min(opts.fps,maxFps)};}
  };
  set(data);wind=opts.wind;density=opts.density;speed=opts.speed;
  if(document.body)mount();
  else listen(document,'DOMContentLoaded',mount);
})();
