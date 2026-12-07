import { CanvasTexture, TextureLoader, type Texture } from 'three'

export function createSceneCanvas(width: number, height: number) {
  if (typeof document === 'undefined') return new OffscreenCanvas(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

export async function loadSceneTexture(url: string, signal?: AbortSignal): Promise<Texture> {
  if (typeof document !== 'undefined') return new TextureLoader().loadAsync(url)
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('场景贴图加载失败。')
  const image = await createImageBitmap(await response.blob(), { imageOrientation: 'flipY' })
  const texture = new CanvasTexture(image)
  texture.addEventListener('dispose', () => image.close())
  return texture
}
