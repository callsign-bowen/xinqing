
type Point = { x: number; y: number };
type CaptureSurface = Pick<HTMLElement, 'setPointerCapture' | 'hasPointerCapture' | 'releasePointerCapture'>;

export function sceneZoom(current: number, ratio: number) {
  return Math.max(.62, Math.min(1.25, current * ratio));
}

export function createScenePinch(surface: CaptureSurface, zoom: (ratio: number) => void) {
  let second: { id: number; point: Point } | undefined;
  let primary: Point | undefined;
  const distance = () => Math.hypot(primary!.x - second!.point.x, primary!.y - second!.point.y);
  function clear() {
    const id = second?.id;
    second = undefined;
    primary = undefined;
    if (id !== undefined && surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
  }
  return {
    start(event: PointerEvent, point: Point) {
      if (second || event.pointerType !== 'touch' || event.isPrimary) return false;
      primary = point;
      second = { id: event.pointerId, point: { x: event.clientX, y: event.clientY } };
      try { surface.setPointerCapture(event.pointerId); } catch { /* Touch may already have ended. */ }
      return true;
    },
    move(event: PointerEvent, primaryId: number | undefined) {
      if (!second || (event.pointerId !== primaryId && event.pointerId !== second.id)) return false;
      const before = distance();
      const point = { x: event.clientX, y: event.clientY };
      if (event.pointerId === primaryId) primary = point;
      else second.point = point;
      const after = distance();
      if (before >= 1 && after >= 1) zoom(before / after);
      event.preventDefault();
      return true;
    },
    end(id: number) { if (second?.id === id) clear(); },
    clear,
  };
}
