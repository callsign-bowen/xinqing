import { createScenePinch } from './scenePinch';
import type { WindowViewport } from './ambientWindowViewport';
import { isSceneBackground } from './embeddedSceneBridge.ts';
import { createForestCampSignMenu } from './forestCampSignMenu';

/** Embed the forest renderer behind the shared AI composer. */
export async function createFrameSceneViewport(host: HTMLElement, surface: HTMLElement, cancellation?: AbortSignal): Promise<WindowViewport> {
  const lifetime = new AbortController();
  const frame = document.createElement('iframe'); frame.className = 'ambient-scene-frame';
  frame.title = '森林营地与小狗'; frame.tabIndex = -1;
  const oldTouch = surface.style.touchAction, oldTab = surface.getAttribute('tabindex');
  let active = false, disposed = false, ready=false, usingScreen=false, usingWorkbench=false;
  let pointer: { id: number; x: number; y: number; startX: number; startY: number; dragging: boolean } | undefined;
  let rotationFrame = 0, dx = 0, dy = 0;
  let rejectLoad: (reason: Error) => void = () => {};
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const command = (command: string, detail: Record<string, unknown> = {}) => frame.contentWindow?.postMessage({ type: 'nuo-scene:command', command, ...detail }, location.origin);
  cancellation?.throwIfAborted();
  const campSign = createForestCampSignMenu(host,
    entry => host.dispatchEvent(new CustomEvent('ambient-scene-profile-entry', { detail: entry })),
    open => {
      command('camp-sign-lit', { value: open });
      host.dispatchEvent(new CustomEvent('ambient-scene-profile-menu', { detail: open }));
    });
  const fireAction=document.createElement('button');
  fireAction.type='button';fireAction.className='forest-fire-action';fireAction.hidden=true;host.append(fireAction);
  let nextFireState=false;
  fireAction.onclick=()=>{fireAction.hidden=true;command('campfire-set',{lit:nextFireState});};
  host.addEventListener('pointerdown',event=>{if(event.target!==fireAction)fireAction.hidden=true;},{capture:true,signal:lifetime.signal});
  const pinch = createScenePinch(surface, ratio => command('zoom', { ratio }));
  function releasePointer() { pinch.clear(); if(pointer){try{surface.releasePointerCapture(pointer.id);}catch{/* Already released. */}}pointer=undefined;delete surface.dataset.dragging; }
  function flushRotation() {
    cancelAnimationFrame(rotationFrame);
    rotationFrame = 0;
    if (active && (dx || dy)) command('rotate', { dx, dy });
    dx = dy = 0;
  }
  function pause() { active = false; fireAction.hidden=true; campSign.close(); flushRotation(); releasePointer(); surface.style.touchAction = oldTouch; command('active', { value:false }); }
  function leaveScreen(): boolean {
    if (!usingScreen && !usingWorkbench) return false;
    command('leave-screen');
    return true;
  }
  function dispose() {
    if(disposed)return;disposed=true;pause();lifetime.abort();clearTimeout(timeout);
    cancellation?.removeEventListener('abort', cancel);
    if(oldTab===null)surface.removeAttribute('tabindex');else surface.setAttribute('tabindex',oldTab);
    campSign.dispose();fireAction.remove();frame.remove();rejectLoad(new DOMException('Scene closed','AbortError'));
  }
  const cancel = () => dispose();
  cancellation?.addEventListener('abort',cancel,{once:true});
  if(oldTab===null)surface.tabIndex=0;
  const opt = { signal:lifetime.signal };
  surface.addEventListener('pointerdown', e=>{
    if(!active||(usingScreen&&!usingWorkbench)||e.button!==0||!isSceneBackground(e.target))return;
    if(pointer && !usingScreen && pinch.start(e, {x:pointer.x,y:pointer.y})) { pointer.dragging=true;flushRotation();return; }
    if(pointer || !e.isPrimary)return;
    pointer={id:e.pointerId,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,dragging:false};
    try{surface.setPointerCapture(e.pointerId);}catch{/* Continue in surface. */}surface.dataset.dragging='true';
  },opt);
  surface.addEventListener('pointermove',e=>{
    if(active && pointer && pinch.move(e,pointer.id)) {
      if(e.pointerId===pointer.id){pointer.x=e.clientX;pointer.y=e.clientY;}
      return;
    }
    if(!active||!pointer||e.pointerId!==pointer.id)return;
    if (!pointer.dragging && Math.hypot(e.clientX-pointer.startX,e.clientY-pointer.startY)<=7) return;
    pointer.dragging = true;
    const width = Math.max(1,host.clientWidth);
    dx += (e.clientX-pointer.x)/width;
    dy += (e.clientY-pointer.y)/width;
    if (!rotationFrame) rotationFrame = requestAnimationFrame(flushRotation);
    pointer.x=e.clientX;pointer.y=e.clientY;e.preventDefault();
  },{...opt,passive:false});
  surface.addEventListener('pointerup',e=>{
    pinch.end(e.pointerId);
    if(!pointer||pointer.id!==e.pointerId)return;
    flushRotation();
    if(!pointer.dragging&&Math.hypot(e.clientX-pointer.startX,e.clientY-pointer.startY)<=7){const rect=host.getBoundingClientRect();command('tap',{x:(e.clientX-rect.left)/rect.width*2-1,y:1-(e.clientY-rect.top)/rect.height*2});}
    releasePointer();
  },opt);
  for(const name of ['pointercancel','lostpointercapture'])surface.addEventListener(name,event=>{const id=(event as PointerEvent).pointerId;pinch.end(id);if(pointer?.id===id)releasePointer();},opt);
  surface.addEventListener('keydown',e=>{
    if(!active||!isSceneBackground(e.target)||e.altKey||e.ctrlKey||e.metaKey)return;
    if(e.key==='Home'){campSign.close();command('reset');}
    else if(e.key.startsWith('Arrow'))command('rotate',{dx:e.key==='ArrowLeft'?.06:e.key==='ArrowRight'?-.06:0,dy:e.key==='ArrowUp'?.04:e.key==='ArrowDown'?-.04:0});
    else return;e.preventDefault();
  },opt);
  try {
    await new Promise<void>((resolve,reject)=>{
      rejectLoad=reject;
      timeout=setTimeout(()=>reject(new Error('场景加载较慢，请重试。')),90000);
      window.addEventListener('message',event=>{
        if(event.origin!==location.origin||event.source!==frame.contentWindow)return;
        const data=event.data;
        if(data?.type==='nuo-scene:ready'){ready=true;clearTimeout(timeout);host.dataset.viewportState='ready';resolve();}
        if(data?.type==='nuo-scene:error'){if(ready){dispose();host.dispatchEvent(new CustomEvent('ambient-viewport-error'));}else reject(new Error('场景角色暂时没能加载。'));}
        if(data?.type==='nuo-scene:campfire-prompt'&&active&&!usingScreen&&Number.isFinite(data.x)&&Number.isFinite(data.y)){
          nextFireState=!data.lit;fireAction.textContent=nextFireState?'点燃篝火':'熄灭篝火';
          fireAction.style.left=Math.min(host.clientWidth-60,Math.max(60,data.x*host.clientWidth))+'px';
          fireAction.style.top=Math.min(host.clientHeight-48,Math.max(70,data.y*host.clientHeight-16))+'px';
          fireAction.hidden=false;
        }
        if(data?.type==='nuo-scene:activate')host.dispatchEvent(new CustomEvent('ambient-character-activate'));
        if(data?.type==='nuo-scene:open-diary')host.dispatchEvent(new CustomEvent('ambient-workbench-diary'));
        if(data?.type==='nuo-scene:open-calendar')host.dispatchEvent(new Event('ambient-open-calendar'));
        if(data?.type==='nuo-scene:forest-activity'&&active&&!usingScreen){
          host.dispatchEvent(new CustomEvent('ambient-forest-activity',{detail:data.activity}));
        }
        if(data?.type==='nuo-scene:camp-sign-anchor'&&Number.isFinite(data.x)&&Number.isFinite(data.y)) campSign.position({x:data.x,y:data.y,visible:data.visible===true});
        if(data?.type==='nuo-scene:camp-sign-toggle'&&active) campSign.toggle();
        if(data?.type==='nuo-scene:camp-sign-dismiss') campSign.close();
        if(data?.type==='nuo-scene:workbench-focus'){
          usingWorkbench=data.value===true;
          host.dispatchEvent(new CustomEvent('ambient-workbench-focus',{detail:usingWorkbench}));
        }
        if(data?.type==='nuo-scene:screen-enter'){usingScreen=true;releasePointer();}
        if(data?.type==='nuo-scene:screen-leave')usingScreen=false;
        if(['nuo-scene:footprint-position','nuo-scene:ground-footprint','nuo-scene:screens','nuo-scene:screen-enter','nuo-scene:screen-watch','nuo-scene:screen-rect','nuo-scene:screen-leave'].includes(data?.type)) {
          host.dispatchEvent(new CustomEvent(`ambient-${data.type.slice('nuo-scene:'.length)}`,{detail:data.detail}));
        }
        if(data?.type==='nuo-scene:anchor'&&Number.isFinite(data.x)&&Number.isFinite(data.y))host.dispatchEvent(new CustomEvent('ambient-kitten-anchor',{detail:{x:data.x*host.clientWidth,y:data.y*host.clientHeight,visible:data.visible===true}}));
      },opt);
      frame.src='/scene-runtime/forest/index.html?ambient=1';host.append(frame);
    });
    cancellation?.throwIfAborted();
    return {resume(){if(disposed)return;active=true;surface.style.touchAction='none';command('active',{value:true});},pause,dispose,leaveScreen,captureLunarFootprint:id=>command('footprint-capture',{id}),setLunarGroundMarkers:markers=>command('footprint-markers',{markers}),setFollowing:value=>command('follow',{value}),closeWorkbenchDiary:()=>command('close-diary'),resetView(){campSign.close();command('reset');},greet:()=>command('greet'),setChatMood:value=>command('chat',{value}),reactToReply:()=>command('chat',{value:'talk'}),greetDog(){command('greet');return active;},talkDog(){command('greet');return active;}};
  } catch(error) {dispose();throw error;}
}
