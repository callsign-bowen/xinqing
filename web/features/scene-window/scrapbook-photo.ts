import './scrapbook-photo.css'

const frames = {
  instant: { label: '拍立得', ratio: .84, inset: [7, 7, 21] },
  torn: { label: '撕纸', ratio: 1.27, inset: [7, 6, 8] },
  round: { label: '圆形', ratio: 1, inset: [8, 8, 8] },
  heart: { label: '爱心', ratio: 1.03, inset: [9, 9, 9] },
  scallop: { label: '花边', ratio: 1, inset: [9, 9, 9] },
  tape: { label: '和纸胶带', ratio: 1.22, inset: [13, 5, 5] },
  clip: { label: '复古夹子', ratio: .89, inset: [14, 6, 7] },
} as const

export type PhotoFrame = keyof typeof frames

const polygonShapes: Partial<Record<PhotoFrame, string>> = {
  torn: '1 2, 9 0, 18 2, 29 1, 37 3, 48 0, 57 2, 68 1, 78 3, 90 0, 99 2, 97 14, 100 27, 98 39, 100 51, 97 64, 99 75, 98 87, 100 98, 92 100, 82 98, 72 97, 61 99, 51 97, 42 100, 31 98, 22 99, 11 97, 0 99, 2 86, 0 73, 3 62, 1 48, 2 32, 0 19',
  heart: '50 95, 38 84, 20 68, 10 57, 4 47, 1 37, 1 26, 5 16, 12 9, 21 5, 31 5, 40 9, 46 15, 50 21, 54 15, 60 9, 69 5, 79 5, 88 9, 95 16, 99 26, 99 37, 96 47, 90 57, 80 68, 62 84',
  scallop: '50 0, 59 5, 69 3, 75 11, 85 13, 88 23, 97 29, 95 40, 100 50, 95 60, 97 71, 88 77, 85 87, 75 89, 69 97, 59 95, 50 100, 41 95, 31 97, 25 89, 15 87, 12 77, 3 71, 5 60, 0 50, 5 40, 3 29, 12 23, 15 13, 25 11, 31 3, 41 5',
}
type LegacyCrop = {
  imageRatio: number
  zoom: number
  x: number
  y: number
}
type PhotoPlacement = { width: number; height: number; angle: number }
export type PhotoComposition = { frame: PhotoFrame } & (LegacyCrop | { placement: PhotoPlacement })

function imageSize(photo: { frame: PhotoFrame } & LegacyCrop) {
  const frame = frames[photo.frame]
  const [top, side, bottom] = frame.inset
  const apertureRatio = frame.ratio * (100 - 2 * side) / (100 - top - bottom)
  const ratio = photo.imageRatio / apertureRatio
  return { width: Math.max(1, ratio) * photo.zoom, height: Math.max(1, 1 / ratio) * photo.zoom }
}

function frameView(frame: PhotoFrame, source?: string) {
  const element = document.createElement('div')
  element.className = 'scrapbook-photo-frame'
  const aperture = document.createElement('div')
  aperture.className = 'scrapbook-photo-window'
  element.append(aperture)
  let image: HTMLImageElement | undefined
  if (source) {
    image = document.createElement('img')
    image.src = source
    image.alt = ''
    image.draggable = false
    aperture.append(image)
  }
  function setFrame(id: PhotoFrame) {
    const preset = frames[id]
    element.dataset.frame = id
    element.style.setProperty('--photo-ratio', String(preset.ratio))
    aperture.style.inset = preset.inset.map(value => `${value}%`).join(' ')
    const polygon = polygonShapes[id]
    if (polygon) {
      const clip = polygon.split(', ').map(point => point.split(' ').map(value => value + '%').join(' ')).join(', ')
      element.style.setProperty('--photo-outline', `polygon(${clip})`)
      element.style.setProperty('--photo-cutout', 'var(--photo-outline)')
    }
  }
  setFrame(frame)

  function paint(photo: PhotoComposition) {
    setFrame(photo.frame)
    if (!image) return
    if ('placement' in photo) {
      const [top, side, bottom] = frames[photo.frame].inset
      const openingWidth = 100 - 2 * side
      const openingHeight = 100 - top - bottom
      image.style.width = `${photo.placement.width * 10000 / openingWidth}%`
      image.style.height = `${photo.placement.height * 10000 / openingHeight}%`
      image.style.left = `${(50 - side) * 100 / openingWidth}%`
      image.style.top = `${(50 - top) * 100 / openingHeight}%`
      image.style.transform = `translate(-50%, -50%) rotate(${photo.placement.angle}deg)`
      return
    }
    const { width, height } = imageSize(photo)
    image.style.width = `${width * 100}%`
    image.style.height = `${height * 100}%`
    image.style.left = `${(0.5 + photo.x) * 100}%`
    image.style.top = `${(0.5 + photo.y) * 100}%`
  }
  return { element, aperture, paint }
}

