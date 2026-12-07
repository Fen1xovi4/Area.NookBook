// Объёмные ёлочные игрушки (модели Meshy, облегчены tools/slim-glb.py → assets/xmas/models/orn-*.glb).
// Рисунок ребёнка ложится на игрушку проекцией спереди (как на рыбок в аквариуме):
// u, v — доли рамки модели по x и y, сзади тот же рисунок зеркально. Развёртку
// Meshy не используем — её швы при облегчении всё равно склеены.
// Вид поверхности — как у шаров (BALL_FINISH в bake.js): стекло, хрусталь,
// матовый, блёстки; у банта ещё бархат.
//
//   const m = await Orn3D.load('bell');          → { geo, w, h } (модель: высота 1, петелька вверху в 0)
//   const mesh = Orn3D.mesh(m, Orn3D.material('glitter', tex));
//
// Нужен three.js (r128) и GLTFLoader.
(function () {
  const URL = name => '/assets/xmas/models/orn-' + name + '.glb';
  const cache = {};

  // одна геометрия на модель: все примитивы в одну, по центру по x/z, верх в y = 0,
  // высота 1; uv — проекция спереди
  function load(name) {
    if (cache[name]) return cache[name];
    const pr = cache[name] = new Promise((ok, bad) => {
      new THREE.GLTFLoader().load(URL(name), g => {
        const geos = [];
        g.scene.updateMatrixWorld(true);
        g.scene.traverse(o => { if (o.isMesh){ const x = o.geometry.clone(); x.applyMatrix4(o.matrixWorld); geos.push(x); } });
        if (!geos.length) return bad(new Error('пустая модель ' + name));
        const geo = geos.length === 1 ? geos[0] : THREE.BufferGeometryUtils ? THREE.BufferGeometryUtils.mergeBufferGeometries(geos) : geos[0];
        geo.computeBoundingBox();
        const b = geo.boundingBox, h = b.max.y - b.min.y || 1;
        geo.translate(-(b.min.x + b.max.x)/2, -b.max.y, -(b.min.z + b.max.z)/2);
        geo.scale(1/h, 1/h, 1/h);
        geo.computeBoundingBox();
        const bb = geo.boundingBox, w = bb.max.x - bb.min.x, p = geo.attributes.position, uv = new Float32Array(p.count*2);
        // рисунок квадратный, модель — нет: вписываем по большей стороне, по центру
        const s = Math.max(w, 1);
        for (let i = 0; i < p.count; i++){
          uv[i*2] = .5 + p.getX(i)/s;
          uv[i*2 + 1] = .5 + (p.getY(i) + .5)/s;
        }
        geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        if (!geo.attributes.normal) geo.computeVertexNormals();
        ok({ name, geo, w, h: 1, d: bb.max.z - bb.min.z });
      }, undefined, bad);
    });
    pr.catch(() => { if (cache[name] === pr) delete cache[name]; });
    return pr;
  }

  // зерно блёсток: карта нормалей из случайных наклонов, тайлится по игрушке
  let grain = null;
  function grainMap() {
    if (grain) return grain;
    // в r128 повтор (repeat) карты нормалей не действует — uvTransform берётся от map,
    // поэтому мелкость зерна задаём прямо холстом: 512 px, зерно 1 px
    const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
    const x = c.getContext('2d'), im = x.createImageData(N, N);
    let s = 7; const r = () => (s = s*16807 % 2147483647)/2147483647;
    const G = 1;                                     // зерно — квадрат G×G пикселей
    for (let y = 0; y < N; y += G) for (let xx = 0; xx < N; xx += G){
      const nx = (r()*2 - 1)*.8, ny = (r()*2 - 1)*.8, nz = Math.sqrt(Math.max(.05, 1 - nx*nx - ny*ny));
      for (let dy = 0; dy < G; dy++) for (let dx = 0; dx < G; dx++){
        const i = ((y + dy)*N + xx + dx)*4;
        im.data[i] = (nx*.5 + .5)*255; im.data[i + 1] = (ny*.5 + .5)*255; im.data[i + 2] = (nz*.5 + .5)*255; im.data[i + 3] = 255;
      }
    }
    x.putImageData(im, 0, 0);
    grain = new THREE.CanvasTexture(c);
    grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
    return grain;
  }

  // Рисунок → текстура: сочнее и глубже, как фломастер → эмаль у шаров (shade в
  // bake.js); иначе белая бумага и бледный карандаш под светом выцветают.
  // into — прежняя текстура этой же игрушки: рисунок перерисовывается в её холст,
  // новая текстура не заводится и шейдер не пересобирается (бегунки при съёмке)
  function drawingTexture(img, into) {
    const reuse = into && into.image && into.image.width === img.width && into.image.height === img.height;
    const c = reuse ? into.image : document.createElement('canvas');
    if (!reuse){ c.width = img.width; c.height = img.height; }
    const x = c.getContext('2d', { willReadFrequently: true });
    x.clearRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0);
    // как shade() в bake.js: насыщенность ×1.5 вокруг своей яркости, потом
    // гамма 1.35 (глубже); бумага (светлое и бесцветное) — чистая белая эмаль
    const im = x.getImageData(0, 0, c.width, c.height), d = im.data;
    for (let i = 0; i < d.length; i += 4){
      let r = d[i]/255, g = d[i + 1]/255, b = d[i + 2]/255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = (mx - mn)/(mx + 1e-3);
      const paper = Math.min(1, Math.max(0, (mn - .72)/.18))*(1 - Math.min(1, Math.max(0, (sat - .1)/.18)));
      const l = r*.299 + g*.587 + b*.114;
      r = Math.pow(Math.min(1, Math.max(0, l + (r - l)*1.5)), 1.35);
      g = Math.pow(Math.min(1, Math.max(0, l + (g - l)*1.5)), 1.35);
      b = Math.pow(Math.min(1, Math.max(0, l + (b - l)*1.5)), 1.35);
      d[i] = (r + (.93 - r)*paper)*255; d[i + 1] = (g + (.95 - g)*paper)*255; d[i + 2] = (b + (1 - b)*paper)*255;
    }
    x.putImageData(im, 0, 0);
    if (reuse){ into.needsUpdate = true; return into; }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
    return t;
  }

  // Хрусталь: грани. Нормаль в координатах модели округляется до одного из
  // нескольких десятков направлений — соседние точки с близкой нормалью ложатся
  // в одну плоскую грань. В координатах модели — чтобы грани не «плыли», когда
  // игрушка качается (матрицу нормалей подаём сами перед каждой отрисовкой).
  function facet(m) {
    m.onBeforeCompile = sh => {
      sh.uniforms.uNm = { value: new THREE.Matrix3() };
      m.userData.uNm = sh.uniforms.uNm;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vObjN;')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvObjN = objectNormal;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vObjN; uniform mat3 uNm;')
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(uNm * normalize(floor(normalize(vObjN)*2.6 + .5)));');
    };
    return m;
  }
  const _mv = new THREE.Matrix4();
  function bindFacets(mesh) {
    mesh.onBeforeRender = (r, sc, cam) => {
      const mt = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material, u = mt.userData.uNm; if (!u) return;
      u.value.getNormalMatrix(_mv.multiplyMatrices(cam.matrixWorldInverse, mesh.matrixWorld));
    };
  }

  // finish: 'glass' | 'crystal' | 'matte' | 'glitter' | 'velvet'; map — рисунок (sRGB)
  function material(finish, map) {
    const P = { map, side: THREE.DoubleSide };
    let m;
    if (finish === 'crystal'){
      m = facet(new THREE.MeshPhysicalMaterial({ ...P, roughness: .03, metalness: .15, clearcoat: 1, clearcoatRoughness: .02, envMapIntensity: 1.6 }));
    } else if (finish === 'matte'){
      m = new THREE.MeshPhysicalMaterial({ ...P, roughness: .78, metalness: 0, envMapIntensity: .3 });
    } else if (finish === 'glitter'){
      // Блёстки как у шаров: основа — сам цвет узора, а искрит зерно сверху.
      // Почти металл (.75) гасил цвет до четверти и на плоском банте отражал
      // тёмную воду «за зрителем» — серо-сиреневая ткань (24.11). Теперь
      // металличность мала, цвет поддержан собственным свечением карты,
      // искры — от зерна под прозрачным лаком.
      m = new THREE.MeshPhysicalMaterial({ ...P, roughness: .32, metalness: .28, normalMap: grainMap(), normalScale: new THREE.Vector2(2.2, 2.2),
        envMapIntensity: 1.4, clearcoat: .6, clearcoatRoughness: .12,
        emissive: new THREE.Color(1, 1, 1), emissiveMap: map, emissiveIntensity: .3 });
    } else if (finish === 'velvet'){
      // Бархат: без бликов, цвет густой и тёмный там, где ткань смотрит на нас,
      // а по краям и изгибам ворс ловит свет вскользь — светлый налёт своего цвета
      // (как бархатный бант-спрайт в bake.js)
      m = new THREE.MeshPhysicalMaterial({ ...P, roughness: 1, metalness: 0, envMapIntensity: .15, color: new THREE.Color(.74, .74, .74) });   // .62 на плоском банте читался тёмным (24.11)
      m.onBeforeCompile = sh => {
        sh.fragmentShader = sh.fragmentShader.replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
          'float rimV = pow(1. - clamp(abs(dot(normal, normalize(vViewPosition))), 0., 1.), 1.5);\n' +
          'outgoingLight = outgoingLight*mix(1., .55, pow(abs(dot(normal, normalize(vViewPosition))), 3.)) + mix(diffuseColor.rgb*1.6, vec3(1., .92, .92), .25)*rimV*.75;\n' +
          'gl_FragColor = vec4( outgoingLight, diffuseColor.a );');
      };
    } else {                                         // стекло: гладкая эмаль под лаком
      m = new THREE.MeshPhysicalMaterial({ ...P, roughness: .06, metalness: .05, clearcoat: 1, clearcoatRoughness: .03, envMapIntensity: 1.3 });
    }
    return m;
  }

  // Геометрия под лист (запись игрушки из assets/xmas/manifest.json):
  // uv — рамка тела на листе в единицах модели [x0, y0 низ, x1, y1 верх]: точка
  // листа ложится в ту же точку модели; capY — выше этой высоты шапочка с
  // петелькой, она золотая (группа 1), остальное — рисунок (группа 0).
  // тела вращения — рисунок наматывается вокруг оси (трость — изогнутая трубка, бант плоский: им проекция спереди)
  const WRAP = new Set(['icicle', 'bell', 'pinecone']);
  const prepared = new Map();
  function prepare(model, entry) {
    const key = model.name + '|' + (entry ? entry.uv.join(',') + '|' + entry.capY : '');
    if (prepared.has(key)) return prepared.get(key);
    const geo = model.geo.clone();
    if (entry && entry.uv){
      const [x0, y0, x1, y1] = entry.uv, p = geo.attributes.position, uv = new Float32Array(p.count*2);
      const wrap = WRAP.has(model.name);
      for (let i = 0; i < p.count; i++){
        let x = p.getX(i);
        if (wrap){
          // тело вращения: рисунок намотан вокруг оси, как этикетка — передняя
          // половина окружности (угол −90°…90° от взгляда) получает весь рисунок
          // от края до края, задняя — зеркально. На боку — край рисунка, а не
          // размазанный столбец, как у проекции спереди (24.11)
          const z = p.getZ(i), r = Math.hypot(x, z);
          let th = Math.atan2(x, z);
          if (Math.abs(th) > Math.PI/2) th = Math.sign(th)*(Math.PI - Math.abs(th));
          x = r*th/(Math.PI/2);
        }
        uv[i*2] = (x - x0)/(x1 - x0); uv[i*2 + 1] = (p.getY(i) - y0)/(y1 - y0);
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    if (entry && entry.capY != null && geo.index){
      const ix = geo.index.array, p = geo.attributes.position, body = [], cap = [];
      for (let t = 0; t < ix.length; t += 3){
        const y = (p.getY(ix[t]) + p.getY(ix[t + 1]) + p.getY(ix[t + 2]))/3;
        (y > entry.capY ? cap : body).push(ix[t], ix[t + 1], ix[t + 2]);
      }
      const all = body.concat(cap);
      geo.setIndex(all);
      geo.clearGroups(); geo.addGroup(0, body.length, 0); geo.addGroup(body.length, cap.length, 1);
    }
    prepared.set(key, geo);
    return geo;
  }
  let gold = null;
  const goldMat = () => gold || (gold = new THREE.MeshStandardMaterial({ color: 0xd8aa48, metalness: 1, roughness: .28, envMapIntensity: 1.4 }));

  // Окружение — то же, что отражают шары (env() в bake.js): тёмная синяя вода,
  // светлее к верху, зелень ёлки снизу, яркое окно сверху слева и тёплые
  // огоньки гирлянды. Стандартная «комната» three.js белая и высветляла рисунок.
  // Считается по пикселям в развёртку (equirect) той же формулой, что env() в
  // bake.js, затем PMREM. (Сцена из сфер/плоскостей через fromScene вышла
  // пересвеченной — 24.11.)
  const envTex = new WeakMap();                       // рендерер → окружение
  function envColor(x, y, z){
    const ss = (a, b, v) => { v = Math.max(0, Math.min(1, (v - a)/(b - a))); return v*v*(3 - 2*v); };
    const mix = (p, q, k) => p.map((v, i) => v + (q[i] - v)*k);
    let c = mix([.04, .10, .20], [.42, .62, .90], ss(-.1, .95, y));
    c = mix([.03, .12, .07], c, ss(-.45, .05, y));
    // окно с переплётом сверху слева (как box() в bake.js)
    const wx = x + .40, wy = y - .50;
    const box = Math.max(0, 1 - ss(0, .04, Math.max(Math.abs(wx) - .22, Math.abs(wy) - .26)))*ss(-.3, .1, z);
    const bars = Math.max(1 - ss(.012, .028, Math.abs(wx)), 1 - ss(.012, .028, Math.abs(wy)));
    c = c.map((v, i) => v + [1, .98, .94][i]*box*(1 - bars*.8)*3);
    const L = [.8, .15, .6], l = Math.hypot(...L), d = Math.max(0, (x*L[0] + y*L[1] + z*L[2])/l);
    c = c.map((v, i) => v + [.6, .75, 1][i]*Math.pow(d, 30)*.6);
    for (let i = 0; i < 6; i++){                      // огоньки гирлянды внизу
      let P = [Math.sin(i*2.4)*.9, -.25 - .1*Math.cos(i*1.7), .5 + .3*Math.sin(i*3.1)];
      const pl = Math.hypot(...P); P = P.map(v => v/pl);
      const dist = Math.hypot(x - P[0], y - P[1], z - P[2]);
      const k = 1 - ss(0, .06, dist);
      c = c.map((v, j) => v + [1, .72, .35][j]*k*1.5);
    }
    return c;
  }
  function environment(renderer) {
    if (typeof LITE !== 'undefined' && LITE) return null;   // облегчённая ёлка: без PMREM (тяжёл на слабых ТВ)
    if (envTex.has(renderer)) return envTex.get(renderer);
    const W = 512, H = 256, data = new Float32Array(W*H*4);
    for (let j = 0; j < H; j++){
      const lat = ((j + .5)/H - .5)*Math.PI, cy = Math.sin(lat), cl = Math.cos(lat);
      for (let i = 0; i < W; i++){
        // как equirectUv в three: u = atan(z, x)/2π + .5, v = asin(y)/π + .5 (строка 0 — низ)
        const a = ((i + .5)/W - .5)*Math.PI*2;
        const c = envColor(cl*Math.cos(a), cy, cl*Math.sin(a)), o = (j*W + i)*4;
        data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 1;
      }
    }
    const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
    t.mapping = THREE.EquirectangularReflectionMapping; t.encoding = THREE.LinearEncoding;
    t.magFilter = t.minFilter = THREE.NearestFilter; t.needsUpdate = true;   // без float_linear — линейная фильтрация не везде есть
    const pm = new THREE.PMREMGenerator(renderer);
    const env = pm.fromEquirectangular(t).texture; pm.dispose(); t.dispose();
    envTex.set(renderer, env);
    return env;
  }

  function mesh(model, mat, entry) {
    const geo = prepare(model, entry);
    const m = new THREE.Mesh(geo, geo.groups.length ? [mat, goldMat()] : mat);
    bindFacets(m); return m;
  }

  // какие виды у какой игрушки (решения 24.11: хрусталя у объёмных нет, бант — только бархат и блёстки)
  const MODELS = {
    bell:     { title: 'Колокольчик', finishes: ['glass', 'matte', 'glitter'] },
    icicle:   { title: 'Сосулька',    finishes: ['glass', 'matte', 'glitter'] },
    cane:     { title: 'Леденец-трость', finishes: ['glass', 'matte', 'glitter'] },
    pinecone: { title: 'Шишка',       finishes: ['glass', 'matte', 'glitter'] },
    bow:      { title: 'Бант',        finishes: ['velvet', 'glitter'] },
  };
  const FINISH_TITLE = { glass: 'стекло', crystal: 'хрусталь', matte: 'матовый', glitter: 'блёстки', velvet: 'бархат' };

  // Живые игрушки для ёлки — как BallLive в bake.js: все модели рисуются каждый
  // кадр в общий атлас (клетка S×S на игрушку, свой WebGL-контекст), ёлка
  // кладёт клетку на место игрушки. Камера ортографическая: кадр клетки — квадрат
  // F×F вокруг центра модели (0, −0.5), поэтому рамка игрушки в клетке известна
  // заранее (box), а неподвижный спрайт (still) — та же клетка на угле 0.
  //   const L = Orn3D.Live(S); const h = L.add(model, entry, finish, map);
  //   const sp = L.still(h);  → canvas (.box, .ax — где петелька по x, доля ширины)
  //   L.draw([[h, angle], …]); ctx.drawImage(L.canvas, ...L.src(h, sp.box), …); L.remove(h);
  const LIGHT = { hemi: .3, sun: .95, warm: .35 };    // как в витрине (demos/xmas-balls.html) и у шаров
  function Live(S) {
    const COLS = 8;
    const canvas = document.createElement('canvas'); canvas.width = S*COLS; canvas.height = S;
    const lite = typeof LITE !== 'undefined' && LITE;
    const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !lite, premultipliedAlpha: true, preserveDrawingBuffer: true, precision: lite ? 'mediump' : 'highp' });
    r.setPixelRatio(1); r.outputEncoding = THREE.sRGBEncoding; r.setClearColor(0, 0); r.autoClear = false;
    const scene = new THREE.Scene();
    scene.environment = environment(r);
    scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x1a2a40, LIGHT.hemi));
    const sun = new THREE.DirectionalLight(0xffffff, LIGHT.sun); sun.position.set(-.45, .6, .65); scene.add(sun);
    const warm = new THREE.PointLight(0xffb060, LIGHT.warm); warm.position.set(1.2, -1.2, 1.2); scene.add(warm);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 20); cam.position.set(0, 0, 5);
    const cells = [], free = [];
    let rows = 1;
    function grow(n) {
      const need = Math.max(1, Math.ceil(n/COLS));
      if (need > rows){ rows = need; r.setSize(S*COLS, S*rows, false); }
    }
    function render(h, ang) {
      const x = (h.cell % COLS)*S, yTop = Math.floor(h.cell/COLS)*S, yb = S*rows - yTop - S;
      r.setViewport(x, yb, S, S); r.setScissor(x, yb, S, S); r.setScissorTest(true); r.clear();
      const F = h.F;
      cam.left = -F/2; cam.right = F/2; cam.top = -.5 + F/2; cam.bottom = -.5 - F/2; cam.updateProjectionMatrix();
      h.mesh.rotation.y = ang;
      scene.add(h.mesh); r.render(scene, cam); scene.remove(h.mesh);
    }
    return {
      canvas,
      add(model, entry, finish, map) {
        const cell = free.length ? free.pop() : cells.length;
        const mesh3 = mesh(model, material(finish, map), entry);
        const F = Math.max(1, model.w)*1.12, k = S/F;
        // рамка в клетке: по x — с запасом на поворот (ширина + часть толщины), по y — от верха до низа модели
        const halfW = Math.min(F/2, model.w/2 + model.d*.22 + .02);
        // верх модели (y = 0) в клетке — на (F/2 − 0.5)·k от верхнего края
        const box = { x0: Math.max(0, Math.floor(S/2 - halfW*k)), y0: Math.max(0, Math.floor((F/2 - .5)*k - 2)), w: 0, h: 0 };
        box.w = Math.min(S - box.x0, Math.ceil(halfW*k*2));
        box.h = Math.min(S - box.y0, Math.ceil(k + 4));
        // петелька: самая верхняя точка модели — по ней игрушка висит на нитке
        const p = model.geo.attributes.position; let top = -1e9, tx = 0;
        for (let i = 0; i < p.count; i++){ const y = p.getY(i); if (y > top){ top = y; tx = p.getX(i); } }
        const h = { cell, mesh: mesh3, F, box, ax: (S/2 + tx*k - box.x0)/box.w, map };
        cells[cell] = h; grow(cells.length);
        return h;
      },
      remove(h) {
        if (!h || cells[h.cell] !== h) return;
        const ms = Array.isArray(h.mesh.material) ? h.mesh.material : [h.mesh.material];
        ms[0].dispose(); if (h.map) h.map.dispose();
        cells[h.cell] = null; free.push(h.cell);
      },
      draw(list) {
        for (const [h, ang] of list) if (h && cells[h.cell] === h) render(h, ang);
        r.setScissorTest(false);
      },
      still(h) {
        render(h, 0); r.setScissorTest(false);
        const c = document.createElement('canvas'); c.width = h.box.w; c.height = h.box.h;
        c.getContext('2d').drawImage(canvas, ...this.src(h, h.box), 0, 0, h.box.w, h.box.h);
        c.box = h.box; c.ax = h.ax;
        return c;
      },
      src(h, box) { return [(h.cell % COLS)*S + box.x0, Math.floor(h.cell/COLS)*S + box.y0, box.w, box.h]; },
    };
  }

  window.Orn3D = { load, material, mesh, drawingTexture, environment, Live, MODELS, FINISH_TITLE };
})();
