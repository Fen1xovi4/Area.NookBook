/* Рыбка приносит игрушку на ёлку.
   Сюжет одной доставки:
     1. «Заплыв»  — рыба выплывает из глубины сбоку, в пасти на ниточке игрушка;
     2. «Показ»   — подплывает к зрителю, разворачивается боком, игрушка крупно,
                    вокруг тёплое сияние — ребёнок узнаёт свой рисунок;
     3. «На ёлку» — плывёт к свободной ветке, игрушка уменьшается до своего размера;
     4. «Отпустила» — игрушка остаётся висеть на ветке (дальше её рисует ёлка),
                    рыба уплывает в глубину.
   Наружу: Delivery.deliver({ ornament, onHung }) — игрушка из tree.js с уже
   выбранным местом; ready / busy / isCarrying / reservedSlots — для очереди.
   Кто несёт (01.12.2026): своя рыбка, сфотографированная к игрушке (o.carrier,
   потом остаётся у ёлки) → рыбка из аквариумов, выбранных в управлении ёлкой
   (meta.carriersFrom, режим 'mine') → новогодний персонаж (Дед Мороз, Снегурочка, эльфы… — FESTIVE ниже):
   чужие детские рисунки носильщиками не берём (правила обещают, что рисунки
   никому не передаются). Не загрузился персонаж — рыба из пака
   моделей в своей заводской окраске.
   Мир three.js — в пикселях экрана: точка (x, y) экрана на глубине z = 0 — это (x, -y, 0).
   Пользуется глобальными tree / ornaments / KINDS / IMG / ornSize / branchPoint / swayOf из tree.js. */
