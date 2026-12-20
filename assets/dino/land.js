// Долина динозавров: земля, препятствия и дальний план.
//
// Препятствия описаны один раз, здесь: по этому же списку assets/dino/walk.js
// прокладывает дороги и не пускает динозавров сквозь камни, стволы и озеро.
// Форма у препятствия простая — круг или «капсула» (отрезок a–b с радиусом):
// расстояние до них считается точно, без сетки. Земля ровная, y = 0.
(function () {
  'use strict';
  const T = THREE, PI = Math.PI;

  // Между любыми двумя препятствиями проход не уже 4.2 — самый крупный
  // динозавр пройдёт; иначе они стоят вплотную, одной грудой. Поэтому
  // «карманов» без выхода нет при любой ширине экрана (tools/dino.test.js).
  const OBSTACLES = [
    { kind: 'pond', a: [-9.0, -5.0], b: [-6.6, -4.4], r: 1.9 },
    { kind: 'rock', a: [6.6, -5.8], r: 1.7, seed: 3 },
    { kind: 'rock', a: [8.5, -4.6], r: 0.95, seed: 7 },
    { kind: 'rock', a: [-1.0, -9.9], r: 1.2, seed: 11 },
    { kind: 'palm', a: [1.2, -1.2], r: 0.6, h: 7.6, seed: 2 },
    { kind: 'palm', a: [-13.7, -11.0], r: 0.6, h: 8.4, seed: 5 },
    { kind: 'palm', a: [13.6, -1.2], r: 0.6, h: 7.2, seed: 9 },
    { kind: 'cycad', a: [-4.2, 3.6], r: 0.75, seed: 4 },
    { kind: 'log', a: [4.6, 3.0], b: [7.1, 4.0], r: 0.52 },
    { kind: 'nest', a: [-10.6, 2.4], r: 0.95 },
    { kind: 'bones', a: [12.4, -10.9], r: 1.15 }
  ];
  // Сюда ходят: к воде и к зелени. at — где встать, to — куда смотреть
  // (от берега динозавр сам отступит на длину шеи).
  const SPOTS = [
    { kind: 'drink', at: [-4.4, -4.0], to: [-7.8, -4.7] }, { kind: 'drink', at: [-7.4, -2.2], to: [-7.8, -4.7] },
    { kind: 'drink', at: [-8.3, -7.2], to: [-7.8, -4.7] }, { kind: 'drink', at: [-11.2, -5.4], to: [-7.8, -4.7] },
    { kind: 'graze', at: [-0.6, 2.2], to: [-0.6, 3.8] }, { kind: 'graze', at: [4.6, -9.6], to: [4.6, -11.2] },
    { kind: 'graze', at: [12.4, -6.4], to: [14.0, -6.4] }, { kind: 'graze', at: [-1.0, -5.2], to: [-1.0, -6.8] },
    { kind: 'graze', at: [-12.6, -1.6], to: [-14.2, -1.6] }, { kind: 'graze', at: [9.5, 1.5], to: [11.0, 1.5] }
  ];

  // Расстояние от точки до края ближайшего препятствия (меньше нуля — внутри)
  // и направление от него наружу.
  function nearest(x, z, out) {
    let best = Infinity, nx = 0, nz = 1;
    for (const o of OBSTACLES) {
      let px = o.a[0], pz = o.a[1];
      if (o.b) {
        const ex = o.b[0] - px, ez = o.b[1] - pz;
        const k = Math.max(0, Math.min(1, ((x - px) * ex + (z - pz) * ez) / (ex * ex + ez * ez)));
        px += ex * k; pz += ez * k;
      }
      const dx = x - px, dz = z - pz, len = Math.hypot(dx, dz), d = len - o.r;
      if (d < best) { best = d; nx = len > 1e-6 ? dx / len : 1; nz = len > 1e-6 ? dz / len : 0; }
    }
    if (out) { out.d = best; out.x = nx; out.z = nz; }
    return best;
  }

  // ── то, что видно ────────────────────────────────────────────────────────
  function mulberry(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let x = Math.imul(seed ^ seed >>> 15, 1 | seed);
      x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x;
      return ((x ^ x >>> 14) >>> 0) / 4294967296;
    };
  }

  const mats = {};
  function mat(name, color, rough = 0.85, extra) {
    if (!mats[name]) {
      mats[name] = new T.MeshStandardMaterial(Object.assign({ color, roughness: rough, metalness: 0, envMapIntensity: 0.18 }, extra));
      mats[name].color.convertSRGBToLinear();
    }
    return mats[name];
  }

  function shade(o, cast = true, receive = true) {
    o.traverse(m => { if (m.isMesh) { m.castShadow = cast; m.receiveShadow = receive; } });
    return o;
  }

  // Земля: пятна травы и песка. Рисунок замкнут по краям, чтобы повторяться.
  function groundTexture() {
    const size = 1024, c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d'), rnd = mulberry(20261220);
    g.fillStyle = '#9db45c';
    g.fillRect(0, 0, size, size);
    const blot = (x, y, r, color) => {
      for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
        const grad = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        grad.addColorStop(0, color); grad.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
        g.fillStyle = grad;
        g.beginPath(); g.arc(x + dx, y + dy, r, 0, 2 * PI); g.fill();
      }
    };
    for (let i = 0; i < 70; i++) blot(rnd() * size, rnd() * size, 60 + rnd() * 150, i % 3 ? 'rgba(126,163,74,0.5)' : 'rgba(214,196,128,0.55)');
    for (let i = 0; i < 260; i++) blot(rnd() * size, rnd() * size, 6 + rnd() * 16, i % 2 ? 'rgba(98,140,60,0.5)' : 'rgba(184,196,104,0.5)');
    const tex = new T.CanvasTexture(c);
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.repeat.set(7, 7);
    tex.encoding = T.sRGBEncoding;
    tex.anisotropy = 4;
    return tex;
  }

  function rock(o) {
    const rnd = mulberry(o.seed * 977), g = new T.IcosahedronGeometry(1, 2), p = g.attributes.position;
    // Вершины у икосаэдра продублированы по граням: сдвиг считаем от самой
    // точки, иначе грани разойдутся.
    const bump = v => 0.82 + 0.3 * (0.5 + 0.5 * Math.sin(v.x * 3.1 + o.seed) * Math.cos(v.y * 2.7 - o.seed * 2) * Math.sin(v.z * 3.7 + o.seed * 3));
    const v = new T.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      v.multiplyScalar(bump(v));
      p.setXYZ(i, v.x, v.y * 0.78 + 0.12, v.z);
    }
    g.computeVertexNormals();
    const m = new T.Mesh(g, mat('rock', '#a39a8c', 0.92, { flatShading: true }));
    // Камень чуть уже своей запретной зоны — нос динозавра не утыкается в него.
    m.scale.setScalar(o.r * 0.92);
    m.position.set(o.a[0], o.r * 0.3, o.a[1]);
    m.rotation.y = rnd() * 6.28;
    const group = new T.Group();
    group.add(m);
    // Пара мелких камешков у подножия.
    for (let i = 0; i < 3; i++) {
      const s = new T.Mesh(g, mat('rock'));
      const a = rnd() * 6.28, d = o.r * (0.78 + rnd() * 0.12);
      s.scale.setScalar(o.r * (0.14 + rnd() * 0.1));
      s.position.set(o.a[0] + Math.cos(a) * d, 0.02, o.a[1] + Math.sin(a) * d);
      s.rotation.set(rnd() * 3, rnd() * 3, 0);
      group.add(s);
    }
    return group;
  }

  // Лист пальмы: длинная пластина, выгнутая дугой вниз.
  function frond(length, width) {
    const n = 9, pts = [];
    for (let i = 0; i <= n; i++) { const k = i / n; pts.push([k * length, Math.sin(k * PI) * width * (1 - 0.35 * k)]); }
    for (let i = n; i >= 0; i--) { const k = i / n; pts.push([k * length, -Math.sin(k * PI) * width * (1 - 0.35 * k)]); }
    const g = SpaceModels.blade(pts, 0.05), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = p.getX(i) / length;
      p.setY(i, p.getY(i) + 0.28 * length * Math.sin(k * 1.2) - 0.62 * length * k * k);
    }
    g.computeVertexNormals();
    return g;
  }

  function palm(o) {
    const rnd = mulberry(o.seed * 131), group = new T.Group(), h = o.h;
    const lean = (rnd() - 0.5) * 0.9;
    const rows = [];
    for (let i = 0; i <= 6; i++) {
      const k = i / 6;
      rows.push([k * h, lean * k * k, 0.25 * lean * k, 0.34 - 0.14 * k + (i % 2 ? 0.02 : 0), 0.34 - 0.14 * k + (i % 2 ? 0.02 : 0)]);
    }
    group.add(new T.Mesh(SpaceModels.loft(rows, 'y', 12, [0, 0.6]), mat('trunk', '#8b6a47', 0.95)));
    const crown = new T.Group();
    crown.position.set(lean, h, 0.25 * lean);
    const leaf = frond(3.1, 0.5);
    for (let i = 0; i < 9; i++) {
      const m = new T.Mesh(leaf, mat(i % 2 ? 'frond' : 'frond2', i % 2 ? '#4f9a45' : '#63ad4c', 0.8, { side: T.DoubleSide }));
      m.rotation.set(0, i * 2 * PI / 9 + rnd() * 0.3, (rnd() - 0.5) * 0.25, 'YZX');
      m.scale.setScalar(0.85 + rnd() * 0.3);
      crown.add(m);
    }
    for (let i = 0; i < 3; i++) {
      const nut = new T.Mesh(new T.SphereGeometry(0.2, 10, 8), mat('nut', '#7a5a34', 0.8));
      nut.position.set(Math.cos(i * 2.1) * 0.26, -0.18, Math.sin(i * 2.1) * 0.26);
      crown.add(nut);
    }
    group.add(crown);
    group.position.set(o.a[0], 0, o.a[1]);
    group.userData.crown = crown;
    return group;
  }

  // Саговник: бочонок-ствол и розетка листьев.
  function cycad(o) {
    const rnd = mulberry(o.seed * 71), group = new T.Group();
    group.add(new T.Mesh(SpaceModels.loft([[0, 0, 0, 0.5, 0.5], [0.5, 0, 0, 0.56, 0.56], [1.1, 0, 0, 0.4, 0.4]], 'y', 12, [0, 0.7]), mat('trunk')));
    const leaf = frond(2.0, 0.36);
    for (let i = 0; i < 10; i++) {
      const m = new T.Mesh(leaf, mat(i % 2 ? 'frond' : 'frond2'));
      m.position.y = 1.2;
      m.rotation.set(0, i * 2 * PI / 10 + rnd() * 0.3, 0.5 + rnd() * 0.25, 'YZX');
      group.add(m);
    }
    group.position.set(o.a[0], 0, o.a[1]);
    return group;
  }

  function pond(o) {
    const group = new T.Group();
    const cx = (o.a[0] + o.b[0]) / 2, cz = (o.a[1] + o.b[1]) / 2;
    const half = Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]) / 2;
    const angle = Math.atan2(o.b[1] - o.a[1], o.b[0] - o.a[0]);
    const oval = (rx, rz, y, m) => {
      const mesh = new T.Mesh(new T.CircleGeometry(1, 48), m);
      mesh.rotation.x = -PI / 2;
      mesh.scale.set(rx, rz, 1);
      mesh.position.y = y;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    // Берег шире запретной зоны не делаем: вода — это и есть препятствие.
    oval(half + o.r - 0.1, o.r - 0.1, 0.012, mat('shore', '#d8c48c', 0.95));
    const water = oval(half + o.r - 0.45, o.r - 0.45, 0.03, mat('water', '#3f9fd0', 0.12, { envMapIntensity: 1.3, metalness: 0.1 }));
    oval((half + o.r) * 0.5, o.r * 0.42, 0.036, mat('deep', '#2f7fb8', 0.1, { envMapIntensity: 1.3, transparent: true, opacity: 0.7 }));
    const rnd = mulberry(42);
    for (let i = 0; i < 5; i++) {
      const pad = new T.Mesh(new T.CircleGeometry(0.24 + rnd() * 0.12, 14, 0.4, 5.6), mat('lily', '#58a84a', 0.7));
      const a = rnd() * 6.28, d = 0.25 + rnd() * 0.5;
      pad.rotation.set(-PI / 2, 0, rnd() * 6.28);
      pad.position.set(Math.cos(a) * d * (half + o.r - 0.9), 0.045, Math.sin(a) * d * (o.r - 0.9));
      group.add(pad);
    }
    // Камыши по дальнему берегу.
    for (let i = 0; i < 9; i++) {
      const a = PI * (1.1 + 0.8 * i / 8), reed = new T.Mesh(new T.CylinderGeometry(0.02, 0.035, 1.1 + rnd() * 0.7, 5), mat('reed', '#6f9a3f', 0.9));
      reed.position.set(Math.cos(a) * (half + o.r - 0.3), 0.6, Math.sin(a) * (o.r - 0.3));
      reed.rotation.z = (rnd() - 0.5) * 0.25;
      reed.castShadow = true;
      group.add(reed);
    }
    group.position.set(cx, 0, cz);
    group.rotation.y = -angle;
    group.userData.water = water;
    return group;
  }

  function log(o) {
    const group = new T.Group();
    const len = Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]) + o.r * 1.3, r = o.r * 0.82;
    const trunk = new T.Mesh(new T.CylinderGeometry(r, r * 1.08, len, 14), mat('bark', '#7d5a3c', 0.95));
    trunk.rotation.z = PI / 2;
    group.add(trunk);
    for (const s of [-1, 1]) {
      const cut = new T.Mesh(new T.CircleGeometry(r * (s < 0 ? 1.06 : 0.98), 14), mat('cut', '#d9b98a', 0.9));
      cut.position.x = s * (len / 2 + 0.003);
      cut.rotation.y = s * PI / 2;
      group.add(cut);
    }
    const knot = new T.Mesh(new T.CylinderGeometry(r * 0.32, r * 0.4, r * 1.5, 8), mat('bark'));
    knot.position.set(len * 0.18, r * 0.8, 0);
    knot.rotation.z = -0.5;
    group.add(knot);
    group.position.set((o.a[0] + o.b[0]) / 2, r * 0.92, (o.a[1] + o.b[1]) / 2);
    group.rotation.y = -Math.atan2(o.b[1] - o.a[1], o.b[0] - o.a[0]);
    return group;
  }

  function nest(o) {
    const group = new T.Group(), rnd = mulberry(5);
    const ring = new T.Mesh(new T.TorusGeometry(o.r * 0.68, o.r * 0.24, 8, 22), mat('twigs', '#8a6a3e', 0.95, { flatShading: true }));
    ring.rotation.x = PI / 2;
    ring.position.y = o.r * 0.18;
    group.add(ring);
    const floor = new T.Mesh(new T.CircleGeometry(o.r * 0.7, 18), mat('straw', '#c9a968', 0.95));
    floor.rotation.x = -PI / 2;
    floor.position.y = 0.06;
    group.add(floor);
    for (let i = 0; i < 4; i++) {
      const egg = new T.Mesh(new T.SphereGeometry(0.2, 14, 10), mat('egg', '#f4ecd6', 0.5, { envMapIntensity: 0.4 }));
      egg.scale.set(1, 1.3, 1);
      egg.position.set(Math.cos(i * 1.6) * 0.26, 0.3, Math.sin(i * 1.6) * 0.26);
      egg.rotation.set((rnd() - 0.5) * 0.6, 0, (rnd() - 0.5) * 0.6);
      group.add(egg);
    }
    group.position.set(o.a[0], 0, o.a[1]);
    return group;
  }

  function bones(o) {
    const group = new T.Group(), bone = mat('bone', '#efe7d2', 0.7);
    for (let i = 0; i < 5; i++) {
      const rib = new T.Mesh(new T.TorusGeometry(0.62 - i * 0.05, 0.05, 6, 14, PI), bone);
      rib.position.set(0, 0, (i - 2) * 0.34);
      group.add(rib);
    }
    const spine = new T.Mesh(new T.CylinderGeometry(0.07, 0.07, 1.9, 8), bone);
    spine.rotation.x = PI / 2;
    spine.position.y = 0.6;
    group.add(spine);
    const skull = new T.Mesh(new T.SphereGeometry(0.3, 12, 10), bone);
    skull.scale.set(0.8, 0.75, 1.3);
    skull.position.set(0.1, 0.24, 1.25);
    group.add(skull);
    group.position.set(o.a[0], 0, o.a[1]);
    group.rotation.y = 0.7;
    return group;
  }

  const makers = { rock, palm, cycad, pond, log, nest, bones };

  // Небо куполом: от тёплой дымки у горизонта к синеве.
  function sky() {
    const g = new T.SphereGeometry(190, 32, 16);
    const m = new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying float h; void main() { h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: [
        'varying float h;',
        'void main() {',
        '  vec3 low = vec3(0.985, 0.90, 0.70), mid = vec3(0.62, 0.84, 0.95), top = vec3(0.25, 0.60, 0.90);',
        '  float k = clamp(h, 0., 1.);',
        '  vec3 c = mix(low, mid, smoothstep(0., 0.16, k));',
        '  c = mix(c, top, smoothstep(0.12, 0.6, k));',
        '  gl_FragColor = vec4(c, 1.);',
        '}'
      ].join('\n')
    });
    const dome = new T.Mesh(g, m);
    dome.renderOrder = -10;
    return dome;
  }

  // Мягкое пятно: облака, дым вулкана и тени-подложки.
  let puffMap;
  function puffTexture() {
    if (puffMap) return puffMap;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d'), grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return (puffMap = new T.CanvasTexture(c));
  }

  function farPlan(scene) {
    const group = new T.Group(), rnd = mulberry(77);
    // Гряда гор по горизонту: конусы с туманом по дальности.
    const far = (color) => { const m = new T.MeshBasicMaterial({ color, fog: false }); m.color.convertSRGBToLinear(); return m; };
    for (let i = 0; i < 16; i++) {
      const x = -150 + i * 20 + rnd() * 12, h = 12 + rnd() * 20, z = -120 - rnd() * 25;
      const m = new T.Mesh(new T.ConeGeometry(h * (1.1 + rnd() * 0.5), h, 7), far(i % 2 ? '#9fc3cf' : '#aecdd3'));
      m.position.set(x, h / 2 - 1, z);
      m.rotation.y = rnd() * 3;
      group.add(m);
    }
    // Вулкан: усечённый конус с жерлом и столбом дыма.
    const volcano = new T.Group();
    const cone = new T.Mesh(new T.CylinderGeometry(3.4, 21, 19, 18, 1, true), far('#8b7f86'));
    cone.position.y = 9.5;
    volcano.add(cone);
    const ash = new T.Mesh(new T.CylinderGeometry(3.5, 7.2, 4, 18, 1, true), far('#6f6168'));
    ash.position.y = 17.05;
    volcano.add(ash);
    // Жерло светится: край видно снизу как рыжую кромку.
    const lava = new T.Mesh(new T.CylinderGeometry(3.3, 3.5, 0.7, 18), far('#ff8a3c'));
    lava.position.y = 19.1;
    volcano.add(lava);
    const smoke = [];
    for (let i = 0; i < 7; i++) {
      const s = new T.Sprite(new T.SpriteMaterial({ map: puffTexture(), color: 0xfff4e6, transparent: true, depthWrite: false, fog: false }));
      volcano.add(s);
      smoke.push(s);
    }
    volcano.position.set(-34, -1, -105);
    group.add(volcano);
    // Облака.
    const clouds = [];
    for (let i = 0; i < 7; i++) {
      const c = new T.Sprite(new T.SpriteMaterial({ map: puffTexture(), color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
      c.scale.set(34 + rnd() * 30, 9 + rnd() * 6, 1);
      c.position.set(-150 + rnd() * 300, 38 + rnd() * 26, -140);
      c.userData.drift = 0.25 + rnd() * 0.35;
      group.add(c);
      clouds.push(c);
    }
    // Дальние заросли за ареной: пальмы и кусты без теней.
    const leaf = frond(3.1, 0.5);
    for (let i = 0; i < 26; i++) {
      const x = -46 + i * 3.7 + rnd() * 2.5, z = -19 - rnd() * 16;
      if (Math.abs(x) < 5 && z > -24) continue;
      const tree = new T.Group(), h = 5 + rnd() * 4;
      const trunk = new T.Mesh(new T.CylinderGeometry(0.16, 0.3, h, 7), mat('trunk'));
      trunk.position.y = h / 2;
      tree.add(trunk);
      for (let k = 0; k < 7; k++) {
        const m = new T.Mesh(leaf, mat(k % 2 ? 'frond' : 'frond2'));
        m.position.y = h;
        m.rotation.set(0, k * 0.9 + rnd(), 0, 'YZX');
        tree.add(m);
      }
      tree.position.set(x, 0, z);
      group.add(tree);
    }
    for (let i = 0; i < 34; i++) {
      const bush = new T.Mesh(new T.IcosahedronGeometry(1, 1), mat(i % 2 ? 'bush' : 'bush2', i % 2 ? '#5f9d48' : '#74ad52', 0.9, { flatShading: true }));
      const s = 1.2 + rnd() * 1.8;
      bush.scale.set(s * 1.5, s, s * 1.2);
      bush.position.set(-52 + rnd() * 104, s * 0.3, -17 - rnd() * 22);
      group.add(bush);
    }
    scene.add(group);
    return { smoke, clouds };
  }

  // Низкая зелень на арене — папоротники и трава. Это не препятствия:
  // они не выше щиколотки, динозавры идут прямо по ним.
  function meadow(scene) {
    const rnd = mulberry(909), group = new T.Group();
    const blade = SpaceModels.blade([[0, -0.05], [0.25, -0.07], [0.6, 0], [0.25, 0.07], [0, 0.05]], 0.02);
    const fern = new T.Group();
    for (let i = 0; i < 7; i++) {
      const m = new T.Mesh(blade, mat('fern', '#3f8f3f', 0.85, { side: T.DoubleSide }));
      m.rotation.set(0, i * 0.9, 0.32, 'YZX');
      fern.add(m);
    }
    for (let i = 0; i < 90; i++) {
      const x = -17 + rnd() * 34, z = -13 + rnd() * 21;
      if (nearest(x, z) < 0.25) continue;
      const f = fern.clone();
      f.position.set(x, 0.02, z);
      f.scale.setScalar(0.5 + rnd() * 0.5);
      f.rotation.y = rnd() * 6.28;
      group.add(f);
    }
    // Цветы у мест, где пасутся.
    for (const spot of SPOTS) {
      if (spot.kind !== 'graze') continue;
      for (let i = 0; i < 9; i++) {
        const x = spot.to[0] + (rnd() - 0.5) * 2.6, z = spot.to[1] + (rnd() - 0.5) * 2;
        if (nearest(x, z) < 0.2) continue;
        const f = fern.clone();
        f.position.set(x, 0.02, z);
        f.scale.setScalar(0.8 + rnd() * 0.5);
        f.rotation.y = rnd() * 6.28;
        group.add(f);
        const bud = new T.Mesh(new T.SphereGeometry(0.09, 8, 6), mat(i % 2 ? 'bud' : 'bud2', i % 2 ? '#ff7fa8' : '#ffd84a', 0.6));
        bud.position.set(x, 0.16, z);
        group.add(bud);
      }
    }
    shade(group, false, true);
    scene.add(group);
  }

  function build(scene, renderer) {
    scene.environment = SpaceModels.environment(renderer);
    renderer.toneMappingExposure = 0.9;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    scene.fog = new T.Fog(new T.Color('#f1e3bd').convertSRGBToLinear(), 34, 150);
    scene.background = new T.Color('#9fd3ee').convertSRGBToLinear();
    scene.add(sky());

    scene.add(new T.HemisphereLight(0xeaf6ff, 0xb9a36a, 1.05));
    const sun = new T.DirectionalLight(0xfff0d2, 2.6);
    sun.position.set(-14, 22, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const cam = sun.shadow.camera;
    cam.left = -24; cam.right = 24; cam.top = 22; cam.bottom = -16; cam.near = 4; cam.far = 70;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
    scene.add(sun, sun.target);
    sun.target.position.set(0, 0, -3);

    const ground = new T.Mesh(new T.PlaneGeometry(420, 420),
      new T.MeshStandardMaterial({ map: groundTexture(), roughness: 1, metalness: 0, envMapIntensity: 0.1 }));
    ground.material.map.repeat.set(26, 26);
    ground.rotation.x = -PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    const palms = [];
    let water = null;
    for (const o of OBSTACLES) {
      const node = makers[o.kind](o);
      shade(node, o.kind !== 'pond');
      scene.add(node);
      if (node.userData.crown) palms.push(node.userData.crown);
      if (node.userData.water) water = node.userData.water;
    }
    meadow(scene);
    const far = farPlan(scene);

    // Время сворачиваем в фазы здесь, в JS: шейдерам и спрайтам не нужен
    // растущий счётчик.
    function update(t) {
      palms.forEach((crown, i) => {
        crown.rotation.z = 0.035 * Math.sin(t * 0.7 + i * 2.1);
        crown.rotation.x = 0.03 * Math.sin(t * 0.53 + i);
      });
      far.smoke.forEach((s, i) => {
        const life = (t * 0.045 + i / far.smoke.length) % 1;
        s.position.set(life * life * 14 + Math.sin(i * 3.3) * 1.2, 20.5 + life * 22, 0);
        const size = 6 + life * 17;
        s.scale.set(size, size, 1);
        s.material.opacity = 0.75 * Math.sin(life * PI) * (1 - 0.3 * life);
      });
      far.clouds.forEach(c => {
        c.position.x += c.userData.drift * 0.016;
        if (c.position.x > 170) c.position.x = -170;
      });
      if (water) water.material.envMapIntensity = 1.2 + 0.25 * Math.sin(t * 0.9);
    }
    return { update, sun };
  }

  // Камера смотрит на долину сверху-спереди: внизу кадра — передний край
  // поля, выше — дальние заросли, горы и небо. На узком экране (телефон
  // стоймя) раскрываем угол, иначе поле сжимается в коридор шириной с одного
  // динозавра.
  function aim(camera, aspect) {
    camera.aspect = aspect;
    camera.fov = 2 * Math.atan(Math.min(0.65, Math.max(0.364, 0.34 / aspect))) * 180 / PI;
    camera.position.set(0, 9, 20);
    camera.lookAt(0, 1.5, -10);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  window.DinoLand = {
    OBSTACLES, SPOTS, nearest, build, aim, puffTexture,
    // Арена с запасом: сетка дорог покрывает её целиком (см. walk.js).
    X_HALF: 16, Z_FAR: -12, Z_NEAR: 8
  };
})();
