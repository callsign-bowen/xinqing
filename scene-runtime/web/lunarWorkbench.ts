import { createSceneCanvas, loadSceneTexture } from './sceneCanvas';
import * as THREE from 'three';
import { LUNAR_TV_POSITION } from './lunarSignalTv';
import { createGroundSampler } from './sceneNavigation';

const COVER_URL = new URL('./lunar-workbench-cover.webp', import.meta.url).href;
// Leave a clear sightline between the left toolbox and the chairs from the camp camera.
const WORKBENCH_X = -9.18;
const WORKBENCH_Z = -4.63;
const TABLETOP_Y = .98;
const TABLE_WIDTH = 1.45;
export const CALENDAR_TURN = -Math.PI * 1.85;
const CALENDAR_HEADER_HEIGHT = 118;
const CALENDAR_ARROW_CENTER = 256;
const CALENDAR_ARROW_HIT_WIDTH = 144;
const CALENDAR_PAGE_WIDTH = .48;
const CALENDAR_PAGE_HEIGHT = .375;

export function lunarWorkbenchPose(root: THREE.Object3D, fov: number, aspect: number) {
  const distance = Math.max(1.8, TABLE_WIDTH / (.76 * 2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)) * aspect));
  const target = root.localToWorld(new THREE.Vector3(0, .86, 0));
  const position = root.localToWorld(new THREE.Vector3(.55, .86 + distance * .47, distance));
  const view = new THREE.Matrix4().lookAt(position, target, new THREE.Vector3(0, 1, 0));
  return { position, quaternion: new THREE.Quaternion().setFromRotationMatrix(view) };
}

function lunarBookPose(book: THREE.Object3D, fov: number, aspect: number) {
  const distance = Math.max(.66, .67 / (.76 * 2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)) * aspect));
  const target = book.localToWorld(new THREE.Vector3(-.13, .12, 0));
  const position = book.localToWorld(new THREE.Vector3(-.13, .48 + distance * .35, distance * .65));
  const view = new THREE.Matrix4().lookAt(position, target, new THREE.Vector3(0, 1, 0));
  return { position, quaternion: new THREE.Quaternion().setFromRotationMatrix(view) };
}

export function block(parent: THREE.Group, name: string, material: THREE.MeshStandardMaterial,
  size: [number, number, number], center: [number, number, number], bevel = .014) {
  const [width, height, depth] = size;
  const edge = Math.min(bevel, Math.min(...size) / 3);
  const x = width / 2 - edge, z = depth / 2 - edge;
  const shape = new THREE.Shape();
  shape.moveTo(-x, -z);
  shape.lineTo(x, -z);
  shape.lineTo(x, z);
  shape.lineTo(-x, z);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: height - 2 * edge, bevelSize: edge, bevelThickness: edge, bevelSegments: 2 });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, edge - height / 2, 0);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(...center);
  parent.add(mesh);
  return mesh;
}

function palette(model: THREE.Object3D) {
  const lunarMaterials = new Map<string, THREE.Color>();
  model.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (material instanceof THREE.MeshStandardMaterial) lunarMaterials.set(material.name, material.color);
    }
  });
  const material = (name: string, fallback: string, metalness: number, roughness: number) =>
    new THREE.MeshStandardMaterial({ color: lunarMaterials.get(`Lunar | ${name}`) ?? fallback, metalness, roughness, envMapIntensity: .28 });
  return {
    ivory: material('ivory suit ceramic', '#dedfdc', .12, .57),
    aluminum: material('brushed aluminium', '#919ba1', .56, .4),
    navy: material('dusty navy fabric', '#4d657a', .15, .58),
    rubber: material('basalt rubber', '#252c32', .05, .82),
    ochre: material('warm ochre trim', '#98714b', .25, .47),
    paper: new THREE.MeshStandardMaterial({ color: '#ede3cc', roughness: .83 }),
  };
}

type WorkbenchPalette = ReturnType<typeof palette>;

function paperTexture(width: number, height: number, anisotropy: number) {
  const canvas = createSceneCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return { canvas, ctx, texture };
}