export function renderFramedPhoto(source: string, photo: PhotoComposition) {
  const view = frameView(photo.frame, source)
  view.paint(photo)
  return view.element
}

export function emptyPhotoFrame(frame: PhotoFrame, choosePhoto: () => void) {
  const { element, aperture } = frameView(frame)
  const [top, side, bottom] = frames[frame].inset
  const width = 100 - 2 * side
  const height = 100 - top - bottom
  const polygon = polygonShapes[frame]
  let cutout = `M${side} ${top}h${width}v${height}H${side}Z`
  if (polygon) {
    const points = polygon.split(', ').map(point => {
      const [x, y] = point.split(' ').map(Number)
      return `${side + width * x / 100} ${top + height * y / 100}`
    })
    cutout = `M${points.join('L')}Z`
  } else if (frame === 'round') {
    const radius = width / 2
    cutout = `M${side} 50a${radius} ${radius} 0 1 0 ${width} 0a${radius} ${radius} 0 1 0 -${width} 0Z`
  }
  const mask = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><path fill-rule="evenodd" d="M0 0H100V100H0Z ${cutout}"/></svg>`
  element.classList.add('scrapbook-empty-frame')
  element.style.setProperty('--photo-aperture-mask', `url("data:image/svg+xml,${encodeURIComponent(mask)}")`)
  const addPhoto = document.createElement('button')
  addPhoto.type = 'button'
  addPhoto.className = 'scrapbook-frame-add-photo'
  addPhoto.textContent = '＋'
  addPhoto.setAttribute('aria-label', '为相框添加图片')
  addPhoto.addEventListener('click', choosePhoto)
  aperture.append(addPhoto)
  return { element, label: frames[frame].label }
}

export function emptyFrameSize(frame: PhotoFrame) {
  const { ratio } = frames[frame]
  return { width: Math.min(43, 43 * ratio), height: Math.min(43, 43 / ratio) }
}

export function choosePhotoFrame(tools: HTMLElement, choose: (frame: PhotoFrame) => void) {
  const presets = document.createElement('div')
  presets.className = 'scrapbook-photo-presets'
  presets.setAttribute('role', 'group')
  presets.setAttribute('aria-label', '边框样式')
  for (const id of Object.keys(frames) as PhotoFrame[]) {
    const choice = document.createElement('button')
    choice.type = 'button'
    choice.append(frameView(id).element, frames[id].label)
    choice.addEventListener('click', () => choose(id))
    presets.append(choice)
  }
  tools.replaceChildren(presets)
  presets.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
}

type PhotoPose = PhotoPlacement & { x: number; y: number; scale: number }
type FramedPhoto = PhotoPlacement & { photo: PhotoComposition }

export function fittedFramePose(frame: PhotoFrame, photo: PhotoPose): PhotoPose {
  const ratio = frames[frame].ratio
  const width = .8 * Math.min(photo.width * photo.scale, photo.height * photo.scale * ratio)
  return { ...photo, width, height: width / ratio, scale: 1 }
}

export function createPhotoFraming(sheet: HTMLElement, tools: HTMLElement) {
  let discardPreview: (() => void) | undefined

  return {
    preview(
      original: HTMLElement,
      source: string,
      pose: PhotoPose,
      frame: PhotoFrame,
      framePose: PhotoPose,
      cancel: () => void,
      confirm: (result: FramedPhoto) => void,
    ) {
      const originalWidth = pose.width * pose.scale
      const originalHeight = pose.height * pose.scale
      const frameWidth = framePose.width * framePose.scale
      const frameHeight = framePose.height * framePose.scale

      const preview = document.createElement('div')
      preview.className = 'scrapbook-photo-assembly'
      const ghost = document.createElement('img')
      ghost.className = 'scrapbook-photo-ghost'
      ghost.src = source
      ghost.alt = ''
      ghost.draggable = false
      const view = frameView(frame, source)
      preview.append(ghost, view.element)
      sheet.append(preview)
      original.classList.add('scrapbook-photo-source-hidden')
      discardPreview = () => {
        preview.remove()
        original.classList.remove('scrapbook-photo-source-hidden')
      }

      for (const layer of [ghost, view.element]) {
        layer.style.left = `${pose.x}%`
        layer.style.top = `${pose.y}%`
      }
      const controls = document.createElement('div')
      controls.className = 'scrapbook-photo-adjust'
      controls.innerHTML = `
        <fieldset><legend>照片</legend>
          <label>缩放<input aria-label="照片缩放" type="range" min="25" max="300" value="100"><output></output></label>
          <label>旋转<input aria-label="照片旋转" type="range" min="-180" max="180" value="0"><output></output></label>
        </fieldset>
        <fieldset><legend>边框</legend>
          <label>缩放<input aria-label="边框缩放" type="range" min="25" max="300" value="100"><output></output></label>
          <label>旋转<input aria-label="边框旋转" type="range" min="-180" max="180" value="0"><output></output></label>
        </fieldset>
        <div class="scrapbook-photo-actions">
          <button type="button" data-photo-action="cancel" aria-label="移除边框">×</button>
          <button type="button" data-photo-action="confirm" aria-label="确认裁切">✓</button>
        </div>
      `
      const inputs = Array.from(controls.querySelectorAll('input'))
      const outputs = controls.querySelectorAll('output')

      function composition(): FramedPhoto {
        const [imageScale, imageTurn, frameScale, frameTurn] = inputs.map(input => input.valueAsNumber)
        const width = frameWidth * frameScale / 100
        const height = frameHeight * frameScale / 100
        return {
          width, height, angle: framePose.angle + frameTurn,
          photo: {
            frame,
            placement: {
              width: originalWidth * imageScale / (100 * width),
              height: originalHeight * imageScale / (100 * height),
              angle: pose.angle + imageTurn - framePose.angle - frameTurn,
            },
          },
        }
      }

      function update() {
        const result = composition()
        const [imageScale, imageTurn, frameScale, frameTurn] = inputs.map(input => input.valueAsNumber)
        ghost.style.width = `${originalWidth * imageScale / 100}cqw`
        ghost.style.height = `${originalHeight * imageScale / 100}cqw`
        ghost.style.transform = `translate(-50%, -50%) rotate(${pose.angle + imageTurn}deg)`
        view.element.style.width = `${result.width}cqw`
        view.element.style.height = `${result.height}cqw`
        view.element.style.transform = `translate(-50%, -50%) rotate(${result.angle}deg)`
        view.paint(result.photo)
        const values = [`${imageScale}%`, `${imageTurn}°`, `${frameScale}%`, `${frameTurn}°`]
        values.forEach((value, index) => {
          outputs[index].value = value
          inputs[index].setAttribute('aria-valuetext', value)
        })
      }

      controls.addEventListener('input', update)
      controls.querySelector('[data-photo-action="cancel"]')!.addEventListener('click', cancel)
      controls.querySelector('[data-photo-action="confirm"]')!.addEventListener('click', () => confirm(composition()))
      update()
      tools.replaceChildren(controls)
      inputs[0].focus({ preventScroll: true })
    },
    reset() {
      discardPreview?.()
      discardPreview = undefined
    },
  }
}

