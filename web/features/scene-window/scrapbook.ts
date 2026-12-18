import { createScrapbookStore, fonts, paperStyles, type Font, type PaperStyle, type Piece, type ScrapbookPage } from './scrapbook-store'
import { materialCategories, materialsById, type Material, type MaterialCategory } from './scrapbook-materials'
import { choosePhotoFrame, createPhotoFraming, emptyFrameSize, emptyPhotoFrame, fittedFramePose, renderFramedPhoto } from './scrapbook-photo'
import './scrapbook.css'

const stickers = [
  ['🌿', '枝叶'], ['🌷', '郁金香'], ['🍀', '四叶草'], ['🍂', '落叶'],
  ['🌙', '月亮'], ['⭐', '星星'], ['☁️', '云朵'], ['☀️', '太阳'],
  ['☕', '咖啡'], ['🎧', '耳机'], ['📚', '书本'], ['💛', '爱心'],
] as const
const getLength = (x: number, y: number) => Math.hypot(x, y)
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
type EmptyFrame = Extract<Piece, { kind: 'frame' }>

interface PageEditorOptions {
  root: HTMLElement
  sheet: HTMLElement
  add: HTMLButtonElement
  paperFace?: HTMLElement
  store: () => ReturnType<typeof createScrapbookStore>
  onSaved?: (page: string | number, data: ScrapbookPage) => void
}

