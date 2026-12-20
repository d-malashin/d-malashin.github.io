(() => {
  'use strict';
  const $ = sel => document.querySelector(sel);
  const all = sel => Array.from(document.querySelectorAll(sel));
  const snow = window.SugrobSnow;
  const scenes = all('.scene');
  const thumbs = all('.picker button');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let index = 0, queue = [], toastTimer;
  function showMessage(text) {
    const toast = $('#message');
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(()=>toast.classList.remove('show'),2100);
  }
  // Each meme is a real section. The browser handles swipes, wheel and inertia.
  // Read all measurements before writing styles so a resize needs one layout.
  function fit() {
    const sizes = scenes.map(scene=>{
      const cap = scene.querySelector('.caption');
      const unit = parseFloat(getComputedStyle(cap).fontSize);
      const [first, middle, last] = [...cap.querySelectorAll('span')].map(line=>line.offsetWidth/unit);
      return {cap, first, last, width:Math.max(last, first+.5, middle)};
    });
    for(const {cap,first,last,width} of sizes) {
      cap.style.setProperty('--marks', (first+.04)+'em');
      cap.querySelector('.swash').style.width = (last*1.025)+'em';
      cap.style.zoom = String(Math.min(1,4.27/width));
    }
  }
  function markCurrent(n) {
    index=n;
    thumbs.forEach((thumb,i)=>thumb.setAttribute('aria-pressed',String(n===i)));
    const hash='#'+scenes[n].id;
    if(hash!==location.hash && (n!==0 || location.hash))history.replaceState(null,'',hash);
  }
  function select(n) {
    const nearby = Math.abs(index-n)===1 && !reduced.matches;
    scenes[n].scrollIntoView({block:'start',behavior:nearby?'smooth':'instant'});
  }
  const visible = new IntersectionObserver(entries=>{
    for(const entry of entries) {
      if(entry.intersectionRatio>.5)markCurrent(scenes.indexOf(entry.target));
    }
  },{threshold:.51});
  const actions=$('#action-template').content;
  scenes.forEach((scene,n)=>{
    scene.querySelector('.actions').replaceWith(actions.cloneNode(true));
    scene.querySelector('.shareMeme').onclick=()=>share(n);
    scene.querySelector('.next').onclick=()=>{
      queue=queue.filter(i=>i!==n);
      if(!queue.length)queue=scenes.map((_,i)=>i).filter(i=>i!==n);
      const next=queue.splice(Math.floor(Math.random()*queue.length),1)[0];
      select(next);
      scenes[next].querySelector('.next').focus({preventScroll:true});
    };
    visible.observe(scene);
    thumbs[n].addEventListener('click',()=>select(n));
  });
  document.addEventListener('keydown',e=>{
    if($('dialog[open]') || e.altKey || e.ctrlKey || e.metaKey)return;
    const d=e.key==='ArrowRight' ? 1 : e.key==='ArrowLeft' ? -1 : 0;
    if(!d)return;
    e.preventDefault();
    const n=(index+d+scenes.length)%scenes.length;
    select(n);
    if(document.activeElement.closest('.picker'))thumbs[n].focus({preventScroll:true});
  });
  window.addEventListener('resize',fit);
  document.fonts.ready.then(fit);
  fit();

  async function copy(text) {
    try {await navigator.clipboard.writeText(text);return true;} catch {}
    const temp=document.createElement('textarea');
    temp.value=text;
    temp.style.cssText='position:fixed;top:0;left:0;opacity:0';
    ($('dialog[open]') || document.body).append(temp);
    temp.select();
    let ok=false;
    try{ok=document.execCommand('copy');}catch{}
    temp.remove();return ok;
  }
  async function share(n) {
    const url=new URL(location.href);
    url.hash=scenes[n].id;
    if(navigator.share && matchMedia('(pointer:coarse)').matches) {
      try {await navigator.share({title:scenes[n].querySelector('h2').textContent,url:url.href});return;}
      catch(e) {if(e.name==='AbortError')return;}
    }
    if(await copy(url.href))showMessage('Ссылка на мем скопирована');
    else window.prompt('Ссылка на мем',url.href);
  }

  const settings=$('#settings'),integration=$('#integration');
  for(const dialog of [settings,integration]) {
    dialog.querySelector('.close').onclick=()=>dialog.close();
    dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
  }
  let preset='snow';
  // Export the configured values, never the temporary FPS or density selected
  // by automatic performance scaling. The demo's stacking order is local only.
  function renderSnippet(s) {
    const snippet=$('#snippet');
    const attrs={};
    if(preset)attrs.preset=preset;
    for(const key of ['enabled','density','wind','speed','repulsion','interactive','fps']) {
      attrs[key]=s[key];
    }
    snippet.textContent='<script defer src="'+$('#snow-source').src+'"';
    for(const [key,value] of Object.entries(attrs)) {
      const attr=document.createElement('span');
      const literal=document.createElement('b');
      literal.textContent='"'+value+'"';
      attr.append('data-'+key+'=',literal);
      snippet.append(' ',attr);
    }
    snippet.append('></script>');
    $('#disabled-note').hidden=s.enabled;
  }
  function embed(){
    if(settings.open)settings.close();
    renderSnippet(snow.state);
    $('#copyCode span').textContent='Скопировать код';
    integration.showModal();
  }
  $('#embed').onclick=embed;
  $('#toCode').onclick=embed;
  $('#copyCode').onclick=async()=>{
    const ok=await copy($('#snippet').textContent);
    $('#copyCode span').textContent=ok?'Код скопирован':'Выделить и скопировать вручную';
    if(!ok)window.getSelection().selectAllChildren($('#snippet'));
  };
  if(!snow){
    $('#hint span').textContent='Анимация недоступна в этом браузере';
    $('#weather').disabled=$('#embed').disabled=true;
    return;
  }
  const touch=matchMedia('(pointer: coarse)'),narrow=matchMedia('(max-width: 999px), (orientation: portrait)');
  const sliders=all('.slider input');
  const presets=all('.presets button');
  function sync() {
    const state=snow.state;
    $('#enabled').checked=state.playing;
    $('#tuning').disabled=!state.playing;
    $('#interactive').checked=state.interactive;
    $('#repulsion').disabled=!state.interactive;
    $('#eco').checked=state.fps===30;
    $('#hint').hidden=!state.interactive || !state.playing;
    $('#hint span').textContent=(touch.matches||narrow.matches||!state.repulsion)
      ? 'Листай мемы, чтобы поднять ветер'
      : 'Листай мемы или двигай мышью, чтобы поднять ветер';
    for(const input of sliders) {
      const n=state[input.id];
      input.value=n;
      const label=input.id==='wind'
        ? (n===0?'Штиль':(n>0?'Вправо ':'Влево ')+(Math.abs(n)*50).toLocaleString('ru-RU',{maximumFractionDigits:1})+'%')
        : input.id==='speed'?n.toLocaleString('ru-RU')+'×':Math.round(n*100)+'%';
      $('output[for="'+input.id+'"]').textContent=label;
      input.setAttribute('aria-valuetext',label);
    }
    presets.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.preset===preset)));
    if(integration.open)renderSnippet(state);
  }
  $('#weather').onclick=()=>{sync();settings.showModal();};
  $('#enabled').onchange=e=>{if(e.target.checked)snow.start();else snow.stop();sync();};
  $('#interactive').onchange=e=>{snow.set({interactive:e.target.checked});sync();};
  $('#eco').onchange=e=>{snow.set({fps:e.target.checked?30:60});sync();};
  $('#reset').onclick=()=>{
    preset='snow';snow.set({preset,interactive:true,repulsion:1,fps:60});
    snow.start();sync();
  };
  sliders.forEach(input=>input.oninput=()=>{
    if(input.id!=='repulsion')preset=null;
    snow.set({[input.id]:Number(input.value)});sync();
  });
  presets.forEach(button=>button.onclick=()=>{
    preset=button.dataset.preset;
    snow.set({preset});sync();
  });
  touch.addEventListener('change',sync);
  narrow.addEventListener('change',sync);
  reduced.addEventListener('change',sync);
  sync();
})();