const calendarPalettes = {
  lunar: ['#ede4d3', '#495e74', '#b39067', '#fff8e8', '#47576a', '#a57a50', '#27374a'],
  ocean: ['#d8f2ee', '#246b7a', '#8fd3c8', '#f9ffff', '#32606b', '#246b7a', '#224e5f'],
  forest: ['#f4e6c6', '#764f34', '#b18456', '#fff0ce', '#6c553d', '#8c5e39', '#4e3826'],
} as const;
type CalendarTheme = keyof typeof calendarPalettes;

function drawCalendar(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, page: Date, today: Date, theme: CalendarTheme) {
  const year = page.getUTCFullYear(), month = page.getUTCMonth() + 1;
  const highlight = year === today.getUTCFullYear() && month === today.getUTCMonth() + 1 ? today.getUTCDate() : 0;
  const start = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const [paper, header, rule, light, muted, selected, ink] = calendarPalettes[theme];
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, 512, 400);
  ctx.fillStyle = rule;
  ctx.fillRect(15, CALENDAR_HEADER_HEIGHT, 482, 2);
  ctx.fillStyle = header;
  ctx.font = '600 40px serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${month} 月手账`, 25, 77);
  ctx.font = '27px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(String(year), 468, 84);
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const direction of [-1, 1]) {
    const y = CALENDAR_HEADER_HEIGHT * (direction < 0 ? .28 : .72);
    ctx.beginPath();
    ctx.moveTo(CALENDAR_ARROW_CENTER - 20, y - 8 * direction);
    ctx.lineTo(CALENDAR_ARROW_CENTER, y + 8 * direction);
    ctx.lineTo(CALENDAR_ARROW_CENTER + 20, y - 8 * direction);
    ctx.stroke();
  }
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.font = '13px sans-serif';
  for (const [index, [label, color]] of [
    ['已完成', '#c4dfc8'], ['基本完成', '#f5e2a5'], ['未完成', '#f2c8c1'],
  ].entries()) {
    const x = 304 + 67 * index;
    ctx.fillStyle = color;
    ctx.fillRect(x, 25, 11, 11);
    ctx.strokeStyle = rule;
    ctx.lineWidth = 1;
    ctx.strokeRect(x, 25, 11, 11);
    ctx.fillStyle = ink;
    ctx.fillText(label, x + 14, 36);
  }
  ctx.textAlign = 'center';
  ctx.font = '22px sans-serif';
  ctx.fillStyle = muted;
  [...'一二三四五六日'].forEach((label, i) => ctx.fillText(label, 49 + 69 * i, 151));
  ctx.fillStyle = light;
  ctx.fillRect(15, 162, 483, 228);
  ctx.strokeStyle = rule;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let column = 0; column <= 7; column++) {
    const x = 15 + column * 69;
    ctx.moveTo(x, 162);
    ctx.lineTo(x, 390);
  }
  for (let row = 0; row <= 6; row++) {
    const y = 162 + row * 38;
    ctx.moveTo(15, y);
    ctx.lineTo(498, y);
  }
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.font = '19px sans-serif';
  for (let date = 1; date <= count; date++) {
    const index = start + date - 1;
    const x = 22 + 69 * (index % 7), y = 183 + 38 * Math.floor(index / 7);
    if (date === highlight) {
      ctx.strokeStyle = selected;
      ctx.strokeRect(x - 3, y - 16, 27, 21);
    }
    ctx.fillStyle = ink;
    ctx.fillText(String(date), x, y);
  }
}