export function mountScrapbookPage({ root, sheet, add, paperFace = sheet, store, onSaved }: PageEditorOptions) {
  root.classList.add('scrapbook')
  root.insertAdjacentHTML('beforeend', `
    <div class="scrapbook-status" role="status" hidden></div>
    <div class="scrapbook-tools" hidden></div>
    <div class="scrapbook-tools scrapbook-selection-tools" hidden></div>
    <input type="file" accept="image/*" aria-label="选择手账照片" hidden>
  `)
  const tools = root.querySelector<HTMLElement>('.scrapbook-tools')!
  const selectionTools = root.querySelector<HTMLElement>('.scrapbook-selection-tools')!
  const status = root.querySelector<HTMLElement>('.scrapbook-status')!
  const picker = root.querySelector<HTMLInputElement>('input[type=file]')!
  const photoFraming = createPhotoFraming(sheet, tools)
  const urls = new Set<string>()
  const pieceControls = new Map<Piece, HTMLElement>()
  let pageData: ScrapbookPage = { pieces: [] }
  let page: number | string | undefined
  let loading = false
  let generation = 0
  let selected: Piece | undefined
  let insertAt: { x: number; y: number } | undefined
  let pickerGeneration = 0
  let pickerFrame: EmptyFrame | undefined
  let photoRequest = 0
  let draftPhotoUrl: string | undefined

  function tell(message = '') {
    status.textContent = message
    status.hidden = !message
  }

  function save(target = page, data = pageData) {
    if (target === undefined) return
    const snapshot = structuredClone(data)
    void store().write(target, snapshot).then(() => onSaved?.(target, snapshot)).catch(() => {
      if (root.isConnected && page === target) tell('本页装饰暂时无法保存。')
    })
  }

  function paintPaper() {
    if (pageData.paper) paperFace.dataset.paper = pageData.paper
    else delete paperFace.dataset.paper
  }

  function closeTools() {
    photoRequest++
    photoFraming.reset()
    if (draftPhotoUrl) URL.revokeObjectURL(draftPhotoUrl)
    draftPhotoUrl = undefined
    selectionTools.hidden = true
    selectionTools.replaceChildren()
    tools.hidden = true
    tools.classList.remove('scrapbook-visual-picker', 'scrapbook-photo-tools', 'scrapbook-photo-tools-top')
    tools.replaceChildren()
    add.setAttribute('aria-expanded', 'false')
  }

  function select(item?: Piece) {
    if (selected && selected !== item) pieceControls.get(selected)?.setAttribute('hidden', '')
    selected = item
    closeTools()
    for (const element of sheet.children) {
      if (!(element instanceof HTMLElement) || !element.dataset.piece) continue
      const active = element.dataset.piece === item?.id
      element.toggleAttribute('data-selected', active)
      if (!active || !item) continue
      const controls = pieceControls.get(item)!
      controls.hidden = false
      controls.querySelector<HTMLButtonElement>('.scrapbook-raise')!.disabled = pageData.pieces.at(-1) === item
      if (item.kind === 'image' && !item.photo) showFrameButton(item, element)
      if (item.kind === 'frame') showImageSources(item)
    }
  }

  function button(label: string, action: () => void, className?: string) {
    const control = document.createElement('button')
    control.type = 'button'
    control.textContent = label
    if (className) control.className = className
    control.addEventListener('click', action)
    return control
  }

  function layerButton(item: Piece, element: HTMLElement) {
    const raise = button('往上一层', () => {
      const index = pageData.pieces.indexOf(item)
      if (index < 0 || index >= pageData.pieces.length - 1) return
      const aboveItem = pageData.pieces[index + 1]
      const aboveControls = pieceControls.get(aboveItem)!
      const above = aboveControls.previousElementSibling!
      pageData.pieces[index] = aboveItem
      pageData.pieces[index + 1] = item
      sheet.insertBefore(above, element)
      sheet.insertBefore(aboveControls, element)
      raise.disabled = index + 2 === pageData.pieces.length
      save()
    }, 'scrapbook-raise')
    return raise
  }

  function showSelectionTools(item: Piece, ...actions: HTMLButtonElement[]) {
    selectionTools.classList.toggle('scrapbook-photo-tools-top', item.y > 56)
    selectionTools.replaceChildren(...actions)
    selectionTools.hidden = false
  }

  function showFrameButton(item: Piece & { kind: 'image' }, element: HTMLElement) {
    const source = element.querySelector('img')!.src
    const chooseFrame = button('选择边框', () => {
      openFrameTools(item.y)
      choosePhotoFrame(tools, frame => {
        photoFraming.preview(element, source, item, frame, fittedFramePose(frame, item), () => {
          select(item)
          selectionTools.querySelector<HTMLButtonElement>('.scrapbook-frame-select')?.focus({ preventScroll: true })
        }, result => replacePiece(item, { ...item, ...result, scale: 1 }))
      })
    }, 'scrapbook-frame-select')
    showSelectionTools(item, chooseFrame)
  }

  function openFrameTools(y: number) {
    closeTools()
    tools.classList.add('scrapbook-photo-tools')
    tools.classList.toggle('scrapbook-photo-tools-top', y > 56)
    tools.hidden = false
  }

  function replacePiece(before: Piece, after: Piece) {
    closeTools()
    pageData.pieces = pageData.pieces.map(piece => piece === before ? after : piece)
    render()
    select(after)
    sheet.querySelector<HTMLElement>(`[data-piece="${CSS.escape(after.id)}"]`)?.focus({ preventScroll: true })
    save()
  }

  function showFonts(item: Piece & { kind: 'text' }, editor: HTMLTextAreaElement) {
    const heading = document.createElement('p')
    heading.textContent = '选择字体'
    tools.replaceChildren(heading)
    for (const [id, font] of Object.entries(fonts)) {
      const choice = button(font.label, () => {
        item.font = id as Font
        editor.style.fontFamily = font.family
        select(item)
        editor.focus({ preventScroll: true })
        save()
      })
      choice.style.fontFamily = font.family
      choice.setAttribute('aria-pressed', String(item.font === id))
      tools.append(choice)
    }
    tools.hidden = false
  }

  function place(element: HTMLElement, item: Piece) {
    const controls = pieceControls.get(item)!
    for (const layer of [element, controls]) {
      layer.style.left = `${item.x}%`
      layer.style.top = `${item.y}%`
      layer.style.transform = `translate(-50%, -50%) rotate(${item.angle}deg) scale(${item.scale})`
    }
    controls.style.setProperty('--handle-scale', String(1 / item.scale))
    controls.style.setProperty('--piece-display-width', `${item.width * item.scale}cqw`)
  }

  // Keep the existing coordinates for saved pieces while allowing them past the writing area.
  function placementBounds(sheetRect: DOMRect) {
    const paper = paperFace.getBoundingClientRect()
    return {
      left: 100 * (paper.left - sheetRect.left) / sheetRect.width,
      right: 100 * (paper.right - sheetRect.left) / sheetRect.width,
      top: 100 * (paper.top - sheetRect.top) / sheetRect.height,
      bottom: 100 * (paper.bottom - sheetRect.top) / sheetRect.height,
    }
  }

  function drag(event: PointerEvent, item: Piece, element: HTMLElement, mode: 'move' | 'resize' | 'rotate', thumb: HTMLElement) {
    if (!event.isPrimary || event.button !== 0) return
    event.preventDefault()
    select(item)
    thumb.focus({ preventScroll: true })
    sheet.setPointerCapture(event.pointerId)
    const pageRect = sheet.getBoundingClientRect()
    const bounds = placementBounds(pageRect)
    const cx = pageRect.left + pageRect.width * item.x / 100
    const cy = pageRect.top + pageRect.height * item.y / 100
    const startX = event.clientX, startY = event.clientY
    const startDistance = Math.max(1, getLength(startX - cx, startY - cy))
    const startAngle = Math.atan2(startY - cy, startX - cx)
    const { x, y, angle, scale } = item
    const target = page
    const data = pageData
    const gesture = new AbortController()
    const options = { signal: gesture.signal }
    const pointer = event.pointerId
    let changed = false
    root.addEventListener('pointermove', move => {
      if (move.pointerId !== pointer) return
      if (mode === 'move') {
        item.x = clamp(x + 100 * (move.clientX - startX) / pageRect.width, bounds.left, bounds.right)
        item.y = clamp(y + 100 * (move.clientY - startY) / pageRect.height, bounds.top, bounds.bottom)
      } else if (mode === 'resize') {
        item.scale = clamp(scale * getLength(move.clientX - cx, move.clientY - cy) / startDistance, .25, 4)
      } else item.angle = angle + (Math.atan2(move.clientY - cy, move.clientX - cx) - startAngle) * 180 / Math.PI
      place(element, item)
      changed = true
    }, options)
    function finish(end: PointerEvent) {
      if (end.pointerId !== pointer) return
      gesture.abort()
      if (changed) save(target, data)
    }
    root.addEventListener('pointerup', finish, options)
    root.addEventListener('pointercancel', finish, options)
    sheet.addEventListener('lostpointercapture', finish, options)
  }

  function addElement(item: Piece) {
    const material = item.kind === 'material' ? materialsById.get(item.assetId) : undefined
    const element = document.createElement('div')
    element.className = `scrapbook-piece scrapbook-${item.kind}`
    element.dataset.piece = item.id
    const controls = document.createElement('div')
    controls.className = 'scrapbook-piece-controls'
    controls.hidden = true
    pieceControls.set(item, controls)
    for (const layer of [element, controls]) {
      layer.style.width = `${item.width}cqw`
      layer.style.height = `${item.height}cqw`
    }
    place(element, item)
    let editor: HTMLTextAreaElement | undefined
    let frameLabel: string | undefined
    if (item.kind === 'text') {
      editor = document.createElement('textarea')
      editor.setAttribute('aria-label', '手账文字')
      editor.placeholder = '写点什么…'
      editor.value = item.text
      editor.style.fontFamily = fonts[item.font].family
      editor.addEventListener('input', () => {
        item.text = editor!.value
        save()
      })
      editor.addEventListener('focus', () => { if (selected !== item) select(item) })
      element.append(editor)
      controls.append(button('字体', () => showFonts(item, editor!), 'scrapbook-font'))
    } else if (item.kind === 'image') {
      const source = URL.createObjectURL(item.file)
      urls.add(source)
      if (item.photo) {
        element.append(renderFramedPhoto(source, item.photo))
      } else {
        const image = document.createElement('img')
        image.src = source
        image.alt = '手账图片'
        image.draggable = false
        element.append(image)
      }
    } else if (item.kind === 'frame') {
      const frame = emptyPhotoFrame(item.frame, () => {
        select(item)
        pickImage(item)
      })
      frameLabel = `${frame.label}边框，选择照片`
      element.append(frame.element)
    } else if (item.kind === 'material') {
      if (material) element.append(materialImage(material))
      else element.textContent = '素材不可用'
    } else {
      const glyph = document.createElement('span')
      glyph.textContent = item.symbol
      glyph.setAttribute('aria-label', item.label)
      element.append(glyph)
    }
    const remove = button('×', () => {
      pageData.pieces = pageData.pieces.filter(piece => piece !== item)
      select()
      render()
      save()
    }, 'scrapbook-remove')
    remove.setAttribute('aria-label', '移除所选内容')
    controls.append(remove)
    for (const [mode, label, glyph] of [
      ['move', '移动', '✥'], ['resize', '缩放', '↘'], ['rotate', '旋转', '↻'],
    ] as const) {
      const handle = button(glyph, () => {}, `scrapbook-handle scrapbook-${mode}`)
      handle.setAttribute('aria-label', label)
      handle.addEventListener('pointerdown', event => drag(event, item, element, mode, handle))
      handle.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
        event.preventDefault()
        const positive = event.key === 'ArrowRight' || event.key === 'ArrowDown'
        const step = positive ? 1 : -1
        if (mode === 'resize') item.scale = clamp(item.scale + step * .1, .25, 4)
        else if (mode === 'rotate') item.angle += step * 10
        else {
          const bounds = placementBounds(sheet.getBoundingClientRect())
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') item.x = clamp(item.x + step * 2, bounds.left, bounds.right)
          else item.y = clamp(item.y + step * 2, bounds.top, bounds.bottom)
        }
        place(element, item)
        save()
      })
      controls.append(handle)
    }
    controls.append(layerButton(item, element))
    element.addEventListener('pointerdown', event => {
      if (event.target instanceof HTMLButtonElement) return
      if (item.kind === 'text') select(item)
      else drag(event, item, element, 'move', element)
    })
    if (item.kind !== 'text') {
      element.tabIndex = 0
      const label = item.kind === 'image' ? '手账图片' : frameLabel ?? material?.label
      element.setAttribute('aria-label', item.kind === 'sticker' ? item.label : label ?? '素材不可用')
      element.addEventListener('focus', () => { if (selected !== item) select(item) })
    }
    sheet.append(element, controls)
    return { element, editor }
  }

  function clearSheet() {
    pieceControls.clear()
    sheet.replaceChildren()
    urls.forEach(url => URL.revokeObjectURL(url))
    urls.clear()
  }

  function render() {
    clearSheet()
    for (const item of pageData.pieces) addElement(item)
  }

  async function load(target: number | string) {
    if (page === target) return
    reset()
    const current = generation
    page = target
    loading = true
    add.disabled = true
    sheet.setAttribute('aria-busy', 'true')
    try {
      const stored = await store().read(target)
      if (current !== generation) return
      pageData = stored
      paintPaper()
      render()
      add.disabled = false
    } catch {
      if (current === generation) tell('本页装饰暂时无法读取。')
    } finally {
      if (current === generation) {
        loading = false
        sheet.removeAttribute('aria-busy')
      }
    }
  }

  function reset() {
    generation++
    page = undefined
    loading = false
    selected = undefined
    insertAt = undefined
    closeTools()
    clearSheet()
    delete paperFace.dataset.paper
    tell()
  }

  function layout(width: number, height: number) {
    const offset = (pageData.pieces.length % 5 - 2) * 4
    const position = insertAt ?? { x: 50 + offset, y: 50 + offset }
    return { id: crypto.randomUUID(), ...position, width, height, scale: 1, angle: 0 }
  }

  function insert(item: Piece, selectItem = true) {
    pageData.pieces.push(item)
    const view = addElement(item)
    select(selectItem ? item : undefined)
    save()
    return view
  }

  async function addImage(file: Blob, current = generation, frame?: EmptyFrame) {
    if (loading || page === undefined || !root.isConnected || current !== generation) return
    if (frame && frame !== selected) return
    const request = ++photoRequest
    const isCurrent = () => root.isConnected && current === generation && request === photoRequest
    tell()
    try {
      const bitmap = await createImageBitmap(file)
      const ratio = bitmap.width / bitmap.height
      bitmap.close()
      if (!isCurrent()) return
      const width = Math.min(62, 57 * ratio)
      const height = width / ratio
      if (!frame) {
        insert({ kind: 'image', file, ...layout(width, height) }, false)
        return
      }

      const element = sheet.querySelector<HTMLElement>(`[data-piece="${CSS.escape(frame.id)}"]`)
      if (!element) return
      openFrameTools(frame.y)
      draftPhotoUrl = URL.createObjectURL(file)
      const photoWidth = Math.max(frame.width, frame.height * ratio) * frame.scale
      const { id, x, y, angle } = frame
      const original = { kind: 'image' as const, id, file, x, y, angle, width, height, scale: 1 }
      photoFraming.preview(element, draftPhotoUrl, { ...original, width: photoWidth, height: photoWidth / ratio },
        frame.frame, frame, () => replacePiece(frame, original),
        result => replacePiece(frame, { ...original, ...result }))
    } catch {
      if (isCurrent()) tell('这张图片无法打开。')
    }
  }

  function pickImage(frame?: EmptyFrame) {
    photoRequest++
    pickerGeneration = generation
    pickerFrame = frame
    picker.click()
  }

  async function pasteImage(control: HTMLButtonElement, frame?: EmptyFrame) {
    const current = generation
    const request = ++photoRequest
    const canPaste = () => current === generation && request === photoRequest && root.contains(control)
    try {
      const clipboard = await navigator.clipboard.read()
      for (const entry of clipboard) {
        const format = entry.types.find(type => type.startsWith('image/'))
        if (!format) continue
        const file = await entry.getType(format)
        if (canPaste()) await addImage(file, current, frame)
        return
      }
    } catch { /* File selection is available when the browser denies clipboard access. */ }
    if (!canPaste()) return
    tell('剪贴板里没有可读取的照片。可以直接粘贴，或点「上传照片」。')
  }

  function showImageSources(frame?: EmptyFrame) {
    const upload = button(frame ? '选择照片' : '上传照片', () => pickImage(frame))
    const paste = button('粘贴图片', () => { void pasteImage(paste, frame) })
    if (frame) {
      showSelectionTools(frame, upload, paste)
    } else {
      tools.replaceChildren(upload, paste)
      upload.focus({ preventScroll: true })
    }
  }

  function showNewFrames() {
    openFrameTools(0)
    add.setAttribute('aria-expanded', 'true')
    choosePhotoFrame(tools, frame => {
      const { width, height } = emptyFrameSize(frame)
      insert({ kind: 'frame', frame, ...layout(width, height) }, false)
    })
  }

  function showStickers() {
    const panel = document.createElement('div')
    panel.className = 'scrapbook-stickers'
    for (const [symbol, label] of stickers) {
      const choice = button(symbol, () => insert({ kind: 'sticker', symbol, label, ...layout(16, 16) }))
      choice.setAttribute('aria-label', label)
      panel.append(choice)
    }
    tools.replaceChildren(panel)
  }

  function showPaperStyles() {
    const heading = document.createElement('h3')
    heading.id = 'scrapbook-paper-heading'
    heading.textContent = '纸张风格'
    if (paperFace !== sheet) heading.append(button('恢复默认纸张', () => {
      pageData.paper = undefined
      paintPaper()
      closeTools()
      add.focus({ preventScroll: true })
      save()
    }, 'scrapbook-reset-paper'))
    const panel = document.createElement('div')
    panel.className = 'scrapbook-papers'
    panel.setAttribute('role', 'group')
    panel.setAttribute('aria-labelledby', heading.id)
    for (const id of Object.keys(paperStyles) as PaperStyle[]) {
      const choice = button(paperStyles[id], () => {
        if (pageData.paper !== id) {
          pageData.paper = id
          paintPaper()
          save()
        }
        closeTools()
        add.focus({ preventScroll: true })
      }, 'scrapbook-paper-choice')
      const preview = document.createElement('span')
      preview.className = 'scrapbook-paper-preview'
      preview.dataset.paper = id
      preview.setAttribute('aria-hidden', 'true')
      choice.prepend(preview)
      choice.setAttribute('aria-pressed', String(pageData.paper === id))
      panel.append(choice)
    }
    tools.classList.add('scrapbook-visual-picker')
    tools.replaceChildren(heading, panel)
    panel.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
  }

  function materialImage(material: Material) {
    const image = document.createElement('img')
    image.src = material.src
    image.alt = ''
    image.draggable = false
    return image
  }

  function showMaterialLibrary(category?: MaterialCategory) {
    const heading = document.createElement('h3')
    heading.id = 'scrapbook-material-heading'
    heading.textContent = category?.label ?? '创意素材库'
    const header = document.createElement('div')
    header.className = 'scrapbook-library-heading'
    if (category) header.append(button('‹ 返回分类', () => showMaterialLibrary()))
    header.append(heading)

    const panel = document.createElement('div')
    panel.className = 'scrapbook-material-grid'
    panel.setAttribute('role', 'group')
    panel.setAttribute('aria-labelledby', heading.id)
    if (category) {
      for (const material of category.items) {
        const choice = button(material.label, () => {
          const ratio = material.width / material.height
          const size = category.id === 'tape' || category.id === 'lines' ? 43 : 27
          const view = insert({
            kind: 'material', assetId: material.id,
            ...layout(Math.min(size, size * ratio), Math.min(size, size / ratio)),
          })
          view.element.focus({ preventScroll: true })
        }, 'scrapbook-material-choice')
        const preview = document.createElement('span')
        preview.className = 'scrapbook-material-preview'
        preview.append(materialImage(material))
        choice.prepend(preview)
        panel.append(choice)
      }
    } else {
      for (const entry of materialCategories) {
        const choice = button(entry.label, () => showMaterialLibrary(entry), 'scrapbook-material-choice')
        const preview = document.createElement('span')
        preview.className = 'scrapbook-material-preview scrapbook-material-collage'
        preview.append(...entry.items.slice(0, 3).map(materialImage))
        choice.prepend(preview)
        panel.append(choice)
      }
    }

    tools.classList.add('scrapbook-visual-picker')
    tools.replaceChildren(header, panel)
    tools.scrollTop = 0
    heading.tabIndex = -1
    heading.focus({ preventScroll: true })
  }

  add.addEventListener('click', () => {
    if (!tools.hidden) { closeTools(); return }
    closeTools()
    tools.replaceChildren(
      button('添加图片', () => {
        showImageSources()
        pickImage()
      }),
      button('选择边框', showNewFrames),
      button('输入文本', () => {
        const item = { kind: 'text' as const, text: '', font: 'handwriting' as const, ...layout(56, 26) }
        const view = insert(item)
        view.editor?.focus({ preventScroll: true })
      }),
      button('查看贴图', showStickers),
      button('纸张风格', showPaperStyles),
      button('创意素材库', () => showMaterialLibrary()),
    )
    tools.hidden = false
    add.setAttribute('aria-expanded', 'true')
  })
  picker.addEventListener('change', () => {
    const file = picker.files?.[0]
    picker.value = ''
    const frame = pickerFrame
    pickerFrame = undefined
    if (file) void addImage(file, pickerGeneration, frame)
  })
  function setInsertPoint(event: PointerEvent) {
    const bounds = sheet.getBoundingClientRect()
    insertAt = { x: (event.clientX - bounds.left) / bounds.width * 100, y: (event.clientY - bounds.top) / bounds.height * 100 }
    select()
  }
  sheet.addEventListener('pointerdown', event => {
    if (event.target === sheet) setInsertPoint(event)
  })
  root.addEventListener('paste', event => {
    const file = Array.from(event.clipboardData?.files ?? []).find(entry => entry.type.startsWith('image/'))
    if (!file) return
    event.preventDefault()
    const frame = !selectionTools.hidden && selected?.kind === 'frame' ? selected : undefined
    void addImage(file, generation, frame)
  })

  function dismissTools() {
    if (tools.hidden && selectionTools.hidden && !selected) return false
    select()
    return true
  }

  if (paperFace !== sheet) {
    root.addEventListener('pointerdown', event => {
      const target = event.target
      if (!(target instanceof Element) || target === sheet) return
      if (target.closest('button,input,select,textarea,.scrapbook-tools,.scrapbook-status,.scrapbook-piece,.scrapbook-piece-controls,.scrapbook-photo-assembly,.diary-calendar,.diary-weather-panel')) return
      if (target.closest('[contenteditable]')) dismissTools()
      else setInsertPoint(event)
    })
    root.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !dismissTools()) return
      event.preventDefault()
      event.stopPropagation()
      add.focus({ preventScroll: true })
    })
  }
  return { load, reset, dismissTools }
}

