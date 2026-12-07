import type { ACTOR_ART } from './cast'

type ActorArt = (typeof ACTOR_ART)[string]

const faces: Record<string, { eye: number; brow: string; mouth: string; open?: boolean }> = {
  calm:      { eye: 1,   brow: 'M-8 -14 Q0 -17 8 -14', mouth: 'M-8 0 Q0 5 8 0' },
  happy:     { eye: .66, brow: 'M-8 -14 Q0 -20 8 -15', mouth: 'M-10 -2 Q0 3 10 -2 Q0 19 -10 -2Z', open: true },
  relieved:  { eye: .63, brow: 'M-8 -13 Q0 -16 8 -13', mouth: 'M-7 0 Q0 7 7 0' },
  hesitant:  { eye: .8,  brow: 'M-8 -13 Q0 -19 8 -16', mouth: 'M-7 1 Q-2 -2 6 1' },
  angry:     { eye: .79, brow: 'M-9 -18 L8 -12', mouth: 'M-9 3 Q0 -5 9 3' },
  sad:       { eye: .72, brow: 'M-9 -12 Q0 -15 8 -19', mouth: 'M-8 4 Q0 -5 8 4' },
  hurt:      { eye: .8,  brow: 'M-8 -13 Q0 -15 8 -18', mouth: 'M-7 2 Q0 -3 7 2' },
  anxious:   { eye: 1.1, brow: 'M-8 -13 Q0 -20 8 -18', mouth: 'M-8 2 Q-4 -3 0 1 Q4 4 8 0' },
  cold:      { eye: .63, brow: 'M-8 -13 L8 -13', mouth: 'M-7 1 H7' },
  surprised: { eye: 1.19, brow: 'M-9 -17 Q0 -24 9 -17', mouth: 'M0 -5 C8 -5 8 11 0 11 C-8 11 -8 -5 0 -5Z', open: true }
}

const rigs = new WeakMap<HTMLElement, ActorArt>()
let sequence = 0

function faceMarkup(art: ActorArt, mood: string) {
  const face = faces[mood]
  const [mouthX, mouthY] = art.mouth
  const eyes = art.eyes.map(([x, y, width], i) => `
    <g transform="translate(${x} ${y})">
      <g class="actor-eye" style="--eye-height:${face.eye}">
        <ellipse rx="${width}" ry="${width + 1}" fill="#fff8ea" stroke="#2e211f" stroke-width="1.9"/>
        <g class="actor-pupil"><ellipse rx="${width * .48}" ry="${width * .56}" cy="1" fill="#281d20"/>
          <circle cx="-2.2" cy="-2.3" r="2.1" fill="#fffdf3"/></g>
      </g>
      <path d="${face.brow}" transform="scale(${i === 0 && art.eyes.length > 1 ? 1 : -1} 1)" fill="none" stroke="#30211f" stroke-linecap="round" stroke-width="2.8"/>
    </g>`).join('')
  const specs = art.glasses ? `<g stroke="#74422a" fill="none" stroke-width="2.4"><circle cx="101" cy="100" r="15"/><circle cx="137" cy="102" r="15"/><path d="M116 101 Q119 98 122 102"/></g>` : ''
  const nose = art.nose ? '<circle cx="118" cy="106" r="7" fill="#ec463f" stroke="#651f25" stroke-width="2"/><circle cx="116" cy="104" r="2.4" fill="#ffd0b6"/>' : ''
  return `${eyes}${specs}${nose}
    <g transform="translate(${mouthX} ${mouthY})">
      <path class="actor-mouth" d="${face.mouth}" stroke="#402522" stroke-width="2.8" stroke-linecap="round" fill="${face.open ? '#803534' : 'none'}"/>
      <ellipse class="actor-speaking" rx="6.6" ry="5.2" cy="2" fill="#713032" stroke="#422225" stroke-width="1.3"/>
    </g>`
}

export function createPuppet(member: { id: string; name: string }, art: ActorArt): HTMLElement {
  const root = document.createElement('div')
  root.className = 'theater-puppet'
  root.dataset.actor = member.id
  root.dataset.mood = 'calm'
  rigs.set(root, art)
  const id = `theater-actor-${++sequence}`
  const url = `${import.meta.env.BASE_URL}theater/${art.asset}.webp`
  const { arm } = art
  const split = arm ? `
    <clipPath id="${id}-arm"><path d="${arm.outline}"/></clipPath>
    <clipPath id="${id}-body"><path clip-rule="evenodd" d="M0 0 H256 V256 H0Z ${arm.outline}"/></clipPath>` : ''
  root.innerHTML = `
    <div class="puppet-contact" aria-hidden="true"></div>
    <svg class="puppet-svg" viewBox="0 0 256 256" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      <defs><image id="${id}" href="${url}" width="256" height="256"/>${split}</defs>
      <g class="actor-rig">
        ${arm ? `<use href="#${id}" clip-path="url(#${id}-body)"/>
          <g class="actor-arm" style="transform-origin:${arm.pivot[0]}px ${arm.pivot[1]}px"><use href="#${id}" clip-path="url(#${id}-arm)"/></g>` : `<use href="#${id}"/>`}
        <g class="actor-face">${faceMarkup(art, 'calm')}</g>
      </g>
    </svg>
    <span class="puppet-name">${escapeHtml(member.name)}</span>`
  return root
}

export function setPuppetMood(puppet: HTMLElement, mood: string): void {
  const art = rigs.get(puppet)
  const next = Object.hasOwn(faces, mood) ? mood : 'calm'
  if (!art || puppet.dataset.mood === next) return
  puppet.dataset.mood = next
  const face = puppet.querySelector('.actor-face')
  if (face) face.innerHTML = faceMarkup(art, next)
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!))
}
