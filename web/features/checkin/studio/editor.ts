import {paperSamples, samplesById, singleStickers, studioFonts, tapeSamples} from './sampler'
import {bindManipulation} from './manipulation'
import {blankPage, brushes, copy, localPoint, newBook, uid, type Book, type Page, type Piece, type PieceKind, type Point} from './model'
import {openStudioStore} from './storage'
import {paint, paper} from './render'
import {cropPhotoPaper} from './photoPaper'
import {animatePageTurn} from './pageTurn'
import {createDiaryDatePicker} from '../diaryDatePicker'
import {partsFromDay, todayKey} from '../records.mjs'
import {materialCategories, materialsById} from '../../scene-window/scrapbook-materials'
import './studio.css'

function el<K extends keyof HTMLElementTagNameMap>(tag:K,text='') {
  const node=document.createElement(tag);node.textContent=text;return node
}
function button(name:string,fn:()=>void){const b=el('button',name);b.type='button';b.onclick=fn;return b}
function field(name:string,type:string,value:string,change:(v:string)=>void,min?:number,max?:number){
  const label=el('label',name), input=el('input');input.type=type;input.value=value
  if(min!==undefined)input.min=String(min);if(max!==undefined)input.max=String(max)
  input.onchange=()=>change(input.value);label.append(input);return label
}
const textColors=[
  ['墨黑','#242528'],['深灰','#595b60'],['墨绿','#39453c'],['灰蓝','#536b84'],['棕褐','#865b43'],['白','#ffffff'],
  ['红','#bc3c44'],['橙','#c46838'],['金黄','#a47925'],['绿','#4f754e'],['蓝','#3566af'],['紫','#7856a1'],
] as const
type ScreenEyedropper = new () => {open(options:{signal:AbortSignal}):Promise<{sRGBHex:string}>}
const previewSheets=import.meta.glob<string>('../../../assets/diary/studio-previews/*.webp',{eager:true,import:'default',query:'?url&no-inline'})

