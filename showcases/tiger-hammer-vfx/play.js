import './stage.js';
import timing from './timing.json';

const $=id=>document.getElementById(id);
const viewport=$('player-view'), scrub=$('scrub'), quality=$('quality'), displayTime=$('time');
const play=$('play'), replay=$('replay'), fx=$('effects'), raw=$('raw'), reset=$('reset'), sound=$('sound'), component=$('component');
const progress=$('progress'), message=$('load-message'), hint=$('hint');
const help=hint.textContent, duration=timing.duration, inspectAt=(timing.freeze[0]+timing.freeze[1])/2;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const pressed=(button,on)=>button.setAttribute('aria-pressed',String(on));
let audio=null, playing=false, time=0, previous=0, active=true, decoded=false, moved=false, view=[0,0,1];
let dirty=true, resize=true, light=false, frame=-1, wall=0, request=0, pointer=null, disposed=false;
let drawWidth=0, drawHeight=0, clockWindow=0, windowFrames=0, playFrames=0;
const metrics={presentedFrames:0,playFrames:0,lastDrawMs:0,light:false,viewport:null,camera:null};
Object.defineProperty(window,'playerMetrics',{get:()=>({...metrics,audioPlaying:Boolean(audio&&!audio.paused),audioTime:audio?.currentTime??null})});

viewport.addEventListener('bakeprogress',({detail:{count,total}})=>{
  progress.max=total;progress.value=count;
  message.textContent=count===total?'Preparing the scene…':`Loading engine exports — ${count} / ${total}`;
});

const partsWork=fetch('data/components.json',{signal:AbortSignal.timeout(10000)}).then(r=>r.ok?r.json():null).catch(()=>null);
const audioWork=fetch('audio.m4a',{signal:AbortSignal.timeout(12000)}).then(async response=>{
  if(!response.ok)throw Error(`audio ${response.status}`);
  const player=new Audio(URL.createObjectURL(await response.blob()));
  player.preload='auto';return player;
}).catch(()=>null);
await window.film.ready;
const parts=(await partsWork)?.parts;
if(parts){
  for(const [key,part] of Object.entries(parts))component.append(new Option(part.component,key));
  component.disabled=false;
  component.addEventListener('change',()=>{
    const selected=parts[component.value];
    $('component-evidence').hidden=!selected;
    if(selected){
      setRaw(false);
      const number=n=>Number(n).toLocaleString('en-US');
      $('component-count').textContent=`At simulation tick ${selected.paired_tick}: v4 ${number(selected.v4_count)} → v5 ${number(selected.v5_count)}. ${selected.explanation}`;
      $('component-code').textContent=`${selected.path}:${selected.lines.join(', ')}`;
      $('component-formula').textContent=selected.code.join('\n');
      $('component-values').textContent=selected.parameters;
      $('component-sha').textContent=`Example export: ${selected.id} · SHA-256 ${selected.sha256}`;
      const tick=selected.paired_tick/30;
      const i=timing.anchors.findIndex((a,j)=>j&&a[1]>=tick);
      const [x,y]=timing.anchors[Math.max(0,i-1)], [sx,sy]=timing.anchors[Math.max(1,i)];
      pause();time=x+(sx-x)*clamp((tick-y)/(sy-y||1),0,1);
      label();
    }
    invalidate();
  });
}
audio=await audioWork;
if(!audio){sound.disabled=true;pressed(sound,false);hint.textContent='Sound unavailable. '+help;}
else audio.addEventListener('error',()=>{
  audio=null;sound.disabled=true;pressed(sound,false);hint.textContent='This browser could not play the film audio. '+help;
});

function queue(){if(!disposed&&!request)request=requestAnimationFrame(render);}
function invalidate(resizing=false){dirty=true;resize||=resizing;queue();}
function label(){
  play.textContent=playing?'Pause':'Play';
  scrub.value=String(time);scrub.setAttribute('aria-valuetext',`${time.toFixed(1)} seconds of ${duration}`);
  displayTime.textContent=`${time.toFixed(1)} / ${duration.toFixed(1)} s`;
}
function pause(){playing=false;audio?.pause();label();}
function playAt(t){
  time=t;wall=performance.now()-t*1000;playing=true;clockWindow=performance.now();windowFrames=0;playFrames=0;
  if(audio){audio.currentTime=t;audio.play().catch(()=>{if(playing){sound.disabled=true;pressed(sound,false);hint.textContent='Sound could not start. Playback is silent.';}});}
  label();invalidate();
}
function move(x,y,zoom=1){
  view=[view[0]+x,clamp(view[1]+y,-.64,.50),clamp(view[2]*zoom,.65,2.00)];
  moved=true;reset.disabled=false;invalidate();
}
function setRaw(on,restore=true){
  if(decoded===on)return;
  pause();decoded=on;pressed(raw,on);
  if(on){previous=time;time=inspectAt;hint.textContent='Paused · decoded sample 113 at 30 Hz. Drag to orbit or scrub to return to the film.';}
  else {if(restore)time=previous;hint.textContent=help;}
  label();invalidate();
}

