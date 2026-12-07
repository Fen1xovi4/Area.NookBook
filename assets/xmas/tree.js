// Ёлка подо льдом — сцена новогоднего аквариума (тип 'xmas').
//
// Утверждённый финал прототипа demos/xmas-tree/scene.html (22.11.2026, теперь в _archive/xmas/): ёлка seed 7,
// стартует пустой, игрушки приносят дети. Слои снизу вверх: вода (WebGL,
// water.js: фон, каустика, тёплое пятно) → ёлка, предметы на дне, игрушки
// (Canvas 2D, здесь) → рыбы с игрушкой (three.js, delivery.js) → искорки.
//
// Игрушки — это «рыбки» аквариума: та же запись на сервере, kind — вид листа
// (ball-plain …), texture.png — вырезанный сканером круг шара. Здесь рисунок
// «запекается» в стеклянный шар (bake.js) и висит на ветке.
//
// Наружу: XmasTree.start() → Promise, XmasTree.apply(list) — список игрушек
// с сервера (как …/fish), XmasTree.snapshot() → canvas для карточки на главной.
//
// delivery.js пользуется глобальными tree / ornaments / KINDS / IMG / ornSize /
// branchPoint / swayOf, поэтому они объявлены на верхнем уровне файла.
const XMAS_BASE = '/assets/xmas/';
let cv, ctx;
// Слой игрушек поверх гирлянды: лампочки всегда позади игрушек, но ветки,
// которые закрывают игрушку спереди, должны закрывать её и дальше. Поэтому
// в этот слой игрушки рисуются вместе с ветками перед ними — ветки стирают
// (destination-out) закрытые ими части. Получаются ровно видимые куски
// игрушек, их и кладём поверх гирлянды.
let ornCv, octx;
const IMG = {};
const names = ['scene2/bg', 'scene2/star1', 'scene2/star2', 'scene2/pearl', 'scene2/globe1',
  'scene/chest', 'scene/lantern', 'scene/gift-red', 'scene/gift-blue', 'scene/gift-white', 'core', 'leader',
  ...Array.from({length: 9}, (_, i) => 'branch' + (i + 1)),
  ...Array.from({length: 6}, (_, i) => 'front' + (i + 1))];

// Виды игрушек: size — доля высоты ёлки по большей стороне; hang — висит на
// нитке за петельку. С 24.11 листы — пустой шар, а вид задаёт лист (подпись):
// стекло / хрусталь / матовый / блёстки, обычный и ребристый (LOOK, finish+ribs
// из assets/xmas/manifest.json; здесь — запас на случай, если манифест не пришёл).
const BALL_FINISHES = ['glass', 'crystal', 'matte', 'glitter'];
const LOOK = {};
for (const f of BALL_FINISHES){
  LOOK[f === 'glass' ? 'ball-plain' : 'ball-' + f] = { finish: f, ribs: false };
  LOOK['ball-ribs-' + f] = { finish: f, ribs: true };
}
const KID = Object.fromEntries(Object.keys(LOOK).map(n => [n, { size: .056, hang: true }]));
const KINDS = [];                                  // виды, у которых уже есть запечённый спрайт (нужен delivery.js)
const GLOW = .55;                                  // яркость гирлянды
let WATER, W, H, DPR, tree, ornaments = [];
// Облегчённый режим (26.11.2026, Philips PUS7000 / Mali-G52 / 4×ARMv7): кадр ёлки
// — ~250 лап, игрушки, гирлянда — стоит 50–85 мс процессора при любом разрешении,
// телевизор выдавал 4–6 fps. Облегчённо ёлка не качается и перерисовывается, только
// когда что-то меняется (игрушку повесили, гирлянда загорается), иначе раз в 3 с;
// рыбы и вода живут своим кадром. Шары не качаются — и не держат своих WebGL-контекстов.
// Рыбы — облегчённые модели и материал, слои рыб в 0.8 разрешения (delivery.js).
//
// Режим выбирается один раз, до запуска сцены (на ходу не переключить — другие модели
// и иная графика), по порядку:
//   1. ?lite=1 / ?lite=0 в адресе — принудительно (с ?lite=0 автоматика молчит);
//   2. устройство уже выбрало облегчённый раньше (LITE_KEY, забывается через 30 дней —
//      случайно подвисший телефон не остаётся упрощённым навсегда) или сам аквариум
//      на нём перешёл в быстрый режим (aqua.fast, realistic-tank.html);
//   3. телевизор — по названию браузера (ТВ-приставки на Android часто не пишут
//      ни SmartTV, ни Android TV — узнаём по чипу: HiSilicon Hi37xx/HiDPT, MStar);
//   3а. памяти 1 ГБ и меньше (navigator.deviceMemory; есть не везде, в Safari нет);
//   4. иначе полная ёлка, но под присмотром: мало кадров на 10–30-й секунде — запомнить
//      облегчённый со следующего раза; погас WebGL — запомнить и перезагрузить сразу.
const LITE_KEY = 'aqua.xmas.lite', LITE_DAYS = 30;
const LITE_Q = new URLSearchParams(location.search).get('lite');
const IS_TV = /SmartTV|SMART-TV|NETTV|HbbTV|Tizen|Web0S|webOS|TitanOS|VIDAA|BRAVIA|Android TV|GoogleTV|CrKey|AFT[A-Z]|Opera TV|OMI\/|HiDPT|Hi37\d\d|MStar/i.test(navigator.userAgent);
const LOW_MEM = navigator.deviceMemory > 0 && navigator.deviceMemory <= 1;
let LITE_WHY = '';                                 // почему облегчённо — для отчёта /xmas-demo
const LITE = (() => {
  if (LITE_Q === '1' || LITE_Q === '0'){ LITE_WHY = 'url'; return LITE_Q === '1'; }
  try {
    if (Number(localStorage.getItem(LITE_KEY)) > Date.now()){ LITE_WHY = 'remembered'; return true; }
    if (localStorage.getItem('aqua.fast') === '1'){ LITE_WHY = 'fast'; return true; }
  } catch (e) {}
  if (IS_TV){ LITE_WHY = 'tv'; return true; }
  if (LOW_MEM){ LITE_WHY = 'mem'; return true; }
  return false;
})();
function rememberLite(){
  try { localStorage.setItem(LITE_KEY, String(Date.now() + LITE_DAYS*864e5)); } catch (e) {}
}
// Полная ёлка на слабом устройстве: судим по 10–30-й секунде после запуска (раньше
// грузятся картинки и модели). Меньше 25 кадров/с — облегчённо со следующего открытия
// (было 15: старый Android 10 держал 18 с паузами по 2 с и оставался полным;
// ПК и iPhone в это время дают 45–60). Перезагружать при зрителе не будем.
let SLOW_FPS = null;                               // замер watchSlow — для отчёта /xmas-demo
function watchSlow(){
  if (LITE || LITE_Q === '0') return;
  let n = 0, t0 = 0, raf = 0, done = false, armed = false;
  const step = ms => {
    if (!t0) t0 = ms; else n++;
    if (ms - t0 < 20000){ raf = requestAnimationFrame(step); return; }
    done = true;
    SLOW_FPS = Math.round(n / ((ms - t0)/1000) * 10) / 10;
    if (SLOW_FPS < 25) rememberLite();
  };
  setTimeout(() => { armed = true; if (!document.hidden) raf = requestAnimationFrame(step); }, 10000);
  document.addEventListener('visibilitychange', () => {   // в фоне кадров нет — замер заново
    cancelAnimationFrame(raf); t0 = 0; n = 0;
    if (armed && !done && !document.hidden) raf = requestAnimationFrame(step);
  });
  // погасла графика (на ТВ — видеопамять): страница всё равно мертва, переходим сразу
  document.addEventListener('webglcontextlost', () => {
    rememberLite();
    try { sessionStorage.setItem('aqua.xmas.reloaded', '1'); } catch (e) {}   // для отчёта /xmas-demo
    location.reload();
  }, true);
}
// Облегчённо все 2D-холсты сцены (ёлка, заготовки лап, лампочек, игрушек) — в обычной
// памяти, не в видеопамяти: на ТВ через ~65 мин видеопамяти не хватило, Chrome молча
// очистил ускоренные 2D-холсты, и ёлка исчезла (вода и рыбы — WebGL — остались).
// Ёлка облегчённо перерисовывается раз в 3 с, программная отрисовка ей не мешает.
// Исключение — fishback: в него каждый кадр копируется WebGL-холст рыб.
if (LITE){
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, opts){
    if (type === '2d' && this.id !== 'fishback' && this.id !== 'fishov')
      opts = Object.assign({ willReadFrequently: true }, opts);
    return gc.call(this, type, opts);
  };
}
const seed = 7;
// Отладка (панель debugPanel внизу файла): что рисовать на ёлке
// cut — лапы спереди закрывают шар: шар висит в хвое, а не наклеен поверх
// (включено по умолчанию 24.11.2026, до того было выключено)
const SHOW = { star: true, lights: true, cut: true };

function loadImg(src){
  return new Promise(r => { const im = new Image(); im.onload = () => r(im); im.onerror = () => r(null); im.src = src; });
}

// ctx.filter на каждой лапе стоил почти весь кадр: браузер заводит промежуточный
// слой на каждый drawImage с фильтром (36 FPS против 465 без фильтров даже на RTX 3060).
// Поэтому яркость/контраст лап, «прогрев» предметов и тёмный ствол запекаем один раз:
// лапа — в SHADE_LEVELS вариантах яркости, заодно уменьшенная до экранного размера.
const SHADE_LEVELS = 8, SHADE_MIN = .46, SHADE_MAX = .78;
// Яркость лап и ствола — множитель поверх запечённых уровней: ×1.25 подобрано
// на глаз 23.11.2026 (при ×1 ёлка на тёмной воде казалась слишком тёмной).
const TREE_BRIGHT = 1.25;
const SHADED = {};
function bakeOne(im, filter, maxW){
  const k = Math.min(1, maxW/im.width), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(im.width*k)); c.height = Math.max(1, Math.round(im.height*k));
  const x = c.getContext('2d'); x.filter = filter; x.drawImage(im, 0, 0, c.width, c.height);
  return c;
}
function bakeShades(){
  for (const n of [...Array.from({length: 9}, (_, i) => 'branch' + (i + 1)), ...Array.from({length: 6}, (_, i) => 'front' + (i + 1))]){
    SHADED[n] = [];
    for (let l = 0; l < SHADE_LEVELS; l++){
      const b = SHADE_MIN + (SHADE_MAX - SHADE_MIN)*l/(SHADE_LEVELS - 1);
      SHADED[n].push(bakeOne(IMG[n], `brightness(${(b*TREE_BRIGHT).toFixed(3)}) contrast(1.22)`, n.startsWith('front') ? 420 : 640));
    }
  }
  IMG['core#dark'] = bakeOne(IMG.core, `brightness(${(.5*TREE_BRIGHT).toFixed(3)})`, 600);
  for (const p of PROPS) if (p.warm && !IMG[p.sp + '#warm']) IMG[p.sp + '#warm'] = bakeOne(IMG[p.sp], 'sepia(.28) saturate(1.25) brightness(1.06)', 700);
}
function shadedOf(b){
  const v = shade(Math.cos(b.th))*.74, l = Math.round((v - SHADE_MIN)/(SHADE_MAX - SHADE_MIN)*(SHADE_LEVELS - 1));
  return SHADED[b.sp][Math.max(0, Math.min(SHADE_LEVELS - 1, l))];
}

