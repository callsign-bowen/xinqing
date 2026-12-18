import type { Page, Piece } from './model'
import type {AnimatedImages} from './animated'

export function paper(c:CanvasRenderingContext2D,w:number,h:number,color:string,pattern:string) {
  c.fillStyle=color; c.fillRect(0,0,w,h)
  if (pattern==='空白纸'||pattern==='彩色卡纸') return
  if(pattern==='碎花纸'){
    for(let y=14;y<h;y+=36)for(let x=16+(y%72===14?0:18);x<w;x+=38){
      c.fillStyle='#bc71879e'
      for(let n=0;n<5;n++){const a=n*Math.PI*.4;c.beginPath();c.ellipse(x+Math.cos(a)*3,y+Math.sin(a)*3,3,2,a,0,2*Math.PI);c.fill()}
      c.fillStyle='#c9aa52';c.fillRect(x-1,y-1,2,2)
    }return
  }
  if(pattern==='旧书页'||pattern==='复古报纸'){
    c.fillStyle='#dfcfae';c.fillRect(0,0,w,h);c.fillStyle='#735e4388';c.font='italic 10px Georgia,serif'
    const columns=pattern==='复古报纸'?3:1
    for(let k=0;k<columns;k++)for(let yy=20;yy<h;yy+=16)c.fillText('Leaves, light and little moments of the day.',6+w*k/columns,yy,w/columns-12)
    return
  }
  if (pattern==='渐变纸') {
    const grad=c.createLinearGradient(0,0,w,h); grad.addColorStop(0,'#fff0'); grad.addColorStop(1,'#789cb288')
    c.fillStyle=grad;c.fillRect(0,0,w,h);return
  }
  c.strokeStyle='#524c482a';c.fillStyle='#615b5066';c.lineWidth=1
  if (['横线纸','方格纸','信纸','格纹纸','点阵纸'].includes(pattern)) {
    c.beginPath()
    for(let y=20;y<h;y+=24) {
      if(pattern==='点阵纸') {for(let x=16;x<w;x+=24)c.fillRect(x,y,2,2);continue}
      c.moveTo(0,y);c.lineTo(w,y)
    }
    if(pattern==='方格纸'||pattern==='格纹纸') for(let x=16;x<w;x+=24){c.moveTo(x,0);c.lineTo(x,h)}
    if(pattern==='信纸'){c.moveTo(42,0);c.lineTo(42,h)}
    c.stroke();return
  }
  c.fillStyle=pattern==='牛皮纸'?'#b58d5399':pattern==='复古报纸'?'#ae9c7866':'#d2c8b038';c.fillRect(0,0,w,h)
  let seed=371
  const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296)
  c.strokeStyle='#745d4720';c.beginPath()
  for(let i=0;i<w*h/150;i++){const x=random()*w,y=random()*h;c.moveTo(x,y);c.lineTo(x+random()*(pattern==='皱褶纸'?35:4),y+random()*(pattern==='皱褶纸'?22:1.5))}
  c.stroke()
}

function stroke(c:CanvasRenderingContext2D,p:Piece) {
  const points=p.points
  if(!points?.length)return
  const style=p.brush||'中性笔', weight=p.weight||4
  c.lineJoin='round';c.lineCap='round'
  const xy=(n:number)=>({x:(points[n].x-.5)*p.w,y:(points[n].y-.5)*p.h})
  function draw(pass:number,color:string,alpha:number,width:number) {
    c.save();c.globalAlpha*=alpha;c.strokeStyle=c.fillStyle=color
    const start=xy(0)
    if(points!.length===1){c.beginPath();c.arc(start.x,start.y,width/2,0,Math.PI*2);c.fill()}
    for(let i=1;i<points!.length;i++){
      const a=xy(i-1),b=xy(i),pressure=points![i].pressure||.5
      const grain=['铅笔','彩色铅笔','蜡笔','油画棒'].includes(style)
      const offset=grain?Math.sin(i*19+pass*5)*width*.35:0
      c.lineWidth=Math.max(.4,width*(['钢笔','毛笔','软头笔','水彩笔'].includes(style)?(.2+pressure*1.6):1))
      c.beginPath();c.moveTo(a.x+offset,a.y);c.lineTo(b.x+offset,b.y);c.stroke()
      if(style==='闪粉笔'&&i%4===0){c.fillStyle='#fff9d5';c.fillRect(b.x,b.y,2,2)}
    }
    c.restore()
  }
  if(style==='荧光笔'||style==='马克笔'){c.lineCap='butt';draw(0,p.color,style==='荧光笔'?.32:.75,weight*3)}
  else if(style==='水彩笔'){draw(0,p.color,.12,weight*2.8);draw(1,p.color,.32,weight*1.5)}
  else if(['铅笔','彩色铅笔','蜡笔','油画棒'].includes(style)){for(let k=0;k<3;k++)draw(k,p.color,.26,weight*(style==='油画棒'?1.8:.7))}
  else if(style==='描边笔'||style==='金属色笔'){draw(0,p.color,1,weight*1.5);draw(1,'#fff8dd',.85,weight*.48)}
  else draw(0,style==='高光笔'?'#fffef4':p.color,style==='圆珠笔'?.8:1,weight*(style==='圆珠笔'?.6:1))
}

