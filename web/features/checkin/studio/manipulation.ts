import type {Piece} from './model'

type XY = {x:number;y:number}
type Contact = XY & {id:number}
const center=(a:XY,b:XY)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2})
const distance=(a:XY,b:XY)=>Math.hypot(b.x-a.x,b.y-a.y)
const angle=(a:XY,b:XY)=>Math.atan2(b.y-a.y,b.x-a.x)
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n))

export function bindManipulation(stage:HTMLElement, canvas:HTMLCanvasElement, trash:HTMLElement, api:{
  ready:()=>boolean; pageWidth:()=>number; hit:(pt:XY)=>Piece|undefined
  select:(p?:Piece)=>void; target:()=>Piece|undefined; checkpoint:()=>void; commit:()=>void
  draw:()=>void; remove:(p:Piece)=>void; menu:(p:Piece,x:number,y:number)=>void; editText:(p:Piece)=>void
}){
  const contacts=new Map<number,Contact>()
  let target:Piece|undefined, operation='', dirty=false, moved=false, multi=false, consumed=false
  let start:XY={x:0,y:0}, origin={x:0,y:0,w:0,h:0,angle:0,size:0,weight:0}
  let span=1,heading=0, hold=0,lastTap=0,lastId='',tapPoint=start
  let zoom=1,pan:XY={x:0,y:0},viewStart=pan,zoomStart=1,anchor=start
  function pagePoint(p:XY){
    const r=canvas.getBoundingClientRect(),unit=api.pageWidth()/r.width
    return {x:(p.x-r.left)*unit,y:(p.y-r.top)*unit}
  }
  function beginChange(){if(!dirty){api.checkpoint();dirty=true}}
  function baseline(){
    const [a,b]=contacts.values()
    start=b?center(a,b):a
    if(target){
      origin={x:target.x,y:target.y,w:target.w,h:target.h,angle:target.angle,size:target.size||28,weight:target.weight||4}
      anchor=pagePoint(start)
      const pivot={x:origin.x,y:origin.y}
      span=b?distance(a,b):distance(pivot,anchor)
      heading=b?angle(a,b):angle(pivot,anchor)
    }else{
      const r=stage.getBoundingClientRect()
      viewStart={...pan};zoomStart=zoom;span=b?distance(a,b):1
      anchor={x:start.x-r.left,y:start.y-r.top}
    }
  }
  function applyView(){stage.style.transform='translate('+pan.x+'px,'+pan.y+'px) scale('+zoom+')'}
  function clear(){
    clearTimeout(hold);contacts.clear();trash.hidden=true;trash.classList.remove('over')
    if(dirty)api.commit()
    dirty=false;moved=false;multi=false;consumed=false;operation='';target=undefined
  }
  stage.addEventListener('pointerdown',e=>{
    if(!api.ready()||e.button!==0||contacts.size>=2)return
    const handle=(e.target as HTMLElement).dataset.handle
    if(e.target!==canvas&&!handle)return
    e.preventDefault();stage.setPointerCapture(e.pointerId)
    const pt={x:e.clientX,y:e.clientY,id:e.pointerId}
    contacts.set(e.pointerId,pt);clearTimeout(hold)
    if(contacts.size===1){
      target=handle?api.target():api.hit(pagePoint(pt));operation=handle||'move'
      api.select(target);baseline()
      if(target&&!handle)hold=window.setTimeout(()=>{consumed=true;lastTap=0;api.menu(target!,pt.x,pt.y)},480)
    }else{multi=true;consumed=false;operation='move';trash.hidden=true;baseline()}
  })
  stage.addEventListener('pointermove',e=>{
    if(!contacts.has(e.pointerId)||consumed)return
    const pt={x:e.clientX,y:e.clientY,id:e.pointerId};contacts.set(e.pointerId,pt)
    const [a,b]=contacts.values(),mid=b?center(a,b):a
    if(!b&&!moved&&distance(mid,start)<4)return
    clearTimeout(hold);moved=true;lastTap=0
    if(!target){
      if(!multi)return
      zoom=b?clamp(zoomStart*distance(a,b)/Math.max(1,span),.5,4):zoomStart
      const host=stage.parentElement!
      pan={x:clamp(viewStart.x+mid.x-start.x+anchor.x*(1-zoom/zoomStart),-stage.offsetWidth*zoom+45,host.clientWidth/2-25),
           y:clamp(viewStart.y+mid.y-start.y+anchor.y*(1-zoom/zoomStart),-stage.offsetHeight*zoom+45,host.clientHeight/2-25)}
      applyView();return
    }
    if(target.locked)return
    beginChange()
    const pos=pagePoint(mid),pivot={x:origin.x,y:origin.y}
    const scale=b||operation==='transform'?clamp((b?distance(a,b):distance(pivot,pos))/Math.max(.001,span),Math.min(1,8/Math.max(origin.w,origin.h)),Math.max(1,api.pageWidth()*4/Math.max(origin.w,origin.h))):1
    const delta=b||operation==='transform'?(b?angle(a,b):angle(pivot,pos))-heading:0
    const turn=Math.atan2(Math.sin(delta),Math.cos(delta))
    if(b||operation==='move'){
      const dx=origin.x-anchor.x,dy=origin.y-anchor.y
      target.x=pos.x+scale*(dx*Math.cos(turn)-dy*Math.sin(turn))
      target.y=pos.y+scale*(dx*Math.sin(turn)+dy*Math.cos(turn))
    }
    target.w=origin.w*scale;target.h=origin.h*scale;target.angle=origin.angle+turn*180/Math.PI
    if(target.kind==='text')target.size=origin.size*scale
    if(target.kind==='ink')target.weight=origin.weight*scale
    trash.hidden=!!b||multi||operation!=='move'
    trash.classList.toggle('over',!trash.hidden&&insideTrash(pt));api.draw()
  })
  function insideTrash(p:XY){const r=trash.getBoundingClientRect();return p.x>=r.left&&p.x<=r.right&&p.y>=r.top&&p.y<=r.bottom}
  function finish(e:PointerEvent){
    if(!contacts.has(e.pointerId))return
    clearTimeout(hold);contacts.delete(e.pointerId)
    if(contacts.size){baseline();return}
    const pt={x:e.clientX,y:e.clientY}
    if(e.type==='pointerup'&&target){
      if(!trash.hidden&&dirty&&insideTrash(pt))api.remove(target)
      else if(!moved&&!multi&&!consumed&&operation==='move'&&target.kind==='text'&&!target.locked){
        const now=performance.now()
        if(lastId===target.id&&now-lastTap<380&&distance(pt,tapPoint)<20){api.editText(target);lastTap=0}
        else{lastId=target.id;lastTap=now;tapPoint=pt}
      }
    }
    clear()
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'] as const)stage.addEventListener(type,finish)
  stage.oncontextmenu=e=>{
    if(!api.ready()||e.target!==canvas)return
    e.preventDefault();const p=api.hit(pagePoint({x:e.clientX,y:e.clientY}))
    if(p){clearTimeout(hold);consumed=true;api.select(p);api.menu(p,e.clientX,e.clientY);if(!contacts.size)consumed=false}
  }
  return {finish:clear,reset(){clear();zoom=1;pan={x:0,y:0};applyView()}}
}
