// node --test tools/forest.test.js — без браузера, сервера и доступа к data/.
// Собирает насекомых леса и гоняет их полёт: все остаются в кадре, не
// слипаются, машут крыльями, а рисунок ложится на крылья как на бумаге.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const THREE = require('../vendor/three.min.js');
const sandbox = vm.createContext({ THREE });
sandbox.window = sandbox;
for (const file of ['painted-uv', 'space/models', 'forest/models', 'forest/flight']) {
  const filename = path.join(__dirname, '../assets', file + '.js');
  vm.runInContext(fs.readFileSync(filename, 'utf8'), sandbox, { filename });
}
const { SpaceModels, ForestModels, ForestFlight: Flight } = sandbox;
const kinds = ForestModels.kinds;
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/coloring/manifest.json'), 'utf8'));
const contours = JSON.parse(fs.readFileSync(path.join(__dirname, 'contours.json'), 'utf8'));

// Случайность с зерном: прогон повторяется один в один.
function seed(n) {
  vm.runInContext(`(function () { let s = ${n};
    Math.random = function () { s |= 0; s = s + 0x6D2B79F5 | 0;
      let x = Math.imul(s ^ s >>> 15, 1 | s); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x;
      return ((x ^ x >>> 14) >>> 0) / 4294967296; }; })()`, sandbox);
}

// Та же камера, что на странице мира (demos/forest.html).
function camera(aspect) {
  const cam = new THREE.PerspectiveCamera(42, aspect, 0.1, 200);
  cam.position.set(0, 0, 16);
  cam.lookAt(0, 0, 0);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  return cam;
}

function flock(count, sizes) {
  const list = [];
  for (let i = 0; i < count; i++) {
    Flight.create({ name: kinds[i % kinds.length] }, null, sizes ? sizes[i % sizes.length] : 1, a => list.push(a));
  }
  return list;
}

// Половина кадра на глубине насекомого.
function half(cam, z) {
  const h = (cam.position.z - z) / cam.projectionMatrix.elements[5];
  return [h * cam.aspect, h];
}

// Прогон полёта: что случилось за time секунд.
function fly(list, cam, time, from = 0) {
  const dt = 1 / 30, out = { inside: 0, samples: 0, beyond: 0, close: 0, pairs: 0, quads: [0, 0, 0, 0], bad: 0, least: Infinity };
  const path = list.map(() => 0), was = list.map(a => [a.x, a.y]);
  for (let t = from; t < from + time; t += dt) {
    Flight.update(list, cam, t, dt);
    if (t - from < 10) { list.forEach((a, i) => { was[i] = [a.x, a.y]; }); continue; }   // первые секунды — влёт
    list.forEach((a, i) => {
      const [w, h] = half(cam, a.z), size = a.root.scale.x;
      const p = a.root.position, q = a.root.quaternion;
      if (![p.x, p.y, p.z, q.x, q.y, q.z, q.w].every(Number.isFinite)) out.bad++;
      out.samples++;
      if (Math.abs(a.x) <= w && Math.abs(a.y) <= h) out.inside++;
      out.beyond = Math.max(out.beyond, (Math.abs(a.x) - w) / size, (Math.abs(a.y) - h) / size);
      out.quads[(a.x > 0 ? 1 : 0) + (a.y > 0 ? 2 : 0)]++;
      path[i] += Math.hypot(a.x - was[i][0], a.y - was[i][1]);
      was[i] = [a.x, a.y];
      for (let j = 0; j < i; j++) {
        const b = list[j];
        out.pairs++;
        if (Math.hypot(a.x - b.x, a.y - b.y) < (size + b.root.scale.x) * 0.55) out.close++;
      }
    });
  }
  out.least = Math.min(...path);
  out.inside /= out.samples;
  out.close /= out.pairs || 1;
  out.quads = out.quads.map(n => n / out.samples);
  return out;
}

test('Все насекомые собираются, в манифесте — шесть видов леса', () => {
  assert.deepEqual(Array.from(kinds), ['butterfly', 'swallowtail', 'moth', 'darter', 'bumblebee', 'ladybird']);
  const sheets = manifest.fish.filter(f => f.world === 'forest');
  assert.deepEqual(sheets.map(f => f.name), Array.from(kinds));
  for (const f of sheets) {
    assert.equal(f.model, 'forest:' + f.name);
    assert.equal(f.projection, 'top');
    assert.equal(f.frame, 'identity');
    assert.ok(contours[f.name].paint.length > 0, f.name + ': нечего раскрашивать');
  }
});