function deskBook(parent: THREE.Group, materials: WorkbenchPalette, cover: THREE.Texture, anisotropy: number) {
  const book = new THREE.Group();
  book.name = 'Home diary';
  book.position.set(-.49, TABLETOP_Y + .09, .075);
  book.rotation.set(.38, -.12, 0, 'YXZ');
  book.scale.setScalar(.94);
  parent.add(book);
  const binding = materials.navy;
  block(parent, 'Diary rest', binding, [.27, .125, .16], [-.49, TABLETOP_Y + .0625, -.04]);
  block(book, 'Diary back cover', binding, [.35, .016, .455], [0, .007, 0]);
  block(book, 'Diary paper block', materials.paper, [.323, .025, .423], [.006, .026, 0]);
  block(book, 'Diary cloth spine', binding, [.023, .051, .455], [-.17, .028, 0]);
  const hinge = new THREE.Group();
  hinge.name = 'Diary cover hinge';
  hinge.position.set(-.166, .046, 0);
  book.add(hinge);
  block(hinge, 'Diary front cover board', materials.ivory, [.35, .013, .455], [.166, 0, 0]);
  const art = new THREE.Mesh(new THREE.PlaneGeometry(.32, .427), new THREE.MeshStandardMaterial({ map: cover, roughness: .85, color: '#f1ece1' }));
  art.name = 'Shared home diary cover';
  art.rotation.x = -Math.PI / 2;
  art.position.set(.174, .007, 0);
  hinge.add(art);

  const paper = paperTexture(128, 192, anisotropy);
  paper.ctx.fillStyle = '#efe4ce';
  paper.ctx.fillRect(0, 0, 128, 192);
  paper.ctx.fillStyle = '#c7b396';
  for (let line = 26; line < 178; line += 15) paper.ctx.fillRect(11, line, 106, 1);
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(.307, .406), new THREE.MeshStandardMaterial({ map: paper.texture, roughness: .9 }));
  sheet.name = 'Diary open page';
  sheet.rotation.x = -Math.PI / 2;
  sheet.position.set(.008, .039, 0);
  book.add(sheet);
  const lining = sheet.clone();
  lining.name = 'Diary inside cover';
  lining.rotation.x = Math.PI / 2;
  lining.position.set(.173, -.007, 0);
  hinge.add(lining);
  return { book, hinge };
}