function rng(s){ s = s % 2147483647; if (s <= 0) s += 2147483646; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
function hashStr(str){ let h = 2166136261; for (let i = 0; i < str.length; i++){ h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

function resize(){
  DPR = Math.min(devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  cv.width = W * DPR; cv.height = H * DPR;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ornCv.width = W * DPR; ornCv.height = H * DPR;
  octx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (tree){ const keep = ornaments; build(); ornaments = keep; }
}

// ---------- ёлка ----------
function build(){
  const R = rng(seed);
  // ёлка стоит в точке дна картинки (не экрана): FOOT — линия основания, TOP — макушка под льдом
  const cv0 = WATER.cover(W, H), FOOT = 775, TOP = 150;
  const baseY = cv0.oy + FOOT*cv0.s, treeH = (FOOT - TOP)*cv0.s, cx = W*.5;
  const maxHalf = Math.min(treeH*.44, W*.46);
  const branches = [];
  const tiers = 21;
  const pick = arr => arr[Math.floor(R()*arr.length)];
  const tierY = f => baseY - treeH*(.04 + f*.9);
  const tierHalf = f => Math.max(maxHalf*Math.pow(1 - f*.99, .9), treeH*.034);   // почти прямой конус к острой макушке
  for (let t = 0; t < tiers; t++){
    const f = t/(tiers - 1);                     // 0 низ .. 1 верх
    const y = tierY(f), half = tierHalf(f);
    const n = Math.round(12 - f*4);
    const off = R()*Math.PI*2;
    for (let i = 0; i < n; i++){
      const th = off + i/n*Math.PI*2 + (R() - .5)*.5;
      const len = half*(.85 + R()*.25);
      const s = Math.sin(th);
      let type, sp;
      if (Math.abs(s) < .5){
        type = 'front';                          // лапа смотрит на нас — рисуем «торцом»
        sp = 'front' + (f < .3 ? pick([1, 2]) : f < .65 ? pick([3, 4]) : pick([5, 6]));
      } else if (f > .76){
        type = 'up';                             // верхние лапы растут вверх
        sp = 'branch' + (f < .8 ? pick([5, 6, 7]) : pick([7, 8, 9]));
      } else {
        type = 'side';
        sp = 'branch' + (f < .3 ? pick([1, 2, 3]) : pick([3, 4, 5, 6, 7]));
      }
      branches.push({ th, type, f, y: y + (R() - .5)*treeH*.01, len, sp, ph: R()*6, droop: .06 + (1 - f)*.12 + R()*.06,
                      base: treeH*(.008 + R()*.012) });
    }
  }
  // доп. передние лапы по центру каждого яруса — закрывают ствол
  for (let t = 0; t < tiers; t++){
    const f = t/(tiers - 1), y = tierY(f) + treeH*.012, half = tierHalf(f);
    for (const th of [-.25 + (R() - .5)*.2, .25 + (R() - .5)*.2])
      branches.push({ th, type: 'front', extra: true, f, y, len: half*.9, sp: 'front' + (f < .3 ? pick([1, 2]) : f < .65 ? pick([3, 4]) : pick([5, 6])),
                      ph: R()*6, droop: .1, base: 0 });
  }
  // глубина лапы не меняется — сортируем один раз, а не каждый кадр
  branches.sort((a, b) => Math.cos(a.th) - Math.cos(b.th));
  tree = { cx, baseY, treeH, maxHalf, branches, topY: baseY - treeH*.91, tierY, tierHalf };
  // места для игрушек: лапы, повёрнутые к зрителю
  tree.slots = branches.filter(b => Math.cos(b.th) > .15)
    .flatMap(b => [{ b, f: .45 + R()*.15 }, { b, f: .75 + R()*.15 }]);
  // куда можно вешать: лапа смотрит на зрителя и точка внутри силуэта ёлки
  tree.good = tree.slots.map((s, i) => i).filter(i => {
    const s = tree.slots[i], p = branchPoint(s.b, s.f, 0);
    const f = (tree.baseY - tree.treeH*.04 - p.y)/(tree.treeH*.9);
    return Math.cos(s.b.th) > .2 && f > -.02 && f < .95 && Math.abs(p.x - tree.cx) < tree.tierHalf(Math.max(0, f))*.97;
  });
  ornaments = [];
  coverCache.clear();
  buildLights(R);
  WATER.st.tree = [tree.cx, tree.baseY - tree.treeH*.02, tree.maxHalf*1.45];
}

// Гирлянда — один провод спиралью вокруг ёлки, LIGHT_TURNS витков. Начало —
// спереди прямо под звездой (как вешают настоящую: с макушки вниз), поэтому
// угол отсчитывается от верхнего конца. Точка спирали — на поверхности конуса чуть внутри кончиков
// лап; смотрим немного сверху, поэтому передняя половина витка ниже задней.
// z = cos угла: передние лампочки поверх лап, задние уходят за ёлку и
// проглядывают только в просветах (рисуются вперемешку с лапами по глубине).
const LIGHT_TURNS = 6.2;                           // последний, маленький виток — под самой звездой
function buildLights(R){
  const { cx, treeH, tierY, tierHalf } = tree;
  const thTop = .35, f0 = -.015, f1 = .965;           // верхний конец: чуть правее центра, спереди; нижний — по самому низу лап (24.11, было .03)
  const at = s => {
    const f = f0 + (f1 - f0)*s, th = thTop - Math.PI*2*LIGHT_TURNS*(1 - s), rad = tierHalf(f)*.86;
    return { f, th, rad, X: Math.sin(th)*rad, Y: (treeH*.9)*(f - f0), Z: Math.cos(th)*rad };
  };
  // лампочки — через равные отрезки провода (по длине в пространстве, а не по углу)
  // на узкой верхушке лампочки чаще — иначе на маленьком витке их две-три
  const step = q => treeH*.034*Math.max(.55, Math.min(1, q.rad/(treeH*.12))), pts = [];
  let prev = at(0), acc = 1e9, g = 0;
  for (let i = 1; i <= 4000; i++){
    const s = i/4000, q = at(s);
    acc += Math.hypot(q.X - prev.X, q.Y - prev.Y, q.Z - prev.Z); prev = q;
    if (acc < step(q)) continue;
    acc = 0;
    pts.push({ X: q.X, Z: q.Z, x: cx + q.X, y: tierY(q.f) + Math.cos(q.th)*q.rad*.2 + treeH*.012 + (R() - .5)*treeH*.003,
               z: Math.cos(q.th), ph: R()*6, sp: .6 + R()*.9, k: s*8, g: g++ });
  }
  tree.swags = [pts];
  tree.lightsN = g;
  // куски гирлянды (GSEG): поровну лампочек, первый — у макушки (провод здесь
  // идёт от основания вверх, поэтому счёт обратный); ci — номер лампочки в куске
  // сверху вниз, в этом порядке кусок и вешается
  for (const p of pts) p.seg = GSEG.n - 1 - Math.min(GSEG.n - 1, Math.floor(p.g*GSEG.n/g));
  tree.segLen = Array.from({ length: GSEG.n }, (_, k) => pts.filter(p => p.seg === k).length);
  const last = []; for (const p of pts) last[p.seg] = p.g;
  for (const p of pts) p.ci = last[p.seg] - p.g;
  bindLights();
}

// Гирлянда закреплена на лапах: точка крепления через каждые восемь лампочек,
// каждая привязана к ближайшей лапе той же стороны ёлки и качается вместе с ней. Провод между креплениями идёт за ними, а провисшие
// участки ещё чуть покачиваются сами, как маятник.
function bindLights(){
  tree.swags.forEach((sw, k) => {
    for (const p of sw){ p.x0 = p.x; p.y0 = p.y; }
    const n = sw.length - 1, idx = [];
    for (let i = 0; i < n; i += 8) idx.push(i);
    idx.push(n);
    sw.anchors = idx.map(i => {
      const p = sw[i];
      let best = null, bd = Infinity;
      const near = tree.branches.filter(b => Math.abs(Math.cos(b.th) - p.z) < .35);
      for (const b of near) for (let a = .3; a <= 1.001; a += .1){
        const q = branchPoint(b, a, 0), d = Math.hypot(q.x - p.x0, q.y - p.y0);
        if (d < bd){ bd = d; best = { b, a, q }; }
      }
      return { i, b: best.b, a: best.a, rx: best.q.x, ry: best.q.y };
    });
    sw.ph = k*1.7;
  });
}
function moveLights(t){
  const amp = tree.treeH*.004;                      // своё покачивание провисшего провода
  for (const sw of tree.swags){
    const A = sw.anchors;
    const d = A.map(a => { const q = branchPoint(a.b, a.a, t); return [q.x - a.rx, q.y - a.ry]; });
    for (let j = 0; j < A.length - 1; j++){
      const i0 = A[j].i, i1 = A[j + 1].i;
      for (let i = i0; i <= i1; i++){
        const u = i1 > i0 ? (i - i0)/(i1 - i0) : 0, sag = Math.sin(u*Math.PI);
        const p = sw[i];
        p.x = p.x0 + d[j][0] + (d[j + 1][0] - d[j][0])*u + Math.sin(t*.9 + sw.ph + j)*amp*sag;
        p.y = p.y0 + d[j][1] + (d[j + 1][1] - d[j][1])*u + Math.sin(t*1.3 + sw.ph + j*2)*amp*.4*sag;
      }
    }
  }
}

// ---------- режимы гирлянды ----------
// Как у настоящего контроллера: гирлянда сама переключает программы. Каждая
// играет 15–25 с и за 1.5 с перетекает в следующую; порядок случайный, подряд
// одна и та же не идёт, «ровно» выпадает чаще — ёлка не должна мигать без
// передышки. Пока рыбка показывает игрушку крупно — спокойный режим.
// Функция режима: (лампочка, время, время с начала режима) → яркость 0..1.
// Быстрее 2.5 вспышки в секунду ничего не мигает: на большом экране это строб.
const sm = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a)/(b - a))); return x*x*(3 - 2*x); };
const fract = x => x - Math.floor(x);
const LIGHT_MODES = {
  steady:  (p, t) => .8 + .2*Math.sin(t*p.sp*2 + p.ph),
  breathe: (p, t, u) => .06 + .94*(.5 - .5*Math.cos(u*Math.PI*2/4.5)),
  alternate: (p, t, u) => {                          // через один, чётко
    const s = sm(.35, .65, .5 + .5*Math.sin(u*Math.PI/.8));
    return .08 + .92*(p.g % 2 ? s : 1 - s);
  },
  chase: (p, t, u) => {                              // бегущие огни вдоль провода
    const ph = fract(p.g/tree.lightsN*5 - u*.45);
    return .1 + .9*Math.pow(1 - ph, 3);
  },
  rise: (p, t, u) => {                               // волна от основания к макушке
    const front = fract(u/3.2)*1.5 - .25, v = p.k/8;
    return .12 + .88*Math.exp(-Math.pow((v - front)/.14, 2));
  },
  twinkle: (p, t) => .3 + .7*Math.pow(Math.max(0, Math.sin(t*p.sp*2.7 + p.ph*7)), 10),
  fadeAlt: (p, t, u) => .08 + .92*(.5 + .5*Math.sin(u*Math.PI*2/5 + (p.g % 2)*Math.PI)),
  flash: (p, t, u) => {                              // три вспышки, потом горит
    const c = u % 3;
    return c < 1.2 ? ((c % .4) < .2 ? 1 : .07) : .95;
  },
};
const LIGHT_WEIGHTS = { steady: 3, breathe: 1, alternate: 1, chase: 1, rise: 1, twinkle: 1, fadeAlt: 1, flash: 1 };
const LIGHTS = { cur: 'steady', prev: null, start: 0, until: 20, fade: 1.5 };
// названия режимов — для панели отладки
const LIGHT_TITLES = { steady: 'ровно (лёгкое мерцание)', breathe: 'дыхание', alternate: 'через одну', chase: 'бегущие огни',
  rise: 'волна снизу вверх', twinkle: 'искорки', fadeAlt: 'плавно через одну', flash: 'три вспышки' };
function nextLightMode(t){
  const L = LIGHTS, calm = window.Delivery && Delivery.showing && Delivery.showing();
  if (L.forced) return;                              // отладка держит выбранный режим
  if (calm){ if (L.cur !== 'steady') switchLights('steady', t, 6); else L.until = Math.max(L.until, t + 6); return; }
  if (t < L.until) return;
  const pool = Object.keys(LIGHT_WEIGHTS).filter(m => m !== L.cur);
  let r = Math.random()*pool.reduce((a, m) => a + LIGHT_WEIGHTS[m], 0), pick = pool[0];
  for (const m of pool){ r -= LIGHT_WEIGHTS[m]; if (r <= 0){ pick = m; break; } }
  switchLights(pick, t, 15 + Math.random()*10);
}
function switchLights(mode, t, dur){
  const L = LIGHTS;
  L.prev = L.cur; L.prevStart = L.start; L.cur = mode; L.start = t; L.until = t + dur;
}
function lightLevel(p, t){
  const L = LIGHTS, a = LIGHT_MODES[L.cur](p, t, t - L.start);
  const k = (t - L.start)/L.fade;
  if (!L.prev || k >= 1) return a;
  const b = LIGHT_MODES[L.prev](p, t, t - L.prevStart), e = k*k*(3 - 2*k);
  return b + (a - b)*e;
}
// макушка: в режиме «снизу вверх» звезда вспыхивает, когда волна до неё дошла
function starBoost(t){
  const L = LIGHTS;
  if (L.cur !== 'rise') return 0;
  const front = fract((t - L.start)/3.2)*1.5 - .25;
  return Math.exp(-Math.pow((front - 1.08)/.12, 2))*Math.min(1, (t - L.start)/L.fade);
}

function swayOf(b, t){ return Math.sin(t*.7 + b.ph)*.035*(.6 + Math.cos(b.th)*.4); }

function frontGeom(b){
  const im = IMG[b.sp], s = Math.sin(b.th), c = Math.cos(b.th);
  const w = b.len*(b.extra ? .5 : .6)*(.8 + .2*Math.abs(c)), h = im.height*w/im.width;
  return { im, w, h, x: tree.cx + s*b.len*.9, y: b.y - h*.25 };
}

