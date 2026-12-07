interface ActorArt {
  asset: string
  eyes: readonly (readonly [number, number, number])[]
  mouth: readonly [number, number]
  glasses?: boolean
  nose?: boolean
  arm?: { pivot: [number, number]; outline: string }
}

// Atlas coordinates match the supplied character illustrations on a 256×256 canvas.
export const ACTOR_ART: Record<string, ActorArt> = {
  blue: { asset: 'blue-rabbit', eyes: [[110, 106, 13], [136, 109, 12]], mouth: [124, 128], arm: { pivot: [177, 143], outline: 'M176 132 L188 123 L216 116 L228 130 L213 143 L187 156 L177 155Z' } },
  gold: { asset: 'gold-bear', eyes: [[104, 103, 12], [143, 104, 12]], mouth: [125, 120] },
  flower: { asset: 'flower-rabbit', eyes: [[109, 113, 12], [144, 116, 12]], mouth: [125, 126] },
  pirate: { asset: 'pirate', eyes: [[146, 115, 11]], mouth: [124, 129] },
  moon: { asset: 'moon-rabbit', eyes: [[107, 103, 13], [135, 109, 12]], mouth: [123, 129], arm: { pivot: [176, 143], outline: 'M175 135 L187 123 L213 116 L228 130 L209 148 L187 157 L174 156Z' } },
  laurel: { asset: 'laurel-cat', eyes: [[101, 105, 11], [140, 108, 11]], mouth: [122, 121] },
  dragon: { asset: 'dragon', eyes: [[103, 105, 12], [139, 107, 12]], mouth: [122, 121] },
  lion: { asset: 'lion', eyes: [[105, 102, 12], [144, 103, 12]], mouth: [125, 122] },
  raven: { asset: 'raven', eyes: [[107, 109, 12], [144, 111, 12]], mouth: [121, 127] },
  sheep: { asset: 'sheep', eyes: [[101, 100, 12], [137, 102, 12]], mouth: [120, 123], glasses: true },
  crystal: { asset: 'crystal', eyes: [[109, 108, 12], [138, 109, 12]], mouth: [124, 126] },
  clown: { asset: 'clown', eyes: [[106, 87, 13], [135, 93, 12]], mouth: [119, 122], nose: true, arm: { pivot: [182, 134], outline: 'M173 126 L191 115 L217 84 L239 94 L223 129 L198 150 L185 154Z' } },
  phoenix: { asset: 'phoenix', eyes: [[103, 111, 11], [135, 113, 12]], mouth: [114, 125] }
}

const preferred: Record<string, string> = {
  self: 'blue', mother: 'flower', father: 'dragon', parent: 'gold', sibling: 'moon', grandparent: 'laurel',
  partner: 'flower', friend: 'clown', classmate: 'crystal', teacher: 'sheep', boss: 'lion', colleague: 'phoenix'
}

const reserve = ['moon', 'sheep', 'laurel', 'raven', 'pirate', 'clown', 'crystal', 'gold', 'phoenix', 'lion', 'flower', 'dragon']

/** Keep recurring parts recognizable. Avoid assigning one illustration to two people in a scene. */
export function assignActors(cast: readonly { id: string; role: string }[]) {
  const used = new Set<string>()
  const choices = new Map<string, ActorArt>()
  for (const [index, member] of cast.entries()) {
    const fallback = [...reserve.slice(index), ...reserve.slice(0, index)]
    const first = Object.hasOwn(preferred, member.role) ? preferred[member.role] : undefined
    const key = first && !used.has(first) ? first : fallback.find(candidate => !used.has(candidate)) || 'blue'
    used.add(key)
    choices.set(member.id, ACTOR_ART[key])
  }
  return choices
}
