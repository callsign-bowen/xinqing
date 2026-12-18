import { ApiRequestError, createApi, type LunarFootprintMarker, type LunarFootprintPosition, type LunarFootprintCard } from '../../web/kernel/api'
import type { WindowViewport } from './ambientWindowViewport'
import type { LunarFootprintProjection, LunarOverviewMode } from './lunarBaseOverview'
import './lunarFootprints.css'

function makeRequestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

function positionOnly({ id, area, x, y, z }: LunarFootprintMarker): LunarFootprintMarker {
  return { id, area, x, y, z }
}

export function createLunarFootprints(host: HTMLElement, viewport: () => WindowViewport | undefined,
  canWrite: () => boolean, signal: AbortSignal, canCreate: () => boolean, scene: 'forest' | 'ocean' | 'lunar' = 'lunar') {
  const api = createApi().lunarFootprints
  const options = { signal }
  const trigger = document.createElement('button')
  trigger.type = 'button'
  trigger.className = 'lunar-footprint-trigger'
  trigger.textContent = '留下足迹'
  trigger.hidden = true
  const markers = document.createElement('div')
  markers.className = 'lunar-footprint-markers'
  const notice = document.createElement('div')
  notice.className = 'lunar-base-status lunar-footprint-notice'
  notice.setAttribute('role', 'status')
  notice.hidden = true

  const card = document.createElement('dialog')
  card.className = 'lunar-footprint-card'
  card.setAttribute('aria-labelledby', 'footprint-title')
  card.innerHTML = `
    <article class="lunar-footprint-panel">
      <h2 id="footprint-title">留下足迹</h2>
      <div class="lunar-footprint-content">
        <form class="lunar-footprint-draft" hidden>
          <textarea id="footprint-note" aria-label="足迹留言" maxlength="500" rows="4" placeholder="给此刻写几句话"></textarea>
          <p class="lunar-footprint-sharing">保存后，其他账号可以查看这张足迹卡片。</p>
        </form>
        <section class="lunar-footprint-read" hidden>
          <p class="lunar-footprint-original"></p>
        </section>
      </div>
      <p class="lunar-footprint-error" role="status" hidden></p>
      <footer>
        <button type="button" class="footprint-close">关闭</button>
        <button type="button" class="footprint-publish" hidden>公开足迹</button>
        <button type="submit" class="footprint-save" form="footprint-draft" hidden>留下足迹</button>
      </footer>
    </article>`
  host.append(trigger, markers, notice, card)
  const title = card.querySelector('h2')!
  const content = card.querySelector<HTMLElement>('.lunar-footprint-content')!
  const form = card.querySelector<HTMLFormElement>('.lunar-footprint-draft')!
  form.id = 'footprint-draft'
  const textarea = form.querySelector('textarea')!
  const submit = card.querySelector<HTMLButtonElement>('.footprint-save')!
  const close = card.querySelector<HTMLButtonElement>('.footprint-close')!
  const publish = card.querySelector<HTMLButtonElement>('.footprint-publish')!
  const error = card.querySelector<HTMLElement>('.lunar-footprint-error')!
  const read = card.querySelector<HTMLElement>('.lunar-footprint-read')!
  const original = read.querySelector('p')!

  const markerNodes = new Map<number, HTMLButtonElement>()
  const ownGroundMarkers = new Map<number, LunarFootprintMarker>()
  let sampledGroundMarkers: LunarFootprintMarker[] | undefined
  let draft: { requestId: string; position?: LunarFootprintPosition } | undefined
  let savedCard: LunarFootprintCard | undefined
  let cardLoad: AbortController | undefined
  let busy = false
  let mapMode: LunarOverviewMode | null = null
  let mapLoad: AbortController | undefined
  let groundLoad: AbortController | undefined
  let noticeTimer: ReturnType<typeof setTimeout> | undefined
  const describe = (reason: unknown) => reason instanceof Error ? reason.message : '暂时无法使用足迹，请稍后重试'

  function showNotice(message: string, timed = true) {
    clearTimeout(noticeTimer)
    notice.textContent = message
    notice.hidden = !message
    if (message && timed) noticeTimer = setTimeout(() => { notice.hidden = true }, 3000)
  }

  function cardError(message: string) {
    error.textContent = message
    error.hidden = !message
  }

  function setBusy(value: boolean) {
    busy = value
    textarea.readOnly = value
    close.disabled = publish.disabled = value
    submit.disabled = value || !draft?.position
  }

  function updateAvailability() {
    trigger.hidden = !canWrite() || !canCreate() || mapMode !== null
  }

  function syncGround() {
    viewport()?.setLunarGroundMarkers?.([
      ...Array.from(ownGroundMarkers.values(), marker => ({ ...marker, mine: true })),
      ...(sampledGroundMarkers ?? []).map(marker => ({ ...marker, mine: false })),
    ])
  }

  function setGround(own: LunarFootprintMarker[], sample?: LunarFootprintMarker[]) {
    if (sample) sampledGroundMarkers = sample.map(positionOnly)
    ownGroundMarkers.clear()
    for (const marker of own) ownGroundMarkers.set(marker.id, positionOnly(marker))
    syncGround()
  }

  async function refreshGround(keepSample = false) {
    if (mapMode) return
    groundLoad?.abort()
    const request = groundLoad = new AbortController()
    const ownOnly = keepSample && sampledGroundMarkers !== undefined
    try {
      const result = await api.list(request.signal, ownOnly, scene)
      if (!request.signal.aborted) setGround(result.own, ownOnly ? undefined : result.others)
    } catch (reason) {
      if (!request.signal.aborted && reason instanceof ApiRequestError && reason.status === 401) setGround([], [])
    }
  }

  function openDraft() {
    const capture = viewport()?.captureLunarFootprint
    if (trigger.hidden || !capture || card.open) return
    const requestId = makeRequestId()
    draft = { requestId }
    title.textContent = '留下足迹'
    form.hidden = submit.hidden = false
    read.hidden = publish.hidden = true
    content.scrollTop = 0
    textarea.value = ''
    close.textContent = '取消'
    setBusy(false)
    cardError('')
    card.showModal()
    capture(requestId)
    textarea.focus()
  }

  function closeCard() {
    if (!card.open || busy) return
    cardLoad?.abort()
    draft = savedCard = undefined
    card.close()
  }

  card.addEventListener('keydown', event => { event.stopPropagation() }, options)
  card.addEventListener('cancel', event => { event.preventDefault(); closeCard() }, options)
  close.addEventListener('click', closeCard, options)
  trigger.addEventListener('click', openDraft, options)
  host.addEventListener('ambient-footprint-position', event => {
    const { requestId, position } = (event as CustomEvent<{
      requestId: string; position: LunarFootprintPosition | null
    }>).detail
    if (!card.open || draft?.requestId !== requestId) return
    if (!position) {
      cardError('当前视角无法留下足迹，请回到场景后再试')
      return
    }
    draft.position = position
    submit.disabled = false
  }, options)
  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (!draft?.position || busy) return
    const note = textarea.value.trim()
    if (!note) {
      cardError('请先写下你的留言')
      textarea.focus()
      return
    }
    const { position, requestId } = draft
    cardError('')
    setBusy(true)
    try {
      const { marker } = await api.save({ ...position, scene, requestId, note, published: true }, signal)
      if (signal.aborted) return
      groundLoad?.abort()
      ownGroundMarkers.set(marker.id, positionOnly(marker))
      syncGround()
      setBusy(false)
      closeCard()
      showNotice('足迹已留下')
      void refreshGround(true)
    } catch (reason) {
      if (!signal.aborted) cardError(describe(reason))
    } finally {
      setBusy(false)
    }
  }, options)

  function renderSavedCard(data: LunarFootprintCard) {
    savedCard = data
    title.textContent = data.mine ? '我的足迹' : { lunar: '月面足迹', forest: '森林足迹', ocean: '海底足迹' }[scene]
    original.textContent = data.note ?? '作者尚未公开这张足迹的留言。'
    publish.hidden = !data.mine || data.published
  }

  async function openSaved(footprintId: number) {
    if (card.open) return
    const request = cardLoad = new AbortController()
    draft = savedCard = undefined
    title.textContent = '月面足迹'
    original.textContent = '正在读取足迹…'
    form.hidden = submit.hidden = publish.hidden = true
    read.hidden = false
    close.textContent = '关闭'
    setBusy(false)
    cardError('')
    card.showModal()
    content.scrollTop = 0
    close.focus()
    try {
      const data = await api.card(footprintId, request.signal)
      if (request.signal.aborted) return
      renderSavedCard(data)
    } catch (reason) {
      if (!request.signal.aborted) original.textContent = describe(reason)
    }
  }

  publish.addEventListener('click', async () => {
    if (!savedCard?.mine || busy) return
    cardError('')
    setBusy(true)
    try {
      const data = await api.publish(savedCard.id, signal)
      if (!signal.aborted) renderSavedCard(data)
    } catch (reason) {
      if (!signal.aborted) cardError(describe(reason))
    } finally {
      setBusy(false)
    }
  }, options)

  function createMarker({ id }: LunarFootprintMarker, mine: boolean) {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = mine ? 'lunar-footprint-flag' : 'lunar-footprint-star'
    item.hidden = true
    item.setAttribute('aria-label', mine ? '查看我的足迹' : '查看其他人的足迹')
    if (mine) item.innerHTML = '<i aria-hidden="true"></i>'
    else item.textContent = '★'
    item.addEventListener('click', () => { void openSaved(id) })
    markerNodes.set(id, item)
    return item
  }

  async function loadMap() {
    const request = mapLoad = new AbortController()
    showNotice('正在读取足迹…', false)
    try {
      const data = await api.list(request.signal, false, scene)
      if (request.signal.aborted) return
      groundLoad?.abort()
      setGround(data.own, data.others)
      const fragment = document.createDocumentFragment()
      for (const marker of data.own) fragment.append(createMarker(marker, true))
      for (const marker of data.others) fragment.append(createMarker(marker, false))
      markers.replaceChildren(fragment)
      viewport()?.setLunarFootprintMarkers?.([...data.own, ...data.others].map(positionOnly))
      showNotice('')
    } catch (reason) {
      if (!request.signal.aborted) showNotice(describe(reason))
    }
  }

  host.addEventListener('ambient-ground-footprint', event => {
    if (!mapMode && canWrite()) void openSaved((event as CustomEvent<number>).detail)
  }, options)
  host.addEventListener('ambient-base-overview', event => {
    const previous = mapMode
    mapMode = (event as CustomEvent<LunarOverviewMode | null>).detail
    updateAvailability()
    if (mapMode && !previous) void loadMap()
    if (mapMode) closeCard()
    if (!mapMode) {
      mapLoad?.abort()
      mapLoad = undefined
      markers.replaceChildren()
      markerNodes.clear()
      viewport()?.setLunarFootprintMarkers?.([])
      showNotice('')
    }
  }, options)
  host.addEventListener('ambient-footprint-projection', event => {
    if (!mapMode) return
    const points = (event as CustomEvent<LunarFootprintProjection[]>).detail
    const visibleIds = new Set<number>()
    for (const { id, x, y } of points) {
      const marker = markerNodes.get(id)
      if (!marker) continue
      marker.style.left = `${x}px`
      marker.style.top = `${y}px`
      visibleIds.add(id)
    }
    for (const [id, marker] of markerNodes) marker.hidden = !visibleIds.has(id)
  }, options)
  signal.addEventListener('abort', () => {
    mapLoad?.abort()
    groundLoad?.abort()
    cardLoad?.abort()
    clearTimeout(noticeTimer)
    if (card.open) card.close()
  }, { once: true })
  return { trigger, updateAvailability, closeCard, refreshGround }
}