// точка на лапе, где висит игрушка
function branchPoint(b, along, t){
  const s = Math.sin(b.th), c = Math.cos(b.th), sway = swayOf(b, t);
  if (b.type === 'front'){
    const g = frontGeom(b);
    return { x: g.x + (along - .7)*g.w*.6 + sway*g.w*.3, y: g.y + g.h*.45 + sway*g.h*.2, z: c };
  }
  const bx = tree.cx + s*b.base, L = b.len*along*Math.max(Math.abs(s), .38);
  if (b.type === 'up') return { x: bx + Math.sign(s)*L*.9, y: b.y - L*.4 + sway*L, z: c };
  const ang = b.droop*along + sway;
  return { x: bx + Math.sign(s)*L*Math.cos(ang), y: b.y + L*Math.sin(ang), z: c };
}

function shade(z){ return .62 + .43*(z*.5 + .5); }  // задние лапы темнее

function drawBranch(b, t){
  const im = shadedOf(b);
  const s = Math.sin(b.th), sway = swayOf(b, t);
  ctx.save();
  if (b.type === 'front'){
    const g = frontGeom(b);
    ctx.translate(g.x, g.y);
    ctx.rotate(sway*.6);
    if (b.ph > 3) ctx.scale(-1, 1);
    ctx.drawImage(im, -g.w/2, 0, g.w, g.h);
  } else {
    const sx = Math.max(Math.abs(s), .38), scale = b.len/im.width;
    ctx.translate(tree.cx + s*b.base, b.y);
    ctx.scale(s < 0 ? -sx : sx, 1);
    ctx.rotate((b.type === 'up' ? -.3 : b.droop*.5) + sway);
    ctx.drawImage(im, 0, -im.height*scale*.5, b.len, im.height*scale);
  }
  ctx.restore();
}

// ---------- игрушки ----------
function ornSize(kind){
  const im = IMG[kind.sp], s = tree.treeH*kind.size*1.28, k = s/Math.max(im.width, im.height);
  return { w: im.width*k, h: im.height*k };
}

function ornamentPos(o, t){
  const sl = tree.slots[o.slot], p = branchPoint(sl.b, sl.f, t);
  const { w, h } = ornSize(o.kind);
  if (!o.kind.hang) return { x: p.x, y: p.y, rot: swayOf(sl.b, t)*.5, w, h, ax: .5, ay: .45, z: p.z };
  const rot = Math.sin(t*1.1 + o.ph)*.07 + swayOf(sl.b, t);
  return { x: p.x, y: p.y, rot, w, h, ax: o.kind.ax ?? .5, ay: 0, z: p.z, str: o.str, t };   // ax — петелька (у трости сбоку)
}

// Покачивание шара (из архивного демо шаров 22.11): рисунок поворачивается
// вокруг вертикальной оси на ±SWING.amp, блики стоят на месте. Шары рисуются
// шейдером каждый кадр, все сразу в атлас (BallLive в bake.js), и кладутся
// поверх неподвижного спрайта. Заранее запечённые кадры дёргались.
// Размер клетки — по экранному размеру шара. На слабом устройстве (автокачество
// опустилось до самого низа) шары замирают.
const SWING = { on: !LITE, amp: .42, speed: .55 };
let swingSize = 0, LIVE = null;
// Вид шара (BALL_FINISH в bake.js) — по листу (LOOK). В отладке можно
// переопределить: всем один вид или «вперемешку» — по id (на всех экранах одинаково).
const FINISH = { mode: 'sheet' };
const lookFor = (id, kind) => {
  if (FINISH.mode === 'sheet') return LOOK[kind] || LOOK['ball-plain'];
  if (FINISH.mode === 'mix'){ const ks = Object.keys(LOOK); return LOOK[ks[hashStr(String(id) + '#f') % ks.length]]; }
  return LOOK[FINISH.mode] || LOOK['ball-plain'];
};
function bakeSwingBall(img, look = LOOK['ball-plain']){
  const finish = look.finish, ribs = look.ribs;
  ensureSwingSize();                                // один раз: новый размер = новый WebGL-контекст в bake.js
  const c = bakeBall(img, CAP, { size: swingSize, finish, ribs });
  if (SWING.on) try { LIVE = LIVE || BallLive(swingSize); c.live = LIVE.add(img, finish, ribs); }
  catch (e) { console.warn('живое покачивание недоступно', e); }
  c.src = img;                                      // для перезапекания другим видом
  return c;
}
// ---------- объёмные игрушки (assets/xmas/ornament3d.js) ----------
// Колокольчик, сосулька, трость, шишка, бант: модель, рисунок ребёнка спереди,
// вид листа (стекло / матовый / блёстки / бархат), золотая шапочка. Качаются, как
// шары: все модели каждый кадр рисуются в свой атлас MLIVE (Orn3D.Live), спрайт
// под ним — та же клетка на угле 0. Висят за петельку (ax — где она по ширине).
// size — доля высоты ёлки по большей стороне рамки (в рамке запас на поворот).
const MODEL_SIZE = { bell: .07, icicle: .09, cane: .085, pinecone: .072, bow: .062 };
// ширина к шару того же класса — для раскладки (fitOf): бант шире, сосулька уже
const MODEL_FIT = { bell: 1.15, icicle: .6, cane: 1, pinecone: 1, bow: 1.35 };
const MODEL_ENTRY = {}, MODEL_READY = {};          // имя листа → запись манифеста; модель → Promise | модель
let MLIVE = null;
function ensureSwingSize(){
  if (!swingSize){
    const px = tree.treeH*KID['ball-plain'].size*1.28*(DPR || 1);
    swingSize = Math.min(256, Math.max(64, Math.ceil(px*1.3/16)*16));
  }
}
// спрайт модели — синхронно, когда модель уже загружена (иначе — исключение)
function bakeModelSprite(img, kind){
  const e = MODEL_ENTRY[kind], m = e && MODEL_READY[e.model];
  if (!m || typeof m.then === 'function') throw new Error('модель ещё не загружена: ' + kind);
  ensureSwingSize();
  MLIVE = MLIVE || Orn3D.Live(Math.max(128, swingSize));
  const h = MLIVE.add(m, e, e.finish, Orn3D.drawingTexture(img));
  const c = MLIVE.still(h);
  c.src = img; c.isModel = true;
  // Облегчённо игрушка не качается: неподвижный спрайт готов — клетку атласа с
  // текстурой рисунка (1024 с мипмапами, ~4 МБ видеопамяти на игрушку) сразу
  // отдаём. На ТВ атлас 3D-игрушек занимал 43 МБ и со временем выбивал WebGL.
  if (LITE) MLIVE.remove(h); else c.mlive = h;
  return c;
}
async function bakeModelFor(img, kind){
  const e = MODEL_ENTRY[kind];
  if (e && MODEL_READY[e.model] && typeof MODEL_READY[e.model].then === 'function') await MODEL_READY[e.model];
  return bakeModelSprite(img, kind);
}
const isModelKind = kind => !!(KID[kind] && KID[kind].model);

// сменить вид всем уже висящим (и несомым) шарам
function refinish(){
  const all = [...ornaments, ...flying.values(), ...queue.map(q => q.o)];
  for (const o of all){
    const key = o.kind && o.kind.sp, old = IMG[key];
    if (!old || !old.src || old.mlive || old.isModel) continue;     // объёмные — вид из листа, не перепекаем
    let nw; try { nw = bakeSwingBall(old.src, lookFor(o.id, o.kind.kn)); } catch (e) { continue; }
    if (old.live && LIVE) LIVE.remove(old.live);
    IMG[key] = nw;
  }
}
function freeSprite(key){
  const im = IMG[key]; if (!im) return;
  if (im.live && LIVE) LIVE.remove(im.live);
  if (im.mlive && MLIVE) MLIVE.remove(im.mlive);
  delete IMG[key];
}
const swingAngle = (o, t) => Math.sin(t*SWING.speed + o.ph*1.7)*SWING.amp;
const swingLive = () => SWING.on && (LIVE || MLIVE) && QUALITY.i < QUALITY.levels.length - 1;
function drawLive(t){                               // раз в кадр, до рисования игрушек
  if (!swingLive()) return;
  const list = [];
  const ml = [];
  for (const o of ornaments){ const im = IMG[o.kind.sp]; if (im && im.live) list.push([im.live, swingAngle(o, t)]); else if (im && im.mlive) ml.push([im.mlive, swingAngle(o, t)]); }
  if (list.length) LIVE.draw(list);
  if (ml.length && MLIVE) MLIVE.draw(ml);
}

// Тень шара на хвое: свет в шаре (bake.js) — слева сверху, поэтому тень мягким
// пятном вправо-вниз. Рисуется на ёлку в порядке глубины перед самим шаром:
// лапы спереди её закрывают, как и полагается. Без неё шар «наклеен» на белый снег.
const BALL_SHADOW = { on: true, a: .7, dx: .3, dy: .45, r: 1.6 };
let shadowSprite = null;
function shadowOf(){
  if (shadowSprite) return shadowSprite;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(3,16,14,1)'); g.addColorStop(.45, 'rgba(3,16,14,.7)'); g.addColorStop(1, 'rgba(3,16,14,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return shadowSprite = c;
}
function drawBallShadow(o, p){
  if (!BALL_SHADOW.on || !o.kind.hang) return;
  const S = BALL_SHADOW, r = p.w/2;
  const cx = p.x + Math.sin(-p.rot)*(p.str || 0), cy = p.y + (p.str || 0) + p.h - r;   // центр шара
  const R = r*S.r;
  ctx.globalAlpha = S.a*fadeOf(o);
  ctx.drawImage(shadowOf(), cx + r*S.dx - R, cy + r*S.dy - R, R*2, R*2);
  ctx.globalAlpha = 1;
}

// тающий шар (ёлка полна, его место занял новый) — прозрачность 1 → 0 за FADE_MS
const fadeOf = o => o.fading ? Math.max(0, 1 - (performance.now() - o.fading)/FADE_MS) : 1;
function drawOrnament(o, p){
  const im = IMG[o.kind.sp];
  ctx.save();
  ctx.globalAlpha = fadeOf(o);
  ctx.translate(p.x, p.y);
  if (o.kind.hang && p.str){                       // нитка до петельки
    ctx.strokeStyle = 'rgba(235,215,150,.55)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.sin(-p.rot)*p.str, p.str); ctx.stroke();
  }
  ctx.rotate(p.rot);
  if (o.kind.hang && p.str) ctx.translate(0, p.str);
  // объёмная качается — только живая клетка (неподвижный спрайт выглядывал бы из-под повёрнутой);
  // шар непрозрачный — живой кладётся поверх неподвижного (шапочка остаётся от спрайта)
  if (im.mlive && swingLive()) ctx.drawImage(MLIVE.canvas, ...MLIVE.src(im.mlive, im.box), -p.w*p.ax, -p.h*p.ay, p.w, p.h);
  else ctx.drawImage(im, -p.w*p.ax, -p.h*p.ay, p.w, p.h);
  if (im.live && swingLive()) ctx.drawImage(LIVE.canvas, ...LIVE.src(im.live, im.box), -p.w*p.ax, -p.h*p.ay, p.w, p.h);
  ctx.restore();
}

// ---------- предметы на дне ----------
// x, y — точка, где предмет стоит на песке (пиксели картинки фона); w — ширина на
// переднем крае, вдали меньше (перспектива). warm — холодные предметы прогреваем;
// shine — светится изнутри с пульсом; glow — живой свет фонаря.
const FOOT_Y = 775;                                // линия основания ёлки: что дальше — за ёлкой
const PROPS = [
  { sp: 'scene/lantern',    x: 300,  y: 680, w: 120, glow: true, warm: true },
  { sp: 'scene2/star2',     x: 1430, y: 690, w: 130, shine: .9 },
  { sp: 'scene2/globe1',    x: 1190, y: 668, w: 90,  shine: 1.1 },
  { sp: 'scene/chest',      x: 1395, y: 790, w: 300, warm: true },
  { sp: 'scene/gift-blue',  x: 455,  y: 712, w: 160, warm: true },
  { sp: 'scene/gift-red',   x: 180,  y: 915, w: 170, warm: true },
  { sp: 'scene2/star1',     x: 600,  y: 885, w: 125, shine: .8 },
  { sp: 'scene2/pearl',     x: 1300, y: 905, w: 140, shine: 1 },
  { sp: 'scene/gift-white', x: 1560, y: 880, w: 165, warm: true },
];
const persp = y => .42 + .58*Math.max(0, Math.min(1, (y - 630)/(941 - 630)));
const PROPS_BACK = PROPS.filter(p => p.y <= FOOT_Y).sort((a, b) => a.y - b.y);
const PROPS_FRONT = PROPS.filter(p => p.y > FOOT_Y).sort((a, b) => a.y - b.y);

function glowAt(x, y, r, stops){
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [o, c] of stops) g.addColorStop(o, c);
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r*2, r*2); ctx.restore();
}
function drawProps(list, t){
  const c = WATER.cover(W, H);
  for (const p of list){
    const im = IMG[p.sp]; if (!im) continue;
    const w = p.w*persp(p.y)*c.s, h = im.height*w/im.width;
    const x = c.ox + p.x*c.s - w/2, y = c.oy + p.y*c.s - h;
    ctx.drawImage(p.warm ? IMG[p.sp + '#warm'] : im, x, y, w, h);
    if (p.shine){
      const f = (.75 + .25*Math.sin(t*1.6 + p.x*.01))*p.shine;
      glowAt(x + w*.5, y + h*.5, w*1.1, [[0, `rgba(255,205,120,${.42*f})`], [.4, `rgba(255,175,80,${.14*f})`], [1, 'rgba(255,160,60,0)']]);
    }
    if (p.glow){
      const f = .8 + .12*Math.sin(t*7.3) + .08*Math.sin(t*13.1 + 1);
      glowAt(x + w*.5, y + h*.42, w*1.6, [[0, `rgba(255,200,110,${.45*f})`], [.35, `rgba(255,170,80,${.15*f})`], [1, 'rgba(255,160,60,0)']]);
    }
  }
}

