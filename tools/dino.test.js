// node --test tools/dino.test.js — без браузера, сервера и доступа к data/.
// Гоняет стадо по долине и следит, чтобы никто не прошёл сквозь препятствие,
// сквозь другого динозавра или за край поля, а стопы стояли на земле.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const THREE = require('../vendor/three.min.js');
const sandbox = vm.createContext({ THREE });
sandbox.window = sandbox;
for (const file of ['nature-trail', 'painted-uv', 'space/models', 'dino/models', 'dino/land', 'dino/skin', 'dino/walk']) {
  const filename = path.join(__dirname, '../assets', file + '.js');
  vm.runInContext(fs.readFileSync(filename, 'utf8'), sandbox, { filename });
}
const { DinoModels, DinoLand: Land, DinoWalk: Walk } = sandbox;
const kinds = DinoModels.kinds;

// Случайность с зерном: прогон повторяется один в один.
function seed(n) {
  // Места у воды мог занять динозавр из прошлого теста: от этого прогоны
  // зависели бы от порядка тестов.
  for (const o of Land.SPOTS) o.taken = false;
  vm.runInContext(`(function () { let s = ${n};
    Math.random = function () { s |= 0; s = s + 0x6D2B79F5 | 0;
      let x = Math.imul(s ^ s >>> 15, 1 | s); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x;
      return ((x ^ x >>> 14) >>> 0) / 4294967296; }; })()`, sandbox);
}

function camera(aspect) {
  const cam = new THREE.PerspectiveCamera(40, aspect, 0.5, 420);
  Land.aim(cam, aspect);
  return cam;
}

const ASPECTS = { 'широкий 21:9': 21 / 9, '16:9': 16 / 9, '4:3': 4 / 3, 'квадрат': 1, 'планшет стоймя 3:4': 3 / 4, 'телефон стоймя 9:16': 9 / 16, 'узкий телефон': 0.46 };

test('Между препятствиями есть проход для самого крупного — или они стоят вплотную', () => {
  const point = (o, k) => o.b ? [o.a[0] + (o.b[0] - o.a[0]) * k, o.a[1] + (o.b[1] - o.a[1]) * k] : o.a;
  const list = Land.OBSTACLES;
  for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) {
    let gap = Infinity;
    for (let a = 0; a <= 20; a++) for (let b = 0; b <= 20; b++) {
      const p = point(list[i], a / 20), q = point(list[j], b / 20);
      gap = Math.min(gap, Math.hypot(p[0] - q[0], p[1] - q[1]) - list[i].r - list[j].r);
    }
    assert.ok(gap <= 0 || gap >= 4.2, `${list[i].kind} и ${list[j].kind}: щель ${gap.toFixed(2)}`);
  }
});

test('Расстояние до препятствия: внутри меньше нуля, нормаль смотрит наружу', () => {
  const out = { d: 0, x: 0, z: 0 };
  for (const o of Land.OBSTACLES) {
    assert.ok(Land.nearest(o.a[0], o.a[1]) <= -o.r + 1e-9);
    Land.nearest(o.a[0] - o.r - 0.5, o.a[1], out);
    if (out.d > 0.4) assert.ok(out.x < -0.5, o.kind);
  }
  assert.ok(Land.nearest(-2, -3) > 2);
});

for (const [name, aspect] of Object.entries(ASPECTS)) {
  test(`Нет запертых уголков поля — ${name}`, () => {
    const cam = camera(aspect);
    const shrink = Math.min(1, aspect + 0.3);
    for (const kind of kinds) {
      for (const size of [0.5, 1, 1.5]) {
        const r = Walk.RAD * Walk.profiles[kind].size * Walk.grow(size) * shrink + 0.2;
        const { all, lost } = Walk.cutoff(cam, r);
        if (!all) continue;       // такой великан на этом экране ужмётся плотностью
        // Пара клеток за пальмой в углу — не карман: динозавр там не поместится.
        assert.ok(lost <= 8, `${kind} ×${size}: отрезано ${lost} клеток из ${all}`);
      }
    }
  });
}

