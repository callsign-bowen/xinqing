const lines = ['下次我该去哪里旅游好呢？', '我知道该去哪了。', '我现在想休息一会儿。'];
const beat = .46;

export function createPerchedParrot(root, speak) {
  const left = root.getObjectByName('WingLeft');
  const right = root.getObjectByName('WingRight');
  let elapsed = 0, duration = 0, line = 0;
  return {
    pick(ray) {
      if (!ray.intersectObject(root, true).length) return false;
      // Extend the current run to a closed-wing beat without resetting its phase.
      duration = (Math.floor(elapsed / beat) + 3) * beat;
      speak(lines[line]);
      line = (line + 1) % lines.length;
      return true;
    },
    moving() { return duration > 0; },
    update(dt) {
      if (!duration) return;
      elapsed = Math.min(duration, elapsed + dt);
      const lift = .64 * (1 - Math.cos(elapsed * 2 * Math.PI / beat));
      left.rotation.z = -lift;
      right.rotation.z = lift;
      if (elapsed >= duration) { elapsed = duration = 0; }
    },
    dispose() {
      root.removeFromParent();
      const materials = new Set();
      root.traverse(node => {
        if (!node.isMesh) return;
        node.geometry.dispose();
        materials.add(node.material);
      });
      materials.forEach(material => material.dispose());
    },
  };
}
