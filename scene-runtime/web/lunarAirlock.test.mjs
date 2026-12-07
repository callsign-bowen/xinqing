import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three';
import { createLunarAirlock } from './lunarAirlock.ts';

test('the center seam opens both recessed leaves before entering the hub', async () => {
  const base = new Group();
  const left = new Group();
  const right = new Group();
  left.name = 'AirlockDoorLeft';
  right.name = 'AirlockDoorRight';
  base.add(left, right);
  base.position.set(-3, 0, -17);
  base.rotation.y = -.25;
  base.scale.setScalar(.8);
  const camera = new PerspectiveCamera();
  camera.position.copy(base.localToWorld(new Vector3(0, 1.66, 26)));
  const target = base.localToWorld(new Vector3(0, 1.18, 8.42));
  const ray = new Raycaster(camera.position, target.sub(camera.position).normalize());
  const phases = [];
  const room = new Scene();
  const entry = createLunarAirlock({ base, camera, signal: new AbortController().signal,
    loadHub: async () => room, publish: phase => phases.push(phase), onError: assert.fail });

  assert.ok(entry.pick(ray));
  await entry.enter();
  assert.equal(entry.locked, true);
  assert.equal(entry.room, undefined);

  for (let i = 0; i < 80 && left.position.x < .20; i++) entry.update(.05);
  assert.ok(left.position.x > .20 && left.position.x < .59);
  assert.deepEqual(left.position.toArray(), [-right.position.x, 0, 0]);
  assert.equal(entry.room, undefined);

  for (let i = 0; i < 80 && !entry.inside; i++) entry.update(.05);
  assert.deepEqual(left.position.toArray(), [.59, 0, 0]);
  assert.deepEqual(right.position.toArray(), [-.59, 0, 0]);
  assert.equal(entry.room, room);
  assert.deepEqual(camera.position.toArray(), [0, 1.73, 6.08]);

  entry.exit();
  for (let i = 0; i < 80 && entry.locked; i++) entry.update(.05);
  assert.deepEqual(left.position.toArray(), [0, 0, 0]);
  assert.deepEqual(right.position.toArray(), [0, 0, 0]);
  assert.equal(entry.room, undefined);
  assert.equal(phases.at(-1), 'outside');
});
