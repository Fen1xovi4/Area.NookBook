// Летающие насекомые леса. Лист — вид сверху: размах по горизонтали, голова
// вверх. Крылья сидят на шарнирах у тела и машут уже вместе с рисунком.
// Строятся тем же набором, что и корабли космоса (SpaceModels).
(function () {
  'use strict';
  const PI = Math.PI, sides = [-1, 1];

  // Матовые цвета вместо космической эмали. paint:<цвет> — заводская окраска
  // раскрашиваемых деталей (у «готовых» насекомых).
  const skin = (color, rough = 0.62, env = 0.26) => ({ color, rough, env });
  const colors = {
    chitin: skin('#3b2a24', 0.5, 0.35), ink: skin('#15131a', 0.22, 0.9),
    rim: skin('#2a2030', 0.6, 0.2), fuzz: skin('#f3e6c8', 0.9, 0.1),
    film: { color: '#dff4ff', rough: 0.18, env: 1.0, alpha: 0.6 },
    spark: skin('#ffffff', 0.2, 0.9),
    sun: skin('#ffb52e'), coral: skin('#ff6f59'), lemon: skin('#ffe45c'),
    sky: skin('#4fb7ff'), plum: skin('#9a6bdc'), cream: skin('#f2dfb6'),
    cocoa: skin('#b98a5e'), mint: skin('#67d6b0'), ice: {color:'#c7f5ff',rough:.21,env:.75,alpha:.52},
    honey: skin('#ffc928'), cherry: skin('#ea2826',.23,.74), soot: skin('#231f2b', 0.6, 0.2)
  };

  // A thin, cambered membrane. Keep the artwork UVs independent of the
  // radial coordinates used for the wing margin and veins.
  function wing(b, parent, side, outline, mat, y) {
    const T = THREE, film = mat === 'film' || mat === 'paint:ice';
    const curve = new T.CatmullRomCurve3(outline.map(([x,z])=>new T.Vector3(x,0,z)),true,'catmullrom');
    const center = new T.Vector3();
    for (const p of curve.points) center.add(p);
    center.divideScalar(outline.length);
    if (outline.some(p=>p[1]<-.96)) center.set(.45,0,-.48);
    const pos = [], pattern = [], faces = [], n = 96, layers = 12;
    // Mirroring the left wing flips its winding. Keep the upper face outward
    // on both: the textured card and capture preview draw front faces only.
    const tri = side > 0 ? (a,b,c) => faces.push(a,b,c) : (a,b,c) => faces.push(a,c,b);
    const edge = curve.getSpacedPoints(n);
    for (let j=0;j<=n;j++) {
      const t = j/n;
      for (let i=0;i<=layers;i++) {
        const r = i/layers, p = center.clone().lerp(edge[j],r);
        const scallop = film ? 0 : .012*Math.sin(32*PI*t)*r*r*r;
        const x = p.x*(1+scallop), z = p.z*(1+scallop);
        const arch = x*(.17-.16*x)+.06*z*x;
        pos.push(side*x,arch,z);
        pattern.push(t,r,x,z);
        if (!j || !i) continue;
        const k = pos.length/3-1, prev = k-layers-1;
        if (i>1) tri(prev-1,prev,k-1);
        tri(prev,k,k-1);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setIndex(faces);
    geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    geo.setAttribute('membrane',new T.Float32BufferAttribute(pattern,4));
    geo.computeVertexNormals();
    const mesh = b.mesh(parent,geo,mat,0,y,0);
    mesh.material.side = T.DoubleSide;
    mesh.userData.film = film;
    if (film) mesh.material.depthWrite = false;
  }

  // Голова с глазами и усиками. tip — булава на конце усика.
  function head(b, z, r, spread, length, tip, mat = 'chitin') {
    const { root, ball, rod } = b;
    ball(root, mat, 0, 0, z, r, r * 0.92, r);
    for (const s of sides) {
      ball(root, 'ink', s * r * 0.72, r * 0.2, z + r * 0.35, r * 0.48);
      ball(root, 'spark', s * r * 0.92, r * 0.46, z + r * 0.56, r * 0.13);
      const end = [s * spread, r * 0.5, z + length];
      rod(root, mat, [s * r * 0.35, r * 0.5, z + r * 0.6], end, 0.014);
      if (tip) ball(root, mat, end[0], end[1], end[2], tip);
    }
  }

  // Бабочки: по группе крыльев на сторону (переднее и заднее машут вместе).
  function lepidoptera(b, shape) {
    const { root, group, mesh, loft } = b;
    mesh(root, loft(shape.body, 'z', 16), 'chitin');
    head(b, shape.head[0], shape.head[1], shape.antennae[0], shape.antennae[1], shape.antennae[2]);
    for (const s of sides) {
      for (let i=0;i<3;i++) {
        const z = .21-i*.14;
        const joint = [s*.12,-.14,z];
        b.rod(root,'chitin',[0,0,z],joint,.011);
        b.rod(root,'chitin',joint,[s*.22,-.21,z+.1-i*.11],.008);
      }
      const g = group(root, s < 0 ? 'wingL' : 'wingR', s * 0.05, 0.03, 0);
      wing(b, g, s, shape.hind, 'paint:' + shape.paint[1], -0.012);
      wing(b, g, s, shape.fore, 'paint:' + shape.paint[0], 0.012);
    }
  }

  function butterfly(b) {
    lepidoptera(b, {
      body: [[-0.6, 0, 0, 0.035, 0.035], [-0.3, 0, 0, 0.07, 0.065], [0.05, 0, 0, 0.085, 0.08],
        [0.26, 0, 0, 0.09, 0.085], [0.36, 0, 0, 0.06, 0.06]],
      head: [0.43, 0.085], antennae: [0.2, 0.42, 0.03], paint: ['sun', 'coral'],
      fore: [[0, 0.16], [0.22, 0.52], [0.55, 0.8], [0.86, 0.86], [1, 0.7], [0.98, 0.42],
        [0.78, 0.16], [0.45, 0.03], [0, 0.02]],
      hind: [[0, 0.02], [0.42, 0], [0.72, -0.16], [0.8, -0.42], [0.66, -0.68], [0.4, -0.76],
        [0.16, -0.6], [0, -0.24]]
    });
    return (p, t) => flap('butterfly', p, t * 7.5);
  }

  function swallowtail(b) {
    lepidoptera(b, {
      body: [[-0.62, 0, 0, 0.03, 0.03], [-0.3, 0, 0, 0.065, 0.06], [0.05, 0, 0, 0.08, 0.075],
        [0.28, 0, 0, 0.085, 0.08], [0.38, 0, 0, 0.055, 0.055]],
      head: [0.45, 0.08], antennae: [0.17, 0.46, 0.028], paint: ['lemon', 'sky'],
      fore: [[0, 0.14], [0.25, 0.55], [0.62, 0.92], [0.98, 1.02], [1.08, 0.9], [0.96, 0.55],
        [0.72, 0.22], [0.4, 0.05], [0, 0.02]],
      hind: [[0, 0.02], [0.4, 0.02], [0.7, -0.12], [0.78, -0.4], [0.64, -0.62], [0.55, -0.76],
        [0.56, -1.0], [0.44, -1.04], [0.36, -0.78], [0.16, -0.62], [0, -0.25]]
    });
    return (p, t) => flap('swallowtail', p, t * 6.5);
  }

  function moth(b) {
    lepidoptera(b, {
      body: [[-0.55, 0, 0, 0.05, 0.05], [-0.25, 0, 0, 0.12, 0.11], [0.08, 0, 0, 0.14, 0.13],
        [0.26, 0, 0, 0.13, 0.12], [0.34, 0, 0, 0.09, 0.09]],
      head: [0.42, 0.1], antennae: [0.24, 0.3, 0], paint: ['cream', 'cocoa'],
      fore: [[0, 0.2], [0.3, 0.38], [0.7, 0.36], [1.02, 0.14], [1.06, -0.06], [0.8, -0.22],
        [0.4, -0.24], [0, -0.1]],
      hind: [[0, -0.05], [0.36, -0.18], [0.66, -0.3], [0.74, -0.52], [0.52, -0.7], [0.24, -0.66],
        [0, -0.4]]
    });
    // Перистые усики: короткие «пёрышки» вдоль стебля.
    for (const s of sides) {
      for (let i = 1; i <= 4; i++) {
        const k = i / 5, x = s * (0.035 + 0.205 * k), z = 0.48 + 0.24 * k;
        b.rod(b.root, 'chitin', [x - s * 0.05, 0.05, z - 0.03], [x + s * 0.05, 0.05, z + 0.03], 0.012);
      }
    }
    return (p, t) => flap('moth', p, t * 8.5);
  }

  // Стрекоза: четыре узких крыла на своих шарнирах, раскрашивается и тело.
  function darter(b) {
    const { root, group, mesh, ball, loft } = b;
    mesh(root, loft([[-1.3, 0, 0, 0.035, 0.035], [-0.9, 0, 0, 0.05, 0.05], [-0.4, 0, 0, 0.055, 0.055],
      [-0.08, 0, 0, 0.07, 0.07], [0.06, 0, 0.01, 0.13, 0.13], [0.3, 0, 0.01, 0.14, 0.14],
      [0.42, 0, 0, 0.09, 0.09]], 'z', 16), 'paint:mint');
    for (let i=0;i<8;i++) {
      const z = -.23-i*.136, r = .062-i*.002;
      ball(root,'chitin',0,0,z,r,.98*r,.014);
    }
    ball(root, 'chitin', 0, 0, 0.5, 0.1, 0.09, 0.09);
    for (const s of sides) {
      ball(root, 'ink', s * 0.09, 0.03, 0.53, 0.105, 0.1, 0.11);
      ball(root, 'spark', s * 0.13, 0.09, 0.58, 0.022);
      for (let i=0;i<3;i++) {
        const z = .32-.15*i;
        b.rod(root,'ink',[s*.06,0,z],[s*.17,-.18,z-.06],.014);
      }
      const fore = group(root, s < 0 ? 'wingFL' : 'wingFR', s * 0.09, 0.1, 0.27);
      wing(b, fore, s, [[0, 0.05], [0.3, 0.17], [0.75, 0.22], [1.04, 0.16], [1.1, 0.05],
        [1, -0.04], [0.6, -0.06], [0.2, -0.05], [0, -0.03]], 'paint:ice', 0);
      const hind = group(root, s < 0 ? 'wingBL' : 'wingBR', s * 0.09, 0.09, 0.07);
      wing(b, hind, s, [[0, 0.04], [0.3, 0.04], [0.72, -0.02], [1, -0.1], [1.04, -0.2],
        [0.92, -0.28], [0.5, -0.24], [0.16, -0.14], [0, -0.05]], 'paint:ice', 0);
    }
    return (p, t) => flap('darter', p, t * 11);
  }

  // Шмель: раскрашивается мохнатое тело между тёмными полосками.
  function bumblebee(b) {
    const { root, group, mesh, ball, rod, loft } = b;
    // Тело нарезано поперёк одного профиля: жёлтые доли и тёмные полоски
    // встык, без ступенек. Красятся и те и другие: на листе тельце целиком
    // белое, полоски ребёнок рисует сам, а у готовой модели они свои.
    const radius = z => 0.31 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(z + 0.06) / 0.5, 2.3)), 0.62);
    const cuts = [-0.56, -0.4, -0.3, -0.14, -0.04, 0.14, 0.24, 0.44];
    for (let i = 0; i < cuts.length - 1; i++) {
      const rows = [];
      for (let k = 0; k <= 4; k++) {
        const z = cuts[i] + (cuts[i + 1] - cuts[i]) * k / 4, r = Math.max(0.012, radius(z));
        rows.push([z, 0, 0, r, r * 0.93]);
      }
      mesh(root, loft(rows, 'z', 24, [i ? 0 : 0.5, i < cuts.length - 2 ? 0 : 0.5]), i % 2 ? 'paint:soot' : 'paint:honey');
    }
    ball(root, 'ink', 0, -0.02, -0.6, 0.03, 0.03, 0.07);
    // Fine, tapered hairs follow the body profile, including the dark bands.
    for (let i=0;i<210;i++) {
      const z = -.51+.91*((i*47)%211)/211, a = i*2.4;
      const r = radius(z), c = Math.cos(a), s = Math.sin(a);
      const band = cuts.findIndex(v=>v>z)-1;
      const hair = new THREE.ConeGeometry(.012,.065,4);
      hair.rotateZ(a-PI/2);
      hair.rotateX(-.17);
      mesh(root,hair,band%2 ? 'paint:soot' : 'paint:honey',r*c,r*s*.93,z);
    }
    head(b, 0.44, 0.15, 0.2, 0.26, 0, 'ink');
    for (const s of sides) {
      const g = group(root, s < 0 ? 'wingL' : 'wingR', s * 0.14, 0.24, 0.12);
      wing(b, g, s, [[0, 0.05], [0.3, 0.2], [0.62, 0.2], [0.82, 0.04], [0.76, -0.14],
        [0.46, -0.24], [0.16, -0.18], [0, -0.06]], 'film', 0);
      for (const z of [-0.2, 0.02, 0.22]) {
        rod(root, 'ink', [s * 0.2, -0.2, z], [s * 0.34, -0.36, z - 0.05], 0.022);
      }
    }
    return (p, t) => flap('bumblebee', p, t * 14);
  }

  // Божья коровка: красятся надкрылья; в полёте они раскрываются, а под
  // ними жужжат прозрачные крылья. Точки и голова остаются чёрными.
  function ladybird(b) {
    const { root, group, mesh, ball, rod } = b;
    const T = THREE;
    for (const s of sides) {
      const g = group(root, s < 0 ? 'shellL' : 'shellR', s * 0.02, 0.02, 0.3);
      const from = s > 0 ? PI / 2 : -PI / 2;
      const dome = () => new T.SphereGeometry(1, 20, 10, from, PI, 0, PI / 2).scale(0.5, 0.36, 0.58);
      mesh(g, dome(), 'paint:cherry', -s * 0.02, 0, -0.3);
      // Изнанка: тот же купол чуть меньше, гранями внутрь.
      const inner = dome().scale(0.97, 0.97, 0.97), idx = inner.index.array;
      for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; }
      mesh(g, inner, 'ink', -s * 0.02, 0, -0.3);
      for (const [x, z, r] of [[0.2, 0.08, 0.075], [0.3, -0.24, 0.085], [0.14, -0.5, 0.065]]) {
        // точка лежит на куполе: высота по эллипсоиду
        const y = 0.36 * Math.sqrt(Math.max(0, 1 - (x / 0.5) ** 2 - (z / 0.58) ** 2));
        ball(g, 'ink', s * x - s * 0.02, y - 0.012, z - 0.3, r, 0.022, r);
      }
      // В покое крылья сложены под надкрыльями и в силуэт листа не попадают.
      const w = group(root, s < 0 ? 'wingL' : 'wingR', s * 0.1, 0.1, 0.2);
      w.rotation.y = s * 1.2;
      w.scale.setScalar(0.6);
      wing(b, w, s, [[0, 0.02], [0.3, 0.06], [0.62, -0.06], [0.74, -0.3], [0.6, -0.56],
        [0.32, -0.62], [0.1, -0.4], [0, -0.1]], 'film', 0);
      for (const z of [-0.25, 0, 0.22]) {
        rod(root, 'ink', [s * 0.25, 0, z], [s * 0.46, -0.1, z + 0.02], 0.022);
      }
    }
    ball(root, 'chitin', 0, 0.02, 0, 0.47, 0.1, 0.55);        // брюшко под надкрыльями
    // Переднеспинка со светлыми пятнами и голова.
    ball(root, 'ink', 0, 0.06, 0.6, 0.33, 0.2, 0.17);
    for (const s of sides) ball(root, 'fuzz', s * 0.2, 0.19, 0.64, 0.085, 0.03, 0.06);
    head(b, 0.78, 0.13, 0.2, 0.2, 0.024, 'ink');
    return (p, t) => flap('ladybird', p, t * 16, 0);
  }

  // Мах крыльев. phase — фаза взмаха в радианах, open — насколько раскрыты
  // надкрылья божьей коровки (0 — сидит, 1 — летит), lift — средний подъём.
  function flap(kind, p, phase, open = 1, power = 1) {
    const s = Math.sin(phase);
    // Outer wing lags behind the hinge at the reversal of a stroke.
    const lag = -.18*Math.cos(phase)*power*open;
    for (const key of ['wingL','wingR','wingFL','wingFR','wingBL','wingBR']) {
      const flex = p[key]?.userData.flex;
      if (flex) flex.value = lag;
    }
    if (kind === 'darter') {
      const fore = 0.12 + 0.34 * power * s, hind = 0.1 + 0.34 * power * Math.sin(phase + 1.7);
      p.wingFR.rotation.z = fore; p.wingFL.rotation.z = -fore;
      p.wingBR.rotation.z = hind; p.wingBL.rotation.z = -hind;
      return;
    }
    let a;
    if (kind === 'bumblebee') a = 0.45 + 0.5 * power * s;
    else if (kind === 'ladybird') a = open * (0.5 + 0.45 * power * s);
    // Бабочки поднимают крылья выше, чем опускают: так рисунок виден дольше.
    else a = 0.3 + power * (kind === 'moth' ? 0.75 : 0.95) * s;
    p.wingR.rotation.z = a; p.wingL.rotation.z = -a;
    if (kind === 'bumblebee') { p.wingR.rotation.y = 0.35; p.wingL.rotation.y = -0.35; }
    if (kind !== 'ladybird') return;
    // Надкрылья: в стороны и вверх вокруг шарнира у переднеспинки.
    p.shellR.rotation.set(0, -0.95 * open, 0.62 * open, 'YZX');
    p.shellL.rotation.set(0, 0.95 * open, -0.62 * open, 'YZX');
    p.wingR.rotation.y = 1.2 * (1 - open); p.wingL.rotation.y = -1.2 * (1 - open);
    p.wingR.scale.setScalar(0.6 + 0.4 * open); p.wingL.scale.setScalar(0.6 + 0.4 * open);
  }

  const kinds = { butterfly, swallowtail, moth, darter, bumblebee, ladybird };
  const top = {}, poses = {};
  Object.keys(kinds).forEach((name, i) => {
    top[name] = 'top';
    // Камера смотрит с +Z: спинкой к зрителю, головой вверх и чуть вбок.
    poses[name] = [0.98, PI + (i % 2 ? 0.28 : -0.28), i % 2 ? -0.12 : 0.12];
  });
  SpaceModels.register(kinds, {}, { colors, projection: top, poses, mirror: top });
  window.ForestModels = { flap, kinds: Object.keys(kinds) };
})();
