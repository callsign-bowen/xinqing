import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Plane, PlaneGeometry, Raycaster, Scene, Vector2, Vector3 } from 'three';
import { createLunarBaseOverview } from './lunarBaseOverview.ts';
import { planCompanionRoute } from './companionTravel.ts';
import { createLunarHubInteraction, lunarHubWalkable } from './lunarHubInteraction.ts';

test('indoor routes go around the entire console and stay inside the corridor walls', () => {
  const from = new Vector2(-4, 0), to = new Vector2(4, 0);
  assert.equal(lunarHubWalkable(0, 0), false);
  assert.equal(lunarHubWalkable(0, 8.9), true);
  assert.equal(lunarHubWalkable(1.1, 8.9), false);
  assert.equal(lunarHubWalkable(0, 9.54), false);
  const route = planCompanionRoute(from, to, lunarHubWalkable);
  assert.ok(route.length > 1);
  let previous = from;
  for (const endpoint of route) {
    for (let i = 1; i <= 100; i++) {
      const sample = previous.clone().lerp(endpoint, i / 100);
      assert.ok(lunarHubWalkable(sample.x, sample.y));
    }
    previous = endpoint;
  }
  assert.deepEqual(previous.toArray(), to.toArray());
});

test('the same astronaut enters and can walk from the hall to the vestibule', () => {
  const outdoors = new Scene(), room = new Scene(), astronaut = new Group(), layout = new Group();
  outdoors.add(astronaut);
  room.add(layout);
  const hub = createLunarHubInteraction(room, layout, astronaut);
  hub.enter();
  assert.equal(astronaut.parent, room);
  assert.ok(hub.travel.moving());
  for (let i = 0; i < 120 && hub.travel.moving(); i++) hub.travel.update(.05);
  assert.ok(astronaut.position.z < 4);
  const exit = new Vector3(-.43, .032, 8.91);
  assert.ok(hub.travel.goTo(exit));
  for (let i = 0; i < 140 && hub.travel.moving(); i++) hub.travel.update(.05);
  assert.deepEqual(astronaut.position, exit);
  hub.travel.dispose();
});

test('the four room doors report their names and leave the corridor floor walkable', () => {
  const room = new Scene(), layout = new Group();
  room.add(layout);
  const doors = [
    ['Habitat_01___Brushed_floor_inserts', '冥想空间', -76],
    ['Habitat_02___Graphite_recesses', '太空旅行空间', -35],
    ['Laboratory___Brushed_floor_inserts', '心理成长室', 35],
    ['Power_module___Graphite_recesses', '人格测试空间', 76],
  ];
  const material = new MeshBasicMaterial();
  for (const [section, , degrees] of doors) {
    const angle = degrees * Math.PI / 180;
    const door = new Mesh(new BoxGeometry(1.65, 2.15, .07), material);
    door.name = section;
    door.position.set(Math.sin(angle) * 9.63, 1.15, -Math.cos(angle) * 9.63);
    door.rotation.y = -angle;
    layout.add(door);
  }
  const floor = new Mesh(new PlaneGeometry(18, 18), material);
  floor.name = 'Habitat_01___Pale_floor_panels';
  floor.rotation.x = -Math.PI / 2;
  layout.add(floor);
  room.updateMatrixWorld(true);
  const hub = createLunarHubInteraction(room, layout, new Group());
  const eye = new Vector3(0, 1.45, 0);
  for (const [section, name] of doors) {
    const target = layout.getObjectByName(section).position;
    const ray = new Raycaster(eye, target.clone().sub(eye).normalize());
    assert.deepEqual(hub.pick(ray), { type: 'room', name });
  }
  const groundRay = new Raycaster(new Vector3(-4, 1, 0), new Vector3(0, -1, 0));
  assert.equal(hub.pick(groundRay).type, 'ground');
  hub.travel.dispose();
});

test('overview rotates and zooms using a camera separate from the hall', () => {
  const hubCamera = new PerspectiveCamera();
  hubCamera.position.set(0, 1.73, 6.08);
  const overview = createLunarBaseOverview(new Group(), new Group(), 16 / 9, {
    camp: new Group(), ground: [], features: [],
  });
  const initial = overview.camera.position.clone();
  overview.rotate(.6, .3);
  assert.ok(overview.camera.position.distanceTo(initial) > 3);
  const center = new Vector3(0, 1.65, 0);
  const oldDistance = overview.camera.position.distanceTo(center);
  overview.zoom(-.15);
  assert.ok(overview.camera.position.distanceTo(center) < oldDistance);
  assert.deepEqual(hubCamera.position.toArray(), [0, 1.73, 6.08]);
  overview.dispose();
});

test('the lunar map uses the exploration terrain and keeps the selected place pinned while zooming', () => {
  const camp = new Group();
  const terrain = new Mesh(new PlaneGeometry(680, 680), new MeshBasicMaterial());
  terrain.name = 'Regolith test surface';
  terrain.rotation.x = -Math.PI / 2;
  const rock = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
  rock.name = 'Field rock';
  rock.position.set(12, .5, -55);
  camp.add(terrain, rock);
  const base = new Group();
  base.position.set(-3.4, .16, -29);
  const overview = createLunarBaseOverview(base, new Group(), 1.4, { camp, ground: [terrain], features: [] });
  overview.setMode('surface');

  const map = overview.scene.getObjectByName('Lunar terrain overview');
  const mappedRock = map.getObjectByName('Field rock');
  assert.equal(map.getObjectByName(terrain.name).geometry, terrain.geometry);
  assert.deepEqual(mappedRock.getWorldPosition(new Vector3()).toArray(), [12, .5, -55]);
  assert.deepEqual(map.children[1].position.toArray(), [-3.4, .16, -29]);

  const anchor = new Vector2(.46, -.25);
  const ray = new Raycaster();
  const plane = new Plane(new Vector3(0, 1, 0));
  const atAnchor = () => {
    ray.setFromCamera(anchor, overview.camera);
    return ray.ray.intersectPlane(plane, new Vector3());
  };
  const location = atAnchor();
  const start = overview.camera.position.clone();
  overview.zoom(-.72, anchor);
  assert.ok(overview.camera.position.distanceTo(start) > 15);
  assert.ok(atAnchor().distanceTo(location) < .001);
  overview.pan(.21, .10);
  assert.ok(atAnchor().distanceTo(location) > 1);
  overview.zoom(8);
  assert.ok(overview.camera.far > 1200);
  overview.resetSurface();
  assert.ok(overview.camera.position.distanceTo(start) < .001);
  overview.setMode('hub');
  assert.equal(map.visible, false);
  overview.dispose();
});