function herd(count, aspect, seconds, opts = {}) {
  seed(opts.seed || 7);
  const cam = camera(aspect);
  const dinos = [], stats = { rock: 0, pair: 0, edge: 0, foot: 0, sink: 0, walked: [], moving: 0, samples: 0, spin: 0 };
  const dt = 1 / 30, out = { d: 0, x: 0, z: 0 }, p = new THREE.Vector3();
  let t = 0, next = 0;
  const add = instant => {
    const kind = kinds[dinos.length % kinds.length];
    Walk.create({ name: kind }, null, opts.size ? opts.size(dinos.length) : 1, d => {
      d.enter(cam, dinos, t, instant);
      dinos.push(d);
      stats.walked.push(0);
    });
  };
  const first = Math.min(count, opts.instant === undefined ? Math.ceil(count / 2) : opts.instant);
  for (let i = 0; i < first; i++) add(true);
  for (let n = 0; n < seconds / dt; n++) {
    t += dt;
    if (dinos.length < count && t > next) { add(false); next = t + 1.5; }
    if (opts.resize && Math.abs(t - opts.resize.at) < dt / 2) Land.aim(cam, opts.resize.aspect);
    const before = dinos.map(d => [d.x, d.z, d.heading]);
    Walk.update(dinos, cam, t, dt);
    dinos.forEach((d, i) => {
      assert.ok(Number.isFinite(d.x + d.z + d.heading + d.scale), 'координаты целы');
      if (i < before.length) {
        stats.walked[i] += Math.hypot(d.x - before[i][0], d.z - before[i][1]);
        let turn = Math.abs(d.heading - before[i][2]);
        if (turn > Math.PI) turn = 2 * Math.PI - turn;
        stats.spin = Math.max(stats.spin, turn / dt);
      }
      stats.samples++;
      if (d.state !== 'idle') stats.moving++;
      for (let k = 0; k < 3; k++) {
        const x = d.cx(k), z = d.cz(k);
        stats.rock = Math.max(stats.rock, d.rad - Land.nearest(x, z, out));
        // Край поля проверяем у тех, кто не входит в кадр и не возвращается после смены окна.
        if (!d.guest && !(opts.resize && t >= opts.resize.at && t < opts.resize.at + 25)) {
          stats.edge = Math.max(stats.edge, d.rad * 0.9 - Walk.edge(x, z));
        }
        for (let j = 0; j < i; j++) {
          const o = dinos[j];
          for (let m = 0; m < 3; m++) stats.pair = Math.max(stats.pair, d.rad + o.rad - Math.hypot(x - o.cx(m), z - o.cz(m)));
        }
      }
      // Стопа на земле: щиколотка там, куда её поставили, и не ниже земли.
      d.root.updateMatrixWorld(true);
      d.rig.legs.forEach((l, k) => {
        const f = d.feet[k];
        d.parts[l.name + 'f'].getWorldPosition(p);
        const want = l.ankle * d.unit * d.scale + f.lift;
        stats.foot = Math.max(stats.foot, Math.hypot(p.x - f.x, p.y - want, p.z - f.z) / d.scale);
        stats.sink = Math.max(stats.sink, (want - p.y) / d.scale);
      });
    });
  }
  return { dinos, stats, cam };
}

const round = o => JSON.stringify(o, (k, v) => typeof v === 'number' ? +v.toFixed(3) : v);

function verdict(name, run, limits = {}) {
  const { stats, dinos } = run;
  const info = round({ rock: stats.rock, pair: stats.pair, edge: stats.edge, foot: stats.foot, spin: stats.spin,
    moving: stats.moving / stats.samples, least: Math.min(...stats.walked) });
  // Сквозь препятствие — ни на волос (допуск на округление одной итерации).
  assert.ok(stats.rock < (limits.rock || 0.02), `${name}: в препятствии на ${stats.rock.toFixed(3)} — ${info}`);
  assert.ok(stats.pair < (limits.pair || 0.06), `${name}: друг в друге на ${stats.pair.toFixed(3)} — ${info}`);
  assert.ok(stats.edge < (limits.edge || 0.05), `${name}: за краем поля на ${stats.edge.toFixed(3)} — ${info}`);
  assert.ok(stats.foot < 0.03, `${name}: стопа мимо точки на ${stats.foot.toFixed(3)} — ${info}`);
  assert.ok(Math.min(...stats.walked) > (limits.least || 8), `${name}: кто-то почти не ходил — ${info}`);
  assert.ok(stats.moving / stats.samples > 0.2, `${name}: стадо стоит — ${info}`);
  assert.equal(dinos.filter(d => d.state === 'new').length, 0);
  return info;
}

