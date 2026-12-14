// node --test tools/space.test.js — без браузера, сервера и доступа к data/.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const THREE = require('../vendor/three.min.js');
const manifest = require('../assets/coloring/manifest.json');
const sources = require('./model-sources.json');
const contours = require('./contours.json');
const sandbox = vm.createContext({ THREE });
sandbox.window = sandbox;
for (const file of ['painted-uv', 'space/models', 'space/extra', 'space/flight', 'space/sky']) {
  const filename = path.join(__dirname, '../assets', file + '.js');
  vm.runInContext(fs.readFileSync(filename, 'utf8'), sandbox, { filename });
}
const { SpaceModels, SpaceFlight, SpaceSky, PaintedUV } = sandbox;
const all = manifest.fish.filter(f => f.world === 'space');
const collection = all.filter(f => !f.legacy);

test('Прежние листы и готовые корабли', () => {
  for (const [name, next] of Object.entries({ rocket: 'nova', spaceship: 'shuttle', satellite: 'orbiter' })) {
    const old = all.find(f => f.name === name);
    assert.ok(old.legacy && old.model.endsWith('.gltf'));
    assert.equal(SpaceModels.stock(name), next);
    assert.ok(collection.some(f => f.name === next));
  }
});

for (const info of collection) {
  test(info.name + ' — проекция листа, материалы и независимые экземпляры', () => {
    const source = sources.find(s => s.name === info.name);
    assert.equal(source.url, 'space:' + info.name);
    assert.equal(source.url, info.model);
    assert.equal(source.projection, info.projection);
    assert.ok(contours[info.name].paint.length);
    const plain = SpaceModels.create(info.name);
    const texture = new THREE.Texture();
    const painted = SpaceModels.create(info.name, texture);
    const [x, y] = PaintedUV.AXES[info.projection];
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    plain.root.updateMatrixWorld(true);
    const meshes = [];
    plain.root.traverse(o => {
      if (!o.isMesh) return;
      meshes.push(o);
      const { position } = o.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        box.expandByPoint(p.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld));
      }
    });
    const span = box.getSize(new THREE.Vector3());
    assert.ok(Math.abs(span[y] / span[x] - info.bboxModel.y[1] * 2) < 0.0002);
    let k = 0, mapped = 0;
    painted.root.traverse(o => {
      if (!o.isMesh) return;
      const original = meshes[k++];
      if (!original.material.name.startsWith('paint:')) {
        assert.equal(o.material, original.material);
        return;
      }
      mapped++;
      assert.equal(o.material.map, texture);
      assert.equal(original.material.map, null);
      const { position, uv } = o.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i).applyMatrix4(original.matrixWorld);
        assert.ok(Math.abs(uv.getX(i) - (p[x] - box.min[x]) / span[x]) < 0.00001);
        assert.ok(Math.abs(uv.getY(i) - (p[y] - box.min[y]) / span[y]) < 0.00001);
      }
    });
    assert.ok(mapped > 0 && mapped < meshes.length);
    painted.update(1.7);
    painted.dispose();
    plain.dispose();
  });
}

test('Пилот в иллюминаторе: фото ложится на стекло и снимается', () => {
  for (const info of collection) {
    const model = SpaceModels.create(info.name);
    const count = () => { let n = 0; model.root.traverse(o => { if (o.isMesh) n++; }); return n; };
    const before = count();
    model.face(new THREE.Texture());
    assert.ok(count() > before, info.name + ': нет иллюминатора');
    model.root.updateMatrixWorld(true);
    const caps = model.root.children[0].children.slice(-(count() - before));
    for (const cap of caps) {
      // грани смотрят наружу: нормаль в полюсе направлена от центра модели
      const p = new THREE.Vector3().fromBufferAttribute(cap.geometry.attributes.position, 0);
      const n = new THREE.Vector3().fromBufferAttribute(cap.geometry.attributes.normal, 0);
      cap.geometry.computeBoundingSphere();
      assert.ok(n.dot(p) > 0, info.name + ': фото повёрнуто внутрь');
    }
    model.face(null);
    assert.equal(count(), before);
    model.dispose();
  }
});

test('Полёт в широком и узком окне', () => {
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 200);
  camera.position.set(0, 4.8, 15.5);
  camera.updateMatrixWorld();
  const ships = [];
  for (const info of collection) {
    SpaceFlight.create(info, null, 1, ship => {
      ship.launch(camera, ships, 0);
      ships.push(ship);
    });
  }
  assert.equal(ships.length, collection.length);
  for (const aspect of [16 / 9, 9 / 19]) {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    for (let i = 0; i < 180; i++) {
      SpaceFlight.update(ships, camera, i * 0.25, 0.05);
      for (const ship of ships) {
        const p = ship.root.position.clone().project(camera);
        assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1);
        assert.ok(Math.abs(ship.root.quaternion.length() - 1) < 0.00001);
      }
    }
  }
  ships.forEach(ship => ship.dispose());
});

test('Мерцают нарисованные звёзды, а не края планет', () => {
  const w = 64, h = 40, lum = new Float32Array(w * h).fill(0.05);
  const dots = [[10, 8], [40, 12], [52, 30]];
  for (const [x, y] of dots) lum[y * w + x] = 0.9;
  for (let x = 0; x < w; x++) lum[25 * w + x] = 0.95;        // освещённый край — линия
  const got = SpaceSky.pick(lum, w, h, 3, () => 0.5);
  assert.equal(got.length, 3);
  for (const [x, y] of dots) {
    assert.ok(got.some(s => Math.abs(s.u * w - 0.5 - x) < 1e-6 && Math.abs((1 - s.v) * h - 0.5 - y) < 1e-6 && s.gain === 1));
  }
  // звёзд не хватило — добор из тёмного неба, тусклее и не на линии
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const more = SpaceSky.pick(lum, w, h, 8, rnd);
  assert.equal(more.length, 8);
  assert.equal(more.filter(s => s.gain < 1).length, 5);
});
