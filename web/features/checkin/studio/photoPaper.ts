// Sliding windows keep the work per pixel constant at every blur radius.
function blurPaper(context:CanvasRenderingContext2D,width:number,height:number,radius:number){
  const image=context.getImageData(0,0,width,height)
  const scratch=new Uint8ClampedArray(image.data.length)
  const count=radius*2+1
  function pass(source:Uint8ClampedArray,target:Uint8ClampedArray,length:number,lines:number,step:number,lineStep:number){
    for(let line=0;line<lines;line++){
      const start=line*lineStep
      for(let channel=0;channel<4;channel++){
        const offset=start+channel
        let sum=0
        for(let k=-radius;k<=radius;k++)sum+=source[offset+Math.min(length-1,Math.max(0,k))*step]
        for(let i=0;i<length;i++){
          target[offset+i*step]=sum/count
          sum+=source[offset+Math.min(length-1,i+radius+1)*step]-source[offset+Math.max(0,i-radius)*step]
        }
      }
    }
  }
  pass(image.data,scratch,width,height,4,width*4)
  pass(scratch,image.data,height,width,width*4,4)
  context.putImageData(image,0,0)
}

export async function cropPhotoPaper(file:File,width:number,height:number,host:HTMLElement):Promise<Blob|null>{
  const photo=new Image()
  const url=URL.createObjectURL(file)
  const dialog=document.createElement('dialog')
  dialog.className='studio-paper-crop'
  dialog.setAttribute('aria-label','裁切纸张背景')
  try{
    photo.src=url
    await photo.decode()
    if(!host.isConnected)return null
    const canvas=document.createElement('canvas')
    canvas.width=width;canvas.height=height
    canvas.style.aspectRatio=width+' / '+height
    canvas.setAttribute('aria-label','拖动照片调整纸张取景')
    const context=canvas.getContext('2d',{willReadFrequently:true})!
    const modes=document.createElement('div')
    modes.className='crop-modes';modes.setAttribute('role','group');modes.setAttribute('aria-label','照片调整')
    const zoomButton=document.createElement('button'),blurButton=document.createElement('button')
    zoomButton.type=blurButton.type='button'
    zoomButton.textContent='缩放';blurButton.textContent='模糊处理';modes.append(zoomButton,blurButton)
    const label=document.createElement('label')
    const slider=document.createElement('input'),value=document.createElement('output')
    slider.type='range';label.append(slider,value)
    let zoom=1,blur=0,blurMode=false
    function selectMode(useBlur:boolean){
      blurMode=useBlur
      zoomButton.setAttribute('aria-pressed',String(!useBlur));blurButton.setAttribute('aria-pressed',String(useBlur))
      slider.setAttribute('aria-label',useBlur?'模糊程度':'缩放')
      slider.min=useBlur?'0':'1';slider.max=useBlur?'100':'5';slider.step=useBlur?'1':'.01'
      slider.value=String(useBlur?blur:zoom)
      value.value=useBlur?blur+'%':zoom.toFixed(2)+'×'
      slider.setAttribute('aria-valuetext',value.value)
    }
    zoomButton.onclick=()=>selectMode(false);blurButton.onclick=()=>selectMode(true);selectMode(false)
    const hint=document.createElement('p')
    hint.textContent='拖动照片调整位置'
    const controls=document.createElement('div')
    const cancel=document.createElement('button'),apply=document.createElement('button')
    cancel.textContent='取消';apply.textContent='使用此背景'
    cancel.type=apply.type='button'
    controls.className='crop-actions'
    controls.append(cancel,apply);dialog.append(hint,canvas,modes,label,controls)
    const base=Math.max(width/photo.naturalWidth,height/photo.naturalHeight)
    let cx=photo.naturalWidth/2,cy=photo.naturalHeight/2
    function render(){
      const scale=base*zoom,w=width/scale,h=height/scale
      cx=Math.max(w/2,Math.min(photo.naturalWidth-w/2,cx))
      cy=Math.max(h/2,Math.min(photo.naturalHeight-h/2,cy))
      context.clearRect(0,0,width,height)
      context.drawImage(photo,cx-w/2,cy-h/2,w,h,0,0,width,height)
      const radius=Math.round(Math.min(width,height)*.045*blur/100)
      if(radius)blurPaper(context,width,height,radius)
    }
    let pending=0
    function schedule(){if(!pending)pending=requestAnimationFrame(()=>{pending=0;render()})}
    slider.oninput=()=>{
      if(blurMode)blur=Number(slider.value);else zoom=Number(slider.value)
      value.value=blurMode?blur+'%':zoom.toFixed(2)+'×'
      slider.setAttribute('aria-valuetext',value.value);schedule()
    }
    let drag:{id:number;x:number;y:number}|undefined
    canvas.onpointerdown=e=>{
      if(drag||e.button!==0)return
      canvas.setPointerCapture(e.pointerId);drag={id:e.pointerId,x:e.clientX,y:e.clientY}
    }
    canvas.onpointermove=e=>{
      if(drag?.id!==e.pointerId)return
      const factor=width/canvas.getBoundingClientRect().width/(base*zoom)
      cx-=(e.clientX-drag.x)*factor;cy-=(e.clientY-drag.y)*factor
      drag.x=e.clientX;drag.y=e.clientY;schedule()
    }
    canvas.onlostpointercapture=()=>{drag=undefined}
    render();host.append(dialog)
    const confirmed=await new Promise<boolean>(resolve=>{
      dialog.onclose=()=>resolve(dialog.returnValue==='apply')
      cancel.onclick=()=>dialog.close();apply.onclick=()=>dialog.close('apply')
      dialog.showModal()
    })
    if(pending){cancelAnimationFrame(pending);if(confirmed)render()}
    if(!confirmed)return null
    return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('无法保存纸张图片')),'image/png'))
  }finally{dialog.remove();URL.revokeObjectURL(url)}
}