test('Пятеро на широком экране: две минуты без единого прохода насквозь', t => {
  t.diagnostic(verdict('5 × 16:9', herd(5, 16 / 9, 120)));
});

test('Дюжина разного размера', t => {
  t.diagnostic(verdict('12 × 16:9', herd(12, 16 / 9, 120, { seed: 21, size: i => [0.5, 1, 1.5][i % 3] })));
});

test('Полная долина — сорок динозавров', t => {
  t.diagnostic(verdict('40 × 16:9', herd(40, 16 / 9, 90, { seed: 3, instant: 25 }), { least: 3 }));
});

test('Телефон стоймя', t => {
  t.diagnostic(verdict('8 × 9:16', herd(8, 9 / 16, 120, { seed: 11 }), { least: 5 }));
});

test('Окно сузили на ходу — все возвращаются в кадр', t => {
  const run = herd(8, 16 / 9, 110, { seed: 5, instant: 8, resize: { at: 40, aspect: 0.7 } });
  t.diagnostic(verdict('8 × 16:9 → 0.7', run, { least: 5 }));
  for (const d of run.dinos) assert.ok(Walk.edge(d.x, d.z) > -0.1, d.kind + ' остался за кадром');
});

test('Сколько бы ни вошло разом и на каком бы экране — в поле приходят все', () => {
  for (const [name, aspect] of Object.entries(ASPECTS)) {
    seed(31);
    const cam = camera(aspect), dinos = [];
    for (let i = 0; i < 10; i++) Walk.create({ name: kinds[i % kinds.length] }, null, [1.5, 1, 0.5][i % 3], d => { d.enter(cam, dinos, 0, false); dinos.push(d); });
    let t = 0;
    for (; t < 90 && dinos.some(d => d.guest); t += 1 / 30) Walk.update(dinos, cam, t, 1 / 30);
    assert.deepEqual(dinos.filter(d => d.guest).map(d => d.kind), [], name + ': остались за кадром');
  }
});

test('Новый динозавр выходит из-за края кадра и доходит до поля', () => {
  seed(9);
  const cam = camera(16 / 9), dinos = [];
  Walk.create({ name: 'trex' }, null, 1, d => { d.enter(cam, dinos, 0, false); dinos.push(d); });
  const d = dinos[0];
  assert.equal(d.guest, true);
  assert.ok(Walk.edge(d.x, d.z) < -d.scale, 'стартует за кадром');
  let t = 0;
  for (; t < 40 && d.guest; t += 1 / 30) Walk.update(dinos, cam, t, 1 / 30);
  assert.equal(d.guest, false);
  assert.ok(Walk.edge(d.x, d.z) > d.rad * 0.9);
});

test('The walking view crosses valleys and meets a new arrival', () => {
  seed(23);
  const field = camera(16/9), view = camera(16/9);
  Land.aim(view,16/9,true);
  const tour = Land.tour(view,field), dinos = [];
  let wraps = 0, seen = false;
  const point = new THREE.Vector3();
  for (let frame=0;frame<2200;frame++) {
    const t = frame/20;
    if (frame===100) Walk.create({name:'triceratops'},null,1,d => {
      d.enter(field,dinos,t,false);
      d.welcome = t+35;
      dinos.push(d);
    });
    const previous = view.position.z;
    tour.update(dinos,t,.05);
    if (view.position.z>previous) wraps++;
    assert.ok(view.position.y>1.4 && view.position.y<1.7);
    const dz = previous-view.position.z;
    if (frame) assert.ok(Math.abs((dz+32)%32)<.06);
    for (const d of dinos) {
      assert.ok(Math.abs(d.root.position.z-d.z-32*Math.round((d.root.position.z-d.z)/32))<1e-6);
      if (view.position.z-d.root.position.z>16) continue;
      point.copy(d.root.position).project(view);
      if (Math.abs(point.x)<.8 && Math.abs(point.y)<.8 && Math.abs(point.z)<1) seen=true;
    }
  }
  assert.ok(wraps>=2);
  assert.ok(seen);
});