export function deskCalendar(parent: THREE.Group, materials: Pick<WorkbenchPalette, 'navy' | 'ivory' | 'paper' | 'ochre'>, anisotropy: number, theme: CalendarTheme = 'lunar') {
  const stand = new THREE.Group();
  stand.name = 'Standing desk calendar';
  stand.position.set(.35, TABLETOP_Y, -.07);
  stand.rotation.y = -.1;
  parent.add(stand);
  block(stand, 'Calendar foot', materials.navy, [.52, .026, .27], [0, .013, .01]);
  block(stand, 'Calendar rear support', materials.navy, [.474, .407, .019], [0, .206, -.068]).rotation.x = .39;
  const page = new THREE.Group();
  page.position.set(0, .213, .07);
  page.rotation.x = -.27;
  stand.add(page);
  block(page, 'Calendar page stack', materials.ivory, [.50, .39, .022], [0, 0, 0]);
  const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });
  const parts = dateFormatter.formatToParts();
  const part = (name: string) => Number(parts.find(item => item.type === name)?.value);
  const today = new Date(Date.UTC(part('year'), part('month') - 1, part('day')));
  const current = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const front = paperTexture(512, 400, anisotropy), previous = paperTexture(512, 400, anisotropy);
  drawCalendar(front.ctx, current, today, theme);
  const pageGeometry = new THREE.PlaneGeometry(CALENDAR_PAGE_WIDTH, CALENDAR_PAGE_HEIGHT);
  const readablePaper = (texture: THREE.Texture) => theme === 'lunar'
    ? { emissive: '#ffffff', emissiveMap: texture, emissiveIntensity: .35 } : {};
  const face = new THREE.Mesh(pageGeometry, new THREE.MeshStandardMaterial({ map: front.texture, roughness: .84, ...readablePaper(front.texture) }));
  face.name = 'Calendar month grid';
  face.position.z = .012;
  page.add(face);
  const turn = new THREE.Group();
  turn.name = 'Calendar page hinge';
  turn.position.set(0, .194, .015);
  turn.visible = false;
  page.add(turn);
  const oldFace = new THREE.Mesh(pageGeometry, new THREE.MeshStandardMaterial({ map: previous.texture, roughness: theme === 'ocean' ? .45 : .84,
    transparent: theme === 'ocean', opacity: theme === 'ocean' ? .88 : 1, ...readablePaper(previous.texture) }));
  oldFace.position.y = -.194;
  turn.add(oldFace);
  const reverse = new THREE.Mesh(pageGeometry, materials.paper);
  reverse.position.copy(oldFace.position);
  reverse.position.z = -.001;
  reverse.rotation.y = Math.PI;
  turn.add(reverse);
  const ring = new THREE.TorusGeometry(.017, .0038, 6, 16);
  for (const x of [-.16, -.12, .12, .16]) {
    const binding = new THREE.Mesh(ring, materials.ochre);
    binding.name = 'Calendar binding ring';
    binding.rotation.y = Math.PI / 2;
    binding.position.set(x, .194, .003);
    page.add(binding);
  }
  return {
    stand, turn, face,
    focusPose(fov: number, aspect: number) {
      const viewHeight = Math.max(CALENDAR_PAGE_HEIGHT, CALENDAR_PAGE_WIDTH / aspect);
      const distance = viewHeight / (1.2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)));
      const target = face.getWorldPosition(new THREE.Vector3());
      const position = face.localToWorld(new THREE.Vector3(0, 0, distance));
      const view = new THREE.Matrix4().lookAt(position, target, new THREE.Vector3(0, 1, 0));
      return { position, quaternion: new THREE.Quaternion().setFromRotationMatrix(view) };
    },
    isDateGrid(hit?: THREE.Intersection): boolean {
      return hit?.object === face && !!hit.uv && (1 - hit.uv.y) * 400 >= CALENDAR_HEADER_HEIGHT;
    },
    directionAt(hit?: THREE.Intersection): 1 | -1 | undefined {
      if (hit?.object !== face || !hit.uv || turn.visible) return;
      const x = hit.uv.x * 512, y = (1 - hit.uv.y) * 400;
      if (Math.abs(x - CALENDAR_ARROW_CENTER) <= CALENDAR_ARROW_HIT_WIDTH / 2 && y < CALENDAR_HEADER_HEIGHT) {
        return y < CALENDAR_HEADER_HEIGHT / 2 ? -1 : 1;
      }
    },
    beginTurn(direction: 1 | -1) {
      if (direction > 0) previous.ctx.drawImage(front.canvas, 0, 0);
      current.setUTCMonth(current.getUTCMonth() + direction);
      if (direction < 0) drawCalendar(previous.ctx, current, today, theme);
      else {
        drawCalendar(front.ctx, current, today, theme);
        front.texture.needsUpdate = true;
      }
      previous.texture.needsUpdate = true;
      turn.rotation.x = direction > 0 ? 0 : CALENDAR_TURN;
      turn.visible = true;
    },
    finishTurn(direction: 1 | -1) {
      if (direction < 0) {
        drawCalendar(front.ctx, current, today, theme);
        front.texture.needsUpdate = true;
      }
      turn.visible = false;
    },
  };
}

export type WorkbenchBook = 'diary';
type WorkbenchItem = WorkbenchBook | 'calendar';
export type LunarWorkbench = Awaited<ReturnType<typeof loadLunarWorkbench>>;

