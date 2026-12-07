import * as THREE from 'three';
import { block, CALENDAR_TURN, deskCalendar } from './lunarWorkbench';
import type { createScreenWatch } from './screenWatch';

type Theme = 'ocean' | 'forest';
type Watch = ReturnType<typeof createScreenWatch>;
const up = new THREE.Vector3(0, 1, 0);

function material(color: string, roughness = .8) {
  return new THREE.MeshStandardMaterial({ color, roughness });
}

function shell(parent: THREE.Group, name: string, width: number, depth: number, height: number, color: string) {
  const around = 64, radial = 12;
  const positions: number[] = [], indices: number[] = [];
  for (let ring = 0; ring <= radial; ring++) {
    const r = Math.max(.001, ring / radial);
    for (let i = 0; i <= around; i++) {
      const a = (i / around - .5) * Math.PI;
      const rib = Math.cos(a * 22), ripple = 1 + .043 * rib * r;
      positions.push(width * Math.sin(a) * r * ripple,
        height * Math.sin(r * Math.PI * .92) * (.62 + .38 * Math.cos(a)) + height * .15 * rib * r,
        depth * (.24 + .76 * Math.cos(a)) * r * ripple);
      if (ring && i) {
        const vertex = ring * (around + 1) + i;
        indices.push(vertex - around - 2, vertex - 1, vertex, vertex - around - 2, vertex, vertex - around - 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const pearl = material(color, .31);
  pearl.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geometry, pearl);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function book(parent: THREE.Group, theme: Theme) {
  const ocean = theme === 'ocean';
  const board = material(ocean ? '#84b6b9' : '#a58f65');
  const trim = material(ocean ? '#d4e9e4' : '#73513b');
  const paper = material(ocean ? '#fff8e9' : '#f3e0b6');
  const width = ocean ? .40 : .59, depth = ocean ? .46 : .69;
  block(parent, 'Back cover', board, [width, .034, depth], [0, .031, 0], .013);
  block(parent, 'Diary leaves', paper, [width - .037, .046, depth - .04], [0, .066, 0], .01);
  block(parent, 'Bound spine', trim, [.045, .09, depth], [-width / 2 + .024, .057, 0], .012);
  const hinge = new THREE.Group();
  hinge.position.set(-width / 2 + .02, .096, 0);
  parent.add(hinge);
  const leaf = width / 2 - .02;
  block(hinge, 'Diary front cover', board, [width, .028, depth], [leaf, 0, 0], .012);
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = ocean ? '#a7cbcd' : '#a89269';
  ctx.fillRect(0, 0, 256, 320);
  if (!ocean) {
    ctx.strokeStyle = '#5d452d19';
    for (let i = 0; i < 320; i += 4) {
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 320); ctx.stroke();
    }
    ctx.setLineDash([5, 4]);
  }
  ctx.strokeStyle = ocean ? '#eaf5ee' : '#ebd6a9';
  ctx.lineWidth = 3;
  ctx.strokeRect(16, 16, 224, 288);
  ctx.setLineDash([]);
  ctx.fillStyle = ocean ? '#234e5c' : '#483420';
  ctx.textAlign = 'center';
  ctx.font = 'bold 28px serif';
  ctx.fillText(ocean ? '贝壳日记' : '营地手帐', 128, 137);
  ctx.beginPath();
  if (ocean) {
    ctx.moveTo(85, 192); ctx.quadraticCurveTo(107, 175, 128, 192); ctx.quadraticCurveTo(150, 209, 172, 192);
  } else {
    ctx.moveTo(97, 214); ctx.lineTo(128, 169); ctx.lineTo(160, 214); ctx.closePath();
    ctx.moveTo(119, 214); ctx.lineTo(128, 195); ctx.lineTo(140, 214);
  }
  ctx.strokeStyle = ctx.fillStyle; ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(width - .035, depth - .035), new THREE.MeshStandardMaterial({ map: texture, roughness: .88 }));
  label.rotation.x = -Math.PI / 2; label.position.set(leaf, .0155, 0);
  hinge.add(label);
  if (ocean) return { hinge };
  block(parent, 'Ribbon bookmark', material('#9b513b'), [.036, .011, .13], [.075, .054, depth / 2 + .039], .003);
  const clasp = new THREE.Group();
  clasp.position.set(width / 2, .051, 0);
  parent.add(clasp);
  block(clasp, 'Leather strap', trim, [.147, .022, .12], [-.006, .064, 0], .009);
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(.029, .029, .011, 12), material('#bc904e', .36));
  pin.position.set(-.048, .079, 0); clasp.add(pin);
  return { hinge, clasp };
}

export function createScenicJournal(options: {
  theme: Theme; scene: THREE.Scene; watch: Watch; position: THREE.Vector3; camera: THREE.Vector3;
  reducedMotion: MediaQueryList; wake(): void; onOpen(): void; onFocus(active: boolean): void;
}) {
  const { theme, scene, watch, reducedMotion, wake, onOpen, onFocus } = options;
  const ocean = theme === 'ocean';
  const root = new THREE.Group();
  root.name = ocean ? 'Shell journal and tide calendar' : 'Camp journal and wooden calendar';
  root.position.copy(options.position);
  root.rotation.y = Math.atan2(options.camera.x - root.position.x, options.camera.z - root.position.z);
  const diary = new THREE.Group();
  const calendarSupport = new THREE.Group();
  const base = new THREE.Group();
  root.add(base, diary, calendarSupport);
  const diaryStand = new THREE.Group();
  diary.add(diaryStand);
  let shellLid: THREE.Group | undefined;
  const navy = material(ocean ? '#437f88' : '#795237');
  const ivory = material(ocean ? '#d3e5dc' : '#dcbe8e');
  const ochre = material(ocean ? '#e7d6b3' : '#94714d');
  const paper = material(ocean ? '#bdede5' : '#f0dfb4');
  if (ocean) {
    const outline = new THREE.Shape();
    outline.moveTo(-1.25, -.10);
    outline.lineTo(-1.01, -.46); outline.lineTo(-.37, -.57); outline.lineTo(.85, -.48);
    outline.lineTo(1.23, -.26); outline.lineTo(1.28, .18); outline.lineTo(.87, .52);
    outline.lineTo(-.15, .60); outline.lineTo(-.91, .46); outline.closePath();
    const rock = new THREE.ExtrudeGeometry(outline, { depth: .27, bevelThickness: .125, bevelSize: .13, bevelSegments: 1 });
    rock.rotateX(-Math.PI / 2); rock.translate(0, .125, 0);
    base.add(new THREE.Mesh(rock, [material('#9ab4ac'), material('#73948d')]));
    diary.position.set(-.63, .60, -.32);
    diary.scale.setScalar(1.28);
    shell(diary, 'Lower pearl shell', .43, .69, -.094, '#c2b4b9');
    diaryStand.position.set(0, -.023, .33);
    shellLid = new THREE.Group();
    shellLid.position.y = .115; diary.add(shellLid);
    shell(shellLid, 'Ribbed pearl lid', .44, .70, .172, '#f6ddd9');
    const pearlLatch = new THREE.Mesh(new THREE.SphereGeometry(.038, 14, 10), material('#f7f4dd', .21));
    pearlLatch.position.set(0, .041, .67); shellLid.add(pearlLatch);
    shell(calendarSupport, 'Fan-shaped calendar backing', .34, .57, .073, '#b8dfd9').rotation.x = -Math.PI / 2;
    calendarSupport.position.set(.62, .52, -.21);
    calendarSupport.scale.setScalar(2.0);
  } else {
    const wood = material('#795438');
    const plank = material('#9b704c');
    block(base, 'Wooden crate', wood, [1.70, .53, .81], [0, .28, 0], .044);
    for (let i = -2; i <= 2; i++) block(base, 'Crate top plank', plank, [1.76, .056, .16], [0, .565, i * .169], .014);
    for (const x of [-.72, .72]) block(base, 'Crate front batten', plank, [.095, .46, .056], [x, .276, .42]);
    for (const y of [.18, .34]) block(base, 'Crate plank seam', material('#593d2b'), [1.32, .013, .009], [0, y, .408], .004);
    diary.position.set(-.47, .59, .06);
    diary.rotation.y = -.12;
    calendarSupport.position.set(.47, .593, -.14);
    calendarSupport.scale.setScalar(1.51);
    for (const x of [-.27, .27]) block(calendarSupport, 'Wood hanger upright', navy, [.039, .48, .06], [x, .24, .026]);
    block(calendarSupport, 'Wood hanger crossbar', navy, [.57, .038, .06], [0, .44, .026]);
  }
  const notebook = book(diaryStand, theme);
  const calendar = deskCalendar(calendarSupport, { navy, ivory, ochre, paper }, 4, theme);
  calendar.stand.position.set(0, 0, 0);
  calendar.stand.rotation.y = 0;
  scene.add(root);
  const bounds = new THREE.Box3().setFromObject(root);
  let baseFocused = false;
  let diaryFocused = false;
  let diaryStart: number | undefined;
  let turn: { start: number; direction: 1 | -1 } | undefined;

  function pose(group: THREE.Object3D, target: THREE.Vector3, position: THREE.Vector3) {
    group.localToWorld(target);
    group.localToWorld(position);
    const rotation = new THREE.Matrix4().lookAt(position, target, up);
    return { position, quaternion: new THREE.Quaternion().setFromRotationMatrix(rotation) };
  }
  function basePose(fov: number, aspect: number) {
    const tangent = Math.tan(THREE.MathUtils.degToRad(fov / 2));
    const width = ocean ? 2.85 : 1.8, height = ocean ? 1.66 : 1.32;
    const distance = Math.max(width / (1.52 * tangent * aspect), height / (1.45 * tangent)) + .30;
    const center = height / 2;
    return pose(root, new THREE.Vector3(0, center, 0), new THREE.Vector3(.08, center + distance * .42, distance));
  }
  function diaryPose(fov: number, aspect: number) {
    const distance = Math.max(1.06, .91 / (1.3 * Math.tan(THREE.MathUtils.degToRad(fov / 2)) * aspect));
    return pose(diaryStand, new THREE.Vector3(-.14, .14, 0), new THREE.Vector3(-.12, distance * .73, distance * .88));
  }
  function resetDiary(): void {
    diaryFocused = false;
    diaryStart = undefined;
    notebook.hinge.rotation.z = 0;
    if (notebook.clasp) notebook.clasp.rotation.z = 0;
    if (shellLid) shellLid.rotation.x = 0;
  }
  function leave(): boolean {
    if (!baseFocused && !diaryFocused) return false;
    resetDiary();
    baseFocused = false;
    watch.leave();
    onFocus(false);
    wake();
    return true;
  }
  function closeDiary(): void {
    if (!diaryFocused) return;
    if (baseFocused && watch.refocus(basePose)) {
      resetDiary();
      wake();
    } else leave();
  }
  function acceptsTap(): boolean {
    return !watch.active || (baseFocused && !diaryFocused && watch.focusArrived);
  }
  function hitAt(ray: THREE.Raycaster) {
    return ray.ray.intersectsBox(bounds) ? ray.intersectObject(root, true)
      .find(hit => calendar.turn.visible || hit.object.parent !== calendar.turn) : undefined;
  }
  function belongsTo(object: THREE.Object3D | undefined, group: THREE.Group) {
    for (let node = object; node && node !== root; node = node.parent ?? undefined) {
      if (node === group) return true;
    }
    return false;
  }
  function turnPage(direction: 1 | -1): void {
    if (turn) return;
    calendar.beginTurn(direction);
    turn = { start: performance.now(), direction };
    wake();
  }
  return {
    root, bounds, closeDiary, leave,
    get acceptsTap() { return acceptsTap(); },
    pointsAt(ray: THREE.Raycaster): boolean {
      if (!acceptsTap()) return false;
      const hit = hitAt(ray);
      return Boolean(calendar.directionAt(hit) || belongsTo(hit?.object, diary) || (!watch.active && belongsTo(hit?.object, base)));
    },
    tap(ray: THREE.Raycaster): boolean {
      if (!acceptsTap()) return false;
      const hit = hitAt(ray);
      if (!hit) return false;
      const direction = calendar.directionAt(hit);
      if (direction) turnPage(direction);
      else if (belongsTo(hit.object, diary)) {
        const onArrival = () => { diaryStart = performance.now(); };
        diaryFocused = baseFocused ? watch.refocus(diaryPose, onArrival) : watch.focus(diaryPose, onArrival);
        if (diaryFocused) { onFocus(true); wake(); }
      } else if (!watch.active && belongsTo(hit.object, base) && watch.focus(basePose)) {
        baseFocused = true;
        onFocus(true);
        wake();
      }
      return true;
    },
    update(now: number): boolean {
      const animating = diaryStart !== undefined || turn !== undefined;
      const progress = (start: number, duration: number) => reducedMotion.matches ? 1 : THREE.MathUtils.clamp((now - start) / duration, 0, 1);
      const ease = (p: number) => p * p * (3 - 2 * p);
      if (diaryStart !== undefined) {
        const t = progress(diaryStart, ocean ? 960 : 790);
        if (shellLid) shellLid.rotation.x = -1.88 * ease(Math.min(1, t / .70));
        if (notebook.clasp) notebook.clasp.rotation.z = -1.46 * ease(Math.min(1, t / .31));
        notebook.hinge.rotation.z = Math.PI * .82 * ease(Math.max(0, (t - .32) / .68));
        if (t === 1) { diaryStart = undefined; onOpen(); }
      }
      if (turn) {
        const t = progress(turn.start, ocean ? 920 : 760);
        const p = ease(t);
        calendar.turn.rotation.x = CALENDAR_TURN * (turn.direction > 0 ? p : 1 - p);
        if (t === 1) { calendar.finishTurn(turn.direction); turn = undefined; }
      }
      return animating;
    },
    dispose(): void {
      root.removeFromParent();
      const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.MeshStandardMaterial>(), textures = new Set<THREE.Texture>();
      root.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        geometries.add(object.geometry);
        for (const surface of Array.isArray(object.material) ? object.material : [object.material]) {
          materials.add(surface);
          if (surface.map) textures.add(surface.map);
        }
      });
      geometries.forEach(geometry => geometry.dispose());
      textures.forEach(texture => texture.dispose());
      materials.forEach(item => item.dispose());
    },
  };
}