const backgrounds=new Map<string,HTMLCanvasElement>()
export function paint(c:CanvasRenderingContext2D,page:Page,images:Map<string,HTMLImageElement>,selected:Set<string>,time=0,animations?:AnimatedImages) {
  c.clearRect(0,0,page.width,page.height)
  c.save()
  if(page.edge==='撕边'||page.edge==='花边'){
    c.beginPath();const n=Math.max(8,Math.round(page.width/16)),h=page.height,w=page.width
    const bite=(i:number)=>page.edge==='撕边'?Math.abs(Math.sin(i*21.1))*8:(i%2)*8
    for(let i=0;i<=n;i++){if(!i)c.moveTo(0,bite(0));else c.lineTo(w*i/n,bite(i))}
    for(let i=n;i>=0;i--)c.lineTo(w*i/n,h-bite(i+3))
    c.closePath();c.clip()
  }
  function text(value:string,x:number,y:number,width:number,size:number,lineHeight:number,p?:Piece) {
    const lineAt=(line:string)=>{
      if(p?.outline)c.strokeText(line,x,y)
      c.fillText(line,x,y)
      const width=c.measureText(line).width,start=c.textAlign==='center'?x-width/2:c.textAlign==='right'?x-width:x
      if(p?.underline)c.fillRect(start,y+size,width,1.5)
      if(p?.strike)c.fillRect(start,y+size*.5,width,1.5)
    }
    let offset=0
    function styled(line:string){
      const accent=p?.accent
      if(!accent||offset+line.length<=accent.start||offset>=accent.end){lineAt(line);offset+=line.length;return}
      const a=Math.max(0,accent.start-offset),b=Math.min(line.length,accent.end-offset)
      const runs=[line.slice(0,a),line.slice(a,b),line.slice(b)],normal=c.font,ink=c.fillStyle
      const rich=accent.bold&&!normal.includes('bold')?'bold '+normal:normal
      const widths=runs.map((run,i)=>{c.font=i===1?rich:normal;return c.measureText(run).width})
      const total=widths.reduce((sum,n)=>sum+n,0),align=c.textAlign
      let xx=x-(align==='center'?total/2:align==='right'?total:0)
      c.textAlign='left';runs.forEach((run,i)=>{c.font=i===1?rich:normal;c.fillStyle=i===1?accent.color:ink;c.fillText(run,xx,y);xx+=widths[i]})
      c.font=normal;c.fillStyle=ink;c.textAlign=align;offset+=line.length
    }
    for(const paragraph of value.split('\n')){
      let line=''
      for(const ch of paragraph){if(line&&c.measureText(line+ch).width>width){styled(line);y+=lineHeight;line=''}line+=ch}
      styled(line);offset++;y+=Math.max(size,lineHeight)
    }
  }
  c.globalAlpha=page.paperAlpha??1
  if(page.pattern.startsWith('photo-paper/')){
    c.fillStyle=page.color;c.fillRect(0,0,page.width,page.height)
    const photo=images.get(page.pattern)
    if(photo)c.drawImage(photo,0,0,page.width,page.height)
  }else if(page.pattern.startsWith('sampler/paper')){
    c.fillStyle=page.color;c.fillRect(0,0,page.width,page.height)
    const sample=images.get(page.pattern)
    if(sample){
      const texture=c.createPattern(sample,'repeat')
      if(texture){texture.setTransform(new DOMMatrix().scale(.5));c.save();c.globalCompositeOperation='multiply';c.fillStyle=texture;c.fillRect(0,0,page.width,page.height);c.restore()}
    }
  }else if(page.pattern==='空白纸'){c.fillStyle=page.color;c.fillRect(0,0,page.width,page.height)}
  else{
    const key=[page.width,page.height,page.color,page.pattern].join('|')
    let background=backgrounds.get(key)
    if(!background){background=document.createElement('canvas');background.width=page.width;background.height=page.height;paper(background.getContext('2d')!,page.width,page.height,page.color,page.pattern)
      if(backgrounds.size>=2)backgrounds.delete(backgrounds.keys().next().value!);backgrounds.set(key,background)}
    c.drawImage(background,0,0)
  }
  c.globalAlpha=1
  for(const p of page.pieces){
    if(p.hidden||(p.parent&&!page.pieces.find(q=>q.id===p.parent)?.checked))continue
    c.save();c.translate(p.x,p.y);c.rotate(p.angle*Math.PI/180);c.scale(p.flipX?-1:1,p.flipY?-1:1)
    if(p.animated&&time){c.translate(0,Math.sin(time/650)*4);c.rotate(Math.sin(time/850)*.035)}
    c.globalAlpha=p.opacity
    const x=-p.w/2,y=-p.h/2
    if(p.effect){
      c.save();c.fillStyle=c.strokeStyle=p.color;c.lineWidth=2
      for(let i=0;i<28;i++){
        const phase=((time/1000*(p.effect==='小雨'?.6:.19)+i*.173)%1)
        const xx=x+((i*.6180339)%1)*p.w,yy=y+phase*p.h
        c.globalAlpha=p.opacity*(.3+.65*Math.sin(phase*Math.PI))
        if(p.effect==='小雨'){c.beginPath();c.moveTo(xx,yy);c.lineTo(xx-3,yy+7);c.stroke()}
        else if(p.effect==='飘雪'){c.beginPath();c.arc(xx+Math.sin(phase*6)*5,yy,2+i%3,0,Math.PI*2);c.fill()}
        else {c.fillRect(xx-3,yy-1,7,2);c.fillRect(xx,yy-4,2,8)}
      }c.restore()
    }
    if(p.shadow||p.emboss){c.shadowColor=p.emboss?'#554734aa':'#251c1766';c.shadowBlur=p.emboss?2:7;c.shadowOffsetY=p.emboss?2:4}
    c.save()
    if(p.kind==='ink')stroke(c,p)
    else {
      c.beginPath()
      if(p.clip?.length){p.clip.forEach((pt,i)=>{if(!i)c.moveTo(pt.x*p.w,pt.y*p.h);else c.lineTo(pt.x*p.w,pt.y*p.h)});c.closePath()}
      else if(p.edge==='圆形')c.ellipse(0,0,p.w/2,p.h/2,0,0,Math.PI*2)
      else if(p.edge==='撕边'||p.edge==='波浪'){
        const n=Math.max(4,Math.round(p.w/10)),amp=Math.min(6,p.h/8)
        for(let i=0;i<=n;i++){const dx=x+p.w*i/n,dy=y+amp*(p.edge==='波浪'?i%2:Math.abs(Math.sin(i*17.3)));if(i===0)c.moveTo(dx,dy);else c.lineTo(dx,dy)}
        for(let i=n;i>=0;i--)c.lineTo(x+p.w*i/n,-y-amp*Math.abs(Math.cos(i*6.8)))
        c.closePath()
      }else c.roundRect(x,y,p.w,p.h,Math.min(p.radius||0,p.w/2,p.h/2))
      if(p.edge==='打孔'){for(let i=12;i<p.h-5;i+=18){c.moveTo(x+12,y+i);c.arc(x+8,y+i,4,0,Math.PI*2,true)}}
      c.clip('evenodd')
      if(p.kind==='image'){
        const image=images.get(p.source||'')
        if(image){
          c.filter=p.filter||'none'
          const crop=p.crop||{x:0,y:0,w:1,h:1},iw=image.naturalWidth,ih=image.naturalHeight
          c.drawImage(animations?.frame(p.source!)||image,crop.x*iw,crop.y*ih,crop.w*iw,crop.h*ih,x,y,p.w,p.h)
        }
      }else if(p.kind==='paper'){c.translate(x,y);paper(c,p.w,p.h,p.color,p.pattern||'空白纸')}
      else {
        const size=p.size||28
        c.fillStyle=p.color;c.font=(p.italic?'italic ':'')+(p.bold?'bold ':'')+size+'px '+(p.font||'sans-serif')
        c.textBaseline='top';c.textAlign=p.align||'left'
        const tx=p.align==='center'?0:p.align==='right'?-x-6:x+6
        if(p.kind==='text'){
          if(p.glow){c.shadowColor='#fff5bc';c.shadowBlur=6}
          if(p.textBack){c.fillStyle=p.textBack;c.fillRect(x,y,p.w,p.h);c.fillStyle=p.color}
          if(p.gradient){const g=c.createLinearGradient(x,y,-x,-y);g.addColorStop(0,p.color);g.addColorStop(1,'#bb7956');c.fillStyle=g}
          c.letterSpacing=(p.tracking||0)+'px'
          if(p.vertical){
            let px=p.w/2-size-4,py=y+4;c.textAlign='left'
            for(const ch of p.text||''){if(ch==='\n'||py+size>-y){px-=size*1.4;py=y+4}if(ch!=='\n'){c.fillText(ch,px,py);py+=size+(p.tracking||0)}}
          }else if(p.curve){
            const chars=Array.from(p.text||''),total=c.measureText(p.text||'').width,arc=p.curve*Math.PI/180
            const radius=Math.max(1,total/Math.abs(arc));let advance=0
            c.textAlign='center';c.textBaseline='middle'
            for(const ch of chars){const step=c.measureText(ch).width,angle=((advance+step/2)/Math.max(1,total)-.5)*arc
              c.save();c.translate(Math.sin(angle)*radius*Math.sign(arc),(1-Math.cos(angle))*radius*Math.sign(arc));c.rotate(angle);c.fillText(ch,0,0);c.restore();advance+=step}
          }else text(p.text||'',tx,y+5,p.w-12,size,size*(p.leading||1.4),p)
        }else if(p.kind==='table'&&p.cells?.length){
          const height=p.h/p.cells.length
          for(const [r,row] of p.cells.entries())for(const [col,value] of row.entries()){
            const width=p.w/row.length,xx=x+col*width,yy=y+r*height
            c.fillStyle=r?'#fffdf3':'#e0e7d9';c.fillRect(xx,yy,width,height);c.strokeStyle='#a5ac99';c.strokeRect(xx,yy,width,height)
            c.fillStyle=p.color;c.fillText(value,xx+4,yy+4,width-8)
          }
        }
        else {
          c.fillStyle='#f5edda';c.fillRect(x,y,p.w,p.h);c.fillStyle=p.color
          let label=p.text||''
          if(p.kind==='check')label=(p.checked?'☑ ':'☐ ')+label
          if(p.kind==='letter'&&!p.checked)label='✉ 展开信件'
          if(p.kind==='pocket')label=p.checked?'打开的收纳袋':'收纳袋'
          if(p.kind==='audio')label='♫ '+label
          if(p.kind==='video')label='▶ '+label
          if(p.kind==='link')label='↗ '+label
          if(p.kind==='rating')label='★'.repeat(p.value||0)+'☆'.repeat(5-(p.value||0))
          if(p.kind==='progress'){c.fillRect(x+8,-y-12,(p.w-16)*(p.value||0)/100,5);label+=(p.value||0)+'%'}
          text(label,tx,y+8,p.w-16,size,size*1.4)
        }
      }
    }
    c.restore()
    if(p.outline){c.strokeStyle=p.color;c.lineWidth=2;c.strokeRect(x,y,p.w,p.h)}
    if(selected.has(p.id)){c.globalAlpha=1;c.shadowColor='transparent';c.strokeStyle='#316d61';c.lineWidth=2;c.setLineDash([6,4]);c.strokeRect(x-2,y-2,p.w+4,p.h+4)}
    c.restore()
  }
  c.restore()
}