(function () {
  'use strict';
  const LITE_ON = () => typeof LITE !== 'undefined' && LITE;   // облегчённая ёлка (tree.js)
  // облегчённо — копии персонажей с текстурами 512 и вдвое меньшим числом треугольников
  // (gltfpack -si 0.01 + retex-glb 512): на ТВ видеопамяти мало
  const LITE_DIR = () => LITE_ON() ? 'lite/' : '';
  // Облегчённо материал рыбы — Blinn-Phong (как FAST в аквариуме): PBR с картой
  // нормалей на Mali-G52 тяжёл, а на глаз под водой разницы почти нет.
  const liteMat = (src, skinning) => new THREE.MeshPhongMaterial({ map: src.map || null, color: src.color || 0xffffff,
    shininess: 18, specular: 0x222222, side: THREE.DoubleSide, skinning: !!skinning });
  const FISH = [];                     // носильщики: [{kind, url}] из пака
  const LEN = {};                      // длины видов из манифеста раскрасок — пропорции между видами
  const models = {};                   // вид → {gltf, info}
  let renderer, scene, camera, glc, oc, octx, W, H, DIST;
  const active = [];                   // доставки в пути
  const reserved = new Set();          // занятые слоты: игрушка уже в пути
  let last = 0;

  // ── сцена three.js поверх ёлки ────────────────────────────────────────────
  function initGL() {
    glc = document.createElement('canvas'); glc.id = 'fishgl';
    oc = document.createElement('canvas'); oc.id = 'fishov';
    for (const c of [glc, oc]) { c.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none'; }
    // сразу над слоем ёлки и под всем остальным на странице (меню, подсказки)
    const treeCv = document.getElementById('xmas-tree');
    treeCv.after(glc); glc.after(oc);
    octx = oc.getContext('2d');
    // рыбы за ёлкой — между водой и ёлкой
    backCv = document.createElement('canvas'); backCv.id = 'fishback';
    backCv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none';
    treeCv.before(backCv); backCtx = backCv.getContext('2d');
    // облегчённо (LITE из tree.js, слабые ТВ) — как FAST в аквариуме: без MSAA и в mediump
    renderer = new THREE.WebGLRenderer({ canvas: glc, alpha: true, antialias: !LITE_ON(), premultipliedAlpha: true, precision: LITE_ON() ? 'mediump' : 'highp' });
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.setClearColor(0x000000, 0);
    scene = new THREE.Scene();
    // свет: голубой сверху (лунки), песок снизу, тёплый от ёлки
    scene.add(new THREE.HemisphereLight(0xbfe0ff, 0x6a7f99, 1.05));
    const sun = new THREE.DirectionalLight(0xdff0ff, 1.0); sun.position.set(-.4, 1, .6); scene.add(sun);
    const warm = new THREE.PointLight(0xffb060, .9, 0, 0); scene.add(warm); scene.userData.warm = warm;
    camera = new THREE.PerspectiveCamera(35, 1, 1, 20000);
    resize(); addEventListener('resize', resize);
  }
  function resize() {
    W = innerWidth; H = innerHeight;
    // Облегчённо слои рыб (WebGL + «за ёлкой») — в 0.8 разрешения: на ТВ видеопамяти
    // мало, в полном разрешении при первой рыбе WebGL у воды и рыб выбивало
    // (Philips PUS7000, 26.11.2026); 0.6 держалось, но рыбы заметно пикселили.
    const dpr = Math.min(devicePixelRatio || 1, 2) * (LITE_ON() ? .8 : 1);
    renderer.setPixelRatio(dpr); renderer.setSize(W, H, false);
    // облегчённо искр нет — их холст (полный экран, 8 МБ на 1080p) почти не занимает памяти
    if (LITE_ON()){ oc.width = oc.height = 1; } else { oc.width = W * dpr; oc.height = H * dpr; octx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    backCv.width = W * dpr; backCv.height = H * dpr; backCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    camera.aspect = W / H;
    DIST = (H / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.position.set(W / 2, -H / 2, DIST); camera.lookAt(W / 2, -H / 2, 0);
    camera.updateProjectionMatrix();
  }
  const toScreen = v => { const p = v.clone().project(camera); return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H }; };
  const pxScale = z => DIST / (DIST - z);          // во сколько раз предмет на глубине z крупнее, чем на z = 0

  // ── модели и рисунки ──────────────────────────────────────────────────────
  function stripRootMotion(clip, bodyLen) {          // как в аквариуме: клип не должен «везти» рыбу
    const limit = bodyLen * .5;
    clip.tracks = clip.tracks.filter(tr => {
      if (!/\.position$/.test(tr.name)) return true;
      const v = tr.values, n = v.length / 3, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const x = v[i * 3 + c]; if (x < lo[c]) lo[c] = x; if (x > hi[c]) hi[c] = x; }
      return Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) < limit;
    });
  }
  // Сколько взмахов телом в секунду в клипе (0 — тело в клипе не гнётся,
  // машут одни плавники: тогда тело гнём шейдером). Та же мерка, что в аквариуме.
  const FIN_BONE = /fin|pect|dors|anal|pelv|tip/i;
  function clipBeatHz(clip) {
    let best = 0, bestSpan = 0;
    for (const tr of clip.tracks) {
      if (!(tr instanceof THREE.QuaternionKeyframeTrack) || FIN_BONE.test(tr.name)) continue;
      const v = tr.values, n = v.length / 4; if (n < 4) continue;
      for (let c = 0; c < 3; c++) {
        let mn = 1e9, mx = -1e9, sum = 0;
        for (let i = 0; i < n; i++) { const x = v[i * 4 + c]; mn = Math.min(mn, x); mx = Math.max(mx, x); sum += x; }
        if (mx - mn <= bestSpan) continue;
        const mean = sum / n; let cross = 0;
        for (let j = 1; j < n; j++) if ((v[(j - 1) * 4 + c] - mean) * (v[j * 4 + c] - mean) < 0) cross++;
        bestSpan = mx - mn; best = cross / 2 / (tr.times[tr.times.length - 1] || 1);
      }
    }
    return best > .05 ? best : 0;
  }
  const BEATS_PER_LENGTH = .85;                       // взмахов на корпус пути — как в аквариуме

  function loadModel(kind, url, canonical) {
    if (models[kind]) return models[kind];
    models[kind] = new Promise((ok, bad) => {
      const spec = { url: url || '/assets/models/pack/' + kind + '/' + kind + '.gltf', length: 1, bend: 0, canonical: !!canonical };
      FishGLB.load([spec], n => {
        if (!n) return bad(new Error('нет модели ' + kind));
        const b = FishFrame.bounds(spec.gltf.scene);
        (spec.gltf.animations || []).forEach(c => stripRootMotion(c, Math.max(b.size.x, b.size.y, b.size.z)));
        ok(spec);
      });
    });
    return models[kind];
  }
  // клон модели с планарной UV сбоку — тем же способом, что buildPaintedTemplate в аквариуме
  function paintedFish(spec, tex) {
    const clone = THREE.SkeletonUtils.clone(spec.gltf.scene);
    const pivot = new THREE.Group(); pivot.quaternion.copy(spec.info.quat); pivot.scale.setScalar(spec.info.scale); pivot.add(clone);
    const holder = new THREE.Group(); holder.add(pivot); holder.updateMatrixWorld(true);
    const meshes = []; clone.traverse(o => { if (o.isMesh) meshes.push(o); });
    const v = new THREE.Vector3(), mn = { z: 1e9, y: 1e9 }, mx = { z: -1e9, y: -1e9 };
    meshes.forEach(o => { const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++){ v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        mn.z = Math.min(mn.z, v.z); mx.z = Math.max(mx.z, v.z); mn.y = Math.min(mn.y, v.y); mx.y = Math.max(mx.y, v.y); } });
    const sz = Math.max(mx.z - mn.z, 1e-6), sy = Math.max(mx.y - mn.y, 1e-6);
    meshes.forEach(o => {
      const g = o.geometry = o.geometry.clone(), p = g.attributes.position, uv = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++){ v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        uv[i * 2] = (v.z - mn.z) / sz; uv[i * 2 + 1] = (v.y - mn.y) / sy; }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      o.material = LITE_ON() ? liteMat({ map: tex }, o.isSkinnedMesh)
        : new THREE.MeshStandardMaterial({ map: tex, roughness: .55, metalness: .05, side: THREE.DoubleSide, skinning: !!o.isSkinnedMesh });
    });
    let mixer = null, beatHz = 0;
    if (spec.gltf.animations && spec.gltf.animations.length){
      mixer = new THREE.AnimationMixer(clone);
      beatHz = clipBeatHz(spec.gltf.animations[0]);
      const act = mixer.clipAction(spec.gltf.animations[0]); act.time = Math.random() * 2; act.play();
    }
    // тело гнём сами, если его не гнёт клип (у 7 видов из 12 в клипе машут одни плавники)
    if (!beatHz) meshes.forEach(o => FishGLB.addBend(o.material, spec.info, .35, Math.random() * 6.28));
    const group = new THREE.Group(); group.add(pivot);
    return { group, mixer, beatHz, ownsGeo: true };
  }
  // клон модели в её собственной окраске; материалы свои у каждой рыбы —
  // изгиб шейдером (addBend) правит материал, а общий согнул бы всех разом
  function stockFish(spec) {
    const clone = THREE.SkeletonUtils.clone(spec.gltf.scene);
    const pivot = new THREE.Group(); pivot.quaternion.copy(spec.info.quat); pivot.scale.setScalar(spec.info.scale); pivot.add(clone);
    const meshes = []; clone.traverse(o => { if (o.isMesh) meshes.push(o); });
    meshes.forEach(o => {
      if (LITE_ON()){ o.material = liteMat(o.material, o.isSkinnedMesh); return; }
      const m = o.material.clone();
      if ('roughness' in m) m.roughness = Math.max(m.roughness, .5);
      m.side = THREE.DoubleSide; o.material = m;
    });
    let mixer = null, beatHz = 0;
    if (spec.gltf.animations && spec.gltf.animations.length){
      mixer = new THREE.AnimationMixer(clone);
      beatHz = clipBeatHz(spec.gltf.animations[0]);
      const act = mixer.clipAction(spec.gltf.animations[0]); act.time = Math.random() * 2; act.play();
    }
    if (!beatHz) meshes.forEach(o => FishGLB.addBend(o.material, spec.info, .35, Math.random() * 6.28));
    const group = new THREE.Group(); group.add(pivot);
    return { group, mixer, beatHz };
  }
  const texCache = {};
  // Картинка не загрузилась (рыбку удалили в другом аквариуме — 404, обрыв сети) —
  // ошибка, а не вечное ожидание: иначе вставали носильщики и монтёр гирлянды.
  // 20 с — страховка от зависшего запроса. Неудачная загрузка из кэша убирается.
  function loadTex(url) {
    if (texCache[url]) return texCache[url];
    const p = new Promise((ok, bad) => {
      const timer = setTimeout(() => bad(new Error('картинка не загрузилась за 20 с: ' + url)), 20000);
      new THREE.TextureLoader().load(url, t => { clearTimeout(timer); t.encoding = THREE.sRGBEncoding; ok(t); }, undefined,
        e => { clearTimeout(timer); bad(e || new Error('картинка не загрузилась: ' + url)); });
    });
    p.catch(() => { if (texCache[url] === p) delete texCache[url]; });
    return texCache[url] = p;
  }
  // Убрать рыбу насовсем: у раскрашенной своя копия геометрии, материалы и
  // скелет — без dispose они копятся в видеопамяти весь вечер (по рыбе на доставку)
  function disposeFish(fish) {
    if (!fish) return;
    fish.group.traverse(o => {
      if (!o.isMesh) return;
      if (fish.ownsGeo) o.geometry.dispose();
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m && m.dispose());
      if (o.isSkinnedMesh && o.skeleton && o.skeleton.boneTexture) o.skeleton.dispose();
    });
    if (fish.mixer) fish.mixer.uncacheRoot(fish.mixer.getRoot());
  }
  // у спрайтов геометрия общая на весь three.js — её не трогаем
  const disposeObj = o => { if (!o) return; if (o.geometry && !o.isSprite) o.geometry.dispose(); if (o.material){ if (o.material.map && !(o.material.map.userData || {}).shared) o.material.map.dispose(); o.material.dispose(); } };

  // Модели и рисунки всех рыб грузим при старте, а шейдеры собираем заранее
  // (renderer.compile): иначе первая рыба замирала на 0.8–1 с прямо во время показа.
  // Носильщиков — три случайных вида из пака: грузить все модели ради
  // одной доставки — лишние мегабайты на телефоне.
  async function preload() {
    const specs = await Promise.all(FISH.map(f => loadModel(f.kind, f.url).catch(() => null)));
    for (let i = FISH.length - 1; i >= 0; i--) if (!specs[i]){ FISH.splice(i, 1); specs.splice(i, 1); }
    const warm = new THREE.Group();
    specs.forEach(spec => { const f = stockFish(spec); f.group.scale.setScalar(50); warm.add(f.group); });
    const blank = document.createElement('canvas'); blank.width = blank.height = 4;
    const toy = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(blank), transparent: true, depthWrite: false }));
    const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    warm.add(toy, gl, new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]), new THREE.LineBasicMaterial()));
    scene.add(warm); renderer.compile(scene, camera); renderer.render(scene, camera); scene.remove(warm);
  }

  // ── доставка ──────────────────────────────────────────────────────────────
  // Место игрушке уже выбрал tree.js (одно и то же на всех экранах).
  // Нет рыб (пак не загрузился) — игрушка просто появляется на ветке.
  // ── праздничные носильщики ────────────────────────────────────────────────
  // Игрушки носят только новогодние персонажи (решение 26.11.2026): чужие
  // детские рисунки никому не показываем, а с рыбками самого ребёнка
  // персонажи не спорят — те плавают вокруг ёлки (см. «свои рыбки» ниже).
  // Модели — assets/xmas/festive/*.glb (ChatGPT → Meshy → gltfpack, без
  // скелета: плывут изгибом шейдера), лежат носом в +Z и спиной в +Y.
  // len — длина относительно обычной рыбы (1.8). Дед Мороз и Санта — у всех
  // языков (решение 26.11.2026); lang / notLang ограничили бы персонажа языком.
  // Чтобы персонажи почти не повторялись подряд, у каждого устройства свой
  // случайный порядок (localStorage), повтор — когда пройдены все.
  // Следующий носильщик готовится заранее (модель, шейдер) — иначе на первой
  // доставке всё замирало бы почти на секунду.
  const FESTIVE = [
    { name: 'moroz', len: 2.2 }, { name: 'santa', len: 2.2 },
    { name: 'snegurochka', len: 2.0 }, { name: 'elf-green', len: 1.6 }, { name: 'elf-red', len: 1.7 },
    { name: 'reindeer', len: 1.9 }, { name: 'snowman', len: 1.7 },
  ];
  const festiveKind = c => 'festive:' + c.name;
  for (const c of FESTIVE) LEN[festiveKind(c)] = c.len;
  function festiveList() {
    const lang = (window.I18N && I18N.lang) || 'ru';
    return FESTIVE.filter(c => (!c.lang || c.lang === lang) && (!c.notLang || c.notLang !== lang));
  }
  const ORDER_KEY = 'xmasFestiveOrder';
  function nextFestiveIndex(n) {
    let st = null;
    try { st = JSON.parse(localStorage.getItem(ORDER_KEY)); } catch (e) {}
    if (!st || st.n !== n || !(st.i < st.n)) st = { n, seed: Math.floor(Math.random() * 2147483646) + 1, i: 0 };
    let s = st.seed;
    const order = Array.from({ length: n }, (_, i) => i);
    for (let i = order.length - 1; i > 0; i--){ s = s * 16807 % 2147483647; const j = s % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
    const idx = order[st.i]; st.i++;
    try { localStorage.setItem(ORDER_KEY, JSON.stringify(st)); } catch (e) {}
    return idx;
  }
  // Своих рыбок из других аквариумов семьи у ёлки нет (решение 26.11.2026):
  // вокруг плавают только сфотографированные в эту ёлку (residents ниже).
  const MODEL_URL = {};
  const inUse = new Set();                            // ключи носильщиков на экране и уже подготовленных
  // следующий праздничный носильщик; тот же персонаж дважды одновременно —
  // только если заняты все (две доставки и гирлянда разом)
  let dupN = 0;
  // ── рыбки из других аквариумов хозяина (01.12.2026) ───────────────────────
  // В настройках ёлки можно выбрать свои рыбные аквариумы (meta.carriersFrom, на сервере):
  // тогда игрушки носят раскрашенные там рыбки, а праздничные персонажи
  // отдыхают. Повесила — уплывает, у ёлки не остаётся. Порядок случайный,
  // повтор — когда прошли все. Список и привязки перечитываем раз в LINK.every:
  // хозяин мог поменять их с телефона, пока ёлка висит на ТВ.
  // Настройки ёлки (меню → «Настройки», meta.carriers / meta.round):
  // 'festive' — праздничные герои, 'mine' — рыбки из своих аквариумов
  // (пока их нет — герои), 'none' — игрушки появляются на ветках сами.
  // Своя рыбка, сфотографированная к игрушке, несёт её при любом режиме.
  // Рисунки с прежних четырёх моделей аквариум пересаживает на похожие виды
  // из пака (LEGACY_KIND в realistic-tank.html) — здесь так же, иначе такие
  // рыбки в носильщики не попадали и игрушки несли праздничные герои.
  const LEGACY_KIND = { chromis: 'fusilierfish', angelfish: 'bluetang', tropical: 'bluecheekbutterflyfish', perch: 'clowntriggerfish' };
  const LINK = { every: 60e3, max: 300 };
  let linked = [], linkOrder = [], linkSig = '', mode = 'festive', roundEnabled = true;
  function nextLinked() {
    if (!linked.length) return null;
    for (let k = 0; k < linked.length; k++){
      if (!linkOrder.length){
        linkOrder = linked.slice();
        for (let i = linkOrder.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [linkOrder[i], linkOrder[j]] = [linkOrder[j], linkOrder[i]]; }
      }
      const p = linkOrder.pop(), f = linked.find(x => x.id === p.id), key = f && 'linked:' + f.id;   // список могли пересобрать — сверяем по id
      if (f && !inUse.has(key)) return { key, kind: f.kind, url: MODEL_URL[f.kind], tex: Tank.api + '/carriers/' + f.id + '/texture.png' };
    }
    // все нарисованные уже в пути (одна рыбка на две доставки) — та же рыбка второй
    // копией, а не праздничный герой: хозяин выбрал своих. Своя текстура (?d=) —
    // у каждой копии своя, чтобы уборка одной не задела другую.
    const f = linked[Math.floor(Math.random() * linked.length)], n = ++dupN;
    return { key: 'linked:' + f.id + '#' + n, kind: f.kind, url: MODEL_URL[f.kind], tex: Tank.api + '/carriers/' + f.id + '/texture.png?d=' + n };
  }
  async function refreshLinked() {
    if (!window.Tank || !Tank.api) return;
    let was0 = mode, list = [];
    try {
      const m = await fetch(Tank.api + '/meta').then(r => r.ok ? r.json() : {});
      if (m.carriers) mode = m.carriers;
      if (typeof m.round === 'boolean') roundEnabled = m.round;
      // коды аквариумов экрану не отдают: сервер сам собирает их рыбок (токены вместо кодов)
      if (mode === 'mine') list = await fetch(Tank.api + '/carriers').then(r => r.ok ? r.json() : []);
    }
    catch (e) { return; }                              // сеть моргнула — живём со старым списком
    // режим сменили — заранее подготовленный носильщик уже не тот
    if (mode !== was0 && isReady){ const old = nextUp; nextUp = hasSources() ? prepareCarrier() : null; if (old) old.then(discardCarrier); }
    const next = (Array.isArray(list) ? list : []).filter(f => f && /^[0-9a-f]{20}$/.test(f.id))
      .map(f => ({ id: f.id, kind: LEGACY_KIND[f.kind] || f.kind })).filter(f => MODEL_URL[f.kind] && LEN[f.kind]).slice(-LINK.max);
    const sig = next.map(f => f.id).join();
    if (sig === linkSig) return;
    const was = linked.length;
    linkSig = sig; linked = next; linkOrder = linkOrder.filter(f => next.some(n => n.id === f.id));
    // заранее подготовленный носильщик — уже не тот, кто должен плыть следующим
    if (!was !== !linked.length && nextUp){ const old = nextUp; nextUp = prepareCarrier(); old.then(discardCarrier); }
  }
  function discardCarrier(c) {
    if (!c) return;
    disposeFish(c.fish); if (c.tex) c.tex.dispose(); release(c.key);
  }
  function nextSource() {
    if (mode === 'none') return null;
    const own = mode === 'mine' ? nextLinked() : null;
    if (own) return own;
    const list = festiveList();
    if (!list.length) return null;
    const src = (c, dup) => ({ key: festiveKind(c) + (dup ? '#' + (++dupN) : ''), kind: festiveKind(c), url: '/assets/xmas/festive/' + LITE_DIR() + c.name + '.glb' });
    for (let k = 0; k < list.length; k++){
      const c = list[nextFestiveIndex(list.length)];
      if (!inUse.has(festiveKind(c))) return src(c, false);
    }
    return src(list[Math.floor(Math.random() * list.length)], true);
  }
  const hasSources = () => mode !== 'none' && (linked.length > 0 || festiveList().length > 0);
  const noCarriers = () => mode === 'none';
  function release(key) { if (key) inUse.delete(key); }

  let nextUp = null;                                  // Promise<{ fish, kind, tex, key } | null> — следующий носильщик
  function prepareCarrier(tries) {
    tries = tries || 0;
    const c = nextSource();
    if (!c) return Promise.resolve(null);
    inUse.add(c.key);
    return loadCarrier(c)
      .catch(e => {
        console.warn('носильщик не загрузился', c.tex || c.url, e); release(c.key);
        return c.tex && tries < 3 ? prepareCarrier(tries + 1) : null;   // рыбку удалили там — следующая
      });
  }
  // c.tex — раскрашенная рыбка (своя или из другого аквариума), иначе персонаж
  function loadCarrier(c) {
    const tp = c.tex ? loadTex(c.tex) : null;
    return Promise.all([loadModel(c.kind, c.url, !c.tex), tp]).then(([spec, tex]) => {
      if (tex) delete texCache[c.tex];                 // текстура — этой рыбе, её и уберём вместе с ней
      const fish = tex ? paintedFish(spec, tex) : stockFish(spec);
      try { scene.add(fish.group); renderer.compile(scene, camera); } catch (e) {} finally { scene.remove(fish.group); }
      return { fish, kind: c.kind, tex, key: c.key };
    }).catch(e => {
      // модель не пришла, а рисунок уже в памяти — не оставляем его на весь вечер (ТВ)
      if (tp){ if (texCache[c.tex] === tp) delete texCache[c.tex]; tp.then(t => t.dispose(), () => {}); }
      throw e;
    });
  }
  async function takeCarrier() {
    const p = nextUp || prepareCarrier();
    nextUp = prepareCarrier();                        // сразу готовим следующего
    return p;
  }

  async function deliver(opts) {
    const o = opts.ornament, done = () => { ornaments.push(o); opts.onHung && opts.onHung(); };
    const ownWanted = !!(o.carrier && MODEL_URL[o.carrier.kind] && LEN[o.carrier.kind] && !residents.has(o.carrier.id));
    // «никто не носит»: игрушка сразу на ветке; своя рыбка всё равно приносит свою
    if (!tree || (!ownWanted && (noCarriers() || (!FISH.length && !hasSources())))){ done(); return; }
    const slot = o.slot, kind = o.kind;
    reserved.add(slot); carrying.add(o.id);
    // раскрашенный носильщик из пака; нет пака или не загрузился — рыба из пака моделей в своей окраске
    let fish = null, fkind = null, ftex = null, fkey = null;
    // Своя рыбка: ребёнок сфотографировал её к этой игрушке (o.carrier). Повесив
    // игрушку, она не уплывает, а остаётся у ёлки (см. 'settle'). Не загрузилась —
    // несёт обычный носильщик, а рыбка просто появится среди плавающих.
    let own = null;
    if (ownWanted){
      const key = 'own:' + o.carrier.id;
      inUse.add(key);
      own = await loadCarrier({ key, kind: o.carrier.kind, url: MODEL_URL[o.carrier.kind], tex: Tank.api + '/fish/' + o.carrier.id + '/texture.png' })
        .catch(e => { console.warn('своя рыбка-носильщик не загрузилась', o.carrier.id, e); release(key); return null; });
    }
    const c = own || (noCarriers() ? null : await takeCarrier());
    if (c){ fish = c.fish; fkind = c.kind; ftex = c.tex; fkey = c.key; }
    else {
      if (noCarriers()){ reserved.delete(slot); carrying.delete(o.id); done(); return; }
      const f = FISH[Math.floor(Math.random() * FISH.length)];
      let spec;
      try { if (!f) throw new Error('нет рыб'); spec = await loadModel(f.kind, f.url); } catch (e) { reserved.delete(slot); carrying.delete(o.id); done(); return; }
      fish = stockFish(spec); fkind = f.kind;
    }
    const f = { kind: fkind };
    const len = tree.treeH * .24 * (LEN[f.kind] || 1.8) / 1.8;        // длина рыбы в пикселях на глубине 0
    fish.group.scale.setScalar(len);
    const side = Math.random() < .5 ? -1 : 1;
    const d = {
      f, fish, kind, slot, len, side, o, done, tex: ftex, key: fkey, t0: performance.now() / 1000, phase: 'in',
      stay: own ? o.carrier.id : null,
      pos: new THREE.Vector3(W / 2 + side * (W * .5 + len), -H * (.4 + Math.random() * .12), DIST * .12),
      vel: new THREE.Vector3(-side * len, 0, 0), swing: 0, swingV: 0, grow: 1, hold: 0,
      roll: Math.random() * 6,
      ph: o.ph, str: o.str,
    };
    fish.group.position.copy(d.pos);
    scene.add(fish.group);
    const tx = toyTexture(kind, o);
    d.toy = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true, depthWrite: false }));
    d.toy.center.set(kind.ax ?? .5, kind.hang ? 1 : .85);   // объёмная висит за петельку (у трости — сбоку)
    d.thread = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0xebd796, transparent: true, opacity: .75 }));
    d.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
    d.toy.renderOrder = 2; d.glow.renderOrder = 1;
    scene.add(d.glow, d.thread, d.toy);
    active.push(d);
  }

  // На показе игрушка крупно у самого экрана — раза в 2.5 больше, чем на ветке.
  // Спрайт ёлки запечён под ветку (64–256 px) и растянутый мылится, поэтому шару
  // для показа — свой, крупный (тот же рисунок и вид листа). Не вышло — спрайт ёлки.
  // Пока несут, шар качается так же, как на ветке (рисунок поворачивается,
  // блики стоят): своя живая отрисовка TOY_LIVE (BallLive того же размера),
  // кадр = неподвижный спрайт (шапочка) + живой шар поверх, в холст текстуры.
  // Угол — swingAngle из tree.js по фазе игрушки: повесили — качание без рывка.
  const TOY_PX = 512;
  let TOY_LIVE = null;
  let TOY_MLIVE = null;                              // то же для объёмных игрушек (Orn3D.Live)
  function toyTexture(kind, o) {
    let src = IMG[kind.sp], live = null, sprite = null, eng = null;
    const im = IMG[kind.sp];
    if (im && im.isModel && !im.mlive){
      // облегчённо (LITE): 3D-игрушку несут её готовым неподвижным спрайтом с ёлки —
      // без своего контекста на 512 и текстуры рисунка в видеопамяти
      src = im;
    } else if (im && im.mlive && window.Orn3D && typeof MODEL_ENTRY !== 'undefined'){
      // объёмная: своя крупная клетка 512 — та же модель, рисунок и вид листа
      try {
        const e = MODEL_ENTRY[kind.kn], m = MODEL_READY[e.model];
        TOY_MLIVE = TOY_MLIVE || Orn3D.Live(TOY_PX);
        live = TOY_MLIVE.add(m, e, e.finish, Orn3D.drawingTexture(im.src));
        sprite = src = TOY_MLIVE.still(live); eng = TOY_MLIVE;
      } catch (e) { src = im; live = sprite = null; }
    } else if (im && im.src && window.bakeBall && typeof lookFor === 'function'){
      try {
        const look = lookFor(o ? o.id : '', kind.kn);
        sprite = src = bakeBall(im.src, CAP, { size: TOY_PX, finish: look.finish, ribs: look.ribs });
        if (typeof SWING === 'undefined' || SWING.on)            // облегчённо (LITE) шар несут неподвижным — без своего контекста
        try { TOY_LIVE = TOY_LIVE || BallLive(TOY_PX, { cols: 2 }); live = TOY_LIVE.add(im.src, look.finish, look.ribs); eng = TOY_LIVE; } catch (e) { live = null; }
      } catch (e) { src = im; sprite = null; }
    }
    let cv = src;
    if (live){                                       // свой холст: в него каждый кадр — качнувшийся шар
      cv = document.createElement('canvas'); cv.width = sprite.width; cv.height = sprite.height;
      cv.getContext('2d').drawImage(sprite, 0, 0);
    }
    const t = new THREE.CanvasTexture(cv); t.encoding = THREE.sRGBEncoding;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 1;
    t.userData = { live, sprite, cv, eng, model: !!(im && (im.mlive || im.isModel)) };
    return t;
  }
  function freeToyLive(d) {
    const u = d.toy && d.toy.material.map && d.toy.material.map.userData;
    if (u && u.live && u.eng){ u.eng.remove(u.live); u.live = null; }
  }
  function swingToys(t) {
    const on = typeof SWING === 'undefined' || SWING.on;
    const list = active.filter(d => d.phase !== 'out' && d.toy && d.toy.material.map.userData && d.toy.material.map.userData.live);
    if (!list.length) return;
    const ang = d => on && typeof swingAngle === 'function' ? swingAngle(d.o, t) : 0;
    for (const eng of [TOY_LIVE, TOY_MLIVE]){
      const mine = list.filter(d => d.toy.material.map.userData.eng === eng);
      if (!eng || !mine.length) continue;
      eng.draw(mine.map(d => [d.toy.material.map.userData.live, ang(d)]));
      for (const d of mine){
        const tx = d.toy.material.map, u = tx.userData, x = u.cv.getContext('2d');
        x.clearRect(0, 0, u.cv.width, u.cv.height);
        if (!u.model) x.drawImage(u.sprite, 0, 0);      // у шара шапочка — от неподвижного спрайта; объёмная — целиком живая
        x.drawImage(eng.canvas, ...eng.src(u.live, u.sprite.box), 0, 0, u.cv.width, u.cv.height);
        tx.needsUpdate = true;
      }
    }
  }
  let glowTex = null;
  function glowTexture() {
    if (glowTex) return glowTex;
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,215,140,1)'); g.addColorStop(.45, 'rgba(255,180,90,.35)'); g.addColorStop(1, 'rgba(255,170,80,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    return glowTex = new THREE.CanvasTexture(c);
  }
  // игрушка висит на нитке у рта; размер — в мировых пикселях, перспективу даёт камера
  function placeToy(d) {
    const m = mouthWorld(d), sz = ornSize(d.kind), k = d.grow;
    const w = sz.w * k, h = sz.h * k, str = d.str * k;
    const hang = d.kind.hang;
    // нитка отклоняется на угол качания
    const end = new THREE.Vector3(m.x + Math.sin(d.swing) * str, m.y - Math.cos(d.swing) * str, m.z);
    d.toy.position.copy(hang ? end : m);
    d.toy.scale.set(w, h, 1);
    d.toy.material.rotation = d.swing;
    const p = d.thread.geometry.attributes.position;
    p.setXYZ(0, m.x, m.y, m.z); p.setXYZ(1, end.x, end.y, end.z); p.needsUpdate = true;
    d.thread.visible = hang;
    const a = Math.max(0, Math.min(1, (d.grow - 1.1) / .6));
    d.glow.material.opacity = a * .75;
    d.glow.position.set(end.x, end.y - h * .5, m.z - 1);
    d.glow.scale.setScalar(Math.max(w, h) * 2.4);
  }

  // рот рыбы — чуть ниже носа (нос по +Z в своих координатах)
  const MOUTH = new THREE.Vector3(0, -.06, .5);
  function mouthWorld(d) { d.fish.group.updateMatrixWorld(true); return d.fish.group.localToWorld(MOUTH.clone()); }

  // Как Fish.update в аквариуме: к желаемой скорости тянем ускорением, а не
  // подменяем её — поворот получается дугой. Нос всегда смотрит, куда плывём.
  function steer(d, target, speed, dt, arrive) {
    const to = target.clone().sub(d.pos), dist = to.length();
    const want = to.setLength(Math.min(speed, speed * dist / arrive));
    d.vel.addScaledVector(want.sub(d.vel), Math.min(1, dt * 1.3));
    d.pos.addScaledVector(d.vel, dt);
    return dist;
  }
  const look = new THREE.Vector3();
  function face(d, t, dt) {
    if (d.vel.lengthSq() < 4) return;                // почти стоит — держим прежний курс
    const g = d.fish.group, q0 = g.quaternion.clone();
    // рыбы не встают свечкой: вверх-вниз идут полого, тело почти горизонтально
    // при почти вертикальном ходе держим прежнее горизонтальное направление — иначе нос дёргается
    const hv = Math.hypot(d.vel.x, d.vel.z);
    if (hv > d.len * .08 || !d.hdir) d.hdir = hv > 1e-3 ? { x: d.vel.x / hv, z: d.vel.z / hv } : { x: -d.side, z: 0 };
    const h = Math.max(hv, Math.abs(d.vel.y) * .6), vy = Math.max(-.45 * h, Math.min(.45 * h, d.vel.y));
    g.lookAt(look.set(d.pos.x + d.hdir.x * h, d.pos.y + vy, d.pos.z + d.hdir.z * h));
    g.rotation.z += Math.sin(t * 2.5 + d.roll) * .03; // лёгкое покачивание, как в аквариуме
    const q1 = g.quaternion.clone(); g.quaternion.copy(q0).slerp(q1, Math.min(1, dt * 6));
  }

  // На слабой видеочасти дорого не рисование, а сведение полноэкранных слоёв: пустой
  // прозрачный слой искорок стоил почти весь кадр (6 FPS против 190 без него). Поэтому
  // без рыб оба слоя скрыты и не рисуются вовсе.
  let shown = true;
  function setShown(v){ if (v === shown) return; shown = v; glc.style.display = oc.style.display = v ? '' : 'none'; if (!v) octx.clearRect(0, 0, W, H); }

  // ── рыбы, которые просто плавают (как в обычном аквариуме) ────────────────
  // Плавают и перед ёлкой, и за ней, но не сквозь: ёлка в мире — конус вокруг
  // оси x = tree.cx, z = 0 с радиусом яруса на своей высоте. В конус рыбу не
  // пускаем: рядом с ним — отталкивает и уводит по касательной в обход,
  // внутри — выталкиваем на поверхность. На другую сторону рыба переходит только
  // сбоку от ёлки (z = 0 при |x − cx| > радиуса), поэтому смена слоя не видна.
  // Слои: z < 0 — за ёлкой, рисуются отдельным проходом в холст под ёлкой
  // (#fishback), остальное — как раньше, поверх ёлки.
  // У ёлки плавают только рыбки, которых сфотографировали в эту ёлку (residents),
  // и носильщики игрушек.
  const SWIM = { speed: .55, len: .17 };
  const swimmers = [];
  let backCv, backCtx;
  function coneR(sy, L){                              // радиус «нельзя» на экранной высоте sy (z = 0)
    const f = (tree.baseY - tree.treeH * .04 - sy) / (tree.treeH * .9);
    if (f < -.08 || f > 1.02) return 0;               // выше макушки и ниже лап — свободно
    return tree.tierHalf(Math.max(0, Math.min(1, f))) * 1.12 + L * .5;
  }
  const zBack = () => -DIST * .35, zFront = () => DIST * .3;   // примерно поровну перед ёлкой и за ней
  function swimTarget(s){
    for (let k = 0; k < 20; k++){
      const z = zBack() + Math.random() * (zFront() - zBack());
      const sx = W * (-.05 + Math.random() * 1.1), sy = H * (.2 + Math.random() * .52);
      const R = coneR(sy, s.len);
      if (Math.hypot(sx - tree.cx, z) > R * 1.15) return new THREE.Vector3(sx, -sy, z);
    }
    return new THREE.Vector3(Math.random() < .5 ? W * .1 : W * .9, -H * .4, zBack() * .5);
  }
  // Плавающие — рыбки, сфотографированные в эту ёлку (residents).
  function addSwimmer(fish, kind, tex, enter, key){
    const len = tree.treeH * SWIM.len * (LEN[kind] || 1.8) / 1.8 * (.85 + Math.random() * .3);
    fish.group.scale.setScalar(len);
    const s = { fish, len, tex, key, roll: Math.random() * 6, side: Math.random() < .5 ? -1 : 1, vel: new THREE.Vector3(), phase: 'swim' };
    s.target = swimTarget(s);
    s.pos = enter ? offscreen(s, s.side) : swimTarget(s);
    s.vel.copy(s.target).sub(s.pos).setLength(len * SWIM.speed * (enter ? 1 : .5));
    fish.group.position.copy(s.pos);
    scene.add(fish.group); swimmers.push(s);
    return s;
  }
  // точка за краем экрана сбоку (side −1 слева, +1 справа) на случайной глубине;
  // с учётом перспективы: дальние видны ближе к центру, поэтому уводим дальше
  function offscreen(s, side){
    const z = zBack() + Math.random() * (zFront() - zBack()), k = pxScale(z);
    const sx = side < 0 ? -s.len * 1.6 : W + s.len * 1.6;
    return new THREE.Vector3(W / 2 + (sx - W / 2) / k, -H * (.25 + Math.random() * .45), z);
  }
  // Отрезок до цели в плоскости xz проходит ближе R к оси ёлки → цель на сейчас —
  // точка на круге 1.35·R, на 40° дальше по короткой дуге в сторону цели.
  // Повторяется каждый кадр, так рыба и огибает ёлку дугой, пока путь не чист.
  function detour(s){
    const L = s.len, R = Math.max(coneR(-s.pos.y, L), coneR(-s.target.y, L));
    if (!R) return s.target.clone();
    const ax = s.pos.x - tree.cx, az = s.pos.z, bx = s.target.x - tree.cx, bz = s.target.z;
    const vx = bx - ax, vz = bz - az, vv = vx * vx + vz * vz || 1e-6;
    const u = Math.max(0, Math.min(1, -(ax * vx + az * vz) / vv));
    if (Math.hypot(ax + vx * u, az + vz * u) > R * 1.08) return s.target.clone();
    const a = Math.atan2(az, ax), b = Math.atan2(bz, bx);
    let da = b - a; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    const step = Math.sign(da || 1) * Math.min(Math.abs(da), .7), r = R * 1.35;
    return new THREE.Vector3(tree.cx + Math.cos(a + step) * r, s.pos.y + (s.target.y - s.pos.y) * .3, Math.sin(a + step) * r);
  }
  function updateSwimmers(dt, t){
    for (let si = swimmers.length - 1; si >= 0; si--){
      const s = swimmers[si], L = s.len;
      if (s.round){ stepRound(s, t, dt); continue; }
      if (s.grow0){                                   // бывший носильщик: до размера плавающих — за пару секунд
        s.grow0 += (L - s.grow0) * Math.min(1, dt * 1.2);
        if (Math.abs(s.grow0 - L) < L * .01){ s.grow0 = 0; s.fish.group.scale.setScalar(L); }
        else s.fish.group.scale.setScalar(s.grow0);
      }
      if (s.phase === 'leave'){
        // уплыла за край — убираем
        const p = toScreen(s.pos), m = L * pxScale(s.pos.z) * .8;
        if (p.x < -m || p.x > W + m){ scene.remove(s.fish.group); disposeFish(s.fish); if (s.tex) s.tex.dispose(); release(s.key); swimmers.splice(si, 1); continue; }
      } else if (s.pos.distanceTo(s.target) < L * 1.2) s.target = swimTarget(s);
      // тянемся к цели не спеша — повороты дугой; если прямой путь лежит через
      // ёлку — к промежуточной точке на круге вокруг неё (обход по короткой дуге)
      const aim = detour(s);
      const pace = s.phase === 'leave' ? 1.7 : 1;      // уплывающая — живее, чтобы не висела у края
      const want = aim.sub(s.pos).setLength(L * SWIM.speed * pace);
      s.vel.addScaledVector(want.sub(s.vel), Math.min(1, dt * .8));
      // страховка: совсем рядом с ёлкой — мягко отталкивает
      const R = coneR(-s.pos.y, L), dx = s.pos.x - tree.cx, dz = s.pos.z, d = Math.hypot(dx, dz) || 1e-3;
      if (R > 0 && d < R * 1.15){
        const k = (1 - (d - R) / (R * .15)) * L * 1.5;
        s.vel.x += dx / d * k * dt; s.vel.z += dz / d * k * dt;
      }
      const sp = s.vel.length(), max = L * SWIM.speed * 1.4 * pace;
      if (sp > max) s.vel.multiplyScalar(max / sp);
      s.pos.addScaledVector(s.vel, dt);
      // жёстко: внутрь конуса нельзя
      const dx2 = s.pos.x - tree.cx, dz2 = s.pos.z, d2 = Math.hypot(dx2, dz2), R2 = coneR(-s.pos.y, L);
      if (R2 > 0 && d2 < R2){
        const ux = d2 > 1e-3 ? dx2 / d2 : (s.side || 1), uz = d2 > 1e-3 ? dz2 / d2 : 0;
        s.pos.x = tree.cx + ux * R2; s.pos.z = uz * R2;
      }
      // не выше льда и не в песок
      s.pos.y = Math.max(-H * .8, Math.min(-H * .14, s.pos.y));
      face(s, t, dt);
      if (s.fish.mixer){
        const v = s.vel.length() / L;
        const sc = s.fish.beatHz ? BEATS_PER_LENGTH * v / s.fish.beatHz : .6 + v * .6;
        s.fish.mixer.update(dt * Math.max(.25, Math.min(2, sc)));
      }
      s.fish.group.position.copy(s.pos);
    }
  }
  // ── хоровод ───────────────────────────────────────────────────────────────
  // Раз в ROUND.every секунд учительница выводит деток: заплывают цепочкой
  // сбоку перед ёлкой, круг вокруг неё (за ёлкой их берёт слой «за ёлкой»,
  // как всех плавающих, по z < 0) и уплывают в другую сторону. Заход и выход —
  // по касательной в самой передней точке круга: там круг идёт поперёк экрана,
  // и прямая переходит в дугу без излома (заход в бок круга давал поворот на 90°).
  // Все идут по одному пути, каждый следующий отстаёт на ROUND.gap длин
  // ребёнка; по кругу — волна вверх-вниз, у стыков она гаснет.
  // Каждый хоровод разный: высота (ROUND.h, доля ёлки от низа), форма — ровный
  // круг или спираль вверх / вниз на ROUND.climb ёлки (радиус следует за
  // конусом: выше — теснее), сила волны и скорость. Подъём спирали идёт по
  // smoothstep: у стыков с прямыми высота и радиус почти не меняются — без излома.
  // Модели — assets/xmas/round/<name>.glb (ChatGPT → Meshy, как праздничные
  // носильщики, носом в +Z). Пока их нет — для отладки идут праздничные.
  const ROUND = { every: [60, 180], gap: 2.1, speed: 1.1, h: [.3, .62], hLim: [.22, .7], climb: .25, flat: .4, wave: [.05, .35] };
  const ROUND_CAST = [
    { name: 'teacher', len: 2.3 },
    { name: 'kid-reindeer', len: 1.3 }, { name: 'kid-fox', len: 1.3 }, { name: 'kid-bear', len: 1.3 },
    { name: 'kid-penguin', len: 1.3 }, { name: 'kid-bunny', len: 1.3 },
  ];
  const ROUND_STANDIN = ['moroz', 'elf-green', 'reindeer', 'elf-red', 'snowman', 'snegurochka'];
  const roundKind = c => 'round:' + c.name;
  let roundSpecs = null, roundAt = 0, roundOn = null;
  function loadRound() {
    if (roundSpecs) return roundSpecs;
    const one = (c, i) => loadModel(roundKind(c), '/assets/xmas/round/' + LITE_DIR() + c.name + '.glb', true)
      .catch(() => { delete models[roundKind(c)]; return loadModel('festive:' + ROUND_STANDIN[i], '/assets/xmas/festive/' + LITE_DIR() + ROUND_STANDIN[i] + '.glb', true); })
      .catch(() => null);
    return roundSpecs = Promise.all(ROUND_CAST.map(one)).then(specs => {
      // шейдеры собираем заранее — иначе на выходе хоровода кадр замирал бы
      const warm = new THREE.Group(), made = [];
      specs.forEach(sp => { if (sp){ const f = stockFish(sp); f.group.scale.setScalar(50); warm.add(f.group); made.push(f); } });
      try { scene.add(warm); renderer.compile(scene, camera); } catch (e) {} finally { scene.remove(warm); made.forEach(disposeFish); }
      return specs;
    });
  }
  // путь по длине u (в пикселях мира): заход прямой → виток вокруг ёлки → выход прямой
  function roundPath(r, u, out) {
    if (u < r.lin) return out.lerpVectors(r.p0, r.c0, u / r.lin);
    u -= r.lin;
    if (u < r.larc){
      const k = u / r.larc, e = k * k * (3 - 2 * k);
      const sy = r.sy0 + (r.sy1 - r.sy0) * e, R = r.R0 + (r.R1 - r.R0) * e;
      const a = r.a0 + r.dir * 2 * Math.PI * k;
      const w = Math.sin(4 * Math.PI * k) * Math.sin(Math.PI * k) * r.L * r.wave;   // волна гаснет к стыкам
      return out.set(tree.cx + Math.cos(a) * R, -sy + w, Math.sin(a) * R);
    }
    u -= r.larc;
    return out.lerpVectors(r.c1, r.p1, Math.min(1, u / r.lout));
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  async function startRound(t) {
    if (roundOn || !tree) return false;
    roundOn = 'loading';
    const specs = await loadRound();
    const L = tree.treeH * SWIM.len * 1.3 / 1.8;            // длина ребёнка
    // высота и форма: ровный круг или спираль вверх / вниз
    const h0 = rnd(ROUND.h[0], ROUND.h[1]);
    let h1 = h0;
    if (Math.random() > ROUND.flat){
      const up = Math.random() < .5 ? 1 : -1;
      h1 = h0 + up * ROUND.climb;
      if (h1 < ROUND.hLim[0] || h1 > ROUND.hLim[1]) h1 = h0 - up * ROUND.climb;    // не влезла — в другую сторону
      h1 = Math.max(ROUND.hLim[0], Math.min(ROUND.hLim[1], h1));
    }
    const syOf = h => tree.baseY - tree.treeH * h;
    const sy0 = syOf(h0), sy1 = syOf(h1);
    // радиус — от конуса на высоте начала и конца; между ними ярусы могут быть
    // шире прямой — проверяем по пути и раздвигаем весь виток с запасом
    const need = sy => (coneR(sy, L * 1.8) || tree.treeH * .25) * 1.15;
    let R0 = need(sy0), R1 = need(sy1), f = 1;
    for (let i = 1; i < 10; i++){ const e = i / 10, k = e * e * (3 - 2 * e); f = Math.max(f, need(sy0 + (sy1 - sy0) * k) / (R0 + (R1 - R0) * k)); }
    R0 *= f; R1 *= f;
    const side = Math.random() < .5 ? -1 : 1;
    // передняя точка витка (z = R); направление обхода — то, куда плывём с захода
    const a0 = Math.PI / 2, dir = side < 0 ? -1 : 1, mg = L * 3;
    const r = { L, R0, R1, sy0, sy1, a0, dir, side, wave: rnd(ROUND.wave[0], ROUND.wave[1]),
      c0: new THREE.Vector3(tree.cx, -sy0, R0), c1: new THREE.Vector3(tree.cx, -sy1, R1),
      larc: Math.hypot(Math.PI * (R0 + R1), sy1 - sy0), members: [], t0: t };
    r.p0 = new THREE.Vector3(side < 0 ? -mg : W + mg, -sy0, R0);
    r.p1 = new THREE.Vector3(side < 0 ? W + mg : -mg, -sy1, R1);
    r.lin = r.p0.distanceTo(r.c0); r.lout = r.p1.distanceTo(r.c1);
    r.total = r.lin + r.larc + r.lout;
    let off = 0;
    ROUND_CAST.forEach((c, i) => {
      const sp = specs[i]; if (!sp) return;
      const fish = stockFish(sp), len = L * c.len / 1.3;
      fish.group.scale.setScalar(len);
      if (i > 0) off += L * ROUND.gap + (i === 1 ? L * .6 : 0);   // за учительницей — чуть больше места
      const s = { fish, len, tex: null, key: null, roll: Math.random() * 6, side, vel: new THREE.Vector3(side < 0 ? 1 : -1, 0, 0),
        phase: 'swim', round: r, off, pos: r.p0.clone() };
      fish.group.position.copy(s.pos);
      scene.add(fish.group); swimmers.push(s); r.members.push(s);
    });
    r.speed = L * ROUND.speed * rnd(.9, 1.1);
    r.end = r.total + off;
    roundOn = r.members.length ? r : null;
    return !!roundOn;
  }
  const rp = new THREE.Vector3(), rq = new THREE.Vector3();
  function stepRound(s, t, dt) {
    const r = s.round, u = (t - r.t0) * r.speed - s.off;
    const uu = Math.max(0, u);
    roundPath(r, uu, rp); roundPath(r, uu + 2, rq);
    if (rq.distanceToSquared(rp) > 1e-6) s.vel.copy(rq).sub(rp).setLength(r.speed);   // за финишем — прежний курс
    s.pos.copy(rp);
    if (u >= 0) face(s, t, dt); else s.fish.group.lookAt(rq);
    s.fish.group.position.copy(s.pos);
  }
  function updateRound(t) {
    if (roundOn && roundOn !== 'loading'){
      const r = roundOn;
      if ((t - r.t0) * r.speed > r.end + r.L){
        for (const s of r.members){ scene.remove(s.fish.group); disposeFish(s.fish); const i = swimmers.indexOf(s); if (i >= 0) swimmers.splice(i, 1); }
        roundOn = null; roundAt = 0;
      }
      return;
    }
    if (roundOn) return;
    if (!roundEnabled){ roundAt = 0; return; }         // хоровод выключен в настройках ёлки
    if (!roundAt){ roundAt = t + ROUND.every[0] + Math.random() * (ROUND.every[1] - ROUND.every[0]); return; }
    // не мешаем показу игрушки крупным планом — подождём
    if (t > roundAt){ if (Delivery.showing()) roundAt = t + 8; else startRound(t); }
  }
  // проход «за ёлкой»: в сцене видны только рыбы с z < 0, картинку — в холст под ёлкой
  let backShown = true;
  // Слой под ёлкой: рыбы за ёлкой и звезда на макушке. Звезда здесь, а не поверх
  // ёлки, чтобы верхние веточки ложились поперёк её стержня — тогда видно, что
  // звезда надета на макушку (а побег tree.js обрезает по краю отверстия).
  // Только эти объекты видны в своём проходе; в переднем проходе их прячем.
  function onlyVisible(keep){
    const hidden = [];
    for (const c of scene.children) if (!c.isLight && !keep.has(c) && c.visible){ c.visible = false; hidden.push(c); }
    return hidden;
  }
  function renderBack(t){
    // за ёлкой: плавающие и монтёр гирлянды (с мотком и проводом)
    const back = swimmers.filter(s => s.pos.z < 0).map(s => s.fish.group);
    for (const d of installs) if (d.pos.z < 0) back.push(d.fish.group, d.wire, ...(d.coil ? [d.coil] : []));
    const st = star && star.pivot.visible;
    if (!back.length && !st){ if (backShown){ backCtx.clearRect(0, 0, W, H); backCv.style.display = 'none'; backShown = false; } return; }
    if (!backShown){ backCv.style.display = ''; backShown = true; }
    backCtx.clearRect(0, 0, W, H);
    if (back.length){
      const hidden = onlyVisible(new Set(back));
      renderer.render(scene, camera);
      for (const c of hidden) c.visible = true;
      backCtx.drawImage(glc, 0, 0, W, H);
      // толща воды: дальние рыбы чуть синее и темнее
      backCtx.globalCompositeOperation = 'source-atop';
      backCtx.fillStyle = 'rgba(12,42,86,.28)'; backCtx.fillRect(0, 0, W, H);
      backCtx.globalCompositeOperation = 'source-over';
    }
    if (st){                                          // звезда — только её прямоугольник, без синевы
      const P = XmasTree.starPose(t), s = P.s;
      const x = Math.max(0, Math.floor(P.x - s)), y = Math.max(0, Math.floor(P.y - s*1.1));
      const w = Math.min(W - x, Math.ceil(s*2)), h = Math.min(H - y, Math.ceil(P.foot - y + 4));
      if (w > 0 && h > 0){
        const hidden = onlyVisible(new Set([star.pivot]));
        renderer.setScissorTest(true); renderer.setScissor(x, H - y - h, w, h); renderer.setViewport(0, 0, W, H);
        renderer.render(scene, camera);
        renderer.setScissorTest(false);
        for (const c of hidden) c.visible = true;
        const d = renderer.getPixelRatio();
        backCtx.drawImage(glc, x*d, y*d, w*d, h*d, x, y, w, h);
      }
      star.pivot.visible = false;                     // в переднем проходе её нет
    }
    backHidden = back.filter(o => o.visible);
    for (const o of backHidden) o.visible = false;
  }
  let backHidden = [];

  // ── звезда на макушке (модель Meshy, облегчена tools/slim-glb.py) ──────────
  // Металл без окружения в three.js чёрный, поэтому отражения — из процедурной
  // «комнаты», как у рыб в аквариуме, но только у звезды (рыбы не трогаем).
  // Поза — из tree.js (starPose: качается вместе с макушкой, вспыхивает, когда
  // волна гирлянды дошла доверху). Сияние за звездой рисует tree.js. Рисуется
  // в слое под ёлкой (renderBack) — веточки макушки поверх стержня.
  let star = null;
  function loadStar() {
    if (!THREE.GLTFLoader) return;
    new THREE.GLTFLoader().load('/assets/xmas/models/star-top.glb', g => {
      let env = null;
      if (THREE.RoomEnvironment && !LITE_ON()){         // облегчённо — без PMREM (на Mali тяжёл)
        const pm = new THREE.PMREMGenerator(renderer);
        env = pm.fromScene(new THREE.RoomEnvironment(), .04).texture; pm.dispose();
      }
      const model = g.scene; let mat = null;
      model.traverse(o => { if (!o.isMesh) return;
        mat = o.material; if (env){ mat.envMap = env; mat.envMapIntensity = 1.2; }
        mat.emissive = new THREE.Color(0xffb040); mat.emissiveMap = mat.map; mat.emissiveIntensity = 0; });
      const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
      model.position.y = -box.min.y;                  // низ стержня — в начале координат
      const inner = new THREE.Group(); inner.add(model);
      const pivot = new THREE.Group(); pivot.add(inner); scene.add(pivot);
      star = { pivot, inner, mat, w: Math.max(size.x, 1e-3) };
      if (window.XmasTree) XmasTree.useStar3D(true);
    }, undefined, e => console.warn('3D-звезда не загрузилась — остаётся плоская', e));
  }
  // size — ширина к прежней плоской. Не крутится (решили 24.11: только сияет);
  // где низ стержня — P.foot из tree.js, там же обрезается побег.
  const STAR = { size: 1.15 };
  function updateStar(t) {
    if (!star || !window.XmasTree) return;
    const P = XmasTree.starPose(t);
    star.pivot.visible = XmasTree.showStar();
    star.inner.scale.setScalar(P.s * STAR.size / star.w);         // ширина — как у прежней плоской
    star.pivot.position.set(P.x, -P.foot, 0);                      // низ стержня — на макушке
    star.pivot.rotation.z = P.sway;
    if (star.mat) star.mat.emissiveIntensity = .04 + .6 * P.boost;
  }

  function update(dt, t) {
    updateRound(t);
    updateSwimmers(dt, t);
    updateInstalls(dt, t);
    updateStar(t);
    const anyFish = active.length || swimmers.length || installs.length;
    setShown(!!anyFish);
    if (!anyFish && !star){
      if (backShown){ backCtx.clearRect(0, 0, W, H); backCv.style.display = 'none'; backShown = false; }
      return;
    }
    for (let i = active.length - 1; i >= 0; i--){
      const d = active[i], g = d.fish.group;
      const L = d.len, sp = tree.slots[d.slot], hook = branchPoint(sp.b, sp.f, t);
      if (d.phase === 'in'){
        // из глубины сбоку — к началу проплыва перед зрителем
        const show0 = new THREE.Vector3(W / 2 + d.side * L * 1.6, -H * .5, DIST * .26);
        if (steer(d, show0, L * 1.35, dt, L * 1.5) < L * .5){ d.phase = 'show'; d.hold = 0; }
      } else if (d.phase === 'show'){
        // медленно проплывает боком перед зрителем — игрушка крупно и видна сбоку
        d.hold += dt;
        const k = Math.min(1, d.hold / 4);
        const tgt = new THREE.Vector3(W / 2 + d.side * L * (1.6 - 3.4 * k), -H * .5 + Math.sin(d.hold * 1.3) * L * .06, DIST * .26);
        steer(d, tgt, L * .55, dt, L * .6);
        d.grow += (1.9 - d.grow) * Math.min(1, dt * 2.5);
        if (d.hold > 4){ d.phase = 'hang'; }
      } else if (d.phase === 'hang'){
        // Подход боком: сначала на глубину ёлки, сбоку от ветки, потом — к ветке
        // носом вперёд. Иначе рыба плывёт вглубь кадра, её видно с хвоста, и
        // игрушка под ней кажется прицепленной сзади.
        d.grow += (1 - d.grow) * Math.min(1, dt * 1.5);
        if (!d.app) d.app = Math.sign(d.pos.x - hook.x) || d.side;
        if (!d.near){
          const side = new THREE.Vector3(hook.x + d.app * L * 1.4, -hook.y + L * .15, L * .1);
          if (steer(d, side, L * 1.2, dt, L * 1.2) < L * .35) d.near = true;
        } else {
          // рот — к крючку ветки: цель для тела = крючок минус вынос рта
          const m = mouthWorld(d), off = m.clone().sub(d.pos);
          const target = new THREE.Vector3(hook.x, -hook.y, 0).sub(off);
          const dist = steer(d, target, L * .7, dt, L * 1.1);
          if (dist < L * .06 && d.grow < 1.08){ d.phase = 'settle'; d.hold = 0; }
        }
      } else if (d.phase === 'settle'){
        // замерла у ветки — «поправила» игрушку, потом отпустила
        d.hold += dt;
        d.vel.multiplyScalar(Math.max(0, 1 - dt * 4));
        if (d.hold > .7){
          // своя рыбка становится плавающей ДО done(): ёлка по onHung пересобирает
          // плавающих, и рыбка должна уже числиться среди них, а не грузиться второй
          const stayed = !!d.stay && stayResident(d);
          if (!d.o.gone) d.done();                    // теперь её рисует ёлка (если не сняли, пока несли)
          scene.remove(d.toy, d.thread, d.glow);
          freeToyLive(d);
          disposeObj(d.toy); disposeObj(d.thread); d.glow.material.dispose();
          reserved.delete(d.slot); carrying.delete(d.o.id); d.phase = 'out'; d.released = t;
          if (stayed){ active.splice(i, 1); continue; }
        }
      } else if (d.phase === 'out'){
        // разворачивается и неспешно уходит в глубину на свою сторону
        const away = new THREE.Vector3(W / 2 - d.side * (W * .5 + L * 2), -H * .42, -120);
        steer(d, away, L * 1.3, dt, L);
        if (t - d.released > 9){ scene.remove(g); disposeFish(d.fish); if (d.tex) d.tex.dispose(); release(d.key); active.splice(i, 1); continue; }
      }
      // игрушку сняли с ёлки (удалили в управлении), пока её несли
      if (d.phase !== 'out' && d.o.gone){
        scene.remove(d.toy, d.thread, d.glow); freeToyLive(d);
        disposeObj(d.toy); disposeObj(d.thread); d.glow.material.dispose();
        reserved.delete(d.slot); carrying.delete(d.o.id); d.phase = 'out'; d.released = t;
      }
      face(d, t, dt);
      // темп хвоста — от скорости: примерно один взмах на корпус пути
      if (d.fish.mixer){
        const v = d.vel.length() / L;
        const scale = d.fish.beatHz ? BEATS_PER_LENGTH * v / d.fish.beatHz : .6 + v * .6;
        d.fish.mixer.update(dt * Math.max(.25, Math.min(2, scale)));
      }
      g.position.copy(d.pos);
      if (d.phase !== 'out') placeToy(d);
      // игрушка на ниточке качается от движения рыбы (маятник)
      const ax = -d.vel.x / d.len * .22;
      d.swingV += ((ax - d.swing) * 18 - d.swingV * 3.5) * dt; d.swing += d.swingV * dt;
    }
    FishGLB.uTime.value = t;
    swingToys(t);
    // тёплый свет — от ёлки
    scene.userData.warm.position.set(tree.cx, -(tree.baseY - tree.treeH * .4), 300);
    renderBack(t);
    if (anyFish) renderer.render(scene, camera);      // передний слой — только когда есть рыбы
    for (const o of backHidden) o.visible = true;
    backHidden = [];
    if (star) star.pivot.visible = XmasTree.showStar();
    drawCarried(t);
  }

  // игрушка в пасти и сияние на показе — поверх рыбы, обычным 2D
  // искорки вокруг игрушки на показе — поверх, обычным 2D (они и должны быть поверх)
  let sparkled = false;
  function drawCarried(t) {
    if (LITE_ON()) return;                            // облегчённо — без искр (см. resize)
    const any = active.some(d => d.phase !== 'out' && d.grow >= 1.15);
    if (!any && !sparkled) return;
    octx.clearRect(0, 0, W, H); sparkled = any;
    oc.style.display = any ? '' : 'none';
    for (const d of active){
      if (d.phase === 'out' || d.grow < 1.15) continue;
      const a = Math.min(1, (d.grow - 1.15) / .6);
      d.toy.updateMatrixWorld();
      const c = toScreen(new THREE.Vector3(d.toy.position.x, d.toy.position.y - d.toy.scale.y * (d.kind.hang ? .5 : .35), d.toy.position.z));
      const r = Math.max(d.toy.scale.x, d.toy.scale.y) * pxScale(d.toy.position.z) * .75;
      octx.save(); octx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 7; i++){
        const an = t * .8 + i * .9, rr = r * (.85 + .15 * Math.sin(t * 2 + i));
        const x = c.x + Math.cos(an) * rr, y = c.y + Math.sin(an) * rr * .8, q = (.5 + .5 * Math.sin(t * 5 + i * 2)) * a;
        octx.fillStyle = `rgba(255,240,200,${q})`; octx.beginPath(); octx.arc(x, y, 2.4, 0, 7); octx.fill();
      }
      octx.restore();
    }
  }

  // ── рыбка-монтёр: вешает кусок гирлянды ───────────────────────────────────
  // Сюжет: приплывает сбоку с бухтой гирлянды в пасти (цвета — с листа ребёнка),
  // проплывает перед зрителем — бухта крупно, потом плывёт к верхнему концу
  // своего куска и дальше по спирали вокруг ёлки сверху вниз. Лампочки
  // появляются там, где она проплыла (tree.js читает S.hung), за ней от пасти
  // тянется провод к последней повешенной. За ёлкой рыба уходит в задний слой
  // (renderBack), как плавающие. Доплыла до конца куска — S.tDone, кусок
  // загорается волной, рыба уплывает. Бухта по ходу худеет.
  // Путь тела — снаружи от лампочек (от оси ёлки), чтобы рыба шла вдоль лап, а не сквозь.
  const installs = [];
  const GINST = { show: 3.2, minLay: 7, perBulb: .2, out: .55 };   // секунды; out — вынос тела от лампочки в длинах рыбы
  async function installGarland(opts) {
    if (!tree || !window.XmasTree || noCarriers() || (!FISH.length && !hasSources())) return false;
    const pts = XmasTree.segPath(opts.seg);
    if (pts.length < 2) return false;
    let fish = null, fkind = null, ftex = null, fkey = null;
    const c = await takeCarrier();
    if (c){ fish = c.fish; fkind = c.kind; ftex = c.tex; fkey = c.key; }
    else {
      const f = FISH[Math.floor(Math.random() * FISH.length)];
      try { if (!f) throw new Error('нет рыб'); fish = stockFish(await loadModel(f.kind, f.url)); fkind = f.kind; } catch (e) { return false; }
    }
    const len = tree.treeH * .2 * (LEN[fkind] || 1.8) / 1.8;
    fish.group.scale.setScalar(len);
    const side = Math.random() < .5 ? -1 : 1;
    const d = {
      f: { kind: fkind }, fish, len, side, S: opts.S, pts, tex: ftex, key: fkey, onDone: opts.onDone,
      phase: 'in', hold: 0, grow: 1, u: 0, roll: Math.random() * 6,
      rate: pts.length / Math.max(GINST.minLay, pts.length * GINST.perBulb),   // лампочек в секунду
      pos: new THREE.Vector3(W / 2 + side * (W * .5 + len), -H * (.4 + Math.random() * .12), DIST * .12),
      vel: new THREE.Vector3(-side * len, 0, 0),
    };
    fish.group.position.copy(d.pos);
    // бухта: смотанный кольцом провод с лампочками цветов листа; рыбка держит её за верх
    d.colors = opts.colors; d.coilLeft = 1;
    const tx = new THREE.CanvasTexture(Garland.coil(opts.colors, 1)); tx.encoding = THREE.sRGBEncoding;
    d.coil = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true, depthWrite: false }));
    d.coil.center.set(.5, .86); d.coil.renderOrder = 2;
    d.wire = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0xcdd7de, transparent: true, opacity: .8 }));
    d.wire.visible = false;
    scene.add(fish.group, d.coil, d.wire);
    installs.push(d);
    return true;
  }
  // точка пути на лампочке u (дробный номер): bulb — сама лампочка в мире, body — куда телу
  function lanePoint(d, u) {
    const n = d.pts.length, i = Math.max(0, Math.min(n - 1, Math.floor(u))), j = Math.min(n - 1, i + 1), k = Math.max(0, Math.min(1, u - i));
    const a = d.pts[i], b = d.pts[j];
    const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k, X = a.X + (b.X - a.X) * k, Z = a.Z + (b.Z - a.Z) * k;
    const r = Math.hypot(X, Z) || 1, out = d.len * GINST.out;
    const body = new THREE.Vector3(x + X / r * out, -y + d.len * .1, Z + Z / r * out);
    // точка для тела — не внутри конуса, куда рыбам нельзя: на широких нижних ярусах
    // вынос .55 длины туда попадал, рыбку выталкивало, и монтаж вставал навсегда
    const R = coneR(-body.y, d.len * .6), dx = body.x - tree.cx, dd = Math.hypot(dx, body.z);
    if (R > 0 && dd < R * 1.03){ const k = R * 1.03 / (dd || 1); body.x = tree.cx + (dd ? dx : X / r) * k; body.z = (dd ? body.z : Z / r) * k; }
    return { bulb: new THREE.Vector3(x, -y, Z), body };
  }
  function updateInstalls(dt, t) {
    for (let i = installs.length - 1; i >= 0; i--){
      const d = installs[i], L = d.len, n = d.pts.length;
      // кусок сняли во время работы — или фаза затянулась (цель недостижима): закончить,
      // чтобы очередь гирлянд не встала (onDone освобождает монтёра)
      d.phaseT = d.phaseT || {}; if (d.phaseT.name !== d.phase){ d.phaseT = { name: d.phase, t }; }
      const stuck = (d.phase === 'go' && t - d.phaseT.t > 25) || (d.phase === 'lay' && t - d.phaseT.t > 40);
      if (stuck && !d.S.dead){ d.S.hung = n; d.S.tDone = performance.now(); }
      if ((d.S.dead || stuck) && d.phase !== 'out'){
        d.phase = 'out'; d.released = t; d.wire.visible = false;
        if (d.coil){ scene.remove(d.coil); disposeObj(d.coil); d.coil = null; }
        d.onDone && d.onDone();
      }
      if (d.phase === 'in'){
        const show0 = new THREE.Vector3(W / 2 + d.side * L * 1.6, -H * .5, DIST * .26);
        if (steer(d, show0, L * 1.35, dt, L * 1.5) < L * .5){ d.phase = 'show'; d.hold = 0; }
      } else if (d.phase === 'show'){
        // проплывает боком перед зрителем — моток крупно, ребёнок узнаёт свои цвета
        d.hold += dt;
        const k = Math.min(1, d.hold / GINST.show);
        steer(d, new THREE.Vector3(W / 2 + d.side * L * (1.6 - 3.2 * k), -H * .5 + Math.sin(d.hold * 1.3) * L * .06, DIST * .26), L * .55, dt, L * .6);
        d.grow += (1.8 - d.grow) * Math.min(1, dt * 2.5);
        if (d.hold > GINST.show) d.phase = 'go';
      } else if (d.phase === 'go'){
        // к верхнему концу куска
        d.grow += (1 - d.grow) * Math.min(1, dt * 1.5);
        if (steer(d, lanePoint(d, 0).body, L * 1.2, dt, L * 1.2) < L * .35){ d.phase = 'lay'; d.wire.visible = true; }
      } else if (d.phase === 'lay'){
        // по спирали: тянемся к точке чуть впереди; лампочки прибавляются, только
        // пока рыба рядом со своим местом на пути (отстала — ждут её)
        d.grow += (1 - d.grow) * Math.min(1, dt * 1.5);
        steer(d, lanePoint(d, Math.min(n - 1, d.u + 1.5)).body, L * 1.4, dt, L * .7);
        // рядом с местом — полный темп; отстала (застряла) — провод всё равно тянется, втрое медленнее
        const near = d.pos.distanceTo(lanePoint(d, d.u).body) < L * .9;
        d.u = Math.min(n, d.u + d.rate * dt * (near ? 1 : .33));
        d.S.hung = d.u;
        if (d.u >= n){
          d.S.hung = n; d.S.tDone = performance.now();
          d.phase = 'out'; d.released = t; d.wire.visible = false;
          scene.remove(d.coil); d.coil.material.map.dispose(); d.coil.material.dispose(); d.coil = null;
          d.onDone && d.onDone();
        }
      } else if (d.phase === 'out'){
        // наружу от ёлки и в сторону, за край
        const away = new THREE.Vector3(d.pos.x < tree.cx ? -L * 3 : W + L * 3, -H * .42, d.pos.z < 0 ? -DIST * .3 : DIST * .1);
        steer(d, away, L * 1.2, dt, L);
        if (t - d.released > 10){
          scene.remove(d.fish.group, d.wire); if (d.coil){ scene.remove(d.coil); disposeObj(d.coil); }
          disposeFish(d.fish); disposeObj(d.wire);
          if (d.tex) d.tex.dispose(); release(d.key); installs.splice(i, 1); continue;
        }
      }
      // внутрь конуса ёлки — никогда (как у плавающих)
      const R = coneR(-d.pos.y, L * .6), dx = d.pos.x - tree.cx, dz = d.pos.z, dd = Math.hypot(dx, dz);
      if (R > 0 && dd < R){ const ux = dd > 1e-3 ? dx / dd : d.side, uz = dd > 1e-3 ? dz / dd : 0; d.pos.x = tree.cx + ux * R; d.pos.z = uz * R; }
      face(d, t, dt);
      if (d.fish.mixer){
        const v = d.vel.length() / L;
        const sc = d.fish.beatHz ? BEATS_PER_LENGTH * v / d.fish.beatHz : .6 + v * .6;
        d.fish.mixer.update(dt * Math.max(.25, Math.min(2, sc)));
      }
      d.fish.group.position.copy(d.pos);
      const m = mouthWorld(d);
      let from = m;
      if (d.coil){
        // бухта висит из пасти; разматывается — витков и лампочек меньше (перерисовка
        // раз в ~шестую часть куска), кольцо мельче
        const left = d.phase === 'lay' ? 1 - d.u / n : 1;
        if (d.coilLeft - left > .14){
          d.coilLeft = left;
          d.coil.material.map.image = Garland.coil(d.colors, left); d.coil.material.map.needsUpdate = true;
        }
        const w = L * .62 * d.grow * (.55 + .45 * left);
        d.coil.position.set(m.x, m.y + w * .06, m.z + 1);
        d.coil.scale.set(w, w, 1);
        from = new THREE.Vector3(m.x + w * .3, m.y - w * .7, m.z + 1);   // провод сходит с низа бухты
      }
      if (d.wire.visible){                            // провод от бухты к последней повешенной лампочке
        const b = lanePoint(d, Math.max(0, Math.floor(d.u) - 1)).bulb, p = d.wire.geometry.attributes.position;
        p.setXYZ(0, from.x, from.y, from.z); p.setXYZ(1, b.x, b.y, b.z); p.needsUpdate = true;
      }
    }
  }

  // ── запуск ────────────────────────────────────────────────────────────────
  const carrying = new Set();          // id игрушек, которые сейчас несут
  let isReady = false;
  async function init() {
    const [pack, man] = await Promise.all([
      fetch('/api/pack').then(r => r.json()).catch(() => []),
      fetch('/assets/coloring/manifest.json').then(r => r.json()).catch(() => ({ fish: [] }))]);
    for (const f of man.fish) LEN[f.name] = f.length;
    // только виды, которые дети знают по раскраскам
    const pool = pack.filter(m => m.sheet && LEN[m.name]);
    for (let i = pool.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    FISH.push(...pool.slice(0, 3).map(m => ({ kind: m.name, url: m.url })));
    for (const m of pack) MODEL_URL[m.name] = m.url;
    initGL();
    loadStar();
    // рыбки из своих аквариумов (если выбраны) — до первого носильщика, но не дольше 4 с
    await Promise.race([refreshLinked().catch(() => {}), new Promise(ok => setTimeout(ok, 4000))]);
    setInterval(() => refreshLinked().catch(() => {}), LINK.every);
    if (hasSources()) nextUp = prepareCarrier();      // первый носильщик — заранее
    else await preload();
    setTimeout(() => { if (roundEnabled) loadRound(); }, 8000);                      // модели хоровода — заранее, после первого носильщика
    // ошибка в одном кадре не должна останавливать рыб навсегда: цикл живёт дальше
    const loop = ms => {
      const t = ms / 1000, dt = Math.min(.05, t - (last || t)); last = t;
      try { update(dt, t); } catch (e) { if (!loop.warned){ loop.warned = true; console.error('рыбы: ошибка кадра', e); } }
      requestAnimationFrame(loop);
    };
    isReady = true;
    requestAnimationFrame(loop);
    if (residentsPending){ const l = residentsPending; residentsPending = null; setResidents(l); }
  }
  // ── рыбки этой ёлки ───────────────────────────────────────────────────────
  // Со старого рыбьего листа рыбку можно сфотографировать прямо в ёлку — она
  // плавает вокруг неё (спереди и сзади, сквозь ёлку — нет), как в аквариуме.
  // Список — из …/fish (tree.js отдаёт сюда записи-рыбки); при открытии ёлки
  // они уже плавают, новые заплывают сбоку, удалённые в управлении — уплывают.
  // На экране не больше RESIDENTS.max самых новых.
  const RESIDENTS = { max: 12 };
  // своя рыбка-носильщик повесила игрушку — дальше она одна из плавающих
  function stayResident(d) {
    const cur = residents.get(d.stay);               // 'loading' — грузится второй копией: эту не ждём
    if (!d.stay || (cur && cur !== 'loading') || !tree) return false;
    release(d.key);
    const s = { fish: d.fish, len: tree.treeH * SWIM.len * (LEN[d.f.kind] || 1.8) / 1.8, tex: d.tex, key: null,
      roll: d.roll, side: d.side, vel: d.vel.clone(), phase: 'swim', resident: true, pos: d.pos.clone() };
    s.grow0 = d.len; s.target = swimTarget(s);         // носильщик крупнее плавающих — ужмётся плавно (updateSwimmers)
    swimmers.push(s);
    residents.delete(d.stay); residents.set(d.stay, s);   // в конец — самая новая
    // не больше RESIDENTS.max: на слабых ТВ каждая рыба — своя текстура в видеопамяти
    for (const [id, x] of residents){
      if (residents.size <= RESIDENTS.max) break;
      if (id === d.stay) continue;
      if (x && x !== 'loading' && x.phase !== 'leave'){ x.phase = 'leave'; x.exitSide = Math.sign(toScreen(x.pos).x - W / 2) || 1; x.target = offscreen(x, x.exitSide); }
      residents.delete(id);
    }
    return true;
  }
  const residents = new Map();                       // id → swimmer | 'loading'
  let residentsFirst = true, residentsPending = null;
  function setResidents(list) {
    if (!isReady){ residentsPending = list; return; }
    const keep = list.slice().sort((a, b) => String(b.created).localeCompare(String(a.created))).slice(0, RESIDENTS.max);
    const ids = new Set(keep.map(f => f.id));
    for (const [id, s] of residents){
      if (ids.has(id)) continue;
      if (s && s !== 'loading' && s.phase !== 'leave'){
        s.phase = 'leave'; s.exitSide = Math.sign(toScreen(s.pos).x - W / 2) || 1; s.target = offscreen(s, s.exitSide);
      }
      residents.delete(id);
    }
    const enter = !residentsFirst; residentsFirst = false;
    for (const f of keep){
      if (residents.has(f.id) || !MODEL_URL[f.kind] || !LEN[f.kind]) continue;
      residents.set(f.id, 'loading');
      Promise.all([loadModel(f.kind, MODEL_URL[f.kind]), loadTex(Tank.api + '/fish/' + f.id + '/texture.png')]).then(([spec, tex]) => {
        delete texCache[Tank.api + '/fish/' + f.id + '/texture.png'];
        if (residents.get(f.id) !== 'loading'){ tex.dispose(); return; }   // успели удалить
        const fish = paintedFish(spec, tex);
        try { scene.add(fish.group); renderer.compile(scene, camera); } catch (e) {} finally { scene.remove(fish.group); }
        const s = addSwimmer(fish, f.kind, tex, enter, null);
        s.resident = true;
        residents.set(f.id, s);
      }).catch(e => { console.warn('рыбка ёлки не загрузилась', f.id, e); residents.delete(f.id); });
    }
  }

  window.Delivery = {
    residents: setResidents,
    init, deliver,
    ready: () => isReady,
    busy: () => active.filter(d => d.phase !== 'out').length,
    showing: () => active.some(d => d.phase === 'show' || (d.phase === 'in' && d.grow > 1.05)) || installs.some(d => d.phase === 'show'),
    installGarland, installs,
    isCarrying: id => carrying.has(id),
    reservedSlots: () => [...reserved],
    linked: () => linked, refreshLinked, mode: () => mode, roundEnabled: () => roundEnabled,
    swimmers, coneR, STAR, SWIM, star: () => star, festive: FESTIVE, inUse, ROUND,   // для отладки: просто плавающие рыбы и «нельзя» вокруг ёлки
    round: () => startRound(performance.now() / 1000),   // отладка: хоровод сейчас
  };
})();
