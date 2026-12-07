import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Group, PerspectiveCamera, Scene, Vector2, Vector3 } from 'three';
import { createCompanionTravel, planCompanionRoute } from './companionTravel.ts';
import { createLunarCameraApproach, lunarHopPath } from './lunarExploration.ts';

test('routes around a blocked footprint and ends at the original click', () => {
  const accepts = (x, z) => x > -2 && x < 4 && Math.abs(z) < 3 && !(x > .5 && x < 1.5 && Math.abs(z) < .7);
  const from = new Vector2(0, 0);
  const to = new Vector2(2, 0);
  const route = planCompanionRoute(from, to, accepts);
  assert.ok(route.length > 1);
  assert.deepEqual(route.at(-1), to);
  let previous = from;
  for (const point of route) {
    const samples = Math.ceil(previous.distanceTo(point) / .05);
    for (let i = 1; i <= samples; i++) {
      const sample = previous.clone().lerp(point, i / samples);
      assert.ok(accepts(sample.x, sample.y));
    }
    previous = point;
  }
  assert.equal(planCompanionRoute(from, new Vector2(1, 0), accepts), undefined);
});

test('lunar routing can detour around a wide structure within its search budget', () => {
  const accepts = (x, z) => !(x > 4 && x < 14 && Math.abs(z) < 6);
  const from = new Vector2(0, 0);
  const to = new Vector2(18, 0);
  assert.equal(planCompanionRoute(from, to, accepts), undefined);
  assert.equal(planCompanionRoute(from, to, accepts, undefined, { detourCells: 22, maxNodes: 1 }), undefined);
  const route = planCompanionRoute(from, to, accepts, undefined, { detourCells: 22, maxNodes: 2600 });
  assert.ok(route.some(point => Math.abs(point.y) >= 6));
  assert.deepEqual(route.at(-1), to);
});

test('lunar camera approaches on demand and stays at the endpoint', () => {
  const camera = new PerspectiveCamera(70, .47, .08, 1400);
  camera.position.set(0, 1.65, 5.2);
  const guide = new Group();
  guide.rotation.y = Math.PI;
  const approach = createLunarCameraApproach(camera, () => 0, [], []);
  const start = camera.position.clone();
  const startRotation = camera.quaternion.clone();
  guide.position.z = -12;
  assert.equal(approach.update(guide, .1), false);
  assert.deepEqual(camera.position, start);
  assert.ok(camera.quaternion.equals(startRotation));
  approach.start(guide);
  assert.deepEqual(camera.position, start);
  approach.update(guide, .15);
  assert.ok(camera.position.z < start.z && camera.position.z > start.z - 1);
  for (let i = 0; i < 40 && approach.active(); i++) approach.update(guide, .1);
  assert.ok(Math.abs(camera.position.z - guide.position.z - 3.45) < .001);
  camera.updateMatrixWorld(true);
  const projected = guide.position.clone().add(new Vector3(0, .93, 0)).project(camera);
  assert.ok(Math.abs(projected.x) < .01 && Math.abs(projected.y) < .01);
  const arrived = camera.position.clone();
  const arrivedRotation = camera.quaternion.clone();
  guide.position.x = 10;
  assert.equal(approach.update(guide, 1), false);
  assert.deepEqual(camera.position, arrived);
  assert.ok(camera.quaternion.equals(arrivedRotation));
});

test('lunar camera approaches to the near side of a blocking rock', () => {
  const camera = new PerspectiveCamera();
  const guide = new Group();
  guide.rotation.y = Math.PI;
  const rock = new Box3(new Vector3(-.5, 0, 1.8), new Vector3(.5, 2, 3));
  const approach = createLunarCameraApproach(camera, () => 0, [rock], []);
  approach.start(guide);
  approach.update(guide, 2);
  assert.ok(camera.position.z > 1 && camera.position.z < rock.min.z);
});

