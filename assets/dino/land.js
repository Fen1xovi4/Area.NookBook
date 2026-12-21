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
      if (['bark','trunk','rock'].includes(name)) {
        mats[name].onBeforeCompile = shader => {
          shader.vertexShader = 'varying vec3 surface;\n'+shader.vertexShader.replace(
            '#include <begin_vertex>', '#include <begin_vertex>\n surface = position;');
          shader.fragmentShader = 'varying vec3 surface;\n'+shader.fragmentShader.replace(
            '#include <color_fragment>', name === 'rock' ? `
              #include <color_fragment>
              // Stone: broad stains, fine grain and a little moss on top.
              vec3 p = surface;
              float stain = sin(p.x*4.1+2.*sin(p.y*3.3+p.z*2.))*sin(p.z*4.7+1.7*sin(p.x*2.9+p.y));
              vec3 cell = floor(p*34.);
              float speck = fract(52.982*fract(dot(cell,vec3(.06711,.00584,.03217))));
              float moss = smoothstep(.45,.85,p.y+.16*stain)*smoothstep(-.3,.5,stain);
              diffuseColor.rgb *= .94+.13*stain+.12*(speck-.5);
              diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.16,.23,.07),.55*moss);
            ` : `
              #include <color_fragment>
              vec3 p = surface;
              float cut = sin(p.x*66.+p.z*55.+1.6*sin(p.y*8.+p.z*21.));
              float ring = sin(p.y*29.+.45*sin(p.x*13.));
              diffuseColor.rgb *= .93+.12*cut+.08*ring+.06*sin(145.*p.z+cut);
            `);
        };
      }
    }
    return mats[name];
  }

  function shade(o, cast = true, receive = true) {
    o.traverse(m => { if (m.isMesh) { m.castShadow = cast; m.receiveShadow = receive; } });
    return o;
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
    const pos = [], index = [];
    // A rib down the centre and separate, drooping pairs of leaflets.
    for (let i=0;i<24;i++) {
      const k = i/24, x = length*k, y = length*(.46*k-.83*k*k);
      const w = width*(.16+Math.sin(k*PI))*(1-.32*k);
      for (const sign of [-1,1]) {
        const a = pos.length/3;
        pos.push(x,y,0, x+.08*length,y+.025-.1*k,0,
          x+.12*length,y-.24*w-.12*k,w*sign,
          x+.055*length,y-.32*w,w*.9*sign);
        index.push(a,a+1,a+2,a,a+2,a+3);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    g.setIndex(index);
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
      m.scale.setScalar(0.78 + rnd() * 0.52);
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
      const pos = mesh.geometry.attributes.position;
      for (let i=1;i<pos.count;i++) {
        const r = 1+.044*Math.cos(i*PI/6)+.035*Math.sin(i*PI/3);
        pos.setXY(i,pos.getX(i)*r,pos.getY(i)*r);
      }
      mesh.rotation.x = -PI / 2;
      mesh.scale.set(rx, rz, 1);
      mesh.position.y = y;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    // Берег шире запретной зоны не делаем: вода — это и есть препятствие.
    oval(half + o.r - 0.1, o.r - 0.1, 0.012, mat('shore', '#d8c48c', 0.95));
    const water = oval(half + o.r - 0.45, o.r - 0.45, 0.03, mat('water', '#288d89', 0.26, { envMapIntensity: 1.3, metalness: 0.1 }));
    if (!water.material.normalMap) {
      const data = new Uint8Array(128*128*4);
      for (let i=0;i<128*128;i++) {
        const x = (i%128)*PI/64, y = Math.floor(i/128)*PI/64;
        data.set([128+16*Math.sin(6*x+9*y),128+26*Math.cos(21*y+2*Math.sin(x*5)),250,255],i*4);
      }
      const map = new T.DataTexture(data,128,128,T.RGBAFormat);
      map.wrapS = map.wrapT = T.RepeatWrapping;
      map.minFilter = map.magFilter = T.LinearFilter;
      water.material.normalScale.set(.38,.38);
      map.needsUpdate = true;
      water.material.normalMap = map;
    }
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

  // Фоны долины: время суток и погода. Сцена одна, меняются небо, свет,
  // дымка и дальний план. Имя — из файла assets/backgrounds/dino-N-<имя>.jpg
  // (это снимок для выбора в админке). Свет на динозавров нигде не гасим:
  // рисунок должен читаться и ночью.
  // sky — горизонт, середина, зенит; sun — [цвет, сила, x, y, z от зрителя];
  // hemi — [небо, земля, сила]; ridge — ближние и дальние горы, конус;
  // smoke, cloud — [цвет, непрозрачность]; mote — [цвет, размер];
  // beam — лучи между деревьями; disc — солнце или луна [цвет, радиус, x, y].
  const THEMES = {
    day: {
      sky: [[.985,.90,.70],[.62,.84,.95],[.25,.60,.90]], fog: '#b3cdd3', exposure: .9,
      sun: ['#fff0d2',2.6,-14,22,4], hemi: ['#eaf6ff','#b9a36a',1.05],
      ridge: ['#8bb6b8','#9ec4c6','#789699'], smoke: ['#fff4e6',.75], cloud: ['#ffffff',.8],
      mote: ['#ffe6a1',.055], beam: [1,1,1], water: 1
    },
    sunset: {
      sky: [[1,.72,.38],[.95,.52,.45],[.36,.34,.62]], fog: '#c79d9f', exposure: .92,
      sun: ['#ffb070',2.7,-20,13,3], hemi: ['#ffd9c4','#a8785a',.95],
      ridge: ['#8f6f86','#b58a8e','#76586f'], smoke: ['#ffc9a8',.7], cloud: ['#ffc2a0',.75],
      mote: ['#ffc46a',.06], beam: [1.25,.8,.55], water: 1, disc: ['#ffe9a8',11,18,17]
    },
    night: {
      sky: [[.22,.34,.52],[.09,.16,.34],[.03,.06,.18]], fog: '#2c4260', exposure: 1.05,
      sun: ['#b9d2ff',1.35,10,22,2], hemi: ['#a9c4ff','#46536e',.8],
      ridge: ['#24374f','#2e445e','#1f2f46'], smoke: ['#5d6d8c',.5], cloud: ['#7f95ba',.32],
      mote: ['#d6ff7a',.1], beam: [.22,.34,.5], water: .5, disc: ['#f6f1d8',7,20,45], stars: .95, lava: .8
    },
    volcano: {
      sky: [[.98,.50,.24],[.55,.26,.27],[.21,.15,.23]], fog: '#8d6259', exposure: .95,
      sun: ['#ffc49a',2.1,-14,20,4], hemi: ['#ffd2bc','#80584a',.95],
      ridge: ['#5b4048','#6d4b50','#3d2c35'], smoke: ['#5a474c',.85], cloud: ['#7d5a5a',.6],
      mote: ['#ff9040',.09], beam: [.9,.4,.22], water: .75, stars: 0, lava: 1, erupt: true
    }
  };

  // Небо куполом: от тёплой дымки у горизонта к синеве.
  function sky() {
    const g = new T.SphereGeometry(190, 32, 16);
    const m = new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, fog: false,
      uniforms: { low: { value: new T.Vector3() }, mid: { value: new T.Vector3() }, top: { value: new T.Vector3() } },
      vertexShader: 'varying float h; void main() { h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: [
        'varying float h; uniform vec3 low, mid, top;',
        'void main() {',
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
    // Считаем сами, не через canvas: тот хранит цвет умноженным на альфу, и
    // у полупрозрачного белого появлялась цветная крапинка на облаках.
    const n = 128, data = new Uint8Array(n * n * 4).fill(255);
    for (let i = 0; i < n * n; i++) {
      const r = Math.min(1, Math.hypot(i % n - 63.5, Math.floor(i / n) - 63.5) / 63);
      data[i * 4 + 3] = Math.round(255 * (r < 0.55 ? 1 - 0.45 * r / 0.55 : 0.55 * (1 - r) / 0.45));
    }
    puffMap = new T.DataTexture(data, n, n, T.RGBAFormat);
    puffMap.magFilter = T.LinearFilter;
    puffMap.minFilter = T.LinearMipmapLinearFilter;
    puffMap.generateMipmaps = true;
    puffMap.needsUpdate = true;
    return puffMap;
  }

  function farPlan(scene) {
    const group = new T.Group(), rnd = mulberry(77);
    // Layered ridges behind the valley.
    const ridges = [[], []];
    const far = (color) => { const m = new T.MeshBasicMaterial({ color, fog: false }); m.color.convertSRGBToLinear(); return m; };
    for (let i = 0; i < 16; i++) {
      const x = -150 + i * 20 + rnd() * 12, h = 12 + rnd() * 20, z = -120 - rnd() * 25;
      const ridge = new T.SphereGeometry(1,32,18);
      const points = ridge.attributes.position;
      for (let j=0;j<points.count;j++) {
        const u=points.getX(j), v=points.getY(j);
        points.setXYZ(j,u*h*1.35,h*(v*(.83+.08*Math.sin(u*11+i)+.03*Math.sin(u*35))- .52),points.getZ(j)*h*.55);
      }
      const m = new T.Mesh(ridge, far(i%2 ? '#8bb6b8' : '#9ec4c6'));
      ridges[i % 2].push(m.material);
      m.position.set(x, h / 2 - 1, z);
      m.rotation.y = rnd()*.6;
      group.add(m);
    }
    // Fluted volcanic slope and drifting smoke.
    const volcano = new T.Group();
    const slope = new T.CylinderGeometry(3.4,26,19,64,18,true);
    const p = slope.attributes.position;
    for (let i=0;i<p.count;i++) {
      const u = (9.5-p.getY(i))/19, a = Math.atan2(p.getX(i),p.getZ(i));
      const r = 3.4 + (12*u+11*u*u)*(1+.12*Math.sin(a*9)+.06*Math.sin(a*23+u*5));
      p.setXYZ(i,r*Math.sin(a),p.getY(i),r*Math.cos(a));
    }
    const cone = new T.Mesh(slope, far('#789699'));
    cone.position.y = 9.5;
    volcano.add(cone);

    // Жерло светится: край видно снизу как рыжую кромку.
    const lava = new T.Mesh(new T.CylinderGeometry(3.3, 3.5, 0.7, 18), far('#ff8a3c'));
    lava.position.y = 19.1;
    volcano.add(lava);
    // Потоки лавы по склону — видны ночью и при извержении.
    const flow = { pos: [], index: [] };
    for (const [a0, reach, w] of [[.25,.62,.1],[-.5,.42,.075],[.95,.36,.07],[-1.2,.5,.08]]) {
      for (let i=0;i<=24;i++) {
        const u = reach*i/24, a = a0+.1*Math.sin(u*17+a0*5), half = w*(1-.75*i/24)*(i ? 1 : 1.6);
        for (const s of [-1,1]) {
          const b = a+s*half*3.4/(3.4+20*u);
          const r = .35+3.4+(12*u+11*u*u)*(1+.12*Math.sin(b*9)+.06*Math.sin(b*23+u*5));
          flow.pos.push(r*Math.sin(b),19-19*u,r*Math.cos(b));
        }
        const n = flow.pos.length/3;
        if (i) flow.index.push(n-4,n-2,n-3,n-3,n-2,n-1);
      }
    }
    const streams = new T.Mesh(new T.BufferGeometry(),far('#ff7a2a'));
    streams.geometry.setAttribute('position',new T.Float32BufferAttribute(flow.pos,3));
    streams.geometry.setIndex(flow.index);
    streams.material.side = T.DoubleSide;
    streams.material.toneMapped = false;
    volcano.add(streams);
    // Зарево над жерлом и фонтан искр.
    const glow = new T.Sprite(new T.SpriteMaterial({ map: puffTexture(), color: 0xff6a28, transparent: true, opacity: .55, depthWrite: false, fog: false, blending: T.AdditiveBlending }));
    glow.position.set(0,21,1);
    glow.scale.set(34,26,1);
    volcano.add(glow);
    const bombs = [];
    for (let i=0;i<70;i++) bombs.push([rnd(),(rnd()-.5)*11,11+rnd()*9]);
    const fountain = new T.Points(new T.BufferGeometry(),new T.PointsMaterial({
      map: puffTexture(), color: 0xff7e28, size: 1.7, transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: T.AdditiveBlending
    }));
    fountain.geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(bombs.length*3),3));
    fountain.frustumCulled = false;
    volcano.add(fountain);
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
      // Облако — несколько клубов: крупный посередине, мельче по краям.
      const c = new T.Group(), w = 34 + rnd() * 30, h = 9 + rnd() * 6;
      for (let k = -2; k <= 2; k++) {
        const s = new T.Sprite(new T.SpriteMaterial({ map: puffTexture(), color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false, fog: false, toneMapped: false }));
        const big = 1 - Math.abs(k) * 0.24;
        s.scale.set(w * 0.52 * big, h * 1.35 * big, 1);
        s.position.set(k * w * 0.19, h * (0.24 * big + 0.12 * rnd()), 0);
        c.add(s);
      }
      c.position.set(-150 + rnd() * 300, 38 + rnd() * 26, -140);
      c.userData.drift = 0.25 + rnd() * 0.35;
      group.add(c);
      clouds.push(c);
    }
    // Звёзды и диск солнца или луны — за горами.
    const dots = [];
    for (let i=0;i<420;i++) {
      const a = (rnd()-.5)*2.6, y = .06+rnd()*.9;
      dots.push(168*Math.sin(a)*Math.cos(y),168*Math.sin(y),-168*Math.cos(a)*Math.cos(y));
    }
    const stars = new T.Points(new T.BufferGeometry(),new T.PointsMaterial({
      map: puffTexture(), color: 0xe8f0ff, size: 1.5, transparent: true, depthWrite: false, fog: false, toneMapped: false
    }));
    stars.geometry.setAttribute('position',new T.Float32BufferAttribute(dots,3));
    stars.renderOrder = -9;
    group.add(stars);
    const disc = new T.Group();
    const face = new T.Mesh(new T.CircleGeometry(1,48),new T.MeshBasicMaterial({ fog: false, toneMapped: false, depthWrite: false, transparent: true }));
    const halo = new T.Sprite(new T.SpriteMaterial({ map: puffTexture(), transparent: true, opacity: .4, depthWrite: false, fog: false, toneMapped: false, blending: T.AdditiveBlending }));
    halo.scale.set(5.5,5.5,1);
    halo.renderOrder = -9;
    face.renderOrder = -8;
    disc.add(halo,face);
    // Лунные моря: на солнце их не показываем.
    const seas = new T.Group();
    for (const [x,y,r] of [[-.3,.32,.27],[.2,.45,.16],[.36,-.02,.22],[-.2,-.3,.2],[.14,-.5,.13],[-.58,-.04,.12]]) {
      const sea = new T.Mesh(new T.CircleGeometry(r,24),new T.MeshBasicMaterial({ color: 0xb5ad92, fog: false, toneMapped: false, transparent: true, opacity: .35, depthWrite: false }));
      sea.position.set(x,y,.01);
      sea.renderOrder = -7;
      seas.add(sea);
    }
    disc.add(seas);
    group.add(disc);
    scene.add(group);
    return { smoke, clouds, group, ridges, cone, lava, volcano, streams, glow, bombs, fountain, stars, disc, face, halo, seas };
  }

  function build(scene, renderer) {
    scene.environment = SpaceModels.environment(renderer);
    renderer.toneMappingExposure = 0.9;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    scene.fog = new T.Fog(new T.Color('#b3cdd3').convertSRGBToLinear(), 7, 40);
    scene.background = new T.Color('#9fd3ee').convertSRGBToLinear();
    const dome = sky();
    scene.add(dome);

    const hemi = new T.HemisphereLight(0xeaf6ff, 0xb9a36a, 1.05);
    scene.add(hemi);
    const sun = new T.DirectionalLight(0xfff0d2, 2.6);
    sun.position.set(-14, 22, 12);
    sun.castShadow = true;
    const resolution = Math.min(innerWidth,innerHeight)<600 && devicePixelRatio>1 ? 1024 : 2048;
    sun.shadow.mapSize.set(resolution, resolution);
    const cam = sun.shadow.camera;
    cam.left = -24; cam.right = 24; cam.top = 22; cam.bottom = -16; cam.near = 4; cam.far = 70;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
    scene.add(sun, sun.target);
    sun.target.position.set(0, 0, -3);

    const trail = NatureTrail.create(scene, false);
    const plots = [], palms = [];
    let water;
    for (let i = 0; i < 2; i++) {
      const plot = new T.Group();
      plots.push(plot);
      scene.add(plot);
      for (const o of OBSTACLES) {
        const node = makers[o.kind](o);
        shade(node, o.kind !== 'pond');
        plot.add(node);
        if (node.userData.crown) palms.push(node.userData.crown);
        if (node.userData.water) water = node.userData.water;
      }
    }
    const far = farPlan(scene);
    const dust = new T.BufferGeometry(), seeds = new Float32Array(180*3);
    const rnd = mulberry(116);
    for (let i=0;i<seeds.length;i++) seeds[i]=rnd();
    const drift = new T.BufferAttribute(seeds.slice(),3);
    dust.setAttribute('position',drift);
    const motes = new T.Points(dust,new T.PointsMaterial({
      map:puffTexture(), color:0xffe6a1, size:.055, opacity:.7,
      depthWrite:false, transparent:true, blending:T.AdditiveBlending
    }));
    motes.frustumCulled=false;
    scene.add(motes);

    let theme;
    const paint = (color, hex) => color.set(hex).convertSRGBToLinear();
    // Меняет фон на ходу; незнакомое имя — день.
    function setTheme(name) {
      const next = Object.prototype.hasOwnProperty.call(THEMES,name) ? THEMES[name] : THEMES.day;
      if (next === theme) return;
      theme = next;
      ['low','mid','top'].forEach((k,i) => dome.material.uniforms[k].value.fromArray(theme.sky[i]));
      paint(scene.fog.color,theme.fog);
      renderer.toneMappingExposure = theme.exposure;
      // Цвета света three берёт как есть, без перевода из sRGB.
      sun.color.set(theme.sun[0]);
      sun.intensity = theme.sun[1];
      sun.position.x = theme.sun[2]; sun.position.y = theme.sun[3];
      hemi.color.set(theme.hemi[0]); hemi.groundColor.set(theme.hemi[1]);
      hemi.intensity = theme.hemi[2];
      far.ridges.forEach((list,i) => list.forEach(m => paint(m.color,theme.ridge[1-i])));
      paint(far.cone.material.color,theme.ridge[2]);
      far.smoke.forEach(s => s.material.color.set(theme.smoke[0]));
      far.clouds.forEach(c => c.children.forEach(s => {
        s.material.color.set(theme.cloud[0]);
        s.material.opacity = theme.cloud[1];
      }));
      motes.material.color.set(theme.mote[0]);
      motes.material.size = theme.mote[1];
      trail.grade.value.fromArray(theme.beam);
      far.stars.visible = theme.stars > 0;
      far.disc.visible = !!theme.disc;
      if (theme.disc) {
        const [color,r,x,y] = theme.disc;
        far.face.material.color.set(color);
        far.halo.material.color.set(color);
        far.disc.scale.setScalar(r);
        far.disc.position.set(x,y,-155);
        far.seas.visible = theme.stars > 0;
      }
      far.streams.visible = far.glow.visible = theme.lava > 0;
      far.fountain.visible = !!theme.erupt;
      // При извержении вулкан — главный в кадре: ближе к тропе и крупнее.
      far.volcano.position.x = theme.erupt ? -10 : -34;
      far.volcano.scale.setScalar(theme.erupt ? 1.45 : 1);
    }
    setTheme('day');

    // Время сворачиваем в фазы здесь, в JS: шейдерам и спрайтам не нужен
    // растущий счётчик.
    function update(t, camera, dt) {
      const eye = camera.position.z;
      trail.move(camera.userData.rebase, t, eye);
      plots.forEach((plot,i) => {
        plot.position.z = i * 32 + 64 * Math.floor((eye + 15 - i * 32) / 64);
      });
      for (let i=0;i<drift.count;i++) {
        const x=seeds[3*i]*24-12, y=seeds[3*i+1]*5;
        const z=seeds[3*i+2]*24;
        drift.setXYZ(i,x+.55*Math.sin(t*.6+z),y+.32*Math.sin(t+x),eye-24+((z+camera.userData.rebase-eye+48)%24));
      }
      drift.needsUpdate=true;
      sun.position.z = eye + theme.sun[4];
      sun.target.position.z = eye - 11;
      far.group.position.z = eye;
      // The ripple map repeats: keep the offset in 0…1 for GPUs without highp.
      water.material.normalMap.offset.set(t*.023 % 1, t*.015 % 1);
      palms.forEach((crown, i) => {
        crown.rotation.z = 0.035 * Math.sin(t * 0.7 + i * 2.1);
        crown.rotation.x = 0.03 * Math.sin(t * 0.53 + i);
      });
      far.smoke.forEach((s, i) => {
        const life = (t * 0.045 + i / far.smoke.length) % 1;
        s.position.set(life * life * 14 + Math.sin(i * 3.3) * 1.2, 20.5 + life * 22, 0);
        const size = 6 + life * 17;
        s.scale.set(size, size, 1);
        s.material.opacity = theme.smoke[1] * Math.sin(life * PI) * (1 - 0.3 * life);
      });
      far.clouds.forEach(c => {
        c.position.x += c.userData.drift * dt;
        if (c.position.x > 170) c.position.x = -170;
      });
      water.material.envMapIntensity = theme.water * (1.2 + 0.25 * Math.sin(t * 0.9));
      if (theme.stars) far.stars.material.opacity = theme.stars * (.88 + .12 * Math.sin(t * 1.7));
      if (theme.lava) far.glow.material.opacity = theme.lava * (.45 + .1 * Math.sin(t * 2.3) + .05 * Math.sin(t * 5.1));
      if (theme.erupt) {
        const place = far.fountain.geometry.attributes.position;
        far.bombs.forEach(([phase,side,up],i) => {
          const s = (t * .38 + phase) % 1 * 2.6;
          place.setXYZ(i,side*s*.55,19+up*s-6.5*s*s,2+Math.abs(side)*.2*s);
        });
        place.needsUpdate = true;
      }
    }
    return { update, sun, setTheme };
  }

  // The wide, fixed view defines navigation bounds independently of the tour.
  function aim(camera, aspect, walking = false) {
    if (walking) {
      camera.aspect = aspect;
      camera.near = .08;
      camera.fov = aspect<1 ? 68 : 54;
      camera.updateProjectionMatrix();
      return;
    }
    camera.aspect = aspect;
    camera.fov = 2 * Math.atan(Math.min(0.65, Math.max(0.364, 0.34 / aspect))) * 180 / PI;
    camera.position.set(0, 9, 20);
    camera.lookAt(0, 1.5, -10);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  // Simulation stays in local coordinates. Wrap only once a model has
  // passed completely behind the viewer, out of sight in the next valley.
  function tour(camera, field) {
    let distance = 0, yaw = 0, pitch = -.045, pace = .85, patience = 6, watching;
    function update(dinos,t,dt) {
      const z = 12 - (distance % 32), x = NatureTrail.path(z);
      let focus = null, best = Infinity, blocked = false;
      for (const d of dinos) {
        if (d.lap === undefined) d.lap = Math.ceil((distance+d.z-16)/32);
        if (distance + d.z - 32*d.lap > 16) d.lap++;
        const dz = 12-distance-d.z+32*d.lap;
        const dx = d.x-x;
        d.viewer = {x, z:d.z+dz};
        // How much of its face it shows: 1 towards the viewer, -1 its back.
        const facing = (dz*Math.cos(d.heading)-dx*Math.sin(d.heading)) / (Math.hypot(dx,dz) || 1);
        if (dz>0 && dz<d.scale*1.3+2.5 && Math.abs(dx)<d.scale*.8+.8) blocked = true;
        const score = Math.abs(dz-5-2*d.scale)+Math.abs(dx)*.8 + 5*Math.max(0,-facing-.2) - (d.welcome>t ? 10 : 0) - (watching===d ? 1.8 : 0);
        if (dz>(watching===d ? 2.6 : 4) && dz<24 && score<best && Math.abs(dx)<dz*.86) {
          focus = d; best = score;
        }
      }
      watching = focus;
      // In portrait, lead a crossing animal so its face stays in view.
      const lead = focus ? focus.scale*(camera.aspect<1 ? .69 : .22) : 0;
      const turn = focus ? Math.atan2(focus.x-x+lead*Math.sin(focus.heading),
        focus.viewer.z-focus.z-lead*Math.cos(focus.heading)) : 0;
      yaw += (Math.max(-.46,Math.min(.46,turn)) - yaw)*(1-Math.exp(-dt*1.4));
      // Let an animal on the trail walk off instead of pushing into it,
      // but never wait for more than a few seconds.
      patience = Math.max(0,Math.min(6,patience+(blocked ? -dt : dt*.5)));
      const wait = blocked && patience>0;
      pace += ((wait ? .06 : focus && best<4 ? .42 : .95)-pace)*(1-Math.exp(-dt*2));
      // Keep the head of a nearby long-neck in view as it passes.
      const lift = focus && focus.kind==='brachiosaurus' ? .16 : -.045;
      pitch += (lift-pitch)*(1-Math.exp(-dt*1.25));
      camera.userData.rebase = 32*Math.floor(distance/32);
      distance += pace*dt;
      camera.position.set(x,1.58+.035*Math.sin(distance*4),z);
      camera.rotation.set(pitch,-yaw,0,'YXZ');
      camera.updateMatrixWorld();
      DinoWalk.update(dinos,field,t,dt);
      for (const d of dinos) d.root.position.z += z-d.viewer.z;
    }
    return {update};
  }

  window.DinoLand = {
    OBSTACLES, SPOTS, THEMES, nearest,
    // dino-3-night.jpg → night
    themeOf: name => (/^dino-\d+-([a-z]+)\./.exec(name || '') || [])[1] || 'day',
    build, aim, tour, puffTexture,
    // Арена с запасом: сетка дорог покрывает её целиком (см. walk.js).
    X_HALF: 16, Z_FAR: -12, Z_NEAR: 8
  };
})();
