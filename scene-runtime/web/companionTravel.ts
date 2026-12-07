import * as THREE from 'three';

type Occupancy = (x: number, z: number) => boolean;
type GroundHeight = (x: number, z: number) => number | undefined;
type RouteSearch = { detourCells?: number; maxNodes?: number };
const SAMPLE_SPACING = .17;
const MAX_HEIGHT_CHANGE = .46;

function distance(a: THREE.Vector2, b: THREE.Vector2): number { return a.distanceTo(b); }

export function planCompanionRoute(from: THREE.Vector2, to: THREE.Vector2, open: Occupancy, heightAt?: GroundHeight, search?: RouteSearch): THREE.Vector2[] | undefined {
  if (!open(to.x, to.y) || (heightAt && heightAt(to.x, to.y) === undefined)) return undefined;
  function clear(a: THREE.Vector2, b: THREE.Vector2): boolean {
    const count = Math.max(1, Math.ceil(distance(a, b) / SAMPLE_SPACING));
    let height = heightAt?.(a.x, a.y);
    for (let i = 1; i <= count; i++) {
      const t = i / count;
      const x = THREE.MathUtils.lerp(a.x, b.x, t), z = THREE.MathUtils.lerp(a.y, b.y, t);
      if (!open(x, z)) return false;
      if (heightAt) {
        const nextHeight = heightAt(x, z);
        if (nextHeight === undefined || (height !== undefined && Math.abs(nextHeight - height) > MAX_HEIGHT_CHANGE)) return false;
        height = nextHeight;
      }
    }
    return true;
  }
  if (clear(from, to)) return [to];

  // Find a short detour around furniture or props on a grid anchored at the current position.
  const spacing = .52;
  const margin = search?.detourCells ?? 8;
  const minI = Math.floor(Math.min(0, (to.x - from.x) / spacing)) - margin;
  const maxI = Math.ceil(Math.max(0, (to.x - from.x) / spacing)) + margin;
  const minJ = Math.floor(Math.min(0, (to.y - from.y) / spacing)) - margin;
  const maxJ = Math.ceil(Math.max(0, (to.y - from.y) / spacing)) + margin;
  interface Node { i: number; j: number; point: THREE.Vector2; cost: number; rank: number; previous?: Node }
  const queue: Node[] = [{ i: 0, j: 0, point: from, cost: 0, rank: distance(from, to) }];
  const best = new Map<string, number>([['0,0', 0]]);
  let remaining = search?.maxNodes ?? Infinity;
  while (queue.length && remaining-- > 0) {
    let next = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].rank < queue[next].rank) next = i;
    const [node] = queue.splice(next, 1);
    if (node.cost !== best.get(`${node.i},${node.j}`)) continue;
    if (distance(node.point, to) <= spacing * 1.75 && clear(node.point, to)) {
      const full = [to];
      for (let at: Node | undefined = node; at?.previous; at = at.previous) full.unshift(at.point);
      const route: THREE.Vector2[] = [];
      let start = from;
      for (let i = 0; i < full.length;) {
        let next = full.length - 1;
        while (next > i && !clear(start, full[next])) next--;
        route.push(full[next]);
        start = full[next];
        i = next + 1;
      }
      return route;
    }
    for (const di of [-1, 0, 1]) for (const dj of [-1, 0, 1]) {
      if (!di && !dj) continue;
      const i = node.i + di, j = node.j + dj;
      if (i < minI || i > maxI || j < minJ || j > maxJ) continue;
      const key = `${i},${j}`;
      const cost = node.cost + spacing * Math.hypot(di, dj);
      if (cost >= (best.get(key) ?? Infinity)) continue;
      const point = new THREE.Vector2(from.x + i * spacing, from.y + j * spacing);
      if (!clear(node.point, point)) continue;
      best.set(key, cost);
      queue.push({ i, j, point, cost, rank: cost + distance(point, to), previous: node });
    }
  }
  return undefined;
}

export function clearOfBoxes(boxes: readonly THREE.Box3[], x: number, z: number, margin: number): boolean {
  return !boxes.some(({ min, max }) => x > min.x - margin && x < max.x + margin && z > min.z - margin && z < max.z + margin);
}

