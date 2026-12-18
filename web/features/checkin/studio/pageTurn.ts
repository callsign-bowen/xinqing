export function animatePageTurn(source:HTMLCanvasElement,direction:-1|1){
  const snapshot=document.createElement('canvas')
  snapshot.width=source.width;snapshot.height=source.height
  snapshot.getContext('2d')!.drawImage(source,0,0)
  const leaf=snapshot.cloneNode(false) as HTMLCanvasElement
  leaf.className='studio-turn-leaf';leaf.setAttribute('aria-hidden','true')
  source.after(leaf)
  const ctx=leaf.getContext('2d')!,w=leaf.width,h=leaf.height
  const reach=3*Math.hypot(w,h),start=performance.now()
  let frame=0
  function cancel(){cancelAnimationFrame(frame);leaf.remove()}
  function draw(now:number){
    const t=Math.min(1,Math.max(0,(now-start)/740))
    const eased=t*t*(3-2*t)
    const progress=direction===1?eased:1-eased
    const movingPage=direction===1?snapshot:source
    ctx.clearRect(0,0,w,h)
    if(direction===-1)ctx.drawImage(snapshot,0,0,w,h)

    // In fold coordinates x=0 is the crease. Its top end travels from
    // the outer corner to the spine as the diagonal gradually straightens.
    const x=w*(1-progress)
    const angle=-Math.atan(.88*(1-progress))
    const bend=w*.085*Math.sin(Math.PI*progress)
    ctx.save()
    ctx.translate(x,0);ctx.rotate(angle)
    ctx.save()
    ctx.beginPath();ctx.rect(-reach,-reach,reach,2*reach);ctx.clip()
    ctx.rotate(-angle);ctx.translate(-x,0)
    ctx.drawImage(movingPage,0,0,w,h)
    ctx.restore()

    if(bend>.1){
      const shadow=ctx.createLinearGradient(0,0,bend,0)
      shadow.addColorStop(0,'rgba(35,28,20,.28)');shadow.addColorStop(1,'rgba(35,28,20,0)')
      ctx.fillStyle=shadow;ctx.fillRect(0,-reach,bend,2*reach)
    }
    // Reflect only the lifted part. The bottom corner stays flat until
    // the crease actually reaches it.
    ctx.save()
    ctx.scale(-1,1)
    ctx.beginPath();ctx.rect(0,-reach,reach,2*reach);ctx.clip()
    ctx.save()
    ctx.rotate(-angle);ctx.translate(-x,0)
    ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip()
    ctx.fillStyle='#eeeae1';ctx.fillRect(0,0,w,h)
    ctx.globalAlpha=.075;ctx.drawImage(movingPage,0,0,w,h);ctx.globalAlpha=1
    if(bend>.1){
      ctx.translate(x,0);ctx.rotate(angle)
      const roll=ctx.createLinearGradient(0,0,bend*2,0)
      roll.addColorStop(0,'rgba(83,69,49,.29)')
      roll.addColorStop(.35,'rgba(255,255,255,.54)')
      roll.addColorStop(1,'rgba(255,255,255,0)')
      ctx.fillStyle=roll;ctx.fillRect(0,-reach,bend*2,2*reach)
    }
    ctx.restore()
    ctx.restore()
    ctx.restore()
    if(t<1)frame=requestAnimationFrame(draw);else cancel()
  }
  draw(start)
  return {cancel}
}