export async function loadLunarWorkbench(options: {
  model: THREE.Object3D; ground: THREE.Object3D[]; signal: AbortSignal; maxAnisotropy: number;
  onDiaryOpen(): void;
}) {
  const cover = await loadSceneTexture(COVER_URL, options.signal);
  if (options.signal.aborted) { cover.dispose(); options.signal.throwIfAborted(); }
  const anisotropy = Math.min(8, options.maxAnisotropy);
  cover.colorSpace = THREE.SRGBColorSpace;
  cover.anisotropy = anisotropy;

  const root = new THREE.Group();
  root.name = 'Lunar experiment workbench';
  const floor = createGroundSampler(options.ground, 6);
  const groundY = floor(WORKBENCH_X, WORKBENCH_Z) ?? 0;
  root.position.set(WORKBENCH_X, groundY, WORKBENCH_Z);
  root.rotation.y = Math.atan2(LUNAR_TV_POSITION.x - WORKBENCH_X, LUNAR_TV_POSITION.z - WORKBENCH_Z);
  const materials = palette(options.model);
  block(root, 'Workbench table shell', materials.ivory, [TABLE_WIDTH, .108, .66], [0, .918, 0], .025);
  block(root, 'Inset work surface', materials.aluminum, [1.34, .018, .562], [0, TABLETOP_Y - .009, 0]);
  block(root, 'Front equipment rail', materials.navy, [1.30, .092, .038], [0, .835, .288]);
  block(root, 'Rear brace', materials.navy, [1.27, .064, .054], [0, .365, -.238]);
  for (const x of [-.62, .62]) {
    block(root, 'Side cross brace', materials.navy, [.068, .055, .48], [x, .365, 0]);
    block(root, 'Corner accent', materials.ochre, [.105, .037, .062], [x, .923, .309]);
    for (const z of [-.24, .24]) {
      const foot = root.localToWorld(new THREE.Vector3(x, 0, z));
      const footY = (floor(foot.x, foot.z) ?? groundY) - groundY;
      const bottom = footY + .051, top = .889;
      block(root, 'Workbench leg', materials.aluminum, [.071, top - bottom, .073], [x, (top + bottom) / 2, z]);
      block(root, 'Black foot pad', materials.rubber, [.13, .054, .13], [x, footY + .023, z]);
    }
  }
  const diary = deskBook(root, materials, cover, anisotropy);
  const calendar = deskCalendar(root, materials, anisotropy);
  root.traverse(object => {
    if (object instanceof THREE.Mesh) { object.castShadow = true; object.receiveShadow = true; }
  });
  let animation: { item: WorkbenchItem; duration: number; startedAt: number; direction: 1 | -1 } | undefined;
  let bookOpen = false;
  return {
    root,
    calendarAnchor: calendar.face,
    diaryAnchor: diary.book,
    get busy(): boolean { return !!animation || bookOpen; },
    bookPose: (fov: number, aspect: number) => lunarBookPose(diary.book, fov, aspect),
    calendarPose: calendar.focusPose,
    itemAt(hit?: THREE.Intersection): WorkbenchItem | 1 | -1 | undefined {
      const direction = calendar.directionAt(hit);
      if (direction) return direction;
      if (calendar.isDateGrid(hit)) return 'calendar';
      for (let node = hit?.object; node; node = node.parent ?? undefined) {
        if (node === diary.book) return 'diary';
        if (node === calendar.stand) return 'calendar';
      }
    },
    pick(ray: THREE.Raycaster): THREE.Intersection | undefined {
      return ray.intersectObject(root, true).find(hit => calendar.turn.visible || hit.object.parent !== calendar.turn);
    },
    activate(item: WorkbenchItem, reducedMotion: boolean, direction: 1 | -1 = 1): boolean {
      if (animation || bookOpen) return false;
      if (item === 'calendar') calendar.beginTurn(direction);
      animation = { item, duration: reducedMotion ? 0 : item === 'calendar' ? 830 : 650, startedAt: performance.now(), direction };
      return true;
    },
    update(now: number): boolean {
      if (!animation) return false;
      const t = animation.duration ? THREE.MathUtils.clamp((now - animation.startedAt) / animation.duration, 0, 1) : 1;
      const easing = t * t * (3 - 2 * t);
      if (animation.item === 'calendar') calendar.turn.rotation.x = CALENDAR_TURN * (animation.direction > 0 ? easing : 1 - easing);
      else diary.hinge.rotation.z = Math.PI * .76 * easing;
      if (t === 1) {
        const { item, direction } = animation;
        animation = undefined;
        if (item === 'calendar') calendar.finishTurn(direction);
        else {
          bookOpen = true;
          options.onDiaryOpen();
        }
      }
      return true;
    },
    closeDiary(): void {
      if (animation && animation.item !== 'calendar') animation = undefined;
      bookOpen = false;
      diary.hinge.rotation.z = 0;
    },
  };
}