export function mountStudio(root:HTMLElement,day:string,back:()=>void){
  const store=openStudioStore(),host=el('section');host.className='diary-studio'
  const bar=el('header'),title=button('手账本',()=>show(active==='手账本'?'':'手账本')),status=el('small'),tools=el('nav'),desk=el('div'),canvas=el('canvas'),panel=el('section')
  const dock=el('footer');dock.className='studio-dock'
  tools.className='studio-bottom-tools';tools.setAttribute('aria-label','手账编辑工具')
  title.className='studio-title';title.title='切换和管理手账本';title.disabled=true
  title.setAttribute('aria-expanded','false')
  status.setAttribute('role','status');canvas.setAttribute('aria-label','自由创作纸面');canvas.tabIndex=0
  desk.className='studio-desk';panel.className='studio-panel';panel.hidden=true
  const sheetScroll=el('div');sheetScroll.className='studio-panel-scroll'
  const sheetHandle=button('',()=>resizeSheet(!panel.hasAttribute('data-expanded')))
  sheetHandle.className='studio-sheet-handle'
  panel.append(sheetHandle,sheetScroll)
  function resizeSheet(expanded:boolean){
    panel.toggleAttribute('data-expanded',expanded)
    sheetHandle.setAttribute('aria-expanded',String(expanded))
    sheetHandle.setAttribute('aria-label',expanded?'缩小选项面板':'展开选项面板')
  }
  const actions=el('div');actions.className='studio-header-actions'
  const backButton=button('',back);backButton.className='studio-back';backButton.setAttribute('aria-label','返回')
  actions.append(button('完成',async()=>{if(!ready)return;try{await flush();back()}catch(error){report(error)}}))
  const headerCenter=el('div');headerCenter.className='studio-header-center'
  const calendar=createDiaryDatePicker(day,todayKey(),[],undefined,{onSelect:jumpToDay,onOpen:prepareCalendar})
  calendar.root.classList.add('studio-date-control');calendar.trigger.disabled=true
  headerCenter.append(calendar.root,title);bar.append(backButton,headerCenter,actions)
  const stage=el('div'),outline=el('div'),trash=el('div','松手删除'),menu=el('div'),format=el('div'),input=el('textarea')
  stage.className='studio-stage';outline.className='studio-outline';trash.className='studio-trash';menu.className='studio-quick';format.className='studio-format';input.className='studio-inline'
  format.setAttribute('role','group');format.setAttribute('aria-label','文字格式')
  const sampleLayer=el('div'),sampleHelp=el('div'),cancelSample=button('取消',()=>{
    stopColorPick();format.querySelector<HTMLButtonElement>('.studio-color-trigger')?.focus()
  })
  sampleLayer.className='studio-sample-layer';sampleLayer.hidden=true;sampleLayer.setAttribute('aria-hidden','true')
  sampleHelp.className='studio-sample-help';sampleHelp.hidden=true
  const sampleHint=el('span','点按纸面取色');sampleHint.setAttribute('role','status')
  sampleHelp.append(sampleHint,cancelSample)
  let sampleOnPage:((color:string)=>void)|undefined,screenPick:AbortController|undefined
  const turns=el('nav'),previous=button('‹',()=>turnPage(-1)),next=button('›',()=>turnPage(1)),pageCount=el('span')
  turns.className='studio-page-turn';turns.hidden=true;turns.setAttribute('aria-label','手账翻页')
  previous.setAttribute('aria-label','上一页');next.setAttribute('aria-label','下一页')
  pageCount.setAttribute('aria-live','polite')
  const removePage=button('− 减页',()=>{
    const index=book.pages.indexOf(page)
    book.pages.splice(index,1)
    if(!book.pages.length)book.pages.push(blankPage(undefined,todayKey()))
    switchPage(book.pages[Math.min(index,book.pages.length-1)])
  })
  removePage.className='studio-page-action';removePage.title='删除当前页'
  const addPage=button('＋ 加页',()=>insertPage(blankPage()))
  addPage.className='studio-page-action'
  addPage.setAttribute('aria-label','新增空白页');addPage.title='新增空白页'
  turns.append(removePage,previous,pageCount,next,addPage)
  input.setAttribute('aria-label','在纸上编辑文字');input.placeholder='写点什么…'
  for(const corner of ['nw','ne','sw','se']){
    const handle=el('span')
    handle.dataset.handle='transform';handle.dataset.corner=corner
    handle.title='拖动以缩放和旋转';outline.append(handle)
  }
  for(const node of [outline,trash,menu,format,input])node.hidden=true
  let editing:Piece|undefined,textChanged=false
  let closeTextOptions:((focusTrigger?:boolean)=>boolean)|undefined
  const layers=el('div'),forward=button('前移',()=>moveLayer(1)),backward=button('后移',()=>moveLayer(-1))
  layers.className='studio-layer-actions';layers.hidden=true;layers.setAttribute('role','group');layers.setAttribute('aria-label','素材层次')
  layers.append(forward,backward);desk.append(layers)
  function moveLayer(step:number){
    const p=pieces()[0]
    if(!p||p.locked||editing)return
    const from=page.pieces.indexOf(p),to=from+step
    if(to<0||to>=page.pieces.length)return
    edit(()=>{[page.pieces[from],page.pieces[to]]=[page.pieces[to],p]})
    positionOverlay()
  }
  stage.append(canvas,outline,input,sampleLayer);desk.append(stage,trash,menu,format,sampleHelp)
  dock.append(turns,tools);host.append(bar,desk,panel,dock,status);root.append(host)
  let books:Book[]=[],book:Book,page:Page,disposed=false,ready=false
  let lookupDay=day
  let active='',mode='选择',brush=brushes[0],ink='#39453c',weight=4,alpha=1,category='天气与星空'
  let selected=new Set<string>(),undo:Page[]=[],redo:Page[]=[]
  let timer=0,revision=0,saved=0,frame=0
  let pageTurn:ReturnType<typeof animatePageTurn>|undefined
  const dirtyBooks=new Map<string,number>()
  const images=new Map<string,HTMLImageElement>(),pending=new Map<string,Promise<void>>(),urls=new Set<string>()
  const loadedFonts=new Map<string,FontFace>()
  function loadPieceFont(p:Piece){
    if(p.fontAsset)return loadFont(p.fontAsset)
    if(p.kind==='text'&&p.font?.startsWith('Studio')&&Object.values(studioFonts).includes(p.font))
      return document.fonts.load('16px '+p.font,p.text||'字').then(()=>draw())
  }
  async function loadFont(id:string){
    if(loadedFonts.has(id))return
    const blob=await store.read<Blob>('assets',id);if(!blob)return
    const face=await new FontFace('Studio'+id,await blob.arrayBuffer()).load()
    if(!disposed&&!loadedFonts.has(id)){loadedFonts.set(id,face);document.fonts.add(face);draw()}
  }
  const report=(error:unknown)=>{status.textContent=error instanceof Error?error.message:'未能完成操作'}
  function flush(){
    clearTimeout(timer)
    if(!ready||saved===revision)return
    const version=revision
    const updates=copy(books.filter(item=>dirtyBooks.has(item.id)))
    return store.saveCollection(updates,book.id).then(()=>{
      saved=Math.max(saved,version)
      for(const item of updates)if((dirtyBooks.get(item.id)??Infinity)<=version)dirtyBooks.delete(item.id)
      if(revision===version)status.textContent=''
    })
  }
  function changed(updateBook=true){
    revision++
    if(updateBook)dirtyBooks.set(book.id,revision)
    status.textContent='正在保存';clearTimeout(timer);timer=window.setTimeout(()=>void flush()?.catch(report),220);draw()
  }
  function checkpoint(){undo.push(copy(page));if(undo.length>40)undo.shift();redo=[]}
  function edit(fn:()=>void){checkpoint();fn();changed()}
  function restore(stack:Page[],other:Page[]){
    const previous=stack.pop();if(!previous)return;other.push(copy(page))
    book.pages[book.pages.indexOf(page)]=previous;page=previous;selected.clear();if(samplesById.has(page.pattern)||page.pattern.startsWith('photo-paper/'))void image(page.pattern).catch(report);for(const p of page.pieces)void loadPieceFont(p)?.catch(report);changed();refresh()
  }
  function pieces(){return page.pieces.filter(p=>selected.has(p.id))}

  async function image(id:string){
    if(images.has(id))return
    const old=pending.get(id);if(old)return old
    const request=(async()=>{
      const material=samplesById.get(id)||materialsById.get(id)
      const blob=material?undefined:await store.read<Blob>('assets',id)
      if(!material&&!blob)throw Error('图片资源无法读取')
      if(disposed)return
      const src=material?.src||URL.createObjectURL(blob!);if(blob)urls.add(src)
      const img=new Image();img.src=src;await img.decode();if(disposed)return
      images.set(id,img);draw()
    })()
    pending.set(id,request);try{await request}finally{pending.delete(id)}
  }
  function draw(){
    if(frame||disposed||!ready)return
    frame=requestAnimationFrame(()=>{frame=0
      const density=Math.min(2,window.devicePixelRatio||1),width=Math.max(1,Math.round(canvas.clientWidth*density)),height=Math.max(1,Math.round(canvas.clientHeight*density))
      if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
      const c=canvas.getContext('2d')!;c.setTransform(width/page.width,0,0,height/page.height,0,0);paint(c,editing?{...page,pieces:page.pieces.filter(p=>p!==editing)}:page,images,new Set());positionOverlay()
    })
  }
  function size(){
    if(!ready)return
    format.style.setProperty('--studio-desk-height',desk.clientHeight+'px')
    const ratio=Math.min((desk.clientWidth-20)/page.width,(desk.clientHeight-18)/page.height)
    stage.style.width=Math.max(10,page.width*ratio)+'px';stage.style.height=Math.max(10,page.height*ratio)+'px';draw()
  }
  const observer=new ResizeObserver(size);observer.observe(desk)
  function firstPiece(kind:PieceKind):Piece{
    return {kind,id:uid(),x:page.width/2,y:page.height/2,w:page.width*.48,h:100,angle:0,opacity:1,color:ink,size:28}
  }
  function insert(p:Piece){edit(()=>page.pieces.push(p));selected=new Set([p.id]);mode='选择';show('')}
  async function insertImage(id:string){
    const at=page
    try{await image(id);if(disposed||at!==page)return
      const img=images.get(id)!,p=firstPiece('image');p.source=id
      const scale=page.width*.42/Math.max(img.naturalHeight,img.naturalWidth)
      p.w=img.width*scale;p.h=img.height*scale;insert(p)
    }catch(error){report(error)}
  }
  async function upload(file:File){
    const at=page,id=uid()
    try{
      await store.write('assets',id,file)
      if(!disposed&&at===page)await insertImage(id)
    }catch(error){report(error)}
  }
  function switchPage(next:Page,targetBook=book,save=true){
    manipulation.reset()
    if(gesture){gesture=undefined;changed()}
    endText();menu.hidden=true;book=targetBook;page=next;book.current=page.id;selected.clear();undo=[];redo=[];mode='选择';active=''
    const visiblePieces=page.pieces
    const needed=new Set([...visiblePieces.map(p=>p.source),page.pattern])
    if(samplesById.has(page.pattern)||page.pattern.startsWith('photo-paper/'))void image(page.pattern).catch(report)
    for(const [id,img] of images)if(!needed.has(id)){
      if(urls.delete(img.src))URL.revokeObjectURL(img.src)
      images.delete(id)
    }
    for(const p of visiblePieces){
      if(p.kind==='image'&&p.source)void image(p.source).catch(report)
      void loadPieceFont(p)?.catch(report)
    }
    if(save)changed();else status.textContent=''
    refresh();size()
  }

  function turnPage(step:-1|1){
    if(!ready)return
    const target=book.pages[book.pages.indexOf(page)+step]
    if(!target)return
    pageTurn?.cancel()
    if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)pageTurn=animatePageTurn(canvas,step)
    switchPage(target)
  }

  function insertPage(next:Page){
    next.day=todayKey()
    book.pages.splice(book.pages.indexOf(page)+1,0,next)
    switchPage(next)
  }

  function pagesOn(date:string){
    return books.flatMap(item=>item.pages.flatMap((entry,index)=>
      entry.day===date?[{book:item,page:entry,index}]:[]
    ))
  }

  function prepareCalendar(){
    endText();mode='选择';show('')
    const dates=books.flatMap(item=>item.pages.flatMap(entry=>entry.day?[entry.day]:[]))
    calendar.update(lookupDay,dates,todayKey())
  }

  function jumpToDay(date:string){
    lookupDay=date
    const matches=pagesOn(date)
    const match=matches.find(item=>item.page===page)??matches.find(item=>item.book===book)??matches[0]
    if(match&&match.page!==page)switchPage(match.page,match.book)
    if(matches.length!==1)show('当天手账')
  }

  function refreshTitle(){
    title.textContent=book.name;host.style.setProperty('--studio-cover',book.cover)
  }

  function refresh(){
    refreshTitle()
    lookupDay=page.day??day
    calendar.trigger.title=partsFromDay(lookupDay)?.date??'按日期找手账'
    const index=book.pages.indexOf(page)
    previous.disabled=index===0;next.disabled=index===book.pages.length-1
    pageCount.textContent=(index+1)+' / '+book.pages.length
    show(active)
  }
  function show(name:string,resetScroll=false){
    if(!ready)return
    const scrollTop=name===active&&!resetScroll?sheetScroll.scrollTop:0
    if(name!==active)resizeSheet(false)
    menu.hidden=true;active=name;sheetScroll.replaceChildren();panel.hidden=!name
    title.setAttribute('aria-expanded',String(name==='手账本'))
    const topPanel=name==='手账本'||name==='当天手账'
    panel.classList.toggle('studio-library-panel',topPanel)
    sheetHandle.hidden=topPanel
    if(name)calendar.close()
    for(const b of tools.querySelectorAll('button')){
      const pressed=b.textContent===name||(b===textTool&&!!editing)||(b.textContent==='画笔'&&mode==='绘画')
      b.setAttribute('aria-pressed',String(pressed))
    }
    if(!name)return
    panel.setAttribute('aria-label',name+'选项')
    const body=el('div');body.className='studio-options'
    sheetScroll.append(body)
    const add=(...items:HTMLElement[])=>body.append(...items)
    function addSettings(...fields:HTMLLabelElement[]){
      const group=el('div');group.className='studio-settings'
      group.append(...fields);add(group)
    }
    function appendSamples(items:typeof paperSamples,onPick:(id:string)=>void){
      const grid=el('div');grid.className='studio-grid'
      for(const item of items){
        const pick=button(item.label,()=>onPick(item.id)),preview=el('img')
        pick.className='studio-sample';preview.loading='lazy';preview.alt='';preview.src=item.thumb;pick.prepend(preview)
        if(name==='纸张')pick.setAttribute('aria-pressed',String(page.pattern===item.id))
        grid.append(pick)
      }
      add(grid)
      return grid
    }
    if(name==='纸张'){
      const file=el('input')
      file.type='file';file.accept='image/*';file.hidden=true
      file.onchange=async()=>{
        const photo=file.files?.[0],target=page
        if(!photo)return
        file.value=''
        try{
          const crop=await cropPhotoPaper(photo,target.width,target.height,host)
          if(!crop||disposed||page!==target)return
          const id='photo-paper/'+uid()
          await store.write('assets',id,crop)
          await image(id)
          if(!disposed&&page===target){edit(()=>page.pattern=id);show('')}
        }catch(error){report(error)}
      }
      add(button('从相册选择',()=>file.click()),file)
      addSettings(field('纸色','color',page.color,v=>{edit(()=>page.color=v);show(name)}))
      const grid=appendSamples(paperSamples,id=>{edit(()=>{page.pattern=id;page.color='#ffffff'});void image(id).catch(report);show(name)})
      grid.classList.add('studio-paper-grid')
      const patterns=document.createDocumentFragment()
      for(const pattern of ['空白纸','横线纸','方格纸','点阵纸','旧书页','彩色卡纸','碎花纸']){
        const pick=button(pattern,()=>{edit(()=>{page.pattern=pattern;if(pattern==='彩色卡纸')page.color='#fae4e0'});show(name)})
        const preview=el('canvas')
        preview.width=240;preview.height=124;preview.setAttribute('aria-hidden','true')
        paper(preview.getContext('2d')!,preview.width,preview.height,pattern==='彩色卡纸'?'#fae4e0':page.color,pattern)
        pick.className='studio-sample';pick.prepend(preview)
        pick.setAttribute('aria-pressed',String(page.pattern===pattern));patterns.append(pick)
      }
      grid.prepend(patterns)
    }
    if(name==='贴纸'||name==='胶带'){
      const illustratedGroups:Record<string,string>={
        'stickers-01':'动物','stickers-02':'动物','stickers-03':'动物','stickers-04':'手工装饰',
        'stickers-05':'食物与饮品','stickers-07':'食物与饮品','stickers-08':'食物与饮品','stickers-16':'食物与饮品',
        'stickers-09':'花草植物','stickers-10':'花草植物','stickers-11':'花草植物','stickers-12':'花草植物',
        'stickers-13':'手工装饰','stickers-14':'手工装饰','stickers-15':'手工装饰',
      }
      const emoji=[
        ['角色与表情','人物','👧'],['角色与表情','微笑','☺️'],['天气与星空','晴间多云','🌤️'],
        ['标签纸','日期',page.day??day],['手工装饰','丝带','🎗️'],['手工装饰','羽毛','🪶'],['手工装饰','纽扣','🔘'],
      ]
      const groupOf=(id:string,label:string,itemId:string)=>id==='stickers'?illustratedGroups[itemId.split('/')[1]]:id==='flowers'?'花草植物':label
      if(name==='贴纸'){
        const groups=[...new Set([...singleStickers.map(item=>item.group),...Object.values(illustratedGroups),...materialCategories.filter(c=>!['stickers','tape','flowers'].includes(c.id)).map(c=>c.label)])]
        const picker=el('details'),summary=el('summary'),list=el('div')
        picker.className='studio-category';list.className='studio-category-list'
        const current=el('span',category);current.className='studio-category-value'
        summary.append(el('span','分类'),current)
        for(const group of groups){
          const choice=button(group,()=>{
            category=group;show(name,true);panel.querySelector('summary')?.focus({preventScroll:true})
          })
          if(group===category)choice.setAttribute('aria-current','true')
          list.append(choice)
        }
        picker.append(summary,list);add(picker)
        const singles=singleStickers.filter(item=>item.group===category)
        if(singles.length)appendSamples(singles,id=>void insertImage(id))
      }else appendSamples(tapeSamples,id=>void insertImage(id))
      const grid=el('div');grid.className='studio-grid'
      for(const current of materialCategories)for(const [index,item] of current.items.entries()){
        if(name==='胶带'?current.id!=='tape':current.id==='tape'||groupOf(current.id,current.label,item.id)!==category)continue
        const pick=button(item.label,()=>void insertImage(item.id)),preview=el('span')
        preview.className='studio-preview'
        preview.style.backgroundImage='url('+previewSheets['../../../assets/diary/studio-previews/'+current.id+'.webp']+')'
        preview.style.backgroundPosition=(-80*(index%4))+'px '+(-56*Math.floor(index/4))+'px'
        pick.prepend(preview);grid.append(pick)
      }
      if(name==='贴纸'){
        for(const [group,label,text] of emoji){
          if(group!==category)continue
          grid.append(button(text+' '+label,()=>insert({...firstPiece('text'),text,font:'sans-serif',size:42,w:label==='日期'?300:80,h:76})))
        }
      }
      if(name==='胶带'){
        for(const [label,color,opacity] of [['纯色胶带','#eaa79e',1],['透明胶带','#f6ebe2',.5],['复古胶带','#bca17b',.9]] as const){
          const pick=button(label,()=>insert({...firstPiece('paper'),w:230,h:60,color,opacity,pattern:'空白纸'}));pick.style.background=color;grid.append(pick)
        }
      }
      if(grid.childElementCount)add(grid)
    }
    if(name==='图片'){
      const input=el('input');input.type='file';input.accept='image/*';input.setAttribute('aria-label','选择本地图片')
      input.onchange=()=>{if(input.files?.[0])void upload(input.files[0])};add(input)
    }
    if(name==='画笔'){
      const choices=el('div');choices.className='studio-choice-grid studio-brush-choices'
      for(const value of ['普通画笔','荧光笔','橡皮擦']){
        const actual=value==='普通画笔'?brushes[0]:value
        const pick=button(value,()=>{brush=actual;weight=value==='荧光笔'?16:4;alpha=1;mode='绘画';show(name)})
        pick.setAttribute('aria-pressed',String(brush===actual));choices.append(pick)
      }
      add(choices)
      addSettings(field('笔色','color',ink,v=>ink=v),field('粗细','range',String(weight),v=>weight=Number(v),1,32))
    }
    if(name==='手账本'){
      const list=el('div'),settings=el('details')
      list.className='studio-book-list';settings.className='studio-book-settings'
      list.setAttribute('role','group');list.setAttribute('aria-label','手账本列表')
      for(const item of books){
        const pick=button(item.name,()=>{
          if(item===book)show('')
          else{
            switchPage(item.pages.find(p=>p.id===item.current)||item.pages[0],item,false)
            changed(false)
          }
          title.focus()
        })
        if(item===book)pick.setAttribute('aria-current','true')
        pick.style.setProperty('--studio-cover',item.cover);list.append(pick)
      }
      const create=button('创建手账本',()=>{
        const created=newBook('我的手账 '+(books.length+1),todayKey())
        books.push(created);switchPage(created.pages[0],created);show(name)
        const details=sheetScroll.querySelector<HTMLDetailsElement>('.studio-book-settings')
        if(details)details.open=true
        sheetScroll.querySelector<HTMLInputElement>('input[type=text]')?.select()
      })
      create.className='studio-create-book'
      const current=list.querySelector<HTMLButtonElement>('[aria-current=true]')!
      function rename(value:string){
        const name=value.trim()
        if(!name||book.name===name)return
        book.name=name
        current.textContent=book.name;refreshTitle();changed()
      }
      const nameField=field('名称','text',book.name,rename)
      const nameInput=nameField.querySelector('input')!
      nameInput.addEventListener('input',event=>{
        if(!(event instanceof InputEvent&&event.isComposing))rename(nameInput.value)
      })
      nameInput.addEventListener('blur',()=>{nameInput.value=book.name})
      nameInput.addEventListener('keydown',event=>{
        if(event.key==='Enter'&&!event.isComposing){event.preventDefault();nameInput.blur()}
      })
      function recolor(value:string){
        if(book.cover===value)return
        book.cover=value;current.style.setProperty('--studio-cover',value);refreshTitle();changed()
      }
      const coverField=field('封面颜色','color',book.cover,recolor)
      const coverInput=coverField.querySelector('input')!
      coverInput.addEventListener('input',()=>recolor(coverInput.value))
      const fields=el('div');fields.className='studio-settings';fields.append(nameField,coverField)
      settings.append(el('summary','编辑名称和封面'),fields)
      add(list,create,settings)
    }
    if(name==='当天手账'){
      const heading=el('div'),dismissResult=button('×',()=>{show('');calendar.trigger.focus()})
      heading.className='studio-date-results-heading'
      dismissResult.setAttribute('aria-label','关闭当天手账')
      heading.append(el('strong',partsFromDay(lookupDay)?.date),dismissResult)
      const matches=pagesOn(lookupDay)
      add(heading)
      if(!matches.length){
        const empty=el('p','这一天还没有手账');empty.className='studio-no-dated-pages';empty.setAttribute('role','status')
        add(empty)
      }else{
        const list=el('div');list.className='studio-book-list'
        for(const item of matches){
          const entry=button(item.book.name+' · 第 '+(item.index+1)+' 页',()=>{
            if(item.page===page)show('')
            else switchPage(item.page,item.book)
            calendar.trigger.focus()
          })
          entry.style.setProperty('--studio-cover',item.book.cover)
          if(item.page===page)entry.setAttribute('aria-current','true')
          list.append(entry)
        }
        add(list)
      }
    }
    sheetScroll.scrollTop=scrollTop
  }
  function positionOverlay(){
    const p=editing||pieces()[0]
    layers.hidden=!p||!!editing||!!p.locked||!!active||!menu.hidden
    if(p&&!layers.hidden){
      const index=page.pieces.indexOf(p)
      forward.disabled=index===page.pieces.length-1
      backward.disabled=index===0
    }
    outline.hidden=!p||!!editing
    outline.toggleAttribute('data-locked',!!p?.locked)
    if(!p)return
    const unit=canvas.clientWidth/page.width
    const node=editing?input:outline
    Object.assign(node.style,{left:p.x/page.width*100+'%',top:p.y/page.height*100+'%',width:p.w*unit+'px',height:p.h*unit+'px',transform:'translate(-50%,-50%) rotate('+p.angle+'deg)'})
    if(editing)Object.assign(input.style,{fontSize:(p.size||28)*unit+'px',fontFamily:p.font||'sans-serif',color:p.color,textAlign:p.align||'left',lineHeight:String(p.leading||1.4),padding:(5*unit)+'px '+(6*unit)+'px',fontWeight:p.bold?'bold':'normal',fontStyle:p.italic?'italic':'normal'})
  }
  function endText(){
    if(!editing)return
    stopColorPick();closeTextOptions?.();closeTextOptions=undefined;editing=undefined
    textTool.setAttribute('aria-pressed','false');input.hidden=true;format.hidden=true;draw()
  }
  function beginText(p:Piece){
    if(p.locked)return
    closeTextOptions?.()
    editing=p;textChanged=false;input.value=p.text||'';input.hidden=false;format.hidden=false
    textTool.setAttribute('aria-pressed','true')
    closeTextOptions=renderTextFormat(p)
    positionOverlay();draw();input.focus({preventScroll:true})
  }
  function stopColorPick(){
    const samplingPage=!!sampleOnPage
    const picking=samplingPage||!!screenPick
    sampleOnPage=undefined;screenPick?.abort();screenPick=undefined
    sampleLayer.hidden=true;sampleHelp.hidden=true
    if(samplingPage)format.hidden=!editing
    return picking
  }
  async function pickColor(piece:Piece,apply:(color:string)=>void,trigger:HTMLButtonElement){
    const ScreenPicker=(window as Window & {EyeDropper?:ScreenEyedropper}).EyeDropper
    if(ScreenPicker){
      const controller=new AbortController()
      screenPick=controller
      try{
        const {sRGBHex}=await new ScreenPicker().open({signal:controller.signal})
        if(!disposed&&editing===piece&&!controller.signal.aborted)apply(sRGBHex)
        return
      }catch(error){
        if(disposed||editing!==piece||controller.signal.aborted)return
        if(error instanceof DOMException&&error.name==='AbortError'){trigger.focus();return}
      }finally{
        if(screenPick===controller)screenPick=undefined
      }
    }
    sampleOnPage=apply;format.hidden=true;sampleLayer.hidden=false;sampleHelp.hidden=false
    cancelSample.focus({preventScroll:true})
  }
  sampleLayer.onclick=event=>{
    const apply=sampleOnPage
    if(!apply)return
    const bounds=canvas.getBoundingClientRect()
    const x=Math.max(0,Math.min(canvas.width-1,Math.floor((event.clientX-bounds.left)*canvas.width/bounds.width)))
    const y=Math.max(0,Math.min(canvas.height-1,Math.floor((event.clientY-bounds.top)*canvas.height/bounds.height)))
    stopColorPick()
    try{
      const context=canvas.getContext('2d')
      if(!context)return
      const [r,g,b]=context.getImageData(x,y,1,1).data
      apply('#'+[r,g,b].map(channel=>channel.toString(16).padStart(2,'0')).join(''))
    }catch{report(new Error('无法吸取纸面颜色'));input.focus({preventScroll:true})}
  }
  function renderTextFormat(piece:Piece){
    let current:{trigger:HTMLButtonElement;panel:HTMLElement}|undefined
    function close(focusTrigger=false){
      if(!current)return false
      current.panel.hidden=true
      current.trigger.setAttribute('aria-expanded','false')
      if(focusTrigger)current.trigger.focus({preventScroll:true})
      current=undefined
      return true
    }
    function toggle(trigger:HTMLButtonElement,panel:HTMLElement,focusTarget:HTMLElement|null){
      const alreadyOpen=current?.panel===panel
      close()
      if(alreadyOpen)return
      current={trigger,panel};panel.hidden=false;trigger.setAttribute('aria-expanded','true')
      focusTarget?.focus()
    }
    function apply(change:()=>void){
      close();edit(change);positionOverlay();input.focus({preventScroll:true})
    }

    const fontMenu=el('div'),fontValue=el('span')
    fontMenu.className='studio-format-popover studio-font-menu'
    fontMenu.hidden=true;fontMenu.setAttribute('role','menu');fontMenu.setAttribute('aria-label','字体选项')
    const activeFont=()=>fontMenu.querySelector<HTMLButtonElement>('[aria-checked=true]')
    const fontButton=button('',()=>toggle(fontButton,fontMenu,activeFont()))
    fontButton.className='studio-font-trigger'
    fontButton.setAttribute('aria-haspopup','menu');fontButton.setAttribute('aria-expanded','false')
    fontValue.className='studio-font-value'
    fontButton.append(el('span','字体'),fontValue)
    function updateFontLabel(name:string){
      fontValue.textContent=name;fontButton.setAttribute('aria-label','字体：'+name)
    }
    const fontName=Object.keys(studioFonts).find(name=>studioFonts[name]===piece.font)||'默认'
    updateFontLabel(fontName)
    const options=Object.entries(studioFonts).map(([name,font])=>{
      const item=button(name,()=>{
        activeFont()?.setAttribute('aria-checked','false')
        item.setAttribute('aria-checked','true');updateFontLabel(name)
        apply(()=>{piece.font=font;delete piece.fontAsset;void loadPieceFont(piece)?.catch(report)})
      })
      item.tabIndex=-1;item.setAttribute('role','menuitemradio');item.setAttribute('aria-checked',String(name===fontName))
      return item
    })
    fontMenu.append(...options)
    fontMenu.onkeydown=event=>{
      const at=options.indexOf(event.target as HTMLButtonElement)
      const last=options.length-1
      switch(event.key){
        case 'ArrowDown':options[(at+1)%options.length].focus();break
        case 'ArrowUp':options[(at+last)%options.length].focus();break
        case 'Home':options[0].focus();break
        case 'End':options[last].focus();break
        default:return
      }
      event.preventDefault()
    }

    const colorPanel=el('div'),palette=el('div'),chip=el('span'),hex=el('input'),colorError=el('small'),systemColor=el('input')
    colorPanel.className='studio-format-popover studio-color-panel';colorPanel.hidden=true
    colorPanel.setAttribute('role','dialog');colorPanel.setAttribute('aria-label','字色选项')
    palette.className='studio-color-grid';palette.setAttribute('role','group');palette.setAttribute('aria-label','字色色板')
    const colorButton=button('',()=>{
      hex.value=piece.color;systemColor.value=piece.color;hex.removeAttribute('aria-invalid');colorError.hidden=true
      toggle(colorButton,colorPanel,palette.querySelector<HTMLButtonElement>('[aria-pressed=true]')||palette.querySelector('button'))
    })
    colorButton.className='studio-color-trigger';colorButton.setAttribute('aria-label','字色')
    colorButton.setAttribute('aria-haspopup','dialog');colorButton.setAttribute('aria-expanded','false')
    chip.className='studio-format-chip';colorButton.append(chip)
    chip.style.backgroundColor=piece.color
    function setColor(value:string){
      for(const swatch of palette.querySelectorAll('button'))swatch.setAttribute('aria-pressed',String(swatch.value===value))
      chip.style.backgroundColor=value
      apply(()=>piece.color=value)
    }
    const colorHeader=el('div'),colorActions=el('div'),fullPalette=el('label','完整色板'),eyedropper=button('吸色',()=>{
      close();void pickColor(piece,setColor,colorButton)
    })
    colorHeader.className='studio-color-header';colorActions.className='studio-color-actions'
    fullPalette.className='studio-color-native';eyedropper.className='studio-eyedropper'
    systemColor.type='color';systemColor.setAttribute('aria-label','完整色板')
    systemColor.onchange=()=>setColor(systemColor.value)
    fullPalette.append(systemColor);colorActions.append(fullPalette,eyedropper)
    colorHeader.append(el('span','字色'),colorActions)
    for(const [name,value] of textColors){
      const swatch=button('',()=>setColor(value))
      swatch.value=value;swatch.title=name;swatch.setAttribute('aria-label',name)
      swatch.style.setProperty('--studio-swatch',value);swatch.setAttribute('aria-pressed',String(piece.color.toLowerCase()===value))
      palette.append(swatch)
    }
    const custom=el('form'),submit=el('button','应用')
    custom.className='studio-color-custom';submit.type='submit'
    hex.type='text';hex.spellcheck=false;hex.autocomplete='off';hex.maxLength=7;hex.placeholder='#RRGGBB';hex.setAttribute('aria-label','自定颜色')
    colorError.textContent='请输入如 #536B84 的色值';colorError.setAttribute('role','status');colorError.hidden=true
    custom.onsubmit=event=>{
      event.preventDefault()
      const raw=hex.value.trim().replace(/^#/,'').toLowerCase()
      if(!/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/.test(raw)){
        hex.setAttribute('aria-invalid','true');colorError.hidden=false;hex.focus();return
      }
      setColor('#'+(raw.length===3?raw.replace(/./g,digit=>digit+digit):raw))
    }
    custom.append(hex,submit);colorPanel.append(colorHeader,palette,custom,colorError)

    const align=el('div')
    align.className='studio-align';align.setAttribute('role','group');align.setAttribute('aria-label','对齐')
    const alignment=piece.align==='center'?'center':piece.align==='right'||piece.align==='end'?'right':'left'
    for(const [value,label] of [['left','左对齐'],['center','居中对齐'],['right','右对齐']] as const){
      const segment=button('',()=>{
        align.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false')
        segment.setAttribute('aria-pressed','true');apply(()=>piece.align=value)
      })
      segment.dataset.align=value;segment.setAttribute('aria-label',label);segment.title=label
      segment.setAttribute('aria-pressed',String(alignment===value));align.append(segment)
    }
    format.replaceChildren(fontButton,colorButton,align,fontMenu,colorPanel)
    return close
  }
  input.oninput=()=>{if(!editing)return;if(!textChanged){checkpoint();textChanged=true}editing.text=input.value
    const unit=canvas.clientWidth/page.width
    editing.h=Math.max(editing.h,input.scrollHeight/unit);changed()}
  function dismiss(e:PointerEvent){
    const node=e.target as Node
    if(!calendar.root.contains(node))calendar.close()
    if(sampleOnPage&&(sampleLayer.contains(node)||sampleHelp.contains(node)))return
    if(editing&&!format.contains(node)){
      if(node===input)closeTextOptions?.()
      else endText()
    }
    if(!menu.contains(node))menu.hidden=true
  }
  host.addEventListener('pointerdown',dismiss,true)
  function remove(p:Piece){const i=page.pieces.indexOf(p);if(i>=0)page.pieces.splice(i,1);selected.clear();draw()}
  function quick(p:Piece,x:number,y:number){
    menu.replaceChildren();menu.hidden=false;layers.hidden=true
    const action=(label:string,fn:()=>void)=>menu.append(button(label,()=>{edit(fn);menu.hidden=true}))
    if(p.locked)action('解锁',()=>p.locked=false)
    else{
      action('复制',()=>{const next={...copy(p),id:uid(),x:p.x+16,y:p.y+16};page.pieces.push(next);selected=new Set([next.id])})
      action('删除',()=>remove(p))
      menu.append(field('透明度','range',String(Math.round(p.opacity*100)),v=>edit(()=>p.opacity=+v/100),0,100))
      if(p.kind==='image'&&!materialsById.has(p.source||'')&&!samplesById.has(p.source||'')){
        action('照片边框',()=>{p.outline=!p.outline;p.color='#ece3d4'})
        menu.append(field('居中裁剪','range',String(Math.round((p.crop?.x||0)*100)),v=>edit(()=>{const n=+v/100;p.crop={x:n,y:n,w:1-2*n,h:1-2*n}}),0,40))
      }
    }
    const r=desk.getBoundingClientRect()
    menu.style.left=Math.max(3,Math.min(x-r.left,r.width-menu.offsetWidth-3))+'px'
    menu.style.top=Math.max(3,Math.min(y-r.top+8,r.height-menu.offsetHeight-3))+'px'
  }
  const manipulation=bindManipulation(stage,canvas,trash,{
    ready:()=>ready&&mode!=='绘画',pageWidth:()=>page.width,hit,select:p=>{show('');selected=new Set(p?[p.id]:[]);draw()},
    target:()=>pieces()[0],checkpoint:()=>{clearTimeout(timer);checkpoint()},commit:changed,draw,remove,menu:quick,editText:beginText
  })
  function coords(e:PointerEvent):Point{const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*page.width/r.width,y:(e.clientY-r.top)*page.height/r.height,pressure:e.pressure||.5}}
  let gesture:{id:number;path:Point[]}|undefined
  function hit(pt:{x:number;y:number}){return [...page.pieces].reverse().find(p=>{const t=localPoint(p,pt.x,pt.y);return !p.hidden&&(!p.parent||page.pieces.find(q=>q.id===p.parent)?.checked)&&Math.abs(t.x)<=p.w/2&&Math.abs(t.y)<=p.h/2})}
  canvas.onpointerdown=e=>{
    if(!ready||mode!=='绘画'||gesture||e.button!==0)return
    const pt=coords(e),p=hit(pt)
    if(brush==='橡皮擦'){if(p?.kind==='ink'&&!p.locked)edit(()=>page.pieces.splice(page.pieces.indexOf(p),1));return}
    show('')
    canvas.setPointerCapture(e.pointerId);clearTimeout(timer);checkpoint()
    gesture={id:e.pointerId,path:[pt]};selected.clear()
    const stroke=firstPiece('ink')
    Object.assign(stroke,{points:[],brush,color:ink,weight,opacity:alpha})
    page.pieces.push(stroke);updateInk()
  }
  function updateInk(){
    if(!gesture)return
    let path=gesture.path
    let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity
    for(const pt of path){x=Math.min(x,pt.x);y=Math.min(y,pt.y);r=Math.max(r,pt.x);b=Math.max(b,pt.y)}
    const p=page.pieces.at(-1)!;p.w=Math.max(1,r-x)+weight*2;p.h=Math.max(1,b-y)+weight*2;p.x=(x+r)/2;p.y=(y+b)/2
    p.points=path.map(pt=>({x:(pt.x-p.x)/p.w+.5,y:(pt.y-p.y)/p.h+.5,pressure:pt.pressure}));draw()
  }
  canvas.onpointermove=e=>{
    if(gesture?.id!==e.pointerId)return
    const pt=coords(e)
    if(Math.hypot(pt.x-gesture.path.at(-1)!.x,pt.y-gesture.path.at(-1)!.y)<1)return;gesture.path.push(pt);updateInk()
    draw()
  }
  const finish=(e:PointerEvent)=>{if(gesture?.id!==e.pointerId)return;gesture=undefined;changed()}
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=finish
  host.onkeydown=e=>{
    if(e.key==='Escape'&&(editing||!menu.hidden)&&!e.isComposing){
      e.preventDefault();e.stopPropagation()
      if(stopColorPick()){format.querySelector<HTMLButtonElement>('.studio-color-trigger')?.focus();return}
      if(closeTextOptions?.(true))return
      endText();menu.hidden=true;canvas.focus();return
    }
    if(e.key==='Escape'&&active&&!e.isComposing){
      e.preventDefault();e.stopPropagation()
      const picker=panel.querySelector<HTMLDetailsElement>('.studio-category[open]')
      if(picker){
        picker.open=false;picker.querySelector('summary')?.focus({preventScroll:true});return
      }
      const trigger=active==='手账本'?title:active==='当天手账'?calendar.trigger:canvas
      mode='选择';show('');trigger.focus({preventScroll:true});return
    }
    if(!ready||e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||e.target instanceof HTMLTextAreaElement)return
    if(!active&&!editing&&(e.key==='PageUp'||e.key==='PageDown')){
      e.preventDefault();turnPage(e.key==='PageUp'?-1:1);return
    }
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();if(e.shiftKey)restore(redo,undo);else restore(undo,redo)}
    if(e.target===canvas&&e.key.startsWith('Arrow')){
      const step=e.shiftKey?10:1,delta:Record<string,[number,number]>={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}
      const d=delta[e.key];if(d){e.preventDefault();edit(()=>pieces().filter(p=>!p.locked).forEach(p=>{p.x+=d[0];p.y+=d[1]}))}
    }
  }
  function toolButton(name:string){
    return button(name,()=>{
      if(!ready)return
      endText()
      const closing=name==='画笔'?mode==='绘画':active===name
      mode=name==='画笔'&&!closing?'绘画':'选择'
      if(name==='文字'){
        const piece=firstPiece('text')
        insert(piece);beginText(piece)
        return
      }
      selected.clear();draw();show(closing?'':name)
    })
  }
  const textTool=toolButton('文字')
  tools.append(toolButton('纸张'),textTool,toolButton('贴纸'),toolButton('胶带'),toolButton('图片'),toolButton('画笔'))
  const saveNow=()=>{manipulation.finish();if(gesture){gesture=undefined;changed()}void flush()?.catch(report)}
  const background=()=>{if(document.hidden){manipulation.finish();if(gesture){gesture=undefined;changed()}saveNow()}else draw()}
  document.addEventListener('visibilitychange',background);window.addEventListener('pagehide',saveNow)
  void store.loadCollection(day).then(({books:savedBooks,activeId})=>{
    if(disposed)return
    books=savedBooks
    book=books.find(b=>b.id===activeId)||books[0];ready=true
    title.disabled=false;calendar.trigger.disabled=false;turns.hidden=false
    switchPage(book.pages.find(p=>p.id===book.current)||book.pages[0],book,false)
  }).catch(report)
  return ()=>{manipulation.finish();saveNow();disposed=true;host.querySelector<HTMLDialogElement>('.studio-paper-crop[open]')?.close();stopColorPick();pageTurn?.cancel();observer.disconnect();cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',background);window.removeEventListener('pagehide',saveNow);for(const url of urls)URL.revokeObjectURL(url);for(const face of loadedFonts.values())document.fonts.delete(face);store.close();host.remove()}
}