// ---------- кадр ----------
// Облегчённый режим — см. LITE в начале файла.
let liteSig = '', liteUntil = 0, liteAt = 0;
function liteSkip(ms){
  const L = tree.swags && tree.swags[0] || [];
  let lit = 0; for (const b of L) if (b.vis == null || b.vis > 0) lit++;
  const sig = ornaments.length + '/' + ornaments.filter(o => o.fading).length + '/' + L.length + ':' + lit + '/' + W + 'x' + H;
  if (sig !== liteSig){ liteSig = sig; liteUntil = ms + 1500; }
  if (ms < liteUntil) return false;                  // что-то меняется — рисуем каждый кадр
  if (ms - liteAt < 3000) return true;
  liteAt = ms; return false;
}
function frame(ms){
  if (LITE && tree && liteSkip(ms)){ requestAnimationFrame(frame); return; }
  const t = LITE ? 0 : ms/1000;
  ctx.clearRect(0, 0, W, H);
  drawProps(PROPS_BACK, t);

  // тень ёлки на песке
  const sh = ctx.createRadialGradient(tree.cx, tree.baseY, 0, tree.cx, tree.baseY, tree.maxHalf*1.1);
  sh.addColorStop(0, 'rgba(5,15,35,.55)'); sh.addColorStop(1, 'rgba(5,15,35,0)');
  ctx.save(); ctx.translate(tree.cx, tree.baseY); ctx.scale(1, .16); ctx.translate(-tree.cx, -tree.baseY);
  ctx.fillStyle = sh; ctx.fillRect(tree.cx - tree.maxHalf*1.2, tree.baseY - tree.maxHalf*1.2, tree.maxHalf*2.4, tree.maxHalf*2.4); ctx.restore();

  // лапы уже отсортированы по глубине; ствол и макушка — между задними и передними,
  // игрушки — чуть впереди своей лапы
  const items = [];
  fadeTick(ms);
  for (const o of ornaments){ if (!IMG[o.kind.sp]) continue; const p = ornamentPos(o, t); items.push({ z: p.z + .3, o, p }); }
  // гирлянда: лампочка и кусок провода чуть впереди лап своей стороны
  prepLights(t);
  drawLive(t);
  const L = SHOW.lights ? tree.swags[0] : [];
  for (let i = 0; i < L.length; i++){
    items.push({ z: L[i].z + .22, bulb: L[i] });
    if (i) items.push({ z: (L[i - 1].z + L[i].z)/2 + .2, a: L[i - 1], b: L[i] });
  }
  items.sort((a, b) => a.z - b.z);
  let k = 0, coreDone = false;
  const boxes = [];                                  // рамки уже нарисованных игрушек
  const hasOrn = ornaments.length > 0;
  // облегчённо холст игрушек живёт только на время перерисовки (8 МБ видеопамяти на 1080p)
  if (hasOrn && LITE && ornCv.width !== cv.width){ ornCv.width = cv.width; ornCv.height = cv.height; octx.setTransform(DPR, 0, 0, DPR, 0, 0); }
  if (hasOrn) octx.clearRect(0, 0, W, H);
  const main = ctx;
  const ornament = it => {
    if (it.bulb){ drawBulb(it.bulb, t); return; }
    if (it.a){                                       // провод — только между повешенными лампочками
      const v = Math.min(it.a.vis == null ? 1 : it.a.vis, it.b.vis == null ? 1 : it.b.vis);
      if (v > 0){ ctx.globalAlpha = v; drawWire(it.a, it.b); ctx.globalAlpha = 1; }
      return;
    }
    drawBallShadow(it.o, it.p);
    drawOrnament(it.o, it.p);
    ctx = octx; drawOrnament(it.o, it.p); ctx = main;
    const p = it.p, top = p.y + (it.o.kind.hang ? (p.str || 0) : -p.h*p.ay);
    if (SHOW.cut) boxes.push({ x0: p.x - p.w*.7, x1: p.x + p.w*.7, y0: top - p.h*.1, y1: top + p.h*1.1 });
  };
  for (const b of tree.branches){
    const z = Math.cos(b.th);
    if (!coreDone && z > -.05){ drawCore(); drawLeader(t); coreDone = true; }
    while (k < items.length && items[k].z <= z){ ornament(items[k]); k++; }
    drawBranch(b, t);
    // ветка впереди игрушки стирает закрытую ею часть в слое игрушек
    if (boxes.length){
      const bb = branchBox(b);
      if (boxes.some(o => o.x0 < bb.x1 && o.x1 > bb.x0 && o.y0 < bb.y1 && o.y1 > bb.y0)){
        octx.globalCompositeOperation = 'destination-out';
        ctx = octx; drawBranch(b, t); ctx = main;
        octx.globalCompositeOperation = 'source-over';
      }
    }
  }
  if (!coreDone){ drawCore(); drawLeader(t); }
  for (; k < items.length; k++) ornament(items[k]);

  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  // игрушки — всегда поверх гирлянды (видимые их части, см. ornCv)
  if (hasOrn){ ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(ornCv, 0, 0); ctx.restore(); }
  if (LITE && ornCv.width > 1){ ornCv.width = ornCv.height = 1; }
  drawTopStar(t);
  drawProps(PROPS_FRONT, t);
  requestAnimationFrame(frame);
}

// грубая рамка лапы на экране — чтобы не стирать слой игрушек лапами, которые их не задевают
function branchBox(b){
  const s = Math.sin(b.th);
  if (b.type === 'front'){
    const g = frontGeom(b);
    return { x0: g.x - g.w*.6, x1: g.x + g.w*.6, y0: g.y - g.h*.1, y1: g.y + g.h*1.1 };
  }
  const x0 = tree.cx + s*b.base, L = b.len*Math.max(Math.abs(s), .38)*1.05;
  const xa = Math.min(x0, x0 + Math.sign(s)*L), xb = Math.max(x0, x0 + Math.sign(s)*L);
  return { x0: xa, x1: xb, y0: b.y - L*.6, y1: b.y + L*.6 };
}

function drawCore(){
  const im = IMG['core#dark'], h = tree.treeH*.93, w = im.width*h/im.height;
  ctx.drawImage(im, tree.cx - w/2, tree.baseY - h, w, h);
}
function drawLeader(t){
  const im = IMG.leader, h = tree.treeH*.11, w = im.width*h/im.height;
  ctx.save();
  if (STAR3D && SHOW.star){                          // побег уходит в стержень звезды — выше не рисуем
    const f = starPose(t).foot;
    ctx.beginPath(); ctx.rect(0, f, W, H - f); ctx.clip();
  }
  ctx.translate(tree.cx, tree.topY + h*.17);
  ctx.rotate(Math.sin(t*.6)*.015);
  ctx.drawImage(im, -w/2, -h, w, h);
  ctx.restore();
}
// Звезда на макушке. Есть 3D-звезда (модель Meshy, assets/xmas/models/star-top.glb,
// рисует delivery.js в слое three.js над ёлкой) — здесь остаётся только сияние
// за ней; нет (не загрузилась) — плоская звезда из пробной раскраски, как раньше.
let STAR3D = false;
// foot — экранная высота низа стержня 3D-звезды: стержень надет на макушку,
// побег (drawLeader) выше этой линии не рисуется — уходит внутрь отверстия
const STAR_FOOT = .7;                              // было .85 — звезду подняли (24.11)
function starPose(t){
  const y = tree.topY - tree.treeH*.095, s = tree.treeH*.09;
  return { x: tree.cx + Math.sin(t*.6)*tree.treeH*.003, y, s, foot: y + s*STAR_FOOT,
           boost: starBoost(t), sway: Math.sin(t*.6)*.015 };
}
function drawTopStar(t){
  if (!SHOW.star) return;
  const P = starPose(t), s = P.s;
  const pulse = .85 + .15*Math.sin(t*2) + .9*P.boost;
  glowAt(P.x, P.y, s*1.1, [[0, `rgba(255,220,120,${.55*pulse})`], [.35, `rgba(255,200,90,${.18*pulse})`], [1, 'rgba(255,200,90,0)']]);
  const im = IMG.kidtop; if (STAR3D || !im) return;
  const m = Math.max(im.width, im.height), w = s*im.width/m, h = s*im.height/m;
  ctx.drawImage(im, P.x - w/2, P.y - h*.45, w, h);
}
// Лампочки гирлянды — матовые шарики на серебристом витом проводе, сверху у
// каждой золотая шапочка с фигурным краем и колечком, как у ёлочного шара.
// Светится только шарик: шапочка одинакова в обоих спрайтах и остаётся металлом. Цвета идут по кругу из
// палитры LIGHT_COLORS. Потом палитру будет задавать раскраска «огоньки»:
// XmasTree.setLightColors(['#e23', …]) — по одному цвету на лампочку листа.
// Спрайты на каждый цвет рисуются один раз: погасшая лампочка (тёмное
// матовое стекло своего цвета — видна всегда) и горящая (светится изнутри).
// В кадре горящая кладётся поверх погасшей с прозрачностью = яркость.
let LIGHT_COLORS = ['#e8322e', '#2f7fe6', '#ffc21f', '#2fb14d'];
const BULB = { W: 48, H: 78 };                      // спрайт, px: колечко, шапочка, шарик
const bulbCache = {};
function rgbOf(hex){
  const h = hex.replace('#', ''), n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}
