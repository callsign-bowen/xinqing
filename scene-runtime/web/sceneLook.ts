/** Ordinary single-pointer look, measured against the visible scene width. */
export function sceneLook(dx: number, dy: number, width: number) {
  const radiansPerPixel = Math.PI / Math.max(1, width);
  return { yaw: dx * radiansPerPixel, pitch: dy * radiansPerPixel * .8 };
}