export function createCompanionTravel(root: THREE.Object3D, options: {
  scene: THREE.Scene; speed: number; accepts: Occupancy; heightAt: GroundHeight;
  search?: RouteSearch;
  waypoints?(from: THREE.Vector2, to: THREE.Vector2): readonly THREE.Vector2[];
  alternatePath?(from: THREE.Vector3, to: THREE.Vector3, preferred: boolean): THREE.Vector3[] | undefined;
  floorOffset?: number; markerRadius: number; markerColor: string; markerLift?: number;
  faceOnArrival?: () => THREE.Vector3;
}) {
  const { scene, accepts, heightAt } = options;
  const lift = options.floorOffset ?? 0;
  const ring = new THREE.Mesh(new THREE.RingGeometry(options.markerRadius * .74, options.markerRadius, 40),
    new THREE.MeshBasicMaterial({ color: options.markerColor, transparent: true, opacity: .88, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  ring.raycast = () => {};
  scene.add(ring);
  let points: THREE.Vector3[] = [];
  let spatialPath = false;
  let left = 0, fade = 0, arrived = false;

  function turn(x: number, z: number, dt: number): void {
    if (Math.hypot(x, z) < 1e-6) return;
    const heading = Math.atan2(x, z) - root.rotation.y;
    root.rotation.y += Math.atan2(Math.sin(heading), Math.cos(heading)) * Math.min(1, dt * 9);
  }

  function groundPath(target: THREE.Vector3): THREE.Vector3[] | undefined {
    const start = new THREE.Vector2(root.position.x, root.position.z);
    const end = new THREE.Vector2(target.x, target.z);
    const heights = new Map<string, number | undefined>();
    const ground: GroundHeight = (x, z) => {
      const key = `${x.toFixed(5)},${z.toFixed(5)}`;
      if (!heights.has(key)) heights.set(key, heightAt(x, z));
      return heights.get(key);
    };
    const route: THREE.Vector2[] = [];
    let origin = start;
    for (const destination of [...(options.waypoints?.(start, end) ?? []), end]) {
      const segment = planCompanionRoute(origin, destination, accepts, ground, options.search);
      if (!segment) return undefined;
      route.push(...segment);
      origin = destination;
    }
    const samples: THREE.Vector3[] = [];
    let previous = start;
    let y = root.position.y - lift;
    for (const point of route) {
      const span = distance(previous, point);
      const steps = Math.max(1, Math.ceil(span / SAMPLE_SPACING));
      for (let i = 1; i <= steps; i++) {
        const x = THREE.MathUtils.lerp(previous.x, point.x, i / steps);
        const z = THREE.MathUtils.lerp(previous.y, point.y, i / steps);
        const height = ground(x, z);
        if (height === undefined || Math.abs(height - y) > MAX_HEIGHT_CHANGE) return undefined;
        samples.push(new THREE.Vector3(x, height + lift, z));
        y = height;
      }
      previous = point;
    }
    return samples;
  }

  return {
    goTo(target: THREE.Vector3, preferAlternate = false): boolean {
      const start = root.position;
      if (Math.hypot(target.x - start.x, target.z - start.z) < .15) return false;
      const preferred = preferAlternate ? options.alternatePath?.(start, target, true) : undefined;
      const ground = preferred ? undefined : groundPath(target);
      const samples = preferred ?? ground ?? options.alternatePath?.(start, target, false);
      const end = samples?.at(-1);
      if (!samples || !end) return false;
      spatialPath = ground === undefined;
      points = samples;
      left = 0;
      let previous = start;
      for (const point of samples) {
        left += spatialPath ? previous.distanceTo(point) : Math.hypot(previous.x - point.x, previous.z - point.z);
        previous = point;
      }
      arrived = false;
      ring.position.copy(end);
      ring.position.y += (options.markerLift ?? .022) - lift;
      ring.material.opacity = .88;
      ring.visible = true;
      fade = .64;
      return true;
    },
    update(dt: number): boolean {
      if (!points.length) {
        if (!ring.visible) return false;
        if (arrived && options.faceOnArrival) {
          const look = options.faceOnArrival();
          turn(look.x - root.position.x, look.z - root.position.z, dt);
        }
        fade -= dt;
        ring.visible = fade > 0;
        ring.material.opacity = Math.max(0, fade / .64) * .88;
        return true;
      }
      let step = options.speed * dt * THREE.MathUtils.clamp(left * 1.3 + .32, .32, 1);
      while (points.length) {
        const next = points[0];
        const x = next.x - root.position.x, z = next.z - root.position.z;
        const span = spatialPath ? root.position.distanceTo(next) : Math.hypot(x, z);
        turn(x, z, dt);
        if (step < span) { root.position.lerp(next, step / span); left -= step; break; }
        root.position.copy(next);
        points.shift();
        step -= span;
        left -= span;
      }
      if (!points.length) arrived = true;
      return true;
    },
    stop() { points = []; arrived = false; },
    moving: () => points.length > 0,
    active: () => points.length > 0 || ring.visible,
    dispose() { scene.remove(ring); ring.geometry.dispose(); ring.material.dispose(); },
  };
}

export type CompanionTravel = ReturnType<typeof createCompanionTravel>;