const rgba = (c, a) => `rgba(${c.map(v => Math.round(Math.max(0, Math.min(255, v)))).join(',')},${a})`;
const mixc = (c, d, k) => c.map((v, i) => v + (d[i] - v)*k);
function bulbSprite(hex, lit){
  const c = document.createElement('canvas'); c.width = BULB.W; c.height = BULB.H;
  const x = c.getContext('2d'), w = BULB.W, h = BULB.H, cx = w/2, col = rgbOf(hex);
  const R = w*.44, cy = h - R - 1;                   // шарик
  // шарик: матовое стекло — свет рассеян, без резких бликов
  const g = x.createRadialGradient(cx - R*.25, cy - R*.3, 0, cx, cy, R);
  if (lit){
    g.addColorStop(0, rgba(mixc(col, [255, 255, 255], .75), 1));
    g.addColorStop(.45, rgba(mixc(col, [255, 255, 255], .25), 1));
    g.addColorStop(1, rgba(col, 1));
  } else {
    g.addColorStop(0, rgba(mixc(col, [0, 0, 0], .35), .95));
    g.addColorStop(.7, rgba(mixc(col, [0, 0, 0], .55), .95));
    g.addColorStop(1, rgba(mixc(col, [0, 0, 0], .7), .95));
  }
  x.fillStyle = g; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.fill();
  if (!lit){                                         // мягкий матовый блик — стекло видно и выключенным
    const hl = x.createRadialGradient(cx - R*.35, cy - R*.4, 0, cx - R*.35, cy - R*.4, R*.6);
    hl.addColorStop(0, 'rgba(255,255,255,.32)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = hl; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.fill();
  }
  drawBulbCap(x, cx, cy - R);
  return c;
}
// золотая шапочка: колечко, цилиндр с поясками и фигурный нижний край,
// который чуть заходит на шарик (topY — верх шарика)
function drawBulbCap(x, cx, topY){
  const cw = BULB.W*.4, ch = BULB.H*.2, y1 = topY + ch*.22, y0 = y1 - ch;
  const gold = (a, b) => {
    const g = x.createLinearGradient(a, 0, b, 0);
    g.addColorStop(0, '#6e4f12'); g.addColorStop(.3, '#f7e2a0'); g.addColorStop(.55, '#d4a43e'); g.addColorStop(1, '#5c410e');
    return g;
  };
  // колечко
  const lr = cw*.3, ly = y0 - lr*.75;
  x.strokeStyle = gold(cx - lr, cx + lr); x.lineWidth = 2.2;
  x.beginPath(); x.arc(cx, ly, lr, 0, 7); x.stroke();
  // корпус с фигурным краем: полукруглые «лепестки» внизу
  const n = 5, sw = cw/n;
  x.beginPath();
  x.moveTo(cx - cw/2*.82, y0);
  x.lineTo(cx + cw/2*.82, y0);
  x.quadraticCurveTo(cx + cw/2, y0 + 1, cx + cw/2, y0 + ch*.3);
  x.lineTo(cx + cw/2, y1 - sw*.5);
  for (let i = n - 1; i >= 0; i--){
    const sx = cx - cw/2 + sw*(i + .5);
    x.arc(sx, y1 - sw*.5, sw*.5, 0, Math.PI, false);
  }
  x.lineTo(cx - cw/2, y0 + ch*.3);
  x.quadraticCurveTo(cx - cw/2, y0 + 1, cx - cw/2*.82, y0);
  x.closePath();
  x.fillStyle = gold(cx - cw/2, cx + cw/2); x.fill();
  x.strokeStyle = 'rgba(70,48,10,.55)'; x.lineWidth = .8; x.stroke();
  // пояски
  x.strokeStyle = 'rgba(90,62,14,.6)'; x.lineWidth = 1;
  for (const k of [.22, .45]){ x.beginPath(); x.moveTo(cx - cw/2 + 1, y0 + ch*k); x.lineTo(cx + cw/2 - 1, y0 + ch*k); x.stroke(); }
  // светлая кромка верха
  x.strokeStyle = 'rgba(255,240,190,.7)'; x.beginPath(); x.moveTo(cx - cw*.3, y0 + .8); x.lineTo(cx + cw*.3, y0 + .8); x.stroke();
}
// Стеклянные лампочки (24.11): то же стекло и та же шапочка, что у шаров —
// сплошной цвет запекается шейдером bakeBall. Погасшая — тёмное стекло своего
// цвета, горящая — светлое стекло с сиянием изнутри. Не запеклось (нет WebGL,
// шапочки) — прежние нарисованные лампочки (bulbSprite).
// ar — ширина/высота спрайта, ball — доля высоты от петельки до центра шарика.
// Насколько отличаются «горит» и «погашена» (24.11: было неразличимо):
// off — насколько погасшее стекло темнее своего цвета; lift — насколько горящее
// светлее; core — яркость ядра внутри горящей; halo — радиус ореола в радиусах
// шарика, haloA — его яркость. XmasTree.debug.bulbs — подкрутить вживую.
const BULB_LOOK = { off: .72, lift: .3, core: 1, halo: 5, haloA: .85 };   // прежний ореол был ≈3.4 радиуса, яркость .5
function glassBulb(hex, lit){
  const L = BULB_LOOK, col = rgbOf(hex), src = document.createElement('canvas'); src.width = src.height = 64;
  const sx = src.getContext('2d');
  sx.fillStyle = rgba(lit ? mixc(col, [255, 255, 255], L.lift) : mixc(col, [0, 0, 0], L.off), 1); sx.fillRect(0, 0, 64, 64);
  const c = bakeBall(src, CAP, { size: 128 });
  if (lit){                                          // светится изнутри: ядро — свой цвет, высветленный (без тёплого: красный и синий желтели)
    const x = c.getContext('2d'), r = c.width/2, cy = c.height - r;
    const g = x.createRadialGradient(r, cy + r*.1, 0, r, cy, r);
    g.addColorStop(0, rgba(mixc(col, [255, 255, 255], .55), L.core)); g.addColorStop(.35, rgba(mixc(col, [255, 255, 255], .25), .8*L.core));
    g.addColorStop(.8, rgba(col, .25*L.core)); g.addColorStop(1, rgba(col, 0));
    x.globalCompositeOperation = 'source-atop'; x.fillStyle = g; x.fillRect(0, 0, c.width, c.height);
  }
  return c;
}
function bulbFor(hex){
  if (bulbCache[hex]) return bulbCache[hex];
  let off, on, glass = false;
  try { if (CAP && window.bakeBall){ off = glassBulb(hex, false); on = glassBulb(hex, true); glass = true; } }
  catch (e) { console.warn('стеклянные лампочки не запеклись', e); }
  if (!glass){ off = bulbSprite(hex, false); on = bulbSprite(hex, true); }
  const ar = off.width/off.height;
  return bulbCache[hex] = { off, on, rgb: rgbOf(hex), glass, ar, ball: glass ? 1 - ar/2 : .716 };
}
function setLightColors(list){
  const ok = (list || []).filter(c => /^#?[0-9a-f]{6}$/i.test(c)).map(c => c[0] === '#' ? c : '#' + c);
  if (ok.length) LIGHT_COLORS = ok;
}

function prepLights(t){
  moveLights(t);
  nextLightMode(t);
  const now = performance.now();
  segTick(now);
  for (const p of tree.swags[0]){
    const st = segState(GSEG.slots[p.seg], p.ci, tree.segLen[p.seg], now);
    p.vis = st.vis; p.col = st.col;
    p.on = st.vis > 0 ? lightLevel(p, t)*st.lit : 0;
  }
}

// ---------- гирлянда из раскрасок ----------
// Спираль поделена на GSEG.n кусков с равным числом лампочек, первый — у макушки.
// Каждый лист «Гирлянда» (garland.js читает 8 цветов лампочек) — один кусок,
// цвета идут по кругу. Куски занимаются сверху вниз; все заняты — самый старый
// гаснет и тает (FADE_MS), на его место вешается новый. Порядок — по created,
// как у шаров, поэтому на всех экранах одинаково. Пока ни одного листа нет —
// гирлянды на ёлке нет вовсе.
// Вешает кусок рыбка-монтёр (Delivery.installGarland): плывёт по спирали куска
// сверху вниз и двигает S.hung — сколько лампочек уже на проводе; доплыла —
// S.tDone, кусок зажигается волной от начала (light мс). Куски ждут рыбку по
// очереди (gQueue), монтёр один за раз. Рыбок нет — кусок разворачивается сам
// за hang мс (S.t0), так же было до монтёра.
const GSEG = { n: 6, slots: [null, null, null, null, null, null], hang: 5000, light: 1600, retired: new Set() };
let GARLAND_ENTRY = null;                          // запись garland из manifest.json — где лампочки на листе
const GARLAND_FALLBACK = ['#e8322e', '#2f7fe6', '#ffc21f', '#2fb14d'];
const clamp01 = v => Math.max(0, Math.min(1, v));
// состояние лампочки ci куска S: vis — видна (0..1), lit — может гореть (0..1), col — цвет
function segState(S, ci, len, now){
  if (!S || !S.colors) return { vis: 0, lit: 0, col: null };
  const col = S.colors[ci % S.colors.length];
  if (S.fading){ const k = 1 - (now - S.fading)/FADE_MS; return { vis: Math.max(0, k), lit: Math.max(0, k*2 - 1), col }; }
  if (S.t0 === 0) return { vis: 1, lit: 1, col };                       // висел с открытия
  if (S.hung != null){                                                  // вешает рыбка
    const lit = S.tDone ? clamp01(((now - S.tDone)/GSEG.light - ci/len)*4) : 0;
    return { vis: S.tDone ? 1 : clamp01((S.hung - ci)/1.5), lit, col };
  }
  const u = (now - S.t0)/GSEG.hang*len - ci;                            // сам, по времени
  const v = (now - S.t0 - GSEG.hang)/GSEG.light - ci/len;              // волна зажигания
  return { vis: clamp01(u/1.5), lit: clamp01(v*4), col };
}
const gQueue = [];                                 // куски, ждущие монтёра
let gBusy = false;
function segTick(now){
  GSEG.slots.forEach((S, k) => {
    if (S && S.fading && now - S.fading >= FADE_MS){
      GSEG.slots[k] = S.next || null;
      if (S.next) S.next.waiting = false;
    }
  });
  gPump(now);
}
// следующий кусок — рыбке; рыбок нет (или не вышло) — разворачивается сам
function gPump(now){
  if (gBusy) return;
  const i = gQueue.findIndex(S => S.colors && !S.waiting);
  if (i < 0) return;
  const S = gQueue.splice(i, 1)[0], seg = GSEG.slots.indexOf(S);
  if (seg < 0 || S.dead) return;
  const self = () => { S.hung = null; S.t0 = performance.now(); };
  if (!window.Delivery || !Delivery.ready() || !Delivery.installGarland){ self(); return; }
  gBusy = true; S.hung = 0;
  Delivery.installGarland({ seg, S, colors: S.colors, onDone: () => { gBusy = false; } })
    .then(ok => { if (!ok){ self(); gBusy = false; } }, () => { self(); gBusy = false; });
}
// повесить гирлянду g = { id, ord, colors|null }; instant — сразу висит (открытие ёлки)
function addGarland(g, instant){
  const S = { id: g.id, ord: g.ord, colors: g.colors || null, t0: instant ? 0 : Infinity };
  const k = GSEG.slots.findIndex(x => !x);
  let ok = false;
  if (k >= 0){ GSEG.slots[k] = S; ok = true; }
  else {
    // все заняты — самый старый, который сейчас не тает и не вешается
    let ev = -1;
    // вешается сейчас = ждёт монтёра (t0 = ∞) и ещё не догорел (tDone нет); повешенное рыбкой снимать можно
    GSEG.slots.forEach((x, i) => { if (!x.fading && !(x.t0 === Infinity && !x.tDone) && (ev < 0 || x.ord < GSEG.slots[ev].ord)) ev = i; });
    if (ev < 0) return null;
    const old = GSEG.slots[ev];
    GSEG.retired.add(old.id);
    if (instant) GSEG.slots[ev] = S;
    else { old.fading = performance.now(); old.next = S; S.waiting = true; }   // вешается, когда старый растает
    ok = true;
  }
  if (ok && !instant) gQueue.push(S);
  return S;
}
// цвета куска — из текстуры скана; пока грузится, кусок невидим и рыбку не зовёт
function garlandColors(S, src){
  loadImg(src).then(img => {
    let c = null;
    try { if (img && GARLAND_ENTRY && window.Garland) c = Garland.colors(img, GARLAND_ENTRY); }
    catch (e) { console.warn('гирлянда не прочиталась', S.id, e); }
    S.colors = c || GARLAND_FALLBACK;
  });
}
// лампочки куска k по порядку развески (сверху вниз) — живые точки, для монтёра
function segPath(k){
  return tree.swags[0].filter(p => p.seg === k).sort((a, b) => a.ci - b.ci);
}
const garlandsKnown = new Set();
function applyGarlands(list, instant){
  const ids = new Set(list.map(x => x.id));
  // сняли в управлении. Тающий кусок, за которым уже ждёт новый, — уступает место новому
  GSEG.slots.forEach((S, k) => {
    if (!S) return;
    if (S.next && !ids.has(S.next.id) && !isDbg(S.next.id)){ S.next.dead = true; S.next = null; }
    if (!ids.has(S.id) && !isDbg(S.id)){
      S.dead = true;
      GSEG.slots[k] = S.next || null;
      if (S.next) S.next.waiting = false;
    }
  });
  for (const item of list){
    if (garlandsKnown.has(item.id) || GSEG.retired.has(item.id)) continue;
    const S = addGarland({ id: item.id, ord: String(item.created) + '|' + item.id }, instant);
    if (!S) break;                                  // снять сейчас некого (все вешаются) — попробуем на следующем списке
    garlandsKnown.add(item.id);
    garlandColors(S, Tank.api + '/fish/' + item.id + '/texture.png');
  }
}
// провод: серебристый; сзади ёлки темнее — он в тени лап
function drawWire(a, b){
  const z = (a.z + b.z)/2, sag = tree.treeH*.006;
  ctx.strokeStyle = `rgba(205,215,222,${.35 + .4*(z*.5 + .5)})`; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(a.x, a.y);
  ctx.quadraticCurveTo((a.x + b.x)/2, (a.y + b.y)/2 + sag, b.x, b.y); ctx.stroke();
}
function drawBulb(p, t){
  const r = tree.treeH*.019/1.5, hr = 1 + .6*GLOW;      // в 1.5 раза меньше прежних (24.11)
  const on = p.on, vis = p.vis == null ? 1 : p.vis;
  if (vis <= 0) return;
  const B = bulbFor(p.col || LIGHT_COLORS[p.g % LIGHT_COLORS.length]);
  // шарик лампочки — диаметром .866·r, как у прежних; стеклянный спрайт висит от петельки (верх),
  // нарисованный — со сдвигом .16 высоты (колечко выше точки подвеса)
  const bw = B.glass ? r*.866 : r*1.6*BULB.W/BULB.H, bh = bw/B.ar, top = B.glass ? 0 : -bh*.16;
  const tilt = Math.sin(p.ph*3.7)*.25 + Math.sin(t*.7 + p.ph)*.04;   // висят чуть вразнобой, покачиваются
  const d = B.glass ? bh*B.ball : bh*.56, gx = p.x - Math.sin(tilt)*d, gy = p.y + Math.cos(tilt)*d;   // центр шарика
  ctx.save();
  ctx.translate(p.x, p.y); ctx.rotate(tilt);
  ctx.globalAlpha = vis;
  ctx.drawImage(B.off, -bw/2, top, bw, bh);
  if (on > .02){ ctx.globalAlpha = Math.min(1, on)*vis; ctx.drawImage(B.on, -bw/2, top, bw, bh); }
  ctx.restore();
  if (on > .03){
    ctx.globalCompositeOperation = 'lighter';                            // ореол цвета лампочки — гаснет вместе с ней
    const c = B.glass ? B.rgb : mixc(B.rgb, [255, 220, 160], .35), R = B.glass ? bw/2*BULB_LOOK.halo : r*hr*1.1;   // ореол — чистый цвет лампочки
    const a = B.glass ? BULB_LOOK.haloA : .5;
    const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, R);
    g.addColorStop(0, rgba(c, a*on*GLOW)); g.addColorStop(.35, rgba(c, .35*a*on*GLOW)); g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g; ctx.fillRect(gx - R, gy - R, R*2, R*2);
    ctx.globalCompositeOperation = 'source-over';
  }
}

// Автокачество: если кадры не успевают, вода (размытая, на глаз почти не меняется) рисуется
// в меньшем разрешении: 1 → 0.75 → 0.55 → 0.4. Обратно не поднимаем — без «пилы» качества.
const QUALITY = { deltas: [], last: 0, levels: [1, .75, .55, .4], i: 0, since: 0 };
function watchQuality(ms){
  const q = QUALITY;
  if (q.last) q.deltas.push(ms - q.last);
  q.last = ms;
  if (q.deltas.length >= 90){                       // ~1.5–3 с наблюдения
    const avg = q.deltas.reduce((s, x) => s + x, 0)/q.deltas.length;
    if (avg > 1000/40 && q.i < q.levels.length - 1 && ms - q.since > 1500){
      q.i++; q.since = ms; WATER.st.res = q.levels[q.i];
    }
    q.deltas.length = 0;
  }
  if (!document.hidden) QUALITY.raf = requestAnimationFrame(watchQuality);
}

// ---------- игрушки аквариума ----------
// Место на ёлке выбирается детерминированно: по порядку появления, из случайной
// (по id игрушки) восьмёрки свободных мест — дальше всех от уже висящих. Поэтому
// на телевизоре и на телефоне одна и та же игрушка висит на одной и той же ветке.
const placed = new Map();                          // id игрушки → { slot, kind, ph, str }
const flying = new Map();                          // id → игрушка, которую сейчас несёт рыбка
let CAP = null;                                    // шапочка с петелькой

// Развеска как на настоящей ёлке (эталон 24.11.2026): шаров немного, разного
// размера, друг друга не касаются — между ними видна хвоя, к макушке мельче.
//  1. Размер шара — по id: крупный / средний / мелкий / совсем мелкий (DRESS.mix),
//     к макушке ещё мельче (DRESS.top).
//  2. Место — среди свободных лап, где шар целиком внутри силуэта ёлки и от
//     каждого соседа не ближе (r1 + r2)·DRESS.gap. Из подходящих — где
//     просторнее (запас до соседей), с долей случайности, чтобы не по сетке.
//  3. Не влез — пробуем размер на ступень меньше; не влез и самый мелкий или
//     висит уже DRESS.max — ёлка полна, новый ждёт, пока снимут старые.
// Всё по id и порядку появления — на телевизоре и телефоне одинаково.
// подобрано на глаз по эталону в браузере 24.11.2026 (экран ~1400×880: 42–44 шара)
const DRESS = { max: 44, gap: 1.2, sizes: [1.65, 1.3, 1.0, .8], mix: [.3, .35, .22, .13], top: .5 };
// где окажется шар: центр и радиус (на t = 0, без качания). Спрайт — шар +
// шапочка: ширина ≈ .834 большей стороны (BALL_CAP.w .63), нитка str сверху
function ballAt(slot, sc, str){
  const s = tree.slots[slot], p = branchPoint(s.b, s.f, 0);
  const S = tree.treeH*KID['ball-plain'].size*1.28*sc, w = S*.834;
  return { x: p.x, y: p.y + str + S - w/2, r: w/2, top: p.y };
}
// Занятое: { slot, x, y, r, id, ord, o?, fresh?, fixed } — висящие, несомые рыбками
// и ждущие рыбку. ord — порядок появления (created|id); fixed — уже в пути, не трогать.
// Тающие (o.fading) места не занимают: на их место уже несут новый шар.
function occupied(){
  const out = [];
  const add = (o, fixed) => { const g = ballAt(o.slot, o.sc || 1, o.str); g.r *= fitOf(o.kind && o.kind.kn); Object.assign(g, { slot: o.slot, id: o.id, ord: o.ord || '', o, fixed }); out.push(g); };
  for (const o of placed.values()) if (!o.fading) add(o, false);
  for (const o of flying.values()) add(o, true);
  for (const q of queue) add(q.o, true);
  return out;
}
function sizeClass(R){
  let u = R(), cls = 0;
  while (cls < DRESS.mix.length - 1 && u > DRESS.mix[cls]){ u -= DRESS.mix[cls]; cls++; }
  return cls;
}
// шар размера класса c на месте slot: { sc, clear } или null, если не влезает
// fit — ширина игрушки к ширине шара того же размера (объёмные: бант шире, сосулька
// уже — MODEL_FIT); раскладка считает игрушку кругом радиуса r·fit
const fitOf = kind => (KID[kind] && KID[kind].fit) || 1;
function fitAt(slot, c, str, occ, fit = 1){
  const p = branchPoint(tree.slots[slot].b, tree.slots[slot].f, 0);
  const f = Math.max(0, Math.min(1, (tree.baseY - tree.treeH*.04 - p.y)/(tree.treeH*.9)));   // 0 низ .. 1 макушка
  const sc = DRESS.sizes[c]*(1 - DRESS.top*f);
  const g = ballAt(slot, sc, str), rr = g.r*fit;
  // целиком в силуэте: по бокам (на высоте центра шара) и не ниже нижних лап
  const fy = Math.max(0, (tree.baseY - tree.treeH*.04 - g.y)/(tree.treeH*.9));
  if (Math.abs(g.x - tree.cx) + rr > tree.tierHalf(fy)*.98) return null;
  if (g.y + g.r > tree.baseY - tree.treeH*.01) return null;
  let clear = Infinity;
  for (const q of occ) clear = Math.min(clear, Math.hypot(g.x - q.x, g.y - q.y) - (rr + q.r)*DRESS.gap);
  if (clear < 0) return null;
  if (SHOW.cut && coverOf(slot, c, sc) > COVER.max) return null;   // лапы спрячут больше трети шара
  return { sc, clear, r: rr };
}
// Сколько шара закроют лапы (SHOW.cut): шар рисуется сразу после своей лапы,
// а лапы глубже к зрителю (cos угла ≥ его z = cos + .3, см. frame) — поверх.
// Доля круга шара под ними, на t = 0 без качания. Холст — всегда COVER.px по
// диаметру шара, лапы в том же масштабе: доля почти не зависит от экрана, и
// раскладка (она одна на всех экранах) не разъезжается. Считается раз на
// место и размер (кэш), только для мест, прошедших остальные проверки.
const COVER = { max: .35, px: 40 };
const coverCache = new Map();
let covCv = null, covX = null;
function coverOf(slot, c, sc){
  const key = slot + '|' + c;
  if (coverCache.has(key)) return coverCache.get(key);
  const g = ballAt(slot, sc, 8), z = Math.cos(tree.slots[slot].b.th) + .3, N = COVER.px;
  if (!covCv){ covCv = document.createElement('canvas'); covCv.width = covCv.height = N; covX = covCv.getContext('2d', { willReadFrequently: true }); }
  const k = N/(g.r*2), box = { x0: g.x - g.r, x1: g.x + g.r, y0: g.y - g.r, y1: g.y + g.r };
  covX.setTransform(1, 0, 0, 1, 0, 0); covX.clearRect(0, 0, N, N);
  covX.setTransform(k, 0, 0, k, -box.x0*k, -box.y0*k);
  const main = ctx; ctx = covX;
  try {
    for (const b of tree.branches){
      if (Math.cos(b.th) < z) continue;
      const bb = branchBox(b);
      if (bb.x1 < box.x0 || bb.x0 > box.x1 || bb.y1 < box.y0 || bb.y0 > box.y1) continue;
      drawBranch(b, 0);
    }
  } finally { ctx = main; }
  const d = covX.getImageData(0, 0, N, N).data;
  let all = 0, hid = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++){
    const dx = x + .5 - N/2, dy = y + .5 - N/2;
    if (dx*dx + dy*dy > N*N/4) continue;
    all++; if (d[(y*N + x)*4 + 3] > 128) hid++;
  }
  const v = all ? hid/all : 0;
  coverCache.set(key, v);
  return v;
}
function slotFor(id, occ, str, fit = 1){
  if (occ.length >= DRESS.max) return null;
  const R = rng(hashStr(id)), used = new Set(occ.map(g => g.slot));
  for (let c = sizeClass(R); c < DRESS.sizes.length; c++){
    let best = null;
    for (const i of tree.good){
      if (used.has(i)) continue;
      const a = fitAt(i, c, str, occ, fit); if (!a) continue;
      const score = Math.min(a.clear, a.r*2.5) + R()*a.r*1.5;
      if (!best || score > best.score) best = { slot: i, sc: a.sc, score };
    }
    if (best) return best;
  }
  return null;
}