test('Размер модели — две единицы, крылья есть у каждого', () => {
  for (const name of kinds) {
    const model = SpaceModels.create(name, null);
    model.root.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(model.root).getSize(new THREE.Vector3());
    assert.ok(Math.abs(Math.max(size.x, size.y, size.z) - 2) < 0.02, `${name}: ${size.toArray()}`);
    const wings = Object.keys(model.parts).filter(k => /^wing/.test(k));
    assert.ok(wings.length >= 2, name + ': нет крыльев');
    model.dispose();
  }
});

test('Рисунок ложится как на бумаге: правая сторона листа — справа у летящего спинкой к зрителю', () => {
  for (const name of kinds) {
    const model = SpaceModels.create(name, null);
    model.root.updateMatrixWorld(true);
    let painted = 0, right = 0, wrong = 0;
    const v = new THREE.Vector3();
    model.root.traverse(o => {
      if (!o.isMesh || !/^paint:/.test(o.material.name || '')) return;
      const pos = o.geometry.attributes.position, uv = o.geometry.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        painted++;
        const u = uv.getX(i);
        assert.ok(u >= -1e-6 && u <= 1 + 1e-6 && uv.getY(i) >= -1e-6 && uv.getY(i) <= 1 + 1e-6, name + ': uv вне листа');
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        // Зритель видит спинку, нос вверх: модельный +X у него слева.
        if (v.x > 0.15) { if (u < 0.5) right++; else wrong++; }
        if (v.x < -0.15) { if (u > 0.5) right++; else wrong++; }
      }
    });
    assert.ok(painted > 50, name + ': нет раскрашиваемых деталей');
    assert.equal(wrong, 0, `${name}: ${wrong} вершин с зеркальным рисунком (верных ${right})`);
    model.dispose();
  }
});

test('Крылья машут, у божьей коровки в полёте раскрыты надкрылья', () => {
  for (const name of kinds) {
    const model = SpaceModels.create(name, null);
    const key = Object.keys(model.parts).find(k => /^wing/.test(k));
    const seen = new Set();
    for (let phase = 0; phase < 6.3; phase += 0.4) {
      ForestModels.flap(name, model.parts, phase, 1, 1);
      const r = model.parts[key].rotation;
      seen.add((r.x + r.y * 3 + r.z * 7).toFixed(2));
    }
    assert.ok(seen.size > 6, `${name}: крыло ${key} не двигается`);
    model.dispose();
  }
  const bug = SpaceModels.create('ladybird', null);
  ForestModels.flap('ladybird', bug.parts, 1, 0);
  const closed = Math.abs(bug.parts.shellR.rotation.x) + Math.abs(bug.parts.shellR.rotation.y) + Math.abs(bug.parts.shellR.rotation.z);
  ForestModels.flap('ladybird', bug.parts, 1, 1);
  const open = Math.abs(bug.parts.shellR.rotation.x) + Math.abs(bug.parts.shellR.rotation.y) + Math.abs(bug.parts.shellR.rotation.z);
  assert.ok(closed < 0.02 && open > 0.3, `сложены ${closed.toFixed(2)}, раскрыты ${open.toFixed(2)}`);
  bug.dispose();
});

const ASPECTS = { '16:9': 16 / 9, '4:3': 4 / 3, 'телефон стоймя 9:16': 9 / 16 };
for (const [name, aspect] of Object.entries(ASPECTS)) {
  test(`Шестеро летают в кадре и не слипаются — ${name}`, t => {
    seed(11);
    const cam = camera(aspect), list = flock(6);
    list.forEach((a, i) => a.launch(cam, list.slice(0, i), 0, true));
    const r = fly(list, cam, 150);
    t.diagnostic(JSON.stringify({ inside: +r.inside.toFixed(3), beyond: +r.beyond.toFixed(2), close: +r.close.toFixed(3), quads: r.quads.map(q => +q.toFixed(2)), least: +r.least.toFixed(1) }));
    assert.equal(r.bad, 0);
    assert.ok(r.inside > 0.97, 'в кадре ' + r.inside);
    assert.ok(r.beyond < 1.2, 'вылет за край на ' + r.beyond + ' своих размеров');
    assert.ok(r.close < 0.03, 'слипшихся пар ' + r.close);
    assert.ok(Math.min(...r.quads) > 0.14, 'четверти кадра: ' + r.quads);
    assert.ok(r.least > 40, 'кто-то почти не летал: ' + r.least);
  });
}

