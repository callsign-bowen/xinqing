import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationClip, Object3D, VectorKeyframeTrack } from 'three';
import { createCompanionTouch } from './companionTouch.ts';
import { createCompanionMotion } from './companionMotion.ts';

test('a close second touch starts one repeat without restarting on later hits', () => {
  let time = 0;
  const touch = createCompanionTouch(clip => clip.startsWith('play') ? 1.6 : .71, () => time);
  assert.equal(touch.tap('quick-left', 'play-left'), 'quick-left');
  touch.update(.3);
  time = .3;
  assert.equal(touch.tap('quick-right', 'play-right'), 'play-left');
  touch.update(.26);
  time = .56;
  assert.equal(touch.tap('quick-right', 'play-right'), 'play-left');
  assert.equal(touch.current().start, false);
  assert.ok(Math.abs(touch.current().left - 1.34) < 1e-9);
});

test('repeat runs through its current cycle, then settles after the taps stop', () => {
  let time = 0;
  const touch = createCompanionTouch(clip => clip === 'play' ? 1.6 : .71, () => time);
  touch.tap('quick', 'play');
  time = .3;
  touch.tap('quick', 'play');
  time = 1.56;
  touch.update(1.26);
  touch.tap('quick', 'play');
  time = 1.9;
  touch.update(.34);
  assert.equal(touch.current().name, 'play');
  assert.equal(touch.current().start, false);
  time = 3.5;
  touch.update(1.6);
  assert.equal(touch.current(), undefined);
  assert.equal(touch.tap('quick', 'play'), 'quick');
});

test('a pause or leaving the touch interaction starts the next tap as a single', () => {
  let time = 0;
  const touch = createCompanionTouch(() => .71, () => time);
  touch.tap('quick', 'play');
  time = .8;
  assert.equal(touch.tap('quick', 'play'), 'quick');
  time = 1;
  touch.clear();
  assert.equal(touch.tap('quick', 'play'), 'quick');
});

test('switching while another animation is blending keeps the pose at the point of interruption', () => {
  const root = new Object3D();
  const pose = (name, x) => new AnimationClip(name, 1, [
    new VectorKeyframeTrack('.position', [0, 1], [x, 0, 0, x, 0, 0])
  ]);
  const motion = createCompanionMotion(root, [pose('rest', 0), pose('quick', 1), pose('play', 2)], new Set(['rest', 'play']));
  motion.play('rest', 0);
  motion.play('quick', .2);
  motion.update(.05);
  const blended = root.position.x;
  assert.ok(blended > 0 && blended < 1);
  motion.play('play', .16);
  motion.update(0);
  assert.ok(Math.abs(root.position.x - blended) < 1e-9);
  motion.update(.16);
  assert.equal(root.position.x, 2);
  motion.play('rest', .16);
  motion.update(.16);
  assert.equal(root.position.x, 0);
  motion.dispose();
});
