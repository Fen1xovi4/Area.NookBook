// Миниатюры для админки и выбора готовых моделей аквариума и космоса.
//
// Готовых картинок в паке нет, а заводская текстура — это UV-атлас, на превью
// он выглядит мешаниной. Поэтому рисуем сами: один общий рендерер прогоняет
// модели по очереди и отдаёт картинку строкой. Результат кэшируем на сессию.
//
// Нужны THREE, GLTFLoader и FishFrame — подключать после них.
//
//   FishThumbs.get({name, url}, cb)   — cb(dataURL | null); url — glTF или
//                                       space:/forest:/dino:<вид> (модель из кода)
//   FishThumbs.painted(item, img, cb) — космос с рисунком из уже загруженного img
//   FishThumbs.withPack(cb)           — cb(index), index[name] → модель,
//                                       index.__list → весь список
(function () {
  'use strict';

  // ── миниатюры покупных рыб ──
  // Готовых картинок в паке нет, а заводская текстура — это UV-атлас, на
  // превью он выглядит мешаниной. Поэтому рисуем сами: один общий рендерер
  // прогоняет модели по очереди и отдаёт картинку строкой. Результат кэшируем
  // на сессию — карточки и выбор рыбки берут из одного кэша.
  var Thumbs = (function () {
    var cache = {};      // model → dataURL
    var waiting = {};    // model → [callbacks]
    var queue = [], busy = false;
    var renderer = null, scene = null, camera = null, loader = null;
    var W = 232, H = 148, spaceScene;

    function setup() {
      if (renderer !== null) return renderer;
      try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
      catch (e) { renderer = false; return false; }
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.setSize(W, H);
      renderer.outputEncoding = THREE.sRGBEncoding;

      scene = new THREE.Scene();
      scene.add(new THREE.AmbientLight(0xffffff, 0.9));
      var key = new THREE.DirectionalLight(0xffffff, 1.6);
      key.position.set(2, 3, 4);
      scene.add(key);

      camera = new THREE.PerspectiveCamera(35, W / H, 0.1, 100);
      // Страницам, где все модели собирает код (лес, динозавры), загрузчик
      // glTF не нужен, и они его не подключают.
      loader = THREE.GLTFLoader ? new THREE.GLTFLoader() : null;
      return renderer;
    }

    function done(item, url) {
      if (item.image) {
        item.callback(url);     // рисунки детей не кэшируем
      } else {
        cache[item.name] = url;
        (waiting[item.name] || []).forEach(function (cb) { cb(url); });
        delete waiting[item.name];
      }
      busy = false;
      pump();
    }

    // У космических моделей есть свой ракурс и освещение. Габариты считаем
    // уже в этом ракурсе, чтобы в карточку попадали и панели, и антенны.
    function spaceThumb(item) {
      var model, tex, url = null;
      try {
        if (!spaceScene) {
          spaceScene = new THREE.Scene();
          SpaceModels.light(spaceScene, renderer);
        }
        if (item.image) {
          tex = new THREE.Texture(item.image);
          tex.encoding = THREE.sRGBEncoding;
          tex.flipY = true;
          tex.needsUpdate = true;
        }
        model = SpaceModels.create(item.name, tex || null);
        model.update(0);
        SpaceModels.pose(model.root, item.name, 0);
        var b = FishFrame.bounds(model.root);
        var h = Math.max(b.size.y, b.size.x * H / W) * 0.56, w = h * W / H;
        var cam = new THREE.OrthographicCamera(-w, w, h, -h, 0.1, 10);
        cam.position.set(b.center.x, b.center.y, b.center.z + 4);
        spaceScene.add(model.root);
        renderer.render(spaceScene, cam);
        url = renderer.domElement.toDataURL('image/png');
      } catch (e) {
        console.warn('Не удалось отрисовать модель ' + item.name, e);
      } finally {
        if (model) { spaceScene.remove(model.root); model.dispose(); }
        else if (tex) tex.dispose();
      }
      done(item, url);
    }

    function pump() {
      if (busy || !queue.length) return;
      busy = true;
      var item = queue.shift();
      if (!setup()) return done(item, null);
      if (/^(space|forest|dino):/.test(item.url)) {
        // Процедурные модели готовы синхронно. Даём меню отрисоваться между ними.
        requestAnimationFrame(function () { spaceThumb(item); });
        return;
      }
      if (!loader) return done(item, null);
      loader.load(item.url, function (gltf) {
        var root = gltf.scene;
        // У скиннед-мешей сфера отсечения считается по позе привязки и часто
        // врёт: рыба целиком выпадает из кадра, хотя стоит по центру. Для
        // одиночного рендера отсечение не нужно вовсе — выключаем.
        root.traverse(function (o) { if (o.isMesh) o.frustumCulled = false; });

        // Ориентацию берём тем же разбором, что и сцена: габаритной прикидке
        // здесь верить нельзя — дискусы и крылатка вставали к камере анфас.
        var sk = FishFrame.fromSkeleton(gltf);
        var b = FishFrame.bounds(root);
        var ord = [['x', b.size.x], ['y', b.size.y], ['z', b.size.z]]
          .sort(function (p, q) { return q[1] - p[1]; });
        var axes = sk ? sk.axes : { body: ord[0][0], up: ord[1][0], lat: ord[2][0] };
        var headAtMax = sk ? sk.headAtMax : true;

        root.position.sub(b.center);
        var pivot = new THREE.Group();
        pivot.quaternion.copy(FishFrame.orientQuat(axes, headAtMax, b));
        pivot.add(root);

        // После разбора нос смотрит в +Z, то есть в камеру. Доворачиваем
        // рыбу боком, носом вправо: рыба, повёрнутая влево, читается как
        // плывущая назад — глаз ждёт движения по направлению чтения.
        var holder = new THREE.Group();
        holder.rotation.y = Math.PI / 2;
        holder.add(pivot);
        scene.add(holder);

        var along = b.size[axes.body] || 1;
        // Габариты моделей гуляют на три порядка: пак — около юнита, бабочки
        // сада — до пары сотен. С жёсткими near/far крупная модель целиком
        // вылетала за дальнюю плоскость и превью выходило пустым.
        camera.near = along * 0.05;
        camera.far = along * 6;
        camera.updateProjectionMatrix();
        camera.position.set(0, 0, along * 1.55);
        camera.lookAt(0, 0, 0);
        renderer.render(scene, camera);
        var url = renderer.domElement.toDataURL('image/png');
        scene.remove(holder);
        done(item, url);
      }, undefined, function () { done(item, null); });
    }

    return {
      get: function (item, cb) {
        if (cache[item.name] !== undefined) return cb(cache[item.name]);
        if (waiting[item.name]) { waiting[item.name].push(cb); return; }
        waiting[item.name] = [cb];
        queue.push(item);
        pump();
      },
      painted: function (item, img, cb) {
        queue.push({ name: item.name, url: item.url, image: img, callback: cb });
        pump();
      }
    };
  })();

  // Модель для карточки ищем в общем списке пака: в записи рыбки лежит
  // только имя модели, а путь к файлу знает только пак.
  var packIndex = null;
  function withPack(cb) {
    if (packIndex) return cb(packIndex);
    fetch('/api/pack').then(function (r) { return r.json(); }).then(function (list) {
      packIndex = {};
      list.forEach(function (m) { packIndex[m.name] = m; });
      packIndex.__list = list;
      cb(packIndex);
    }).catch(function () { packIndex = { __list: [] }; cb(packIndex); });
  }
  window.FishThumbs = { get: Thumbs.get, painted: Thumbs.painted, withPack: withPack };
})();