test('Сорок насекомых: мельчают, но летают и остаются в кадре', t => {
  seed(5);
  const cam = camera(16 / 9), list = flock(40, [0.5, 1, 1.5]);
  list.forEach((a, i) => a.launch(cam, list.slice(0, i), 0, true));
  const r = fly(list, cam, 90);
  t.diagnostic(JSON.stringify({ inside: +r.inside.toFixed(3), beyond: +r.beyond.toFixed(2), close: +r.close.toFixed(3), least: +r.least.toFixed(1), scale: +list[0].root.scale.x.toFixed(2) }));
  assert.equal(r.bad, 0);
  assert.ok(r.inside > 0.95, 'в кадре ' + r.inside);
  assert.ok(r.close < 0.02, 'слипшихся пар ' + r.close);
  assert.ok(r.least > 15, 'кто-то почти не летал: ' + r.least);
  const full = Flight.profiles[list[1].kind].size;
  assert.ok(list[1].root.scale.x < full * 0.6 && list[1].root.scale.x > full * 0.2, 'масштаб в толпе: ' + list[1].root.scale.x);
});

test('Новое насекомое влетает из-за края и остаётся в кадре', () => {
  seed(23);
  const cam = camera(16 / 9), list = flock(5);
  list.forEach((a, i) => a.launch(cam, list.slice(0, i), 0, true));
  fly(list, cam, 20);
  for (const kind of kinds) {
    let guest;
    Flight.create({ name: kind }, null, 1, a => { guest = a; });
    guest.launch(cam, list, 20, false);
    const [w] = half(cam, guest.z);
    assert.ok(Math.abs(guest.x) > w, kind + ': появился прямо в кадре');
    list.push(guest);
    let arrived = -1;
    for (let t = 20; t < 40; t += 1 / 30) {
      Flight.update(list, cam, t, 1 / 30);
      const [hw, hh] = half(cam, guest.z);
      if (arrived < 0 && Math.abs(guest.x) < hw - guest.root.scale.x && Math.abs(guest.y) < hh) arrived = t - 20;
    }
    assert.ok(arrived >= 0 && arrived < 12, `${kind}: в кадре через ${arrived} с`);
    list.pop();
    guest.dispose();
  }
});

test('Окно сузили — все возвращаются в кадр', () => {
  seed(31);
  const wide = camera(16 / 9), list = flock(8);
  list.forEach((a, i) => a.launch(wide, list.slice(0, i), 0, true));
  fly(list, wide, 30);
  const r = fly(list, camera(0.6), 60, 30);
  assert.ok(r.inside > 0.97, 'в кадре ' + r.inside);
});

test('Глубина остаётся в своём слое, размер с листа меняет насекомое', () => {
  seed(3);
  const cam = camera(16 / 9), list = flock(6, [0.5, 1.5]);
  list.forEach((a, i) => a.launch(cam, list.slice(0, i), 0, true));
  let lo = Infinity, hi = -Infinity;
  for (let t = 0; t < 400; t += 0.25) {
    Flight.update(list, cam, t, 0.05);
    for (const a of list) { lo = Math.min(lo, a.z); hi = Math.max(hi, a.z); }
  }
  assert.ok(lo >= Flight.Z_FAR - 1e-6 && hi <= Flight.Z_NEAR + 1e-6);
  assert.ok(hi - lo > Flight.Z_HALF, 'слои глубины не ходят');
  assert.ok(lo < Flight.Z_MID - Flight.Z_HALF - 6, 'вглубь леса не улетают: ' + lo);
  assert.ok(hi < cam.position.z - 5, 'слишком близко к камере');
  const small = list[0], big = list[1];
  const ratio = (big.scale / Flight.profiles[big.kind].size) / (small.scale / Flight.profiles[small.kind].size);
  assert.ok(ratio > 1.6 && ratio < 2, 'размер с листа: ' + ratio);
});

