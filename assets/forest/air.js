// Воздух леса: пыльца и пушинки в солнечном свете. Плывут медленно, мерцают,
// лежат и перед насекомыми, и за ними. Точки двигаем в JS: шейдеру не нужен
// растущий счётчик времени и высокая точность.
(function () {
  'use strict';
  const T = THREE, COUNT = 70;

  function texture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new T.CanvasTexture(c);
  }

  function create(scene) {
    const pos = new Float32Array(COUNT * 3), color = new Float32Array(COUNT * 3), seeds = [];
    for (let i = 0; i < COUNT; i++) {
      seeds.push({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: -9 + Math.random() * 17,
        drift: 0.15 + Math.random() * 0.3, rise: 0.05 + Math.random() * 0.12, phase: Math.random() * 6.28, blink: 0.4 + Math.random() * 1.2 });
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.BufferAttribute(color, 3));
    const mat = new T.PointsMaterial({
      map: texture(), size: 0.3, sizeAttenuation: true, vertexColors: true,
      transparent: true, depthWrite: false, blending: T.AdditiveBlending
    });
    const points = new T.Points(geo, mat);
    points.frustumCulled = false;
    scene.add(points);
    const tint = new T.Color(0xfff1b8);

    function update(dt, t, camera) {
      const tan = 1 / camera.projectionMatrix.elements[5];
      for (let i = 0; i < COUNT; i++) {
        const s = seeds[i];
        // Место храним в долях кадра: при смене окна пыльца остаётся на экране.
        s.x += s.drift * 0.02 * dt;
        s.y += s.rise * 0.03 * dt;
        if (s.x > 1.1) s.x = -1.1;
        if (s.y > 1.1) s.y = -1.1;
        const half = (camera.position.z - s.z) * tan;
        pos[i * 3] = (s.x + 0.03 * Math.sin(t * 0.6 + s.phase)) * half * camera.aspect;
        pos[i * 3 + 1] = camera.position.y + (s.y + 0.03 * Math.cos(t * 0.5 + s.phase)) * half;
        pos[i * 3 + 2] = s.z;
        const glow = 0.25 + 0.75 * Math.max(0, Math.sin(t * s.blink + s.phase));
        color[i * 3] = tint.r * glow; color[i * 3 + 1] = tint.g * glow; color[i * 3 + 2] = tint.b * glow;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    }
    return { update, points };
  }

  window.ForestAir = { create };
})();