test('a distant jump keeps its landing heading and leaves the camera stationary', () => {
  const guide = new Group();
  const camera = new PerspectiveCamera(54, 1, .08, 1400);
  const heightAt = () => 0;
  const travel = createCompanionTravel(guide, {
    scene: new Scene(), speed: 4.2, accepts: () => true, heightAt,
    alternatePath: (from, to, preferred) => lunarHopPath(from, to, heightAt, [], preferred),
    markerRadius: .28, markerColor: '#ffffff',
  });
  const approach = createLunarCameraApproach(camera, heightAt, [], []);
  const start = camera.position.clone();
  const destination = new Vector3(0, 0, -12);
  assert.ok(travel.goTo(destination, true));

  let peak = 0;
  for (let i = 0; i < 120 && travel.moving(); i++) {
    travel.update(.05);
    assert.equal(approach.update(guide, .05), false);
    peak = Math.max(peak, guide.position.y);
  }
  assert.ok(peak > 1);
  assert.deepEqual(guide.position, destination);
  const landingHeading = guide.rotation.y;
  assert.ok(Math.cos(landingHeading) < -.95);
  for (let i = 0; i < 25; i++) travel.update(.05);
  assert.equal(guide.rotation.y, landingHeading);
  assert.deepEqual(camera.position, start);
  travel.dispose();
});

test('lunar travel reaches the clicked ground across a ridge and an obstructed route', () => {
  const scene = new Scene();
  const root = new Group();
  const rock = new Box3(new Vector3(1.7, 0, -3), new Vector3(3.2, 3, 3));
  const heightAt = (x, z) => Math.abs(z) > 2 ? undefined : x >= 4 ? 1.4 : 0;
  const travel = createCompanionTravel(root, {
    scene, speed: 4, accepts: x => x < 1.7 || x > 3.2, heightAt,
    alternatePath: (from, to) => lunarHopPath(from, to, heightAt, [rock]),
    markerRadius: .28, markerColor: '#ffffff',
  });
  const clicked = new Vector3(7, 1.4, 0);
  assert.ok(travel.goTo(clicked));
  for (let i = 0; i < 300 && travel.moving(); i++) {
    travel.update(.025);
    if (root.position.x >= rock.min.x && root.position.x <= rock.max.x) assert.ok(root.position.y > rock.max.y);
  }
  assert.deepEqual(root.position, clicked);
  travel.dispose();
});

test('lunar hop finds a clear spot beside a rock over the clicked ground', () => {
  const rock = new Box3(new Vector3(3, 0, -1), new Vector3(5, 2, 1));
  const aim = new Vector3(4, 0, 0);
  const landing = lunarHopPath(new Vector3(), aim, () => 0, [rock]).at(-1);
  assert.equal(landing.y, 0);
  assert.ok(!rock.containsPoint(landing));
  assert.ok(landing.distanceTo(aim) < 1.4);
});

test('retargets from the current location and follows the ground to the new destination', () => {
  const scene = new Scene();
  const root = new Group();
  const travel = createCompanionTravel(root, {
    scene, speed: 1.6, accepts: () => true, heightAt: (x, z) => z * .08,
    markerRadius: .2, markerColor: '#ffffff',
  });
  assert.ok(travel.goTo(new Vector3(3, 0, 0)));
  travel.update(.33);
  const midway = root.position.clone();
  assert.ok(midway.x > 0 && midway.x < 3);
  assert.ok(travel.goTo(new Vector3(1, 0, 2)));
  assert.deepEqual(root.position, midway);
  for (let i = 0; i < 100; i++) travel.update(.05);
  assert.deepEqual(root.position, new Vector3(1, .16, 2));
  assert.equal(travel.active(), false);
  travel.dispose();
  assert.equal(scene.children.length, 0);
});

test('rejects a physically unsupported route and keeps the previous destination', () => {
  const root = new Group();
  const travel = createCompanionTravel(root, {
    scene: new Scene(), speed: 2, accepts: () => true, heightAt: (x, z) => z > .6 ? undefined : 0,
    markerRadius: .2, markerColor: '#ffffff',
  });
  assert.ok(travel.goTo(new Vector3(2, 0, 0)));
  assert.equal(travel.goTo(new Vector3(1, 0, 2)), false);
  for (let i = 0; i < 80; i++) travel.update(.05);
  assert.deepEqual(root.position, new Vector3(2, 0, 0));
  travel.dispose();
});

test('finds a supported detour when the direct path crosses a gap', () => {
  const scene = new Scene();
  const root = new Group();
  const heightAt = (x, z) => x > 1 && x < 3 && z < 1 ? undefined : 0;
  const travel = createCompanionTravel(root, {
    scene, speed: 2, accepts: () => true, heightAt, markerRadius: .2, markerColor: '#ffffff',
  });
  assert.ok(travel.goTo(new Vector3(6, 0, 0)));
  for (let i = 0; i < 240 && travel.moving(); i++) {
    travel.update(.025);
    assert.equal(heightAt(root.position.x, root.position.z), 0);
  }
  assert.deepEqual(root.position, new Vector3(6, 0, 0));
  travel.dispose();
});