// Прилёт нового рисунка и посадка на цветок — как их запускает
// demos/forest.html. Ускорение пути и скорость поворота меряем по кадрам:
// раньше на старте посадки насекомое бросалось к цветку за один кадр.
for (const aspect of [16 / 9, 9 / 16]) {
  test(`Прилёт, поза у объектива, посадка на цветок и взлёт — без рывков (${aspect > 1 ? '16:9' : '9:16'})`, t => {
    const report = {};
    for (const kind of kinds) {
      seed(38);
      const cam = camera(aspect), list = flock(1, [1]), dt = 1 / 30;
      list[0].dispose();
      Flight.create({ name: kind }, null, 1, a => { list[0] = a; });
      const a = list[0], q = new THREE.Quaternion(), worst = { accel: 0, turn: 0 };
      let now = 1, trace = [], measure = true;
      const step = () => {
        now += dt;
        q.copy(a.root.quaternion);
        Flight.update(list, cam, now, dt);
        assert.ok(Number.isFinite(a.x + a.y + a.z + a.root.quaternion.w), kind + ': координаты целы');
        trace.push([a.x, a.y, a.z]);
        if (trace.length > 3) trace.shift();
        if (!measure || trace.length < 3) return;
        const [p0, p1, p2] = trace;
        worst.accel = Math.max(worst.accel, Math.hypot(...[0, 1, 2].map(k => p2[k] - 2 * p1[k] + p0[k])) / dt / dt);
        worst.turn = Math.max(worst.turn, 2 * Math.acos(Math.min(1, Math.abs(q.dot(a.root.quaternion)))) / dt);
      };
      a.launch(cam, [], 1, false);
      a.arrival = 1;
      a.z = -16;
      step();
      assert.ok(Math.abs(a.x - cam.position.x) > half(cam, a.z)[0], kind + ': прилёт начался прямо в кадре');
      let posed = false;
      while (a.arrival && now < 20) {
        step();
        if (a.settled > 0.99 && Math.abs(a.x - cam.position.x) < 0.3 && a.z > 6.5) posed = true;
      }
      assert.ok(posed, kind + ': не показался у объектива');
      assert.equal(a.arrival, null, kind + ': завис у объектива');
      // Стрекоза на цветы не садится, а рывки — её повадка: дальше не меряем.
      if (kind !== 'darter') {
        for (let i = 0; i < 60; i++) step();
        // Цветок там, где их берёт NatureTrail.landing, и едет с тропой.
        const flower = { x: 0.5 * a.x, y: -3.4, z: -4.5 }, at = new THREE.Vector3();
        a.rest = flower;
        let landed = false;
        const from = now;
        while (a.rest && now < from + 16) {
          flower.z += 0.64 * dt;
          step();
          if (a.settled > 0.99 && a.root.position.distanceTo(at.set(flower.x, flower.y, flower.z)) < 0.08) landed = true;
        }
        assert.ok(landed, kind + ': не сел на цветок');
        assert.equal(a.rest, null, kind + ': не взлетел');
        for (let i = 0; i < 90; i++) step();
        assert.ok(a.power > 0.2, kind + ': после взлёта не машет крыльями');
      }
      measure = false;
      assert.ok(worst.accel < 12, `${kind}: рывок, ускорение ${worst.accel.toFixed(1)}`);
      assert.ok(worst.turn < 9, `${kind}: резкий поворот, ${worst.turn.toFixed(1)} рад/с`);
      report[kind] = [+worst.accel.toFixed(1), +worst.turn.toFixed(1)];
      a.dispose();
    }
    t.diagnostic(JSON.stringify(report));
  });
}

test('Дымка вдали: своя у каждого, снимается без следа', () => {
  const [a, b] = flock(2), body = [];
  a.root.traverse(o => { if (o.isMesh && !a.wingMaterials.includes(o.material)) body.push(o.material); });
  const before = body.map(m => m.color.getHex());
  a.mist([0.2, 0.3, 0.1], 0.5);
  assert.ok(body.some((m, i) => m.color.getHex() !== before[i]), 'цвет не изменился');
  const shared = new Set();
  b.root.traverse(o => { if (o.isMesh) shared.add(o.material); });
  assert.ok(body.every(m => !shared.has(m)), 'материал общий с соседом');
  a.mist(null, 0);
  assert.deepEqual(body.map(m => m.color.getHex()), before);
  a.dispose(); b.dispose();
});

test('Изгиб крыльев независим у двух бабочек, пролёт заканчивается возвращением в лес', () => {
  seed(115);
  const a = flock(1)[0], b = flock(1)[0], cam = camera(16/9);
  a.launch(cam,[],0,true);
  b.launch(cam,[a],0,true);
  a.animate(0);
  b.animate(.25);
  assert.notEqual(a.parts.wingR.userData.flex.value,b.parts.wingR.userData.flex.value);
  assert.equal(a.wingMaterials.length,4);
  a.passAt = 1;
  let closest = -Infinity;
  for (let i=0;i<300;i++) {
    Flight.update([a,b],cam,i/20,.05);
    closest = Math.max(closest,a.z);
  }
  assert.ok(closest>7);
  assert.ok(a.z<=Flight.Z_NEAR+.1);
  a.dispose();
  b.dispose();
});
