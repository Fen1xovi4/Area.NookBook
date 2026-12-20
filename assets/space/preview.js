// Витрина использует те же модели, материалы и свет, что и настоящее
// пространство. Образцы раскрасок рисуются в памяти и на сервер не уходят.
(function () {
  'use strict';
  const palettes = [
    ['#fc434b', '#ff9429', '#ffde27', '#5bc748', '#1db9e4', '#7452cf'],
    ['#148ecd', '#3ad5e9', '#97df39', '#ffcd30'],
    ['#803fd0', '#f9af28', '#ffdd34', '#12bfce']
  ];

  function drawing(index) {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff8e6';
    ctx.fillRect(0, 0, 512, 512);
    ctx.lineJoin = ctx.lineCap = 'round';
    const colors = palettes[index % palettes.length];
    ctx.lineWidth = 6;
    ctx.globalAlpha = 0.78;
    for (let i = 0; i < 10; i++) {
      ctx.strokeStyle = colors[i % colors.length];
      for (let j = 0; j < 19; j++) {
        ctx.beginPath();
        for (let x = 0; x <= 520; x += 8) {
          let y = i * 58 + j * 3 - 25;
          if (index === 0) {
            if (i >= 6) break;
            y = 206 + i * 27 + j * 1.4 + (x - 175) ** 2 / 300;
          } else if (index % 2) {
            y += 0.72 * Math.abs(x % 160 - 80) - 48;
          } else y += 0.28 * (232 - x);
          ctx.lineTo(x, y + Math.sin(x * 63 + j * 124) * 2.8);
        }
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#ffbd00';
    ctx.globalAlpha = 1;
    for (const [x, y] of [[151, 164], [244, 115], [401, 187]]) {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = i * Math.PI / 5 - 1.44, r = i % 2 ? 11 : 29;
        ctx.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
      }
      ctx.fill();
    }
    return new THREE.CanvasTexture(c);
  }

  function start(toys, ships, spawn, remove, flight) {
    const picker = document.getElementById('samples');
    const [original, painted, fly] = picker.children;
    let active;
    function show(withArt) {
      if (active === withArt) return;
      active = withArt;
      ships.slice().forEach(remove);
      toys.forEach((f, i) => spawn({}, f, withArt ? drawing(i) : null, () => {}));
      original.setAttribute('aria-pressed', String(!withArt));
      painted.setAttribute('aria-pressed', String(withArt));
    }
    picker.hidden = false;
    original.onclick = () => show(false);
    painted.onclick = () => show(true);
    fly.onclick = () => {
      const next = fly.getAttribute('aria-pressed') !== 'true';
      flight(next);
      fly.setAttribute('aria-pressed', String(next));
    };
    show(false);
  }

  function arrange(ships, camera, t) {
    const cols = camera.aspect < 1 ? 2 : ships.length > 4 ? Math.ceil(ships.length / 2) : 4;
    const rows = Math.ceil(ships.length / cols);
    const unit = camera.position.z * 2 / camera.projectionMatrix.elements[5] / innerHeight;
    const w = innerWidth / cols, h = (innerHeight - 68) / rows;
    ships.forEach((ship, i) => {
      const time = t + i * 1.7;
      const x = ((i % cols) + 0.5) * w - innerWidth / 2;
      const y = innerHeight / 2 - (Math.floor(i / cols) + 0.5 + 0.026 * Math.sin(time)) * h;
      const obj = ship.root;
      const shift = ship.kind === 'nova' ? w * 0.064 : 0;
      obj.position.set((x + shift) * unit, camera.position.y + y * unit, 0);
      obj.scale.setScalar(Math.min(w, h) * unit * (ship.kind === 'nova' ? 0.35 : 0.378));
      SpaceModels.pose(obj, ship.kind, time);
      ship.animate(t);
    });
  }
  window.SpacePreview = { start, arrange, drawing };
})();
