// Готовые игрушки для ёлки — как «Запустить готовую рыбку» в аквариуме.
//
// Выбор в два шага, плитками, как набор рыбок:
//   1. что вешаем — шар, ребристый шар, колокольчик, сосулька, трость, шишка, бант, гирлянда;
//   2. покрытие (переключатель над сеткой) и узор — плитки с готовой игрушкой.
// На плитках — картинки-превью (ready/pv/…): та же игрушка, запечённая шейдером
// стекла или нарисованная моделью с материалом, какой она повиснет на ёлке.
// Превью собирает tools/xmas-previews.js; на устройстве они не считаются.
//
// Сама игрушка — та же текстура, что вышла бы из съёмки листа: узор, натянутый
// на кадр листа (круг шара, рамка модели, кадр гирлянды). Сервер её не отличает
// от снятой — новых путей в API нет.
//
// Стили плиток — в demos/realistic-tank.html (.rgrid, .ritem, .rhead, .rfin).
//
//   XmasReady.open(root, { onDone })  — нарисовать выбор в root
//   XmasReady.back()                  — со второго шага на первый; false — уже на первом
(function () {
  var BASE = '/assets/xmas/ready/';
  var PV = BASE + 'pv/';
  var SHAPES = ['ball', 'ball-ribs', 'bell', 'icicle', 'cane', 'pinecone', 'bow', 'garland'];
  var list = null, man = null, loading = null;
  var state = { shape: null, finish: null };   // shape: null — первый шаг, выбор игрушки

  function t(k) { return I18N.t(k); }

  function load() {
    if (loading) return loading;
    loading = Promise.all([
      fetch(BASE + 'list.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }),
      fetch('/assets/xmas/manifest.json', { cache: 'no-cache' }).then(function (r) { return r.json(); })
    ]).then(function (a) { list = a[0]; man = a[1]; })
      .catch(function (e) { loading = null; throw e; });
    return loading;
  }

  function shapeOf(o) {
    if (o.shape === 'ball') return o.ribs ? 'ball-ribs' : 'ball';
    if (o.shape === 'model') return o.model;
    return o.shape;
  }
  function entries(shape) {
    return (man.ornaments || []).filter(function (o) { return shapeOf(o) === shape; });
  }
  function entryFor() {
    var es = entries(state.shape);
    return es.filter(function (o) { return o.finish === state.finish; })[0] || es[0];
  }

  // ── текстура как у съёмки (assets/capture.js: TEX_W 1024, высота до 2048) ──
  function frameSize(o) {
    var w, h;
    if (o.shape === 'ball') return [1024, 1024];
    if (o.shape === 'garland') { w = o.frame.x1 - o.frame.x0; h = o.frame.y1 - o.frame.y0; }
    else { w = o.bbox[2] - o.bbox[0]; h = o.bbox[3] - o.bbox[1]; }
    var TW = Math.min(1024, Math.round(1024 * 2 * w / h)), TH = Math.round(TW * h / w);
    if (TH > 2048) { TW = Math.round(TW * 2048 / TH); TH = 2048; }
    return [TW, TH];
  }
  function img(src) {
    return new Promise(function (ok, bad) {
      var i = new Image(); i.onload = function () { ok(i); }; i.onerror = bad; i.src = src;
    });
  }
  // узор бесшовный — кладём плиткой со стороной по короткой стороне кадра
  function patternTexture(o, name) {
    return img(BASE + name + '.jpg').then(function (p) {
      var s = frameSize(o), c = document.createElement('canvas'); c.width = s[0]; c.height = s[1];
      var x = c.getContext('2d'), T = Math.min(s[0], s[1]);
      for (var yy = 0; yy < s[1]; yy += T) for (var xx = 0; xx < s[0]; xx += T) x.drawImage(p, xx, yy, T, T);
      return c.toDataURL('image/jpeg', 0.9);
    });
  }
  // гирлянда: белая бумага и закрашенные кружки лампочек (Garland.read берёт цвет из них)
  function garlandTexture(o, colors) {
    var s = frameSize(o), c = document.createElement('canvas'); c.width = s[0]; c.height = s[1];
    var x = c.getContext('2d'), f = o.frame, sx = s[0] / (f.x1 - f.x0), sy = s[1] / (f.y1 - f.y0);
    x.fillStyle = '#fff'; x.fillRect(0, 0, s[0], s[1]);
    o.bulbs.forEach(function (b, i) {
      x.fillStyle = colors[i % colors.length];
      x.beginPath(); x.arc((b[0] - f.x0) * sx, (b[1] - f.y0) * sy, b[2] * Math.min(sx, sy) * 0.95, 0, Math.PI * 2); x.fill();
    });
    return Promise.resolve(c.toDataURL('image/png'));
  }

  function hang(o, texture, btn, onDone) {
    btn.disabled = true;
    return texture.then(function (tex) {
      return Tank.send(Tank.api + '/fish', { body: JSON.stringify({ kind: o.name, texture: tex }) });
    })
      .then(function (r) {
        // 409 — на ёлке кончилось место: говорим словами, красная рамка этого не объясняет
        if (r.status === 409) {
          if (window.Modal) Modal.alert({ title: t('xready.h'), text: t('xcap.err.full') });
          return null;
        }
        return r.json().then(function (res) { if (res.error) throw new Error(res.error); onDone && onDone(); });
      })
      .catch(function () { btn.classList.add('fail'); btn.title = t('menu.picker.failed'); })
      .then(function () { btn.disabled = false; });
  }

  // Плитка, как у рыбок набора: картинка и, если есть, подпись.
  function tile(src, label, click) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'packitem ritem';
    var im = document.createElement('img');
    im.src = src; im.alt = ''; im.loading = 'lazy';
    b.appendChild(im);
    if (label) { var c = document.createElement('span'); c.className = 't'; c.textContent = label; b.appendChild(c); }
    // перерисовка — после клика: меню закрывается по клику «вне карточки», а
    // кнопку, убранную из страницы до проверки, оно считало бы кликом снаружи
    b.onclick = function () { setTimeout(function () { click(b); }, 0); };
    return b;
  }

  // Шаг 1: что вешаем. На плитке — эта игрушка с первым узором и первым покрытием.
  function renderShapes(root, opts) {
    var grid = document.createElement('div'); grid.className = 'packgrid rgrid rs';
    SHAPES.forEach(function (s) {
      var es = entries(s);
      if (!es.length) return;
      var src = s === 'garland' ? PV + 'garland/' + list.garlands[1 % list.garlands.length].id + '.webp'
        : PV + es[0].name + '/' + list.patterns[0] + '.webp';
      var b = tile(src, t('xready.shape.' + s), function () { state.shape = s; state.finish = null; render(root, opts); });
      b.dataset.shape = s;
      grid.appendChild(b);                       // гирлянда здесь — в квадрате, как остальные: ряд ровный
    });
    root.appendChild(grid);
  }

  // Шаг 2: покрытие и узор выбранной игрушки.
  function renderPatterns(root, opts) {
    var head = document.createElement('p'); head.className = 'rhead';
    head.textContent = t('xready.shape.' + state.shape);
    root.appendChild(head);

    var es = entries(state.shape);
    if (!es.some(function (o) { return o.finish === state.finish; })) state.finish = es[0] && es[0].finish;
    if (state.shape !== 'garland' && es.length > 1) {
      // тот же переключатель, что у вкладок врезки: кнопки в одну строку по центру
      var row = document.createElement('div'); row.className = 'langrow rfin';
      var pick = document.createElement('div'); pick.className = 'langpick';
      es.forEach(function (o) {
        var f = document.createElement('button');
        f.type = 'button'; f.textContent = t('xready.finish.' + o.finish);
        f.setAttribute('aria-pressed', o.finish === state.finish ? 'true' : 'false');
        f.onclick = function () { setTimeout(function () { state.finish = o.finish; render(root, opts); }, 0); };
        pick.appendChild(f);
      });
      row.appendChild(pick); root.appendChild(row);
    }

    var o = entryFor(), grid = document.createElement('div');
    grid.className = 'packgrid rgrid ' + (state.shape === 'garland' ? 'rg' : 'rp');
    if (state.shape === 'garland') {
      list.garlands.forEach(function (g) {
        var b = tile(PV + 'garland/' + g.id + '.webp', t('xready.garland.' + g.id), function (btn) {
          hang(o, garlandTexture(o, g.colors), btn, opts.onDone);
        });
        b.classList.add('gar');
        grid.appendChild(b);
      });
    } else {
      list.patterns.forEach(function (name) {
        grid.appendChild(tile(PV + o.name + '/' + name + '.webp', null, function (btn) {
          hang(o, patternTexture(o, name), btn, opts.onDone);
        }));
      });
    }
    root.appendChild(grid);
  }

  function render(root, opts) {
    root.textContent = '';
    if (state.shape && entries(state.shape).length) renderPatterns(root, opts);
    else renderShapes(root, opts);
    // каждый шаг — с самого верха врезки: заголовок и «назад» на виду
    try { var card = document.getElementById('menu-card'); if (card) card.scrollTop = 0; } catch (e) { /* не критично */ }
  }

  var shown = null;                              // куда и с чем нарисовано — для back()
  window.XmasReady = {
    // «назад» врезки: со второго шага — к выбору игрушки; с первого — false, решает страница
    back: function () {
      if (!state.shape || !shown || !list) return false;
      state.shape = null;
      render(shown.root, shown.opts);
      return true;
    },
    open: function (root, opts) {
      opts = opts || {};
      shown = { root: root, opts: opts };
      if (!list) root.innerHTML = '<p class="who">…</p>';
      state.shape = null;                        // каждое открытие — с выбора игрушки
      return load().then(function () { render(root, opts); }, function () {
        root.innerHTML = '<p class="who"></p>'; root.firstChild.textContent = t('menu.picker.failed');
      });
    }
  };
})();