// Ёлка полна → самый старый шар тихо тает (FADE_MS), новый рыбка несёт на его
// место — и так по кругу. На сервере ничего не удаляется: ушедшие (retired)
// просто больше не вешаются. При открытии ёлки вся история проигрывается тем же
// порядком (apply, instant), поэтому на всех экранах висят одни и те же шары.
const FADE_MS = 2500;
const retired = new Set();
function placeNew(id, occ, str, instant, fit = 1){
  const at = slotFor(id, occ, str, fit);
  if (at) return at;
  // самый старый из тех, кого можно снять (не в пути)
  let ev = -1;
  for (let i = 0; i < occ.length; i++) if (!occ[i].fixed && (ev < 0 || occ[i].ord < occ[ev].ord)) ev = i;
  if (ev < 0) return null;
  const old = occ.splice(ev, 1)[0];
  retired.add(old.id);
  if (old.fresh) old.fresh.dead = true;              // проигрыш истории: до ёлки так и не дошёл
  else if (old.o){ if (instant) dropOrnament(old.o); else old.o.fading = performance.now(); }
  // новый — на освободившееся место: свой размер, если влезает, иначе мельче, иначе как у старого
  const R = rng(hashStr(id));
  for (let c = sizeClass(R); c < DRESS.sizes.length; c++){
    const a = fitAt(old.slot, c, str, occ, fit);
    if (a) return { slot: old.slot, sc: a.sc };
  }
  return { slot: old.slot, sc: old.o ? old.o.sc || 1 : DRESS.sizes[DRESS.sizes.length - 1] };
}
function dropOrnament(o){
  placed.delete(o.id); o.gone = true;
  ornaments = ornaments.filter(x => x !== o);
  freeSprite(o.kind.sp); delete bakedSprites[o.id];
}
// раз в кадр: тающие шары
function fadeTick(now){
  for (const o of ornaments) if (o.fading && now - o.fading >= FADE_MS){ dropOrnament(o); return fadeTick(now); }
}

const bakedSprites = {};                           // id → Promise<sprite key | null>
function bakeFor(item){
  if (bakedSprites[item.id]) return bakedSprites[item.id];
  return bakedSprites[item.id] = loadImg(Tank.api + '/fish/' + item.id + '/texture.png').then(img => {
    if (!img) return null;
    const key = 'orn/' + item.id;
    if (isModelKind(item.kind)) return bakeModelFor(img, item.kind).then(c => { IMG[key] = c; return key; },
      e => { console.warn('объёмная игрушка не запеклась', item.id, e); return null; });
    try { IMG[key] = bakeSwingBall(img, lookFor(item.id, item.kind)); } catch (e) { console.warn('игрушка не запеклась', item.id, e); return null; }
    return key;
  });
}

function kindOf(item, key, sc = 1){                // sc — размер этого шара (DRESS)
  const cfg = KID[item.kind] || KID['ball-plain'];
  const k = { sp: key, size: cfg.size*sc, hang: cfg.hang, kn: item.kind, ax: IMG[key] && IMG[key].ax };
  if (!KINDS.length) KINDS.push(k);              // delivery.js греет шейдеры на первом виде
  return k;
}