test('У каждого динозавра свой скелет, рисунок следует за общей поверхностью', () => {
  for (const name of kinds) {
    const texture = new THREE.Texture();
    let a,b;
    Walk.create({name},texture,1,d=>{a=d;});
    Walk.create({name},null,1,d=>{b=d;});
    const skin = a.model.skin, other = b.model.skin;
    assert.equal(skin.material.map,texture);
    assert.equal(other.material.map,null);
    assert.equal(skin.geometry,other.geometry);
    assert.notEqual(skin.skeleton,other.skeleton);
    const {position,uv,skinIndex,skinWeight} = skin.geometry.attributes;
    const point = new THREE.Vector3(), rest = new THREE.Vector3();
    for (let i=0;i<position.count;i++) {
      const weights = new THREE.Vector4().fromBufferAttribute(skinWeight,i);
      assert.ok(Math.abs(weights.x+weights.y+weights.z+weights.w-1)<1e-6);
      for (let k=0;k<4;k++) assert.ok(skin.skeleton.bones[skinIndex.array[4*i+k]]);
      assert.ok(uv.getX(i)>=0 && uv.getX(i)<=1 && uv.getY(i)>=0 && uv.getY(i)<=1);
      rest.fromBufferAttribute(position,i);
      assert.ok(skin.boneTransform(i,point).distanceTo(rest)<1e-5);
    }
    a.parts.tail1.rotation.y = .3;
    a.root.updateMatrixWorld(true);
    rest.fromBufferAttribute(position,0);
    assert.ok(skin.boneTransform(0,point).distanceTo(rest)>.02);
    assert.ok(other.boneTransform(0,point).distanceTo(rest)<1e-5);
    a.dispose();
    b.dispose();
  }
});

test('Ноги идут плавно: стопа в воздухе не меняет скорость рывком', t => {
  seed(7);
  const field = camera(16 / 9), view = camera(16 / 9), dt = 1 / 60, dinos = [];
  Land.aim(view, 16 / 9, true);
  const tour = Land.tour(view, field);
  for (const name of kinds) Walk.create({ name }, null, 1, d => { d.enter(field, dinos, 0, true); dinos.push(d); });
  let jerks = 0, steps = 0;
  const last = new Map();
  for (let n = 1; n <= 60 * 60; n++) {
    const before = dinos.map(d => d.feet.map(f => [f.x, f.z, f.air]));
    tour.update(dinos, n * dt, dt);
    dinos.forEach((d, i) => d.feet.forEach((f, k) => {
      const [x, z, air] = before[i][k], key = i + ':' + k, was = last.get(key);
      const vx = (f.x - x) / dt / d.scale, vz = (f.z - z) / dt / d.scale;
      if (!air && f.air) steps++;
      // Скачок больше пяти полудлин тела в секунду за один кадр виден глазом.
      if (was && Math.hypot(vx - was[0], vz - was[1]) > 5) jerks++;
      last.set(key, [vx, vz]);
    }));
  }
  t.diagnostic(`рывков ${jerks} на ${steps} шагов`);
  assert.ok(steps > 300, 'динозавры ходят');
  assert.ok(jerks < steps * 0.02, `рывков ${jerks} на ${steps} шагов`);
});

test('У каждого фона из меню есть вариант сцены, и наоборот', () => {
  const files = fs.readdirSync(path.join(__dirname, '../assets/backgrounds')).filter(f => f.startsWith('dino-')).sort();
  assert.deepEqual(files.map(Land.themeOf).sort(), Object.keys(Land.THEMES).sort());
  assert.equal(Land.themeOf(files[0]), 'day', 'первый — дневной: его получают старые долины');
  for (const other of [null, undefined, '', '01-0.png', 'up-1.jpg']) assert.equal(Land.themeOf(other), 'day');
});