export function createScrapbook() {
  const dialog = document.createElement('dialog')
  dialog.className = 'scrapbook'
  dialog.setAttribute('aria-labelledby', 'scrapbook-title')
  dialog.innerHTML = `
    <header class="scrapbook-heading">
      <h2 id="scrapbook-title">旧手账</h2>
      <button type="button" class="scrapbook-close" aria-label="关闭旧手账">×</button>
    </header>
    <div class="scrapbook-sheet" aria-label="手账内页"></div>
    <footer class="scrapbook-navigation">
      <button type="button" data-action="previous">‹ 上一页</button>
      <button type="button" class="scrapbook-add" aria-label="添加内容" aria-expanded="false">+</button>
      <button type="button" data-action="next">下一页 ›</button>
      <span class="scrapbook-page-number" aria-live="polite"></span>
    </footer>
  `
  document.body.append(dialog)
  const previous = dialog.querySelector<HTMLButtonElement>('[data-action="previous"]')!
  const next = dialog.querySelector<HTMLButtonElement>('[data-action="next"]')!
  const number = dialog.querySelector<HTMLElement>('.scrapbook-page-number')!
  let store: ReturnType<typeof createScrapbookStore> | undefined
  const editor = mountScrapbookPage({
    root: dialog,
    sheet: dialog.querySelector<HTMLElement>('.scrapbook-sheet')!,
    add: dialog.querySelector<HTMLButtonElement>('.scrapbook-add')!,
    store: () => store ??= createScrapbookStore(),
  })
  let page = 1
  let onClose: (() => void) | undefined

  function turn(target: number) {
    page = target
    number.textContent = `第 ${page} 页`
    previous.disabled = page === 1
    void editor.load(page)
  }

  function close() {
    if (!dialog.open) return
    editor.reset()
    dialog.close()
    onClose?.()
    onClose = undefined
  }

  previous.addEventListener('click', () => turn(page - 1))
  next.addEventListener('click', () => turn(page + 1))
  dialog.querySelector('.scrapbook-close')!.addEventListener('click', close)
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation()
  })
  dialog.addEventListener('cancel', event => {
    event.preventDefault()
    if (!editor.dismissTools()) close()
  })
  return {
    get isOpen() { return dialog.open },
    open(afterClose: () => void) {
      if (dialog.open) return
      onClose = afterClose
      dialog.showModal()
      turn(page)
    },
    close,
  }
}