const isDbg = id => String(id).startsWith('dbg-');    // отладочные шарики сервер не знает — не снимать
let firstApply = true;
const queue = [];                                  // новые игрушки ждут своей рыбки
// apply приходит и из потока обновлений, и из опроса — при открытии ёлки два
// раза подряд. Пока первый запекает текстуры, второй разложил бы те же игрушки
// заново (дубли, лишние снятия, падение отрисовки). Поэтому — строго по очереди:
// вызов во время работы запоминается, и после выполняется самый свежий список.
let applyBusy = false, applyNext = null;
// не запеклись (нет текстуры, нет WebGL, модель не загрузилась): больше не
// раскладываем — иначе каждый опрос снимал бы с ёлки ещё одну старую игрушку
const broken = new Set();
async function apply(list){
  if (applyBusy){ applyNext = list; return; }
  applyBusy = true;
  try { await applyNow(list); }
  catch (e) { console.warn('ёлка: список игрушек не применился', e); }
  finally { applyBusy = false; }
  if (applyNext){ const l = applyNext; applyNext = null; return apply(l); }
}
async function applyNow(list){
  if (!tree) return;
  applyGarlands(list.filter(x => x.kind === 'garland' && x.type !== 'pack')
    .sort((a, b) => String(a.created).localeCompare(String(b.created)) || a.id.localeCompare(b.id)), firstApply);
  // рыбки со старых листов, сфотографированные в ёлку, — плавают вокруг (delivery.js)
  // Рыбка, сфотографированная к игрушке (поле carrier), сначала несёт её
  // (delivery.js) и только потом плавает. Пока игрушка не висит — её среди
  // плавающих нет. При открытии всё уже висит: она просто плавает.
  const byId = new Map(list.map(x => [x.id, x]));
  lastList = list;
  const first = firstApply;
  list = list.filter(x => KID[x.kind] && x.type !== 'pack')
    .sort((a, b) => String(a.created).localeCompare(String(b.created)) || a.id.localeCompare(b.id));
  const ids = new Set(list.map(x => x.id));
  // сняли с ёлки (удалили в управлении)
  for (const [id, o] of flying) if (!ids.has(id) && !isDbg(id)){ o.gone = true; flying.delete(id); }
  for (const id of [...placed.keys()]) if (!ids.has(id) && !isDbg(id)){
    const o = placed.get(id); placed.delete(id); o.gone = true;
    ornaments = ornaments.filter(x => x !== o);
    freeSprite(o.kind.sp); delete bakedSprites[id];
  }
  for (let i = queue.length - 1; i >= 0; i--) if (!ids.has(queue[i].item.id) && !isDbg(queue[i].item.id)){
    freeSprite(queue[i].o.kind.sp); delete bakedSprites[queue[i].item.id]; queue.splice(i, 1);   // ждала рыбку — спрайт больше не нужен
  }
  const instant = firstApply; firstApply = false;
  const occ = occupied();
  const fresh = [];
  for (const item of list){
    if (broken.has(item.id) || retired.has(item.id) || placed.has(item.id) || flying.has(item.id) || queue.some(q => q.item.id === item.id) || (window.Delivery && Delivery.isCarrying(item.id))) continue;
    const R = rng(hashStr(item.id) + 1), ph = R()*6, str = 4 + R()*8;
    const fit = fitOf(item.kind);
    const at = placeNew(item.id, occ, str, instant, fit);
    if (!at) break;                                 // всё, что можно снять, уже в пути — ждём
    const f = { item, slot: at.slot, sc: at.sc, ph, str, ord: String(item.created) + '|' + item.id };
    const g = ballAt(at.slot, at.sc, str); g.r *= fit; Object.assign(g, { slot: at.slot, id: item.id, ord: f.ord, fresh: f, fixed: false });
    occ.push(g); fresh.push(f);
  }
  const live = fresh.filter(f => !f.dead);
  const keys = await Promise.all(live.map(f => bakeFor(f.item)));
  live.forEach((f, i) => {
    const key = keys[i];
    if (!key){ broken.add(f.item.id); return; }
    const o = { id: f.item.id, ord: f.ord, slot: f.slot, sc: f.sc, kind: kindOf(f.item, key, f.sc), ph: f.ph, str: f.str };
    const cf = f.item.carrier && byId.get(f.item.carrier);       // своя рыбка-носильщик
    if (cf && cf.kind) o.carrier = { id: cf.id, kind: cf.kind };
    // при открытии всё уже висит; новые приносят рыбки, по одной
    if (instant || !window.Delivery || !Delivery.ready()){ placed.set(o.id, o); ornaments.push(o); }
    else queue.push({ item: f.item, o });
  });
  syncResidents(first);
  pump();
}
// Плавающие рыбки ёлки — из последнего списка. Рыбка, сфотографированная к
// игрушке (поле carrier), сначала несёт её (delivery.js) и только потом плавает:
// пока игрушка не висит — её среди плавающих нет. Поэтому пересобираем и после
// каждой повешенной игрушки: не донесла сама (не загрузилась, игрушку повесили
// сразу) — просто появится среди плавающих. При открытии всё уже висит.
let lastList = null;
function syncResidents(first){
  if (!lastList || !window.Delivery || !Delivery.residents) return;
  const waiting = new Set(first ? [] : lastList.filter(x => x.carrier && KID[x.kind] && x.type !== 'pack' &&
    !placed.has(x.id) && !retired.has(x.id) && !broken.has(x.id)).map(x => x.carrier));
  Delivery.residents(lastList.filter(x => x.type !== 'pack' && !KID[x.kind] && x.kind !== 'garland' && !waiting.has(x.id)));
}

// Рыбки приносят новые игрушки по очереди с небольшим нахлёстом: сразу три —
// каша, а ребёнок должен увидеть свою.
let nextAt = 0;
function pump(){
  if (!queue.length) return;
  const now = performance.now();
  if (now < nextAt || Delivery.busy() >= 2){ setTimeout(pump, 600); return; }
  const { o } = queue.shift();
  nextAt = now + 3500;
  flying.set(o.id, o);
  Delivery.deliver({ ornament: o, onHung: () => { flying.delete(o.id); placed.set(o.id, o); syncResidents(false); } });
  if (queue.length) setTimeout(pump, 600);
}

// Снимок для карточки на главной: фон картинкой (вода WebGL без
// preserveDrawingBuffer после кадра уже пустая) + слой ёлки.
function snapshot(maxW){
  const k = Math.min(1, (maxW || 640)/W), c = document.createElement('canvas');
  c.width = Math.round(W*k); c.height = Math.round(H*k);
  const x = c.getContext('2d'), bg = IMG['scene2/bg'], cc = WATER.cover(W, H);
  x.scale(k, k);
  x.fillStyle = '#10294d'; x.fillRect(0, 0, W, H);
  x.drawImage(bg, cc.ox, cc.oy, bg.width*cc.s, bg.height*cc.s);
  x.drawImage(cv, 0, 0, W, H);
  return c;
}

// ?lights=chase и т. п. — держать один режим, для проверки и настройки
const FORCE_LIGHTS = new URLSearchParams(location.search).get('lights');
if (FORCE_LIGHTS && LIGHT_MODES[FORCE_LIGHTS]){ LIGHTS.cur = FORCE_LIGHTS; LIGHTS.until = Infinity; LIGHT_WEIGHTS[FORCE_LIGHTS] = 1e9; }

async function start(){
  // холсты — под всем остальным на странице (меню, подсказки)
  const water = document.createElement('canvas'); water.id = 'xmas-water';
  cv = document.createElement('canvas'); cv.id = 'xmas-tree';
  for (const c of [water, cv]) c.style.cssText = 'display:block;position:fixed;inset:0;width:100vw;height:100vh';
  document.body.insertBefore(cv, document.body.firstChild);
  document.body.insertBefore(water, cv);
  ctx = cv.getContext('2d');
  cv.addEventListener('contextrestored', () => { liteSig = ''; });   // холст очистили — перерисовать сразу
  ornCv = document.createElement('canvas'); octx = ornCv.getContext('2d');
  await Promise.all(names.map(n => loadImg(XMAS_BASE + 'img/' + n + '.png').then(im => { if (im) IMG[n] = im; })));
  if (!IMG['scene2/bg'] || !IMG.core) throw new Error('не загрузились картинки ёлки');
  CAP = await loadImg(XMAS_BASE + 'tex/cap.png');
  try {
    const man = await fetch(XMAS_BASE + 'manifest.json', { cache: 'no-cache' }).then(r => r.json());
    GARLAND_ENTRY = man.ornaments.find(o => o.name === 'garland') || null;
    for (const o of man.ornaments) if (o.shape === 'ball' && o.finish){          // вид шара — из манифеста
      LOOK[o.name] = { finish: o.finish, ribs: !!o.ribs };
      KID[o.name] = KID[o.name] || { size: .056, hang: true };
    }
    // объёмные игрушки (ornament3d.js): вид — finish листа, модель грузится заранее
    for (const o of man.ornaments) if (o.shape === 'model' && window.Orn3D){
      MODEL_ENTRY[o.name] = o;
      KID[o.name] = { size: MODEL_SIZE[o.model] || .066, hang: true, model: o.model, fit: MODEL_FIT[o.model] || 1 };
      if (!MODEL_READY[o.model]) MODEL_READY[o.model] = Orn3D.load(o.model).then(m => (MODEL_READY[o.model] = m), e => { console.warn('модель игрушки не загрузилась', o.model, e); return null; });
    }
  }
  catch (e) { console.warn('манифест ёлки не загрузился', e); }
  try {
    const top = await bakeKidOrnaments(XMAS_BASE + 'kid/', [0], [0], { only: ['star-top'] });
    if (top[0]) IMG.kidtop = top[0].canvas;
  } catch (e) { console.warn('звезда на макушку не запеклась', e); }
  bakeShades();
  WATER = Water.init(water, IMG['scene2/bg'], {
    horizon: 630, keepTop: 30, holes: [[364, 96, 95], [1169, 66, 106], [1420, 114, 75]] });
  if (LITE) WATER.st.res = Math.min(WATER.st.res, .5);   // облегчённо: вода и так размытая
  resize(); build();
  QUALITY.raf = requestAnimationFrame(watchQuality);
  document.addEventListener('visibilitychange', () => { QUALITY.last = 0; QUALITY.deltas.length = 0;
    cancelAnimationFrame(QUALITY.raf);              // прежняя цепочка (её кадр мог сработать после показа)
    if (!document.hidden) QUALITY.raf = requestAnimationFrame(watchQuality); });
  addEventListener('resize', resize);
  requestAnimationFrame(frame);
  watchSlow();
  if (DEBUG_ON) debugPanel();
}

// ---------- отладка: нарядить ёлку без сканирования ----------
// Панель — только с ?debug=1 (24.11: по умолчанию убрана и на localhost — всё, что
// в ней по умолчанию, у всех так и остаётся). Шарики рисуются тут же «детскими»
// узорами, на сервер ничего не уходит, после перезагрузки их нет.
const DEBUG_ON = new URLSearchParams(location.search).has('debug');
// /xmas-demo — показ без аквариума: игрушки из готовых раскрасок вешаются сами (startDemo)
const DEMO_ON = location.pathname.replace(/\/$/, '') === '/xmas-demo';
const SAMPLES = DEBUG_ON ? { dir: '/demos/xmas-ornament/kid/', ext: '.png' } : DEMO_ON ? { dir: XMAS_BASE + 'demo/', ext: '.webp' } : null;
let dbgN = 0;
function fakeDrawing(){
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d'), R = Math.random, hue = Math.floor(R()*360);
  const col = (dh, l) => `hsl(${Math.round(hue + dh) % 360},${Math.round(70 + R()*25)}%,${Math.round(l)}%)`;
  x.fillStyle = col(0, 45 + R()*15); x.fillRect(0, 0, 512, 512);
  x.lineCap = 'round';
  const pat = Math.floor(R()*4);
  if (pat === 0){                                  // волнистые полоски
    for (let y = 40; y < 512; y += 70){
      x.strokeStyle = col(120 + R()*120, 55 + R()*20); x.lineWidth = 22 + R()*16;
      x.beginPath(); x.moveTo(0, y);
      for (let px = 0; px <= 512; px += 32) x.lineTo(px, y + Math.sin(px*.03 + y)*10);
      x.stroke();
    }
  } else if (pat === 1){                           // горошек
    for (let i = 0; i < 40; i++){ x.fillStyle = col(150 + R()*60, 60 + R()*25); x.beginPath(); x.arc(R()*512, R()*512, 14 + R()*26, 0, 7); x.fill(); }
  } else if (pat === 2){                           // снежинки
    x.strokeStyle = '#fff'; x.lineWidth = 7;
    for (let i = 0; i < 12; i++){
      const cx = R()*512, cy = R()*512, r = 20 + R()*28;
      for (let a = 0; a < 3; a++){ const an = a*Math.PI/3; x.beginPath(); x.moveTo(cx - Math.cos(an)*r, cy - Math.sin(an)*r); x.lineTo(cx + Math.cos(an)*r, cy + Math.sin(an)*r); x.stroke(); }
    }
  } else {                                         // сектора
    for (let a = 0; a < 8; a++){ x.fillStyle = col(a % 2 ? 180 : 40*a, 50 + (a % 2)*20); x.beginPath(); x.moveTo(256, 256); x.arc(256, 256, 400, a*Math.PI/4, (a + 1)*Math.PI/4); x.fill(); }
  }
  x.strokeStyle = col(200, 85); x.lineWidth = 6; x.globalAlpha = .7;   // детская каракуля поверх
  x.beginPath(); x.moveTo(R()*512, R()*512);
  for (let i = 0; i < 6; i++) x.quadraticCurveTo(R()*512, R()*512, R()*512, R()*512);
  x.stroke();
  return c;
}
// один отладочный шарик: fly — его принесёт рыбка, иначе сразу висит. false — места нет
// пробные «детские» раскраски четырёх листов (demos/xmas-ornament/kid-color.py) —
// отладочные шары чаще берём из них со сдвигом оттенка, иначе рисуем узор сами
const KID_SAMPLES = [];
const kidSamplesReady = Promise.all((SAMPLES ? ['ball-plain', 'ball-bands', 'ball-snow', 'ball-segments'] : [])
  .map(n => loadImg(SAMPLES.dir + n + SAMPLES.ext).then(im => { if (im) KID_SAMPLES.push(im); })));