function render(now){
  request=0;
  if(playing){
    time=clamp(audio&&!audio.paused&&audio.readyState>=2?audio.currentTime:(now-wall)/1000,0,duration);
    if(time>=duration-.002||audio?.ended){time=duration;pause();}
    else label();
  }
  if(resize){
    const {clientWidth,clientHeight}=viewport;
    drawWidth=Math.max(1,clientWidth);drawHeight=Math.max(1,clientHeight);
    window.sizeShot(drawWidth,drawHeight,light?.60:1);
    metrics.viewport=[drawWidth,drawHeight];metrics.light=light;resize=false;dirty=true;
  }
  const tick=Math.min(Math.round(duration*timing.fps)-1,Math.floor(time*timing.fps));
  if(dirty||tick!==frame){
    const started=performance.now();
    const info=window.drawShot(decoded?inspectAt:Math.min(time,duration-1/timing.fps),active,
      {raw:decoded,camera:moved?view:null,isolated:decoded?null:component.value||null});
    metrics.camera=info.camera;metrics.lastDrawMs=performance.now()-started;metrics.presentedFrames++;
    if(playing){windowFrames++;metrics.playFrames=++playFrames;}
    frame=tick;dirty=false;
  }
  if(playing&&quality.value==='auto'&&!light&&now-clockWindow>=1800){
    const fps=windowFrames*1000/(now-clockWindow);
    if(fps<23){light=true;hint.textContent='Light quality is on for smoother playback. '+help;invalidate(true);}
    clockWindow=now;windowFrames=0;
  }
  if(playing)queue();
}

play.addEventListener('click',()=>{
  if(playing){pause();return;}
  if(decoded)setRaw(false);
  playAt(time>=duration?0:time);
});
replay.addEventListener('click',()=>{if(decoded)setRaw(false,false);playAt(0);});
scrub.addEventListener('input',()=>{
  const t=Number(scrub.value);
  if(decoded)setRaw(false,false);
  time=t;if(playing){wall=performance.now()-time*1000;if(audio)audio.currentTime=time;}
  label();invalidate();
});
fx.addEventListener('click',()=>{
  active=!active;pressed(fx,active);raw.disabled=!active;
  if(!active)setRaw(false);
  invalidate();
});
raw.addEventListener('click',()=>setRaw(!decoded));
sound.addEventListener('click',()=>{if(audio){audio.muted=!audio.muted;pressed(sound,!audio.muted);}});
reset.addEventListener('click',()=>{view=[0,0,1];moved=false;reset.disabled=true;invalidate();});
$('near').addEventListener('click',()=>move(0,0,.87));
$('far').addEventListener('click',()=>move(0,0,1.15));
quality.addEventListener('change',()=>{
  light=quality.value==='light';clockWindow=performance.now();windowFrames=0;hint.textContent=help;invalidate(true);
});
const canvas=viewport.querySelector('canvas');canvas.tabIndex=0;
canvas.addEventListener('pointerdown',event=>{
  if(pointer||!event.isPrimary||event.button!==0)return;
  pointer={id:event.pointerId,x:event.clientX,y:event.clientY};canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove',event=>{
  if(pointer?.id!==event.pointerId)return;
  move((pointer.x-event.clientX)*.008,(event.clientY-pointer.y)*.006);
  pointer.x=event.clientX;pointer.y=event.clientY;
});
for(const e of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(e,event=>{if(pointer?.id===event.pointerId)pointer=null;});
canvas.addEventListener('wheel',e=>{e.preventDefault();move(0,0,Math.exp(clamp(e.deltaY,-120,120)*.0018));},{passive:false});
canvas.addEventListener('keydown',e=>{
  const actions={ArrowLeft:[-.12,0],ArrowRight:[.12,0],ArrowUp:[0,-.09],ArrowDown:[0,.09],'+':[0,0,.87],'-':[0,0,1.15]};
  if(actions[e.key]){e.preventDefault();move(...actions[e.key]);}
});
new ResizeObserver(()=>invalidate(true)).observe(viewport);
window.addEventListener('pagehide',e=>{
  pause();if(e.persisted)return;
  disposed=true;if(audio)URL.revokeObjectURL(audio.src);
});
scrub.max=String(duration);label();$('controls').disabled=false;
$('loading').hidden=true;viewport.setAttribute('aria-busy','false');
render(performance.now());performance.mark('player-ready');
