// Игрушки, которые строятся кодом: космос (здесь и в extra.js), лес
// (assets/forest/models.js) и динозавры (assets/dino/models.js). Сцена,
// миниатюры, съёмка и печать используют одну геометрию. Нос смотрит по +Z,
// верх +Y. Положение листа фиксируем ДО анимации.
(function () {
  'use strict';
  const T = THREE, PI = Math.PI;
  const builders = Object.create(null), templates = Object.create(null);
  const colors = {
    ivory: '#fff2d6', gold: '#ffb440', teal: '#06b9c9', red: '#fa3934',
    navy: '#152847', glass: '#0a285d', chrome: '#bed8e8', cyan: '#7cffff',
    amber: '#ffe492', purple: '#8552df', pink: '#ff779d', blue: '#2456cd', rubber: '#293454'
  };
  const materials = new Map();
  // Цвет из таблицы — строка (эмаль космоса) или {color, rough, metal, env,
  // glow}: так другие миры задают матовую кожу и светящиеся детали.
  function material(key) {
    if (materials.has(key)) return materials.get(key);
    const color = key.replace(/^paint:/, '');
    const own = typeof colors[color] === 'object' ? colors[color] : null;
    const metal = color === 'gold' || color === 'chrome';
    const glass = color === 'glass', lamp = color === 'cyan' || color === 'amber';
    const m = new T.MeshStandardMaterial({
      color: own ? own.color : colors[color] || color, name: key,
      roughness: own ? own.rough : glass ? 0.14 : metal ? 0.27 : color === 'rubber' ? 0.64 : 0.34,
      metalness: own ? own.metal || 0 : metal ? 0.58 : glass ? 0.28 : 0.045,
      envMapIntensity: own ? own.env : glass ? 1.4 : metal ? 1.05 : 0.43
    });
    m.color.convertSRGBToLinear();
    if (lamp || (own && own.glow)) m.emissive.copy(m.color).multiplyScalar(own ? own.glow : 1.3);
    if (own && own.alpha) { m.transparent = true; m.opacity = own.alpha; }
    materials.set(key, m);
    return m;
  }

  // Скругление настоящей геометрией, чтобы мягкий блик шёл и по ребру.
  function roundedBox(w, h, d, r) {
    if (!r) return new T.BoxGeometry(w, h, d);
    r = Math.min(r, w / 2, h / 2, d / 2);
    const g = new T.BoxGeometry(1, 1, 1, 5, 5, 5);
    const p = g.attributes.position, n = g.attributes.normal;
    const inside = new T.Vector3(w / 2 - r, h / 2 - r, d / 2 - r);
    const v = new T.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      v.set(...v.toArray().map(a => Math.sign(a) * Math.max(0, Math.abs(a) - 0.100001))).normalize();
      n.setXYZ(i, v.x, v.y, v.z);
      p.setXYZ(i, Math.sign(p.getX(i)) * inside.x + v.x * r,
        Math.sign(p.getY(i)) * inside.y + v.y * r, Math.sign(p.getZ(i)) * inside.z + v.z * r);
    }
    return g;
  }

  // Тело по сечениям-эллипсам вдоль оси: rows = [t, c1, c2, r1, r2] — место
  // на оси, центр и полуоси сечения. Для оси 'z' поперечные оси x и y, для
  // 'y' — x и z. Между сечениями идёт сплайн, торцы скругляются сами
  // (caps — длина скругления в долях радиуса, 0 — плоский срез).
  function loft(rows, axis = 'z', sides = 20, caps = [0.8, 0.8]) {
    const at = i => rows[Math.max(0, Math.min(rows.length - 1, i))];
    const spline = (a, b, c, d, u) => 0.5 * (2 * b + (c - a) * u +
      (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);
    const rings = [];
    for (let i = 0; i < rows.length - 1; i++) {
      for (let k = 0; k < 4; k++) {
        const u = k / 4, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        rings.push(b.map((_, n) => n ? spline(a[n], b[n], c[n], d[n], u) : b[0] + (c[0] - b[0]) * u));
      }
    }
    rings.push(rows[rows.length - 1].slice());
    // Скругление: четверть эллипса за крайним сечением.
    for (const end of [0, 1]) {
      const r = end ? rings[rings.length - 1] : rings[0], len = caps[end] * Math.min(r[3], r[4]);
      if (!(len > 0)) continue;
      for (let k = 1; k <= 4; k++) {
        const a = k * PI / 8.2, ring = [r[0] + (end ? len : -len) * Math.sin(a), r[1], r[2], r[3] * Math.cos(a), r[4] * Math.cos(a)];
        if (end) rings.push(ring); else rings.unshift(ring);
      }
    }
    const pos = [], index = [], z = axis === 'z';
    for (const [t, c1, c2, r1, r2] of rings) {
      for (let j = 0; j < sides; j++) {
        const a = 2 * PI * j / sides, p = c1 + Math.max(0, r1) * Math.cos(a), q = c2 + Math.max(0, r2) * Math.sin(a);
        if (z) pos.push(p, q, t); else pos.push(p, t, q);
      }
    }
    for (let i = 1; i < rings.length; i++) {
      for (let j = 0; j < sides; j++) {
        const u = (i - 1) * sides + j, v = (i - 1) * sides + (j + 1) % sides;
        if (z) index.push(u, v, v + sides, u, v + sides, u + sides);
        else index.push(u, v + sides, v, u, u + sides, v + sides);
      }
    }
    // Полюса закрывают торцы веером.
    const last = (rings.length - 1) * sides;
    for (const [ring, start, flip] of [[rings[0], 0, !z], [rings[rings.length - 1], last, z]]) {
      const pole = pos.length / 3;
      if (z) pos.push(ring[1], ring[2], ring[0]); else pos.push(ring[1], ring[0], ring[2]);
      for (let j = 0; j < sides; j++) {
        const u = start + j, v = start + (j + 1) % sides;
        if (flip) index.push(pole, u, v); else index.push(pole, v, u);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }

  // Плоская пластина по контуру в плоскости XZ (крыло, гребень): outline —
  // точки [x, z] по кругу, край сглаживается сплайном. Толщина — по Y.
  function blade(outline, thickness = 0.03) {
    const curve = new T.CatmullRomCurve3(outline.map(([x, z]) => new T.Vector3(x, z, 0)), true, 'catmullrom', 0.5);
    const shape = new T.Shape(curve.getPoints(outline.length * 6).map(p => new T.Vector2(p.x, p.y)));
    const bevel = thickness * 0.3;
    const g = new T.ExtrudeGeometry(shape, {
      depth: thickness - 2 * bevel, curveSegments: 1, bevelEnabled: true,
      bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1
    });
    g.rotateX(PI / 2);
    g.translate(0, thickness / 2 - bevel, 0);
    g.deleteAttribute('uv');
    return g;
  }

  function toolkit(root) {
    function add(parent, o, x = 0, y = 0, z = 0) {
      o.position.set(x, y, z);
      parent.add(o);
      return o;
    }
    function group(parent, name, x, y, z) {
      const g = new T.Group();
      g.name = name;
      return add(parent, g, x, y, z);
    }
    function mesh(parent, geo, mat, x, y, z) {
      return add(parent, new T.Mesh(geo, material(mat)), x, y, z);
    }
    function ball(parent, mat, x, y, z, rx, ry = rx, rz = rx) {
      const n = Math.max(rx, ry, rz) > 0.24 ? 28 : rx > 0.08 ? 16 : 10;
      return mesh(parent, new T.SphereGeometry(1, n, Math.ceil(n / 2)).scale(rx, ry, rz), mat, x, y, z);
    }
    function box(parent, mat, x, y, z, w, h, d, r) {
      return mesh(parent, roundedBox(w, h, d, r), mat, x, y, z);
    }
    function tube(parent, mat, x, y, z, top, bottom, h) {
      return mesh(parent, new T.CylinderGeometry(top, bottom, h, top > 0.14 ? 32 : 16), mat, x, y, z);
    }
    function ring(parent, mat, x, y, z, r, thickness) {
      return mesh(parent, new T.TorusGeometry(r, thickness, 8, r > 0.12 ? 32 : 20), mat, x, y, z);
    }
    function rod(parent, mat, a, end, r) {
      const p = new T.Vector3(...a), dir = new T.Vector3(...end).sub(p);
      p.addScaledVector(dir, 0.5);
      const o = mesh(parent, new T.CylinderGeometry(r, r, dir.length(), 10), mat, p.x, p.y, p.z);
      o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
      return o;
    }
    return { root, group, mesh, ball, box, tube, ring, rod, loft, blade };
  }

  // Соседние неподвижные детали одного материала рисуем за один вызов.
  // Группы с подвижными частями и точками установки двигателей сохраняем.
  function batch(parent) {
    const buckets = new Map();
    for (const o of parent.children.slice()) {
      if (!o.isMesh) { batch(o); continue; }
      if (!buckets.has(o.material)) buckets.set(o.material, []);
      buckets.get(o.material).push(o);
    }
    for (const [mat, objects] of buckets) {
      if (objects.length === 1) continue;
      const size = objects.reduce((n, o) => n + o.geometry.attributes.position.count * 3, 0);
      const pos = new Float32Array(size), normal = new Float32Array(size), indices = [];
      let start = 0;
      for (const o of objects) {
        o.updateMatrix();
        const geo = o.geometry.clone().applyMatrix4(o.matrix);
        const count = geo.attributes.position.count;
        pos.set(geo.attributes.position.array, start * 3);
        normal.set(geo.attributes.normal.array, start * 3);
        const idx = geo.index;
        for (let j = 0; j < (idx ? idx.count : count); j++) indices.push(start + (idx ? idx.getX(j) : j));
        start += count;
        parent.remove(o);
      }
      const merged = new T.BufferGeometry();
      merged.setAttribute('position', new T.BufferAttribute(pos, 3));
      merged.setAttribute('normal', new T.BufferAttribute(normal, 3));
      merged.setIndex(indices);
      parent.add(new T.Mesh(merged, mat));
    }
  }

  // Мягкие отражения студийных окон на стёклах и эмали. Окружение строится
  // один раз на рендерер и не меняется вместе с картинкой звёздного неба.
  const environments = new WeakMap();
  function environment(renderer) {
    renderer.physicallyCorrectLights = true;
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.81;
    if (!environments.has(renderer)) {
      const studio = new T.Scene();
      studio.background = new T.Color(0x54637e).convertSRGBToLinear();
      const panel = new T.PlaneGeometry(1, 1);
      for (const [x, y, z, w, h, power] of [
        [-4, 5, 2, 4, 3, 5], [4, 2, 1, 1.6, 5, 3], [0, 3, -4, 7, 2, 6], [0, -4, 0, 6, 5, 0.38]
      ]) {
        const m = new T.MeshBasicMaterial();
        m.color.setScalar(power);
        const o = new T.Mesh(panel, m);
        o.scale.set(w, h, 1);
        o.position.set(x, y, z);
        o.lookAt(0, 0, 0);
        studio.add(o);
      }
      const pmrem = new T.PMREMGenerator(renderer);
      const target = pmrem.fromScene(studio, 0.025);
      pmrem.dispose();
      panel.dispose();
      studio.children.forEach(o => o.material.dispose());
      environments.set(renderer, target);
    }
    return environments.get(renderer).texture;
  }

  function light(scene, renderer) {
    scene.environment = environment(renderer);
    scene.add(new T.HemisphereLight(0xfffaff, 0x9eb7ed, 0.78));
    const sun = new T.DirectionalLight(0xfff3dd, 1.42);
    sun.position.set(-4, 6, 5);
    const edge = new T.DirectionalLight(0x81dfff, 2.1);
    edge.position.set(3, 2, -4);
    scene.add(sun, edge);
  }

  // Иллюминаторы, в которые садится пилот (фото лица). c — центр стеклянного
  // эллипсоида, r — его полуоси, p — куда смотрит окно, up — где у лица верх,
  // a — угол раскрыва. Фото ложится на стекло куполом, а не плоской наклейкой.
  const windows = Object.create(null);
  const turnA = new T.Vector3(), turnB = new T.Vector3();
  function faceCap(w) {
    const p = new T.Vector3(...w.p).normalize(), e2 = new T.Vector3(...w.up).normalize();
    const e1 = new T.Vector3().crossVectors(e2, p), d = new T.Vector3();
    const rings = 10, sides = 36, pos = [], uv = [], index = [];
    for (let i = 0; i <= rings; i++) {
      for (let j = 0; j < sides; j++) {
        const rho = i / rings, phi = 2 * PI * j / sides, theta = rho * w.a;
        const x = Math.cos(phi), y = Math.sin(phi);
        d.copy(p).multiplyScalar(Math.cos(theta))
          .addScaledVector(e1, Math.sin(theta) * x).addScaledVector(e2, Math.sin(theta) * y);
        const r = 1.02 / Math.hypot(d.x / w.r[0], d.y / w.r[1], d.z / w.r[2]);
        pos.push(w.c[0] + d.x * r, w.c[1] + d.y * r, w.c[2] + d.z * r);
        uv.push(0.5 + 0.5 * rho * x, 0.5 + 0.5 * rho * y);
        if (!i) continue;
        const a = (i - 1) * sides + j, b = (i - 1) * sides + (j + 1) % sides;
        index.push(a, b + sides, b, a, a + sides, b + sides);   // лицом наружу
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    // turn: окно видно сверху, и пилот поворачивает голову к зрителю (см. turn()).
    if (w.turn) g.userData = { e1: e1.toArray(), e2: e2.toArray() };
    return g;
  }

  const projection = { shuttle: 'top', orbiter: 'front' };
  // Вид сверху на листе зеркален тому, что видит зритель, глядящий на спинку
  // носом вверх. Насекомым леса развёртку зеркалим (сами они симметричны),
  // и рисунок в сцене лежит как на бумаге: левое крыло слева.
  const mirrored = Object.create(null);
  function build(name) {
    const root = new T.Group(), model = new T.Group();
    const animate = builders[name](toolkit(model));
    batch(model);
    root.add(model);
    const bounds = new T.Box3().setFromObject(model);
    const span = bounds.getSize(new T.Vector3());
    const scale = 2 / Math.max(span.x, span.y, span.z);
    model.scale.setScalar(scale);
    model.position.copy(bounds.getCenter(new T.Vector3())).multiplyScalar(-scale);
    PaintedUV.applyPlanar(root, projection[name] || 'side');
    if (mirrored[name]) {
      root.traverse(o => {
        if (!o.isMesh) return;
        const uv = o.geometry.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
      });
    }
    return { root, animate, faces: (windows[name] || []).map(faceCap) };
  }

  function create(name, texture) {
    const tpl = templates[name] || (templates[name] = build(name));
    const root = tpl.root.clone(true), parts = Object.create(null);
    let paint = null, pilot = null;
    const body = root.children[0], pilotMeshes = [];
    root.traverse(o => {
      if (o.name) parts[o.name] = o;
      if (!texture || !o.isMesh || !o.material.name.startsWith('paint:')) return;
      if (!paint) paint = new T.MeshStandardMaterial({
        map: texture, roughness: 0.48, metalness: 0.015, envMapIntensity: 0.36
      });
      o.material = paint;
    });
    return {
      root, parts,
      update(t) { if (tpl.animate) tpl.animate(parts, t); },
      // Шаттл показывает кабину сверху и летит то влево, то вправо: с
      // неподвижным фото лицо лежало бы боком. Поэтому пилот «поворачивает
      // голову» — фото крутится в окне так, чтобы макушка смотрела вверх.
      turn() {
        if (!pilot) return;
        for (const m of pilotMeshes) {
          const axes = m.geometry.userData;
          if (!axes.e1) continue;
          root.updateMatrixWorld(true);
          const right = turnA.fromArray(axes.e1).transformDirection(m.matrixWorld);
          const up = turnB.fromArray(axes.e2).transformDirection(m.matrixWorld);
          pilot.map.center.set(0.5, 0.5);
          pilot.map.rotation = -Math.atan2(right.y, up.y);
        }
      },
      // Фото пилота в иллюминаторах; null — убрать. Немного светится само,
      // чтобы лицо читалось и на теневой стороне корабля.
      face(photo) {
        pilotMeshes.splice(0).forEach(m => body.remove(m));
        if (pilot) { pilot.map.dispose(); pilot.dispose(); pilot = null; }
        if (!photo) return;
        photo.encoding = T.sRGBEncoding;
        pilot = new T.MeshStandardMaterial({
          map: photo, emissiveMap: photo, emissive: 0xffffff, emissiveIntensity: 0.3,
          roughness: 0.3, metalness: 0, envMapIntensity: 0.5
        });
        for (const cap of tpl.faces) {
          const m = new T.Mesh(cap, pilot);
          pilotMeshes.push(m);
          body.add(m);
        }
      },
      dispose() {
        // Геометрия и штатные материалы общие для всех экземпляров.
        if (pilot) { pilot.map.dispose(); pilot.dispose(); }
        if (paint) paint.dispose();
        if (texture) texture.dispose();
      }
    };
  }

  // Камера смотрит с +Z. На карточке видны и рисунок, и глубина модели.
  const poses = {
    nova: [0.09, 1.23, 0.48], shuttle: [0.79, 2.37, 0.05],
    orbiter: [0.13, -0.29, -0.15], saucer: [0.34, 0.35, -0.12],
    station: [0.28, 0.85, 0.22]
  };
  function pose(root, name, t = 0) {
    const [pitch, yaw, roll] = poses[name];
    root.rotation.set(pitch + Math.sin(t * 0.8) * 0.08, yaw + Math.sin(t * 0.65) * 0.32, roll, 'ZXY');
  }

  // Поперечные эллипсы крыла: расстояние от оси X, центр по Z,
  // половина хорды и толщина. Скругление идёт по всему краю, включая кончик.
  function wing(rows) {
    const points = [], indices = [], sides = 20;
    for (let i = 0; i < rows.length; i++) {
      const [x, z, chord, height] = rows[i];
      for (let j = 0; j < sides; j++) {
        const a = 2 * PI * j / sides;
        points.push(x, height * Math.cos(a), z + chord * Math.sin(a));
        if (!i) continue;
        const u = (i - 1) * sides + j, v = (i - 1) * sides + (j + 1) % sides;
        indices.push(u, v, v + sides, u, v + sides, u + sides);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(points, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }

  function hull(b, mat, profile) {
    const curve = new T.LatheGeometry(profile.map(p => new T.Vector2(...p)), 36);
    const o = b.mesh(b.root, curve, mat);
    o.rotation.x = PI / 2;
    return o;
  }

  function engine(b, x, y, z, r, name, warm) {
    const { root, ring, tube, ball, group } = b;
    tube(root, 'teal', x, y, z + 0.53 * r, 1.12 * r, r, 1.15 * r).rotation.x = PI / 2;
    ring(root, 'gold', x, y, z, r * 0.91, r * 0.11);
    ring(root, 'navy', x, y, z, r * 0.74, r * 0.12);
    ball(root, warm ? 'amber' : 'cyan', x, y, z, 0.68 * r, 0.68 * r, r * 0.21);
    group(root, name, x, y, z - r * 0.16);
  }

  function nova(b) {
    const { root, mesh, ring, ball } = b;
    hull(b, 'paint:ivory', [
      [0, -0.83], [0.24, -0.83], [0.286, -0.805], [0.33, -0.74],
      [0.392, -0.56], [0.445, -0.32], [0.464, -0.1], [0.465, 0.08],
      [0.455, 0.26], [0.425, 0.44], [0.387, 0.57], [0, 0.57]
    ]);
    hull(b, 'red', [
      [0.39, 0.55], [0.378, 0.62], [0.336, 0.73], [0.286, 0.82],
      [0.226, 0.9], [0.164, 0.96], [0.098, 1.003], [0.05, 1.02], [0, 1.026]
    ]);
    ring(root, 'gold', 0, 0, 0.564, 0.385, 0.029);
    ring(root, 'gold', 0, 0, -0.784, 0.285, 0.026);
    for (let i = 0; i < 12; i++) {
      const a = i * PI / 6;
      ball(root, 'gold', Math.cos(a) * 0.421, Math.sin(a) * 0.421, 0.465, 0.017);
    }
    for (const sign of [-1, 1]) {
      ball(root, 'gold', sign * 0.405, 0, 0.093, 0.104, 0.251, 0.251);
      ring(root, 'gold', sign * 0.464, 0, 0.093, 0.209, 0.037).rotation.y = PI / 2;
      ball(root, 'glass', sign * 0.481, 0, 0.093, 0.105, 0.189, 0.189);
    }
    for (let k = 0; k < 4; k++) {
      mesh(root, wing([
        [0.24, -0.51, 0.24, 0.05], [0.34, -0.5, 0.33, 0.088],
        [0.43, -0.556, 0.341, 0.092], [0.54, -0.64, 0.308, 0.086],
        [0.64, -0.74, 0.242, 0.075], [0.714, -0.837, 0.161, 0.059],
        [0.751, -0.913, 0.084, 0.037], [0.765, -0.966, 0, 0]
      ]), 'red').rotation.z = k * PI / 2;
    }
    engine(b, 0, 0, -1.032, 0.245, 'jet1', true);
  }

  function shuttle(b) {
    const { root, mesh, ball } = b;
    const plan = [
      [0.03, -0.04, 0.76, 0.135], [0.25, -0.04, 0.729, 0.127],
      [0.41, -0.067, 0.654, 0.116], [0.57, -0.128, 0.555, 0.103],
      [0.78, -0.241, 0.427, 0.087], [0.96, -0.36, 0.322, 0.069],
      [1.09, -0.443, 0.23, 0.054], [1.16, -0.488, 0.154, 0.044],
      [1.19, -0.506, 0.09, 0.03], [1.2, -0.51, 0, 0]
    ];
    for (const s of [-1, 1]) {
      const a = s < 0 ? PI : 0;
      mesh(root, wing(plan), 'teal').rotation.z = a;
      mesh(root, wing(plan.map(([x, z, c, h]) =>
        [x * 0.935, z, c * 0.842, h * 1.23])), 'paint:ivory').rotation.z = a;
      ball(root, 'paint:ivory', s * 0.225, 0, -0.246, 0.202, 0.202, 0.655);
      engine(b, s * 0.231, 0, -0.936, 0.16, s < 0 ? 'jet1' : 'jet2', false);
      ball(root, 'gold', s * 0.28, 0.159, -0.244, 0.043, 0.056, 0.142);
      ball(root, 'cyan', s * 1.115, 0.035, -0.39, 0.025, 0.024, 0.069);
    }
    ball(root, 'paint:ivory', 0, 0, 0.084, 0.341, 0.225, 0.855);
    ball(root, 'teal', 0, 0.141, -0.113, 0.107, 0.103, 0.687);
    ball(root, 'gold', 0, 0.161, 0.387, 0.285, 0.184, 0.407);
    ball(root, 'glass', 0, 0.218, 0.388, 0.259, 0.208, 0.364);
    ball(root, 'teal', 0, -0.003, 0.88, 0.122, 0.093, 0.086);
    ball(root, 'cyan', 0, -0.004, 0.953, 0.064, 0.04, 0.022);
  }

  function orbiter(b) {
    const { root, group, ring, box, rod, ball, mesh } = b;
    ball(root, 'paint:ivory', 0, 0, 0, 0.423, 0.457, 0.389);
    for (const s of [-1, 1]) {
      ring(root, 'gold', 0, s * 0.305, 0, 0.285, 0.038).rotation.x = PI / 2;
      rod(root, 'navy', [s * 0.32, 0, 0], [s * 0.62, 0, 0], 0.079);
      rod(root, 'gold', [s * 0.39, 0, 0], [s * 0.5, 0, 0], 0.108);
      const x = s * 0.93;
      box(root, 'gold', x, 0, 0, 0.795, 0.635, 0.081, 0.041);
      box(root, 'paint:blue', x, 0, 0, 0.734, 0.576, 0.091, 0.044);
      for (const dx of [-0.173, 0, 0.173]) {
        box(root, 'chrome', x + dx, 0, 0, 0.007, 0.558, 0.093, 0);
      }
      for (const dy of [-0.09, 0.09]) {
        box(root, 'chrome', x, dy, 0, 0.712, 0.007, 0.094, 0);
      }
    }
    ring(root, 'gold', 0, 0, 0.377, 0.13, 0.038);
    ball(root, 'glass', 0, 0, 0.388, 0.117, 0.117, 0.083);
    ball(root, 'teal', 0, -0.405, 0, 0.172, 0.093, 0.172);
    ball(root, 'amber', 0, -0.477, 0, 0.072, 0.043, 0.072);
    ball(root, 'teal', 0, 0.407, 0, 0.175, 0.122, 0.175);
    const dish = group(root, 'dish', 0, 0.504, 0);
    const section = [[0, -0.065], [0.139, -0.034], [0.223, 0.013], [0.286, 0.079],
      [0.292, 0.11], [0.282, 0.12], [0.266, 0.12], [0.204, 0.061], [0.124, 0.024], [0, 0]];
    mesh(dish, new T.LatheGeometry(section.map(p => new T.Vector2(...p)), 32), 'ivory');
    ring(dish, 'gold', 0, 0.103, 0, 0.28, 0.016).rotation.x = PI / 2;
    rod(dish, 'gold', [0, 0, 0], [0, 0.264, 0], 0.019);
    ball(dish, 'gold', 0, 0.258, 0, 0.055);
    dish.rotation.set(0.45, 0, -0.45);
    return (parts, t) => { parts.dish.rotation.y = Math.sin(t * 0.86) * 0.67; };
  }

  // Готовые экземпляры можно обновить сразу. Текстуры старых листов
  // сохраняют свою исходную геометрию и проекцию.
  const previous = { rocket: 'nova', spaceship: 'shuttle', satellite: 'orbiter' };
  function stock(name) { return previous[name] || name; }
  window.SpaceModels = {
    create, light, environment, pose, stock, loft, blade,
    // extra — для моделей других миров: {colors, projection, poses, mirror}.
    register(list, glass, extra) {
      Object.assign(builders, list);
      Object.assign(windows, glass);
      if (!extra) return;
      Object.assign(colors, extra.colors);
      Object.assign(projection, extra.projection);
      Object.assign(poses, extra.poses);
      Object.assign(mirrored, extra.mirror);
    }
  };
  SpaceModels.register({ nova, shuttle, orbiter }, {
    nova: [-1, 1].map(s => ({ c: [s * 0.481, 0, 0.093], r: [0.105, 0.189, 0.189], p: [s, 0, 0], up: [0, 1, 0], a: 1.2 })),
    // Пилот сидит лицом к носу: окно наклонено вперёд, макушка — к хвосту.
    shuttle: [{ c: [0, 0.218, 0.388], r: [0.259, 0.208, 0.364], p: [0, 0.906, 0.423], up: [0, 0.423, -0.906], a: 0.85, turn: true }],
    orbiter: [{ c: [0, 0, 0.388], r: [0.117, 0.117, 0.083], p: [0, 0, 1], up: [0, 1, 0], a: 1.05 }]
  });
})();
