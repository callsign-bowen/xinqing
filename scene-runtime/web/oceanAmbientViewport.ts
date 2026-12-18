import type { WindowViewport } from './ambientWindowViewport';
import { createOceanViewport } from './oceanViewport';

export async function createOceanAmbientViewport(host:HTMLElement,surface:HTMLElement,signal?:AbortSignal):Promise<WindowViewport>{
  const child=document.createElement('div');child.className='ambient-embedded';host.append(child);
  const touch=surface.style.touchAction;
  const tabindex=surface.getAttribute('tabindex');
  if(tabindex===null)surface.tabIndex=0;
  const restoreTab=()=>{if(tabindex===null)surface.removeAttribute('tabindex');else surface.setAttribute('tabindex',tabindex);};
  try{
    const viewport=await createOceanViewport(child,signal,{
      surface,screenHost:host,onAnchor:detail=>host.dispatchEvent(new CustomEvent('ambient-kitten-anchor',{detail})),
      onActivate:()=>host.dispatchEvent(new CustomEvent('ambient-character-activate')),
      onHomeEntry:entry=>host.dispatchEvent(new CustomEvent('ambient-ocean-home-entry',{detail:entry})),
      onHomeBubbles:open=>host.dispatchEvent(new CustomEvent('ambient-ocean-home-bubbles',{detail:open})),
      onCharacterState:state=>host.dispatchEvent(new CustomEvent('ambient-character-state',{detail:state}))
    });
    viewport.pause();
    return {resume(){surface.style.touchAction='none';viewport.resume();},pause(){surface.style.touchAction=touch;viewport.pause();},
      dispose(){surface.style.touchAction=touch;restoreTab();viewport.dispose();child.remove();},captureLunarFootprint:viewport.captureLunarFootprint,setLunarGroundMarkers:viewport.setLunarGroundMarkers,setFollowing:viewport.setFollowing,resetView:viewport.reset,greet:viewport.greet,
      setChatMood:viewport.setChatMood,leaveScreen:viewport.leaveScreen,closeWorkbenchDiary:viewport.closeWorkbenchDiary,reactToReply:()=>viewport.setChatMood('talk'),greetDog:()=>false,talkDog:()=>false};
  }catch(error){restoreTab();child.remove();throw error;}
}