// пробные раскраски объёмных игрушек (demos/xmas-ornament/model-kid.py) — со сдвигом оттенка
const MODEL_SAMPLES = {};
const DEBUG_KINDS = { mode: 'mix' };              // какие игрушки надевает отладка: mix | balls | models
if (SAMPLES) for (const m of ['bell', 'icicle', 'cane', 'pinecone', 'bow'])
  loadImg(SAMPLES.dir + 'orn-' + m + SAMPLES.ext).then(im => { if (im) MODEL_SAMPLES[m] = im; });
function modelDrawing(model){
  const im = MODEL_SAMPLES[model];
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  const x = c.getContext('2d'); x.filter = `hue-rotate(${Math.random() < .3 ? 0 : Math.floor(Math.random()*360)}deg)`; x.drawImage(im, 0, 0);
  return c;
}
function debugDrawing(){
  if (!KID_SAMPLES.length || Math.random() < .25) return fakeDrawing();
  const im = KID_SAMPLES[Math.floor(Math.random()*KID_SAMPLES.length)];
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  const x = c.getContext('2d'); x.filter = `hue-rotate(${Math.floor(Math.random()*360)}deg)`; x.drawImage(im, 0, 0);
  return c;
}
// rotate — как у настоящих шаров: ёлка полна → снять самый старый
function debugBall(fly, rotate){
  const id = 'dbg-' + (++dbgN) + '-' + Math.random().toString(36).slice(2, 7);
  const R = rng(hashStr(id) + 1), ph = R()*6, str = 4 + R()*8;
  // rotate — ёлка полна: снять самый старый (как с настоящими шарами); без него — «места нет»
  // лист — любой: шар или (в 40% случаев) объёмная игрушка, если её модель уже загружена;
  // выбираем до места — раскладка учитывает ширину игрушки
  const models = Object.keys(MODEL_ENTRY).filter(n => { const m = MODEL_READY[MODEL_ENTRY[n].model]; return m && typeof m.then !== 'function' && MODEL_SAMPLES[MODEL_ENTRY[n].model]; });
  const useModel = DEBUG_KINDS.mode === 'models' ? models.length > 0 : DEBUG_KINDS.mode === 'balls' ? false : models.length && Math.random() < .4;
  const kinds = useModel ? models : Object.keys(LOOK), kn = kinds[Math.floor(Math.random()*kinds.length)];
  const occ = occupied();
  const at = rotate ? placeNew(id, occ, str, !fly, fitOf(kn)) : slotFor(id, occ, str, fitOf(kn));
  if (!at) return false;
  const key = 'orn/' + id;
  try {
    IMG[key] = useModel ? bakeModelSprite(modelDrawing(MODEL_ENTRY[kn].model), kn) : bakeSwingBall(debugDrawing(), lookFor(id, kn));
  } catch (e) { console.warn('отладочная игрушка не запеклась', e); return false; }
  const o = { id, ord: new Date().toISOString() + '|' + id, slot: at.slot, sc: at.sc, kind: kindOf({ kind: kn }, key, at.sc), ph, str };
  if (fly && window.Delivery && Delivery.ready()){ queue.push({ item: { id }, o }); pump(); }
  else { placed.set(id, o); ornaments.push(o); }
  return true;
}
// отладочная гирлянда: 8 цветов, как с листа — 2–5 красок по кругу, изредка незакрашенная (тёплая белая)
const DBG_LIGHTS = ['#ff2a2a', '#2f6bff', '#ffd23a', '#16c23a', '#a03cff', '#ff7a1a', '#ff3d9a', '#25d0e0'];
function debugGarland(instant){
  const id = 'dbg-g' + (++dbgN) + '-' + Math.random().toString(36).slice(2, 7);
  const pal = DBG_LIGHTS.slice().sort(() => Math.random() - .5).slice(0, 2 + Math.floor(Math.random()*4));
  const colors = Array.from({ length: 8 }, (_, i) => Math.random() < .1 ? '#ffe2a8' : pal[i % pal.length]);
  return !!addGarland({ id, ord: new Date().toISOString() + '|' + id, colors }, instant);
}
function debugClear(){
  GSEG.slots.forEach((S, k) => { if (S && isDbg(S.id)){ S.dead = true; GSEG.slots[k] = null; } });
  for (let i = queue.length - 1; i >= 0; i--) if (isDbg(queue[i].item.id)){ freeSprite(queue[i].o.kind.sp); queue.splice(i, 1); }
  for (const id of [...placed.keys()]) if (isDbg(id)){ const o = placed.get(id); o.gone = true; placed.delete(id); freeSprite(o.kind.sp); }
  ornaments = ornaments.filter(o => !isDbg(o.id));
}
// Показ /xmas-demo: сразу несколько игрушек, дальше рыбка приносит новую каждые
// 7–11 с (пока предыдущие не повешены — ждём), гирлянду — через раз, пока есть
// куда; хоровод — каждые 25–50 с. Ёлка полна — снимается самая старая
// (rotate), так что крутится бесконечно. На сервер ничего не уходит.
async function startDemo(){
  if (window.Delivery && Delivery.ROUND) Delivery.ROUND.every = [25, 50];   // до Delivery.init — и первый тоже
  await kidSamplesReady;
  for (let i = 0; i < 4; i++) debugBall(false, true);
  let n = 0;
  const tick = () => {
    if (!document.hidden && window.Delivery && Delivery.ready() && queue.length + flying.size < 2){
      if (n++ % 2 === 1 && GSEG.slots.some(S => !S)) debugGarland(false);
      else debugBall(true, true);
    }
    setTimeout(tick, 7000 + Math.random()*4000);
  };
  setTimeout(tick, 3000);
}
function debugPanel(){
  const p = document.createElement('div');
  p.id = 'xmas-debug';
  p.style.cssText = 'position:fixed;top:12px;right:12px;z-index:9999;background:rgba(8,20,40,.82);color:#e8f0ff;' +
    'font:14px/1.4 system-ui,sans-serif;padding:10px 12px;border-radius:10px;border:1px solid rgba(150,190,255,.35);' +
    'backdrop-filter:blur(6px);min-width:210px;user-select:none';
  p.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;font-weight:600">
      <span>🛠 Отладка ёлки</span><span data-a="hide" title="Свернуть" style="cursor:pointer;padding:0 6px">–</span></div>
    <div data-body style="margin-top:6px">
      <label style="display:block;cursor:pointer"><input type="checkbox" data-s="star" checked> показать звезду</label>
      <label style="display:block;cursor:pointer"><input type="checkbox" data-s="lights" checked> показать гирлянду</label>
      <label style="display:block;cursor:pointer"><input type="checkbox" data-s="swing" checked> покачивание шаров</label>
      <label style="display:block;cursor:pointer"><input type="checkbox" data-s="shadow" checked> тень от шаров</label>
      <label style="display:block;cursor:pointer"><input type="checkbox" data-s="cut" checked> лапы закрывают шары</label>
      <label style="display:block;margin-top:4px">вид шаров <select data-finish style="font:inherit">
        <option value="sheet">по листу</option>
        <option value="ball-plain">стекло</option><option value="ball-crystal">хрусталь</option><option value="ball-matte">матовый</option><option value="ball-glitter">блёстки</option>
        <option value="ball-ribs-glass">рёбра · стекло</option><option value="ball-ribs-crystal">рёбра · хрусталь</option><option value="ball-ribs-matte">рёбра · матовый</option><option value="ball-ribs-glitter">рёбра · блёстки</option>
        <option value="mix">вперемешку</option>
      </select></label>
      <label style="display:block;margin-top:4px">режим гирлянды <select data-lights style="font:inherit">
        <option value="auto">сам по кругу</option>${Object.keys(LIGHT_MODES).map(m => `<option value="${m}">${LIGHT_TITLES[m] || m}</option>`).join('')}
      </select></label>
      <label style="display:block;margin-top:4px">отладка надевает <select data-dbgkinds style="font:inherit">
        <option value="mix">шары и объёмные</option><option value="balls">только шары</option><option value="models">только объёмные</option>
      </select></label>
      <div style="display:grid;gap:6px;margin-top:8px">
        <button data-a="fly">🐟 Надеть шарик (рыбка принесёт)</button>
        <button data-a="one">Надеть шарик сразу</button>
        <button data-a="all">🎄 Нарядить всю ёлку</button>
        <button data-a="garland">💡 Накинуть гирлянду</button>
        <button data-a="gall">Гирлянда на всю ёлку сразу</button>
        <button data-a="round">💃 Хоровод сейчас</button>
        <button data-a="clear">Снять отладочные шарики и гирлянды</button>
      </div>
      <div data-info style="margin-top:6px;opacity:.75;font-size:12px"></div>
    </div>`;
  for (const b of p.querySelectorAll('button'))
    b.style.cssText = 'cursor:pointer;padding:6px 8px;border-radius:7px;border:1px solid rgba(150,190,255,.4);background:rgba(40,80,140,.6);color:#fff;font:inherit;text-align:left';
  const info = p.querySelector('[data-info]'), body = p.querySelector('[data-body]');
  let note = '', noteUntil = 0;
  const upd = () => {
    info.textContent = performance.now() < noteUntil ? note
      : `на ёлке: ${placed.size} из ${DRESS.max}` + (queue.length + flying.size ? ` · несут: ${queue.length + flying.size}` : '') +
        ` · гирлянда: ${GSEG.slots.filter(Boolean).length} из ${GSEG.n}, режим «${LIGHT_TITLES[LIGHTS.cur] || LIGHTS.cur}»`;
  };
  setInterval(upd, 500); upd();
  p.addEventListener('change', e => {
    if (e.target.dataset.finish !== undefined){ FINISH.mode = e.target.value; refinish(); return; }
    if (e.target.dataset.dbgkinds !== undefined){ DEBUG_KINDS.mode = e.target.value; return; }
    if (e.target.dataset.lights !== undefined){       // режим гирлянды: держать выбранный или снова по кругу
      const v = e.target.value, now = performance.now()/1000;
      if (v === 'auto'){ LIGHTS.forced = null; LIGHTS.until = 0; }
      else { LIGHTS.forced = v; switchLights(v, now, Infinity); }
      return;
    }
    const k = e.target.dataset.s; if (k === 'swing') SWING.on = e.target.checked; else if (k === 'shadow') BALL_SHADOW.on = e.target.checked; else if (k) SHOW[k] = e.target.checked; });
  p.addEventListener('click', e => {
    const a = e.target.dataset && e.target.dataset.a; if (!a) return;
    if (a === 'hide'){ const h = body.style.display !== 'none'; body.style.display = h ? 'none' : ''; e.target.textContent = h ? '+' : '–'; return; }
    if (a === 'fly' || a === 'one'){ if (!debugBall(a === 'fly', true)){ note = 'места на ёлке нет'; noteUntil = performance.now() + 2000; } }
    else if (a === 'all'){ while (debugBall(false, false)); }
    else if (a === 'clear') debugClear();
    else if (a === 'garland'){ if (!debugGarland(false)){ note = 'все куски гирлянды сейчас меняются'; noteUntil = performance.now() + 2000; } }
    else if (a === 'gall'){ for (let i = 0; i < GSEG.n; i++) debugGarland(true); }
    else if (a === 'round'){ if (window.Delivery && Delivery.round) Delivery.round(); }
    upd();
  });
  // клики по панели не должны доходить до страницы (меню аквариума и т. п.)
  for (const ev of ['click', 'pointerdown', 'pointerup', 'mousedown', 'touchstart', 'dblclick']) p.addEventListener(ev, e => e.stopPropagation());
  document.body.appendChild(p);
}

window.XmasTree = { start, startDemo, mode: () => ({ lite: LITE, why: LITE_WHY, tv: IS_TV, slow: SLOW_FPS }), apply, snapshot, setLightColors, segPath, count: () => placed.size,
  starPose, showStar: () => SHOW.star, useStar3D: v => { STAR3D = !!v; },
  debug: { show: SHOW, cover: COVER, coverOf, kinds: DEBUG_KINDS, models: MODEL_READY, finish: FINISH, refinish, dress: DRESS, shadow: BALL_SHADOW,
    bulbs: Object.assign(BULB_LOOK, { rebake: () => { for (const k in bulbCache) delete bulbCache[k]; } }), garland: debugGarland, gseg: GSEG, gqueue: gQueue, ball: debugBall, dressAll: () => { while (debugBall(false, false)); }, clear: debugClear } };
