(() => {
  'use strict';
  const $ = sel => document.querySelector(sel);
  const all = sel => Array.from(document.querySelectorAll(sel));
  const snow = window.SugrobSnow;
  const photos = all('.photo');
  const thumbs = all('.picker button');
  const memes = [
    ['cat','Я просто','вышел','за хлебом'],
    ['shiba','Всё под','полным','контролем'],
    ['coffee','А можно','утро','после обеда?'],
    ['goose','Коллеги,','вы меня','слышите?'],
    ['zen','На связи','после','праздников']
  ];
  let index = 0, queue = [], toastTimer;
  function showMessage(text) {
    const toast = $('#message');
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(()=>toast.classList.remove('show'),2100);
  }
  function fit() {
    const cap = $('.caption');
    const unit = parseFloat(getComputedStyle(cap).fontSize);
    const first = $('#line1').offsetWidth/unit;
    const last = $('#line3').offsetWidth/unit;
    const width = Math.max(last, first+.5, $('#line2').offsetWidth/unit);
    cap.style.setProperty('--marks', (first+.04)+'em');
    $('.swash').style.width = (last*1.025)+'em';
    cap.style.zoom = String(Math.min(1,4.27/width));
  }
  function select(n, update=true) {
    const changed = index!==n;
    index = n;
    photos.forEach((img,i)=>{
      img.classList.toggle('active',n===i);
      img.setAttribute('aria-hidden',String(n!==i));
      thumbs[i].setAttribute('aria-pressed',String(n===i));
    });
    for(let i=1;i<=3;i++) $('#line'+i).textContent=memes[n][i];
    $('.hero').classList.remove('changing');
    fit();
    if(changed) $('.hero').classList.add('changing');
    if(update) history.replaceState(null,'','#'+memes[n][0]);
  }
  function fromHash() {
    select(Math.max(0,memes.findIndex(m=>m[0]===location.hash.slice(1))),false);
  }
  thumbs.forEach((el,n)=>el.addEventListener('click',()=>select(n)));
  $('#next').addEventListener('click',()=>{
    queue=queue.filter(n=>n!==index);
    if(!queue.length)queue=memes.map((m,i)=>i).filter(n=>n!==index);
    const i=Math.floor(Math.random()*queue.length);
    select(queue.splice(i,1)[0]);
  });
  document.addEventListener('keydown',e=>{
    if($('dialog[open]') || e.altKey || e.ctrlKey || e.metaKey)return;
    const d=e.key==='ArrowRight' ? 1 : e.key==='ArrowLeft' ? -1 : 0;
    if(d) {
      e.preventDefault();
      select((index+d+memes.length)%memes.length);
      if(document.activeElement.closest('.picker'))thumbs[index].focus();
    }
  });
  window.addEventListener('hashchange',fromHash);
  window.addEventListener('resize',fit);
  document.fonts.ready.then(fit);
  fromHash();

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
  $('#shareMeme').addEventListener('click',async ()=>{
    const url=new URL(location.href);
    url.hash=memes[index][0];
    if(navigator.share && matchMedia('(pointer:coarse)').matches) {
      try {await navigator.share({title:memes[index].slice(1).join(' '),url:url.href});return;}
      catch(e) {if(e.name==='AbortError')return;}
    }
    if(await copy(url.href))showMessage('Ссылка на мем скопирована');
    else window.prompt('Ссылка на мем',url.href);
  });

  const settings=$('#settings'),integration=$('#integration');
  for(const dialog of [settings,integration]) {
    dialog.querySelector('.close').onclick=()=>dialog.close();
    dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
  }
  let preset='snow';
  function embed(){
    if(settings.open)settings.close();
    const s=snow.state, params=[];
    if(preset) {
      if(preset!=='snow')params.push('data-preset="'+preset+'"');
    } else for(const key of ['density','wind','speed']) {
      params.push('data-'+key+'="'+s[key]+'"');
    }
    if(s.fps===30)params.push('data-fps="30"');
    if(!s.interactive)params.push('data-interactive="false"');
    const url=new URL('./snow.js',location.href);
    $('#snippet').textContent='<script defer src="'+url.href+'"'+(params.length?' '+params.join(' '):'')+'></script>';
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
  const touch=matchMedia('(pointer: coarse)');
  // The full-screen demo has no native page scroll. Preview a wheel gesture
  // here only. Embedded snow reacts to real scroll offsets automatically.
  window.addEventListener('wheel',e=>{
    if(!e.ctrlKey && !$('dialog[open]'))snow.scrollBy(e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?innerHeight:1));
  },{passive:true});
  const sliders=all('.slider input');
  const presets=all('.presets button');
  function sync() {
    const state=snow.state;
    $('#enabled').checked=state.playing;
    $('#tuning').disabled=!state.playing;
    $('#interactive').checked=state.interactive;
    $('#eco').checked=state.fps===30;
    $('#hint').hidden=!state.interactive || !state.playing;
    $('#hint span').textContent=touch.matches?'Проведи пальцем, чтобы поднять ветер':'Проведи мышью, чтобы поднять ветер';
    for(const input of sliders) {
      const n=state[input.id];
      input.value=n;
      $('output[for="'+input.id+'"]').textContent=input.id==='wind'
        ? (n===0?'Штиль':(n>0?'Вправо ':'Влево ')+Math.round(Math.abs(n)*50)+'%')
        : input.id==='speed'?n.toLocaleString('ru-RU')+'×':Math.round(n*100)+'%';
    }
    presets.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.preset===preset)));
  }
  $('#weather').onclick=()=>{sync();settings.showModal();};
  $('#enabled').onchange=e=>{if(e.target.checked)snow.start();else snow.stop();sync();};
  $('#interactive').onchange=e=>{snow.set({interactive:e.target.checked});sync();};
  $('#eco').onchange=e=>{snow.set({fps:e.target.checked?30:60});sync();};
  $('#reset').onclick=()=>{
    preset='snow';snow.set({preset,interactive:true,fps:60});
    snow.start();sync();
  };
  sliders.forEach(input=>input.oninput=()=>{
    preset=null;snow.set({[input.id]:Number(input.value)});sync();
  });
  presets.forEach(button=>button.onclick=()=>{
    preset=button.dataset.preset;
    snow.set({preset});sync();
  });
  touch.addEventListener('change',sync);
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',sync);
  sync();
})();
