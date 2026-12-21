/* Каркас страницы мира (космос, ёлка): меню, доступ, «поделиться»,
   поток событий с сервера (запасной путь — редкие опросы) и снимок-превью. Сцену страница строит сама и отдаёт сюда хуки.
   Аквариум (realistic-tank.html) живёт своей копией этого кода — он в проде,
   и его не трогаем.

   Требует: THREE, I18N, Modal, Tank, qr.js.

   WorldPage.boot({
     world: 'space',             // мир страницы; виды фильтруются по манифесту
     counter: 'ships',           // ветка PLURALS для счётчика обитателей
     hooks: {
       init(),                          // построить сцену (после проверки meta)
       spawnPainted(item, info, tex, done, fresh),  // done(handle|null); info — вид из манифеста;
                                        // fresh — запись появилась уже при открытом экране
                                        // (не было в первом списке), её можно встретить
       removePainted(handle),
       facePainted(handle, tex|null),   // опционально: фото пилота (космос)
       onSettings(s)                    // опционально: пришли настройки с сервера
       // ёлка: сцена сама сводит список (тогда spawn/remove не нужны)
       applyList(list),
       openPack(box), packBack()        // свой выбор готовых; packBack → true, если «назад» съеден
     }, init может вернуть Promise — обновления начнутся после него
     settings: true                     // пункт «Настройки» (admin ?only=settings)
     }
   })

   Наружу: WorldPage.wt, .wantShot, .attachShots, .tickShots, .pollPainted,
           .specs (вид → запись манифеста), .TV, .DEMO */
(function () {
  'use strict';

  var W = {};
  var opts, hooks;

  // ── перевод с оглядкой на мир ─────────────────────────────────────────────
  // Сначала «ключ.мир», нет перевода — базовый ключ (аквариумная формулировка
  // или нейтральная). Так новые миры добавляют только то, что звучит иначе.
  function wt(key, vars) {
    var k2 = key + '.' + opts.world;
    return I18N.t(k2) !== k2 ? I18N.t(k2, vars) : I18N.t(key, vars);
  }

  // ── разметка меню ─────────────────────────────────────────────────────────
  // Как в аквариуме, но без «покормить». «Готовый обитатель» и «фон» есть
  // не везде — эти два пункта показываются по табличкам ниже.
  var HAS_PACK = { space: true, xmas: true, forest: true, dino: true };   // готовые: виды манифеста со своей текстурой
  var HAS_BG = { space: true, forest: true, dino: true };    // фоны; у динозавров это время суток самой сцены
  var PACK_ICO = { space: '🚀', xmas: '🎄', forest: '🦋', dino: '🦖' };   // значок пункта и заглушка миниатюры
  var FISH_ICO = { space: '🧑‍🚀' };              // космос: там не только удаляют, но и сажают пилота

  function menuHtml() {
    return [
      '<div class="menu" id="menu" hidden>',
      ' <div class="card" id="menu-card">',
      '  <button class="x" id="m-close" type="button" aria-label="✕">✕</button>',
      '  <div id="menu-main">',
      '   <h2><button class="rename" id="m-rename" type="button">',
      '     <span id="m-name"></span><span class="pen">✏️</span>',
      '   </button></h2>',
      '   <p class="who"><span id="m-count">…</span> · <button class="code" id="m-key" type="button"></button></p>',
      '   <button class="item main" id="m-capture" type="button">',
      '     <span class="ico">📷</span><span><b></b><i></i></span></button>',
      '   <button class="item" id="m-pack" type="button" hidden>',
      '     <span class="ico">🦋</span><span><b></b><i></i></span></button>',
      '   <button class="item" id="m-print" type="button">',
      '     <span class="ico">🖨️</span><span><b></b><i></i></span></button>',
      '   <button class="item" id="m-bg" type="button" hidden>',
      '     <span class="ico">🖼️</span><span><b></b><i></i></span></button>',
      '   <button class="item" id="m-fish" type="button">',
      '     <span class="ico">🗑️</span><span><b></b><i></i></span></button>',
      '   <button class="item" id="m-settings" type="button" hidden>',
      '     <span class="ico">⚙️</span><span><b></b><i></i></span></button>',
      '   <button class="item" id="m-share" type="button">',
      '     <span class="ico">📺</span><span><b></b><i></i></span></button>',
      '   <button class="item" id="m-full" type="button">',
      '     <span class="ico">🖥️</span><span><b></b><i></i></span></button>',
      '   <a class="item" id="m-home" href="/">',
      '     <span class="ico">🏠</span><span><b></b><i></i></span></a>',
      '   <div class="langrow"><span id="lang"></span></div>',
      '  </div>',
      '  <div id="menu-capture" hidden>',
      '   <button class="goback" id="m-capback" type="button"></button>',
      '   <iframe class="capframe" id="capframe"></iframe>',
      '  </div>',
      '  <div id="menu-print" hidden>',
      '   <button class="goback" id="m-printback" type="button"></button>',
      '   <iframe class="capframe" id="printframe"></iframe>',
      '  </div>',
      '  <div id="menu-fish" hidden>',
      '   <button class="goback" id="m-fishback" type="button"></button>',
      '   <iframe class="capframe" id="fishframe"></iframe>',
      '  </div>',
      '  <div id="menu-pack" hidden>',
      '   <button class="goback" id="m-packback" type="button"></button>',
      '   <h2 id="picker-title"></h2>',
      '   <p class="who" id="picker-sub"></p>',
      '   <div class="packgrid" id="packgrid"></div>',
      '  </div>',
      '  <div id="menu-bg" hidden>',
      '   <button class="goback" id="m-bgback" type="button"></button>',
      '   <iframe class="capframe" id="bgframe"></iframe>',
      '  </div>',
      '  <div id="menu-settings" hidden>',
      '   <button class="goback" id="m-setback" type="button"></button>',
      '   <iframe class="capframe" id="settingsframe"></iframe>',
      '  </div>',
      '  <div id="menu-share" class="share" hidden>',
      '   <button class="goback" id="m-shareback" type="button"></button>',
      '   <h2 id="share-title"></h2>',
      '   <div class="qrwrap"><span class="qrbox" id="share-qr"></span><p class="qrhint" id="share-hint"></p></div>',
      '   <button class="item" id="m-copylink" type="button"><span class="ico">🔗</span><span><b></b><i></i></span></button>',
      '   <button class="item" id="m-sendlink" type="button" hidden><span class="ico">📨</span><span><b></b><i></i></span></button>',
      '   <button class="item" id="m-tvpin" type="button"><span class="ico">📟</span><span><b></b><i></i></span></button>',
      '   <div class="pinbox" id="pinbox" hidden><div class="pin" id="pin-digits"></div><p class="pinhint" id="pin-hint"></p></div>',
      '  </div>',
      ' </div>',
      '</div>',
      '<div class="taphint" id="taphint" hidden></div>'
    ].join('\n');
  }

  // Подписи собраны в одном месте: их же перерисовывает смена языка.
  function applyTexts() {
    var q = function (s) { return document.querySelector(s); };
    q('#m-close').title = I18N.t('menu.close');
    q('#m-rename').title = I18N.t('menu.rename.hint');
    q('#m-capture b').textContent = wt('menu.capture.title');
    q('#m-capture i').textContent = wt('menu.capture.sub');
    q('#m-pack b').textContent = wt('menu.pack.title');
    q('#m-pack i').textContent = wt('menu.pack.sub');
    q('#m-bg b').textContent = wt('menu.bg.title');
    q('#m-bg i').textContent = wt('menu.bg.sub');
    q('#picker-title').textContent = wt('menu.picker.title');
    q('#picker-sub').textContent = wt('menu.picker.sub');
    document.querySelectorAll('#packgrid [data-model]').forEach(function (b) {
      b.querySelector('.t').textContent = packTitle(specs[b.dataset.model]);
    });
    q('#m-packback').textContent = I18N.t('menu.back');
    q('#m-bgback').textContent = I18N.t('menu.back');
    q('#m-print b').textContent = I18N.t('menu.print.title');
    q('#m-print i').textContent = wt('menu.print.sub');
    q('#m-fish b').textContent = wt('menu.fish.title');
    q('#m-fish i').textContent = wt(lockedNoPass() ? 'menu.fish.sub.pass' : 'menu.fish.sub');
    q('#m-settings b').textContent = I18N.t('xmas.settings.title');
    q('#m-settings i').textContent = I18N.t('xmas.settings.sub');
    q('#m-setback').textContent = I18N.t('menu.back');
    q('#m-share b').textContent = I18N.t('menu.share.title');
    q('#m-share i').textContent = I18N.t('menu.share.sub');
    q('#m-full b').textContent = I18N.t(document.fullscreenElement ? 'menu.full.exit' : 'menu.full.title');
    q('#m-full i').textContent = I18N.t('menu.full.sub');
    q('#m-home b').textContent = I18N.t('menu.home.title');
    q('#m-home i').textContent = wt('menu.home.sub');
    q('#m-capback').textContent = I18N.t('menu.back');
    q('#m-printback').textContent = I18N.t('menu.back');
    q('#m-fishback').textContent = I18N.t('menu.back');
    q('#m-shareback').textContent = I18N.t('menu.back');
    q('#share-title').textContent = I18N.t('menu.share.title');
    q('#share-hint').textContent = I18N.t('menu.share.hint');
    q('#m-copylink b').textContent = I18N.t('menu.share.copy');
    q('#m-copylink i').textContent = I18N.t('menu.share.copy.sub');
    q('#m-sendlink b').textContent = I18N.t('menu.share.send');
    q('#m-sendlink i').textContent = I18N.t('menu.share.send.sub');
    q('#m-tvpin b').textContent = I18N.t('menu.share.pin');
    q('#m-tvpin i').textContent = I18N.t('menu.share.pin.sub');
    q('#pin-hint').textContent = I18N.t('menu.share.pin.text');
    q('#taphint').textContent = I18N.t('menu.hint');
    renderKey();
    // Счётчик перерисовываем только когда он уже известен: setCount(0) до
    // первого опроса открывал бы меню как «пустому миру».
    if (count !== null) {
      document.getElementById('m-count').textContent =
        count ? I18N.plural(count, opts.counter) : wt('tank.nofish');
    }
  }

  function lockedNoPass() { return tankLocked && !Tank.pass(); }

  // ── меню: открытие, виды ──────────────────────────────────────────────────
  var menu, menuCard, tapHint;
  var HINT_KEY = 'aqua.menuSeen';
  var menuUsed = false;
  var count = null;
  var tankLocked = true;
  var tankName = '';

  function hintSeen() {
    try { return localStorage.getItem(HINT_KEY) === '1'; } catch (e) { return false; }
  }

  function views() {
    return ['menu-main', 'menu-capture', 'menu-print', 'menu-fish', 'menu-pack', 'menu-bg', 'menu-settings', 'menu-share']
      .map(function (id) { return document.getElementById(id); });
  }

  function showView(id, wide) {
    views().forEach(function (v) { v.hidden = v.id !== id; });
    menuCard.classList.toggle('wide', !!wide);
  }

  function showMenu() { menu.hidden = false; tapHint.hidden = true; }

  function hideMenu() {
    showView('menu-main', false);
    menu.hidden = true;
    if (!hintSeen()) tapHint.hidden = false;
  }

  function toggleMenu() {
    menuUsed = true;
    try { localStorage.setItem(HINT_KEY, '1'); } catch (e) { /* приватный режим */ }
    if (menu.hidden) showMenu(); else hideMenu();
  }

  function inModal(el) { return !!(el && el.closest && el.closest('.mdl-back')); }

  function frameUp(frame, url) {
    if (!frame.src) frame.src = url;
    return frame;
  }

  // ── ссылка, QR, пин ───────────────────────────────────────────────────────
  function tankLink() { return location.origin + Tank.url; }

  function copyLink(done) {
    var manual = function () {
      Modal.prompt({
        title: I18N.t('menu.link.title'), text: I18N.t('menu.link.text'),
        value: tankLink(), mono: true, confirmLabel: I18N.t('menu.link.ok')
      });
    };
    if (navigator.clipboard) navigator.clipboard.writeText(tankLink()).then(done, manual);
    else manual();
  }

  function drawQr(host, text) {
    if (host.firstChild) return;
    try {
      var qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      host.innerHTML = qr.createSvgTag(4, 0);
    } catch (e) { host.parentNode.style.display = 'none'; }
  }

  // ── имя, пароль ───────────────────────────────────────────────────────────
  function renderKey() {
    var b = document.getElementById('m-key');
    b.classList.toggle('warn', !tankLocked);
    b.textContent = I18N.t(tankLocked ? 'menu.pass' : 'menu.pass.set');
  }

  function applyName(name) {
    tankName = name;
    document.getElementById('m-name').textContent = name;
    document.title = name;
  }

  function sendName(name) {
    return Tank.send(Tank.api + '/meta', { method: 'PATCH', body: JSON.stringify({ name: name }) });
  }

  function savePass(value) {
    return Tank.send(Tank.api + '/password', { body: JSON.stringify({ password: value }) });
  }

  function askNewPass(titleKey) {
    return Modal.prompt({
      title: I18N.t(titleKey), text: I18N.t('menu.newpass.text'),
      value: '', placeholder: I18N.t('menu.newpass.ph'), maxLength: 60, mono: true,
      confirmLabel: I18N.t('menu.rename.ok')
    }).then(function (value) {
      if (value === null) return;
      value = value.trim();
      if (value.length < 4) {
        return Modal.alert({
          title: I18N.t('menu.newpass.short.title'), text: I18N.t('menu.newpass.short.text')
        });
      }
      var saved = function (r) {
        if (!r.ok) return Modal.alert({ title: I18N.t('menu.fail.title'), text: I18N.t('menu.fail.pass') });
        Tank.setPass(Tank.id, value);
        tankLocked = true;
        renderKey();
        return Modal.alert({
          title: I18N.t('menu.newpass.saved.title'), text: I18N.t('menu.newpass.saved.text'),
          fields: [{ label: I18N.t('menu.newpass.saved.field'), value: value }],
          okLabel: I18N.t('menu.newpass.saved.ok')
        });
      };
      return savePass(value).then(function (r) {
        if (r.status !== 401 && r.status !== 429) return saved(r);
        return Tank.askPass(Tank.id, {
          title: I18N.t('menu.oldpass.title'), text: I18N.t('menu.oldpass.text')
        }).then(function (got) {
          if (!got) return;
          return savePass(value).then(saved);
        });
      }, function () {
        Modal.alert({ title: I18N.t('menu.fail.title'), text: I18N.t('menu.fail.server') });
      });
    });
  }

  function showAccess() {
    return Modal.confirm({
      title: I18N.t('menu.access.title'), text: I18N.t('menu.access.text'),
      fields: [
        { label: wt('home.created.code'), value: Tank.id },
        { label: I18N.t('home.created.pass'), value: Tank.pass() || '—' }
      ],
      cancelLabel: I18N.t('menu.access.done'),
      confirmLabel: I18N.t('menu.access.change'),
      kind: 'go'
    }).then(function (change) {
      if (change) return askNewPass('menu.newpass.title');
    });
  }

  // ── счётчик обитателей ────────────────────────────────────────────────────
  var TV = /(^|[?&])tv(=|&|$)/.test(location.search);
  var DEMO = /(^|[?&])demo(=|&|$)/.test(location.search);

  function setCount(n) {
    var first = count === null;
    count = n;
    document.getElementById('m-count').textContent =
      n ? I18N.plural(n, opts.counter) : wt('tank.nofish');
    if (first && !n && !menuUsed && !TV) showMenu();
    else if (first && !hintSeen()) tapHint.hidden = false;
  }

  // ── обитатели ────────────────────────────────────────────────────────────
  // Манифест раскрасок — единственный список видов; берём только свой мир.
  var specs = {};
  var seen = {};       // id записи → handle сцены (null, пока грузится)
  var listed = false;  // первый список уже пришёл: всё новое дальше — свежее

  // Разовый запрос списка: нужен сразу после того, как обитателя выпустили с
  // этого же экрана, и как запасной опрос, когда поток событий недоступен.
  function pollPainted() {
    fetch(Tank.api + '/fish').then(function (r) { return r.json(); })
      .then(applyPainted)
      .catch(function () { /* сервер без API — просто пусто */ });
  }

  // Сводит сцену с присланным списком: новых подселяет, пропавших убирает.
  function applyPainted(list) {
      if (!Array.isArray(list)) return;
      setCount(list.length);
      if (hooks.applyList) return hooks.applyList(list);
      // Свежесть решает список, а не время загрузки картинки: на медленной
      // сети старые рисунки догружаются позже, но гостями от этого не становятся.
      var fresh = listed;
      listed = true;
      var alive = {};
      list.forEach(function (item) { alive[item.id] = true; });

      Object.keys(seen).forEach(function (id) {
        if (alive[id]) return;
        if (seen[id]) hooks.removePainted(seen[id]);
        delete seen[id];
        delete faceWant[id];
        delete faceShown[id];
        wantShot(2);
      });

      list.forEach(function (item) {
        faceWant[item.id] = item.face || 0;
        if (seen.hasOwnProperty(item.id)) return applyFace(item.id);

        // Готовые: текстуры-рисунка нет, модель летит со своей заводской.
        if (item.type === 'pack') {
          var pinfo = specs[item.model];
          if (!pinfo) return;   // вид другого мира или неизвестный
          seen[item.id] = null;
          hooks.spawnPainted(item, pinfo, null, function (handle) {
            if (!handle) { delete seen[item.id]; return; }
            if (seen.hasOwnProperty(item.id)) { seen[item.id] = handle; wantShot(4); applyFace(item.id); }
            else hooks.removePainted(handle);             // удалили, пока строился
          }, fresh);
          return;
        }

        var info = specs[item.kind];
        if (!info) {
          // Вид другого мира или неизвестный — молча пропускаем: записи
          // не наши, ломать из-за них сцену нельзя.
          return;
        }
        seen[item.id] = null;
        new THREE.TextureLoader().load(Tank.api + '/fish/' + item.id + '/texture.png', function (tex) {
          if (!seen.hasOwnProperty(item.id)) return;      // удалили, пока грузилась
          hooks.spawnPainted(item, info, tex, function (handle) {
            if (!handle) { delete seen[item.id]; return; }
            if (seen.hasOwnProperty(item.id)) { seen[item.id] = handle; wantShot(4); applyFace(item.id); }
            else hooks.removePainted(handle);             // удалили, пока строился
          }, fresh);
        });
      });
  }

  // Космос: фото пилота в иллюминаторе (hooks.facePainted). Версия фото — поле
  // face записи; сменилась — подгружаем новое, пропала — снимаем.
  var faceWant = {}, faceShown = {};
  function applyFace(id) {
    var handle = seen[id], want = faceWant[id] || 0;
    if (!hooks.facePainted || !handle || (faceShown[id] || 0) === want) return;
    faceShown[id] = want;
    if (!want) { hooks.facePainted(handle, null); wantShot(2); return; }
    new THREE.TextureLoader().load(Tank.api + '/fish/' + id + '/face.jpg?v=' + want, function (tex) {
      if (seen[id] !== handle || faceWant[id] !== want) { tex.dispose(); return; }
      hooks.facePainted(handle, tex);
      wantShot(2);
    }, undefined, function () { delete faceShown[id]; });
  }

  // ── «готовый обитатель»: виды манифеста со своей заводской текстурой ──────
  var packFilled = false;

  function packTitle(info) {
    return (info.titles && (info.titles[I18N.lang] || info.titles.ru)) || info.title || info.name;
  }

  function fillPack() {
    if (packFilled) return;
    var grid = document.getElementById('packgrid');
    // У старых листов остаются свои модели в specs для ранее созданных записей.
    var names = Object.keys(specs).filter(function (name) { return !specs[name].legacy; });
    if (!names.length) return;   // манифест ещё в пути — заполним при следующем открытии
    packFilled = true;
    grid.textContent = '';
    // Модели, собранные кодом: крупные карточки на тёмной подложке своего мира.
    if (/^(space|forest|dino)$/.test(opts.world)) grid.classList.add('space-pack', opts.world + '-pack');
    names.forEach(function (name) {
      var info = specs[name];
      var b = document.createElement('button');
      b.className = 'packitem';
      b.dataset.model = name;
      b.type = 'button';
      b.innerHTML = '<span class="ph"></span><span class="t"></span>';
      b.querySelector('.ph').textContent = I18N.t('menu.picker.drawing');
      b.querySelector('.t').textContent = packTitle(info);
      b.onclick = function () { addPack(name, b); };
      grid.appendChild(b);
      // Миниатюры рисует общий рендерер из fish-thumbs.js; страница без него
      // (или без WebGL) обойдётся значком — кнопка работает и так.
      var ico = PACK_ICO[opts.world] || '🐠';
      if (!window.FishThumbs) { b.querySelector('.ph').textContent = ico; return; }
      FishThumbs.get({ name: name, url: info.model }, function (url) {
        var slot = b.querySelector('.ph');
        if (!slot) return;
        if (!url) { slot.textContent = ico; return; }
        var img = document.createElement('img');
        img.src = url;
        img.alt = '';
        slot.parentNode.replaceChild(img, slot);
      });
    });
  }

  function addPack(name, btn) {
    btn.disabled = true;
    Tank.send(Tank.api + '/fish', { body: JSON.stringify({ type: 'pack', model: name }) })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res.error) throw new Error(res.error);
        hideMenu();
        pollPainted();   // обитатель нужен сейчас, а не через пять секунд
      })
      .catch(function () {
        var label = btn.querySelector('.t');
        if (label) label.textContent = I18N.t('menu.picker.failed');
      })
      .then(function () { btn.disabled = false; });
  }

  function initPainted() {
    fetch('/assets/coloring/manifest.json', { cache: 'no-cache' })
      .then(function (r) { return r.json(); })
      .then(function (m) {
        (m.fish || []).forEach(function (f) {
          if ((f.world || 'aquarium') === opts.world) specs[f.name] = f;
        });
        if (!hooks.openPack && !document.getElementById('menu-pack').hidden) fillPack();
      })
      .catch(function () { console.error('не загрузился манифест раскрасок'); })
      // Пока манифест не приехал, обитателей не подселяем: первый список
      // отбросил бы их всех как «нет шаблона». Поэтому и поток событий, и
      // опросы стартуют только отсюда.
      .then(startUpdates);
  }

  function applySettings(s) {
    if (hooks.onSettings) hooks.onSettings(s);
  }

  function pollSettings() {
    fetch(Tank.api + '/settings').then(function (r) { return r.json(); })
      .then(applySettings)
      .catch(function () { /* без сервера настроек нет */ });
  }

  // ── как экран узнаёт об изменениях ───────────────────────────────────────
  // Раньше экран спрашивал сервер каждые 3 и 5 секунд, и сотня открытых
  // экранов давала тысячи запросов в минуту с ответом «ничего нового».
  // Основной путь — один поток событий (…/events, EventSource): сервер сам
  // присылает settings и fish, когда они меняются, и снимок обоих при каждом
  // подключении, так что после обрыва догонять нечего — браузер
  // переподключается сам.
  //
  // Опросы остались как запасной путь, но редкие: для браузеров без
  // EventSource, при отказе сервера (503 — слишком много экранов) и когда
  // поток открылся, а снимок так и не пришёл — значит, между нами прокси,
  // который копит ответ у себя. Из запасного режима раз в пять минут пробуем
  // поток снова. Скрытая вкладка не держит ни поток, ни опросы.
  // Та же схема, что в demos/realistic-tank.html.
  var POLL_SETTINGS_MS = 15000, POLL_FISH_MS = 10000;
  var LIVE_RETRY_MS = 5 * 60 * 1000, LIVE_SILENT_MS = 10000;
  var live = null, pollTimers = [], liveRetry = null, liveWatch = null;

  function startPolling() {
    stopPolling();
    pollSettings(); pollPainted();
    pollTimers = [setInterval(pollSettings, POLL_SETTINGS_MS), setInterval(pollPainted, POLL_FISH_MS)];
    if (window.EventSource && !liveRetry) {
      liveRetry = setTimeout(function () { liveRetry = null; openLive(); }, LIVE_RETRY_MS);
    }
  }

  function stopPolling() {
    pollTimers.forEach(clearInterval);
    pollTimers = [];
  }

  function openLive() {
    if (live) return;
    live = new EventSource(Tank.api + '/events');
    live.addEventListener('settings', function (e) {
      liveAlive();
      try { applySettings(JSON.parse(e.data)); } catch (err) { /* битое событие — ждём следующего */ }
    });
    live.addEventListener('fish', function (e) {
      liveAlive();
      try { applyPainted(JSON.parse(e.data)); } catch (err) { /* битое событие — ждём следующего */ }
    });
    live.onopen = function () {
      stopPolling();
      // Сервер шлёт снимок сразу после подключения; открытый, но молчащий
      // поток — сломанный, ждать его дальше бессмысленно.
      clearTimeout(liveWatch);
      liveWatch = setTimeout(giveUpLive, LIVE_SILENT_MS);
    };
    live.onerror = function () {
      // CLOSED — браузер сдался сам (ответ не 200: 503 или пространства нет).
      // Всё остальное он переживёт переподключением.
      if (live && live.readyState === EventSource.CLOSED) giveUpLive();
    };
  }

  function liveAlive() {
    clearTimeout(liveWatch);
    liveWatch = null;
  }

  function giveUpLive() {
    closeLive();
    startPolling();
  }

  function closeLive() {
    liveAlive();
    if (!live) return;
    live.close();
    live = null;
  }

  function startUpdates() {
    if (!opts || !Tank.id || document.hidden) return;
    if (window.EventSource) openLive(); else startPolling();
  }

  function stopUpdates() {
    closeLive();
    stopPolling();
    if (liveRetry) { clearTimeout(liveRetry); liveRetry = null; }
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stopUpdates(); else startUpdates();
  });

  // ── снимок-превью для карточки на главной ─────────────────────────────────
  var SHOT_W = 480, SHOT_H = 270, SHOT_GAP = 10;
  var shotWanted = 0, shotLast = -99, shotEver = false, shotCanvas = null;
  var sRenderer, sScene, sCamera, sClock;

  function attachShots(renderer, scene, camera, clock) {
    sRenderer = renderer; sScene = scene; sCamera = camera; sClock = clock;
  }

  function wantShot(delay) {
    var at = sClock ? sClock.elapsedTime + delay : delay;
    if (!shotWanted || at > shotWanted) shotWanted = at;
  }

  function takeShot(rerender, beacon) {
    if (!shotCanvas) {
      shotCanvas = document.createElement('canvas');
      shotCanvas.width = SHOT_W;
      shotCanvas.height = SHOT_H;
    }
    if (rerender) sRenderer.render(sScene, sCamera);
    var src = sRenderer.domElement;
    var scale = Math.max(SHOT_W / src.width, SHOT_H / src.height);
    var cw = Math.min(src.width, SHOT_W / scale);
    var ch = Math.min(src.height, SHOT_H / scale);
    shotCanvas.getContext('2d').drawImage(
      src, (src.width - cw) / 2, (src.height - ch) / 2, cw, ch, 0, 0, SHOT_W, SHOT_H);
    var body = JSON.stringify({ image: shotCanvas.toDataURL('image/jpeg', 0.72) });
    shotEver = true;
    shotLast = sClock ? sClock.elapsedTime : 0;
    shotWanted = 0;
    if (beacon && navigator.sendBeacon) {
      navigator.sendBeacon(Tank.api + '/preview', new Blob([body], { type: 'application/json' }));
      return;
    }
    fetch(Tank.api + '/preview', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body
    }).catch(function () { /* не критично */ });
  }

  // Звать в конце каждого кадра, после render.
  function tickShots(t) {
    if (shotWanted && t > shotWanted && t - shotLast > SHOT_GAP) takeShot(false, false);
  }

  // ── сборка ────────────────────────────────────────────────────────────────
  function boot(options) {
    opts = options;
    hooks = options.hooks;

    if (!Tank.id) {
      document.getElementById('loading').innerHTML =
        I18N.t('tank.nopick') + ' <a href="/" style="color:#58d6ff">' + I18N.t('tank.home') + '</a>';
      return;
    }

    document.body.insertAdjacentHTML('beforeend', menuHtml());
    menu = document.getElementById('menu');
    menuCard = document.getElementById('menu-card');
    tapHint = document.getElementById('taphint');
    I18N.mount(document.getElementById('lang'));

    document.getElementById('loading').textContent = wt('tank.loading');
    document.title = wt('tank.doctitle');

    // виды карточки
    document.getElementById('m-capture').onclick = function () {
      showView('menu-capture', false);
      var f = frameUp(document.getElementById('capframe'), Tank.url + '/capture?embed=1');
      if (f.dataset.up && f.contentWindow) f.contentWindow.postMessage({ aqua: 'reset' }, location.origin);
      f.dataset.up = '1';
    };
    document.getElementById('m-print').onclick = function () {
      showView('menu-print', true);
      frameUp(document.getElementById('printframe'), '/print.html?embed=1&world=' + opts.world);
    };
    if (FISH_ICO[opts.world]) document.querySelector('#m-fish .ico').textContent = FISH_ICO[opts.world];
    document.getElementById('m-fish').onclick = function () {
      showView('menu-fish', true);
      frameUp(document.getElementById('fishframe'), Tank.url + '/admin?embed=1&only=fish');
    };
    if (HAS_PACK[opts.world]) {
      var packItem = document.getElementById('m-pack');
      packItem.hidden = false;
      packItem.querySelector('.ico').textContent = PACK_ICO[opts.world] || '🐠';
      packItem.onclick = function () {
        showView('menu-pack', true);
        if (hooks.openPack) hooks.openPack(document.getElementById('packgrid'));
        else fillPack();
      };
    }
    if (HAS_BG[opts.world]) {
      var bgItem = document.getElementById('m-bg');
      bgItem.hidden = false;
      bgItem.onclick = function () {
        showView('menu-bg', true);
        frameUp(document.getElementById('bgframe'), Tank.url + '/admin?embed=1&only=bg');
      };
    }
    if (opts.settings && !DEMO) {
      var setItem = document.getElementById('m-settings');
      setItem.hidden = false;
      setItem.onclick = function () {
        showView('menu-settings', true);
        frameUp(document.getElementById('settingsframe'), Tank.url + '/admin?embed=1&only=settings');
      };
    }
    document.getElementById('m-share').onclick = function () {
      showView('menu-share', false);
      drawQr(document.getElementById('share-qr'), tankLink());
      document.getElementById('pinbox').hidden = true;
      var pinBtn = document.getElementById('m-tvpin');
      pinBtn.hidden = false;
      pinBtn.querySelector('b').textContent = I18N.t('menu.share.pin');
    };
    // Полный экран. На iPhone Fullscreen API нет вовсе — там пункт не показываем.
    var fullItem = document.getElementById('m-full');
    if (!document.documentElement.requestFullscreen) {
      fullItem.hidden = true;
    } else {
      fullItem.onclick = function () {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen().catch(function () { /* браузер отказал — ничего не делаем */ });
        hideMenu();
      };
      // Состояние меняется и мимо кнопки (Esc, F11) — подпись держим свежей.
      document.addEventListener('fullscreenchange', applyTexts);
    }
    ['m-capback', 'm-printback', 'm-fishback', 'm-packback', 'm-bgback', 'm-setback', 'm-shareback'].forEach(function (id) {
      document.getElementById(id).onclick = function () {
        if (id === 'm-packback' && hooks.packBack && hooks.packBack()) return;
        showView('menu-main', false);
      };
    });
    document.getElementById('m-close').onclick = hideMenu;

    var pinBtn = document.getElementById('m-tvpin');
    pinBtn.onclick = function () {
      pinBtn.disabled = true;
      fetch(Tank.api + '/pin', { method: 'POST' })
        .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
        .then(function (d) {
          document.getElementById('pin-digits').textContent = d.pin;
          document.getElementById('pinbox').hidden = false;
          pinBtn.hidden = true;
        })
        .catch(function () { pinBtn.querySelector('b').textContent = I18N.t('menu.share.pin.fail'); })
        .then(function () { pinBtn.disabled = false; });
    };

    var copyItem = document.getElementById('m-copylink');
    copyItem.onclick = function () {
      copyLink(function () {
        var b = copyItem.querySelector('b');
        b.textContent = I18N.t('menu.copied');
        setTimeout(function () { b.textContent = I18N.t('menu.share.copy'); }, 2000);
      });
    };
    var sendItem = document.getElementById('m-sendlink');
    if (navigator.share) {
      sendItem.hidden = false;
      sendItem.onclick = function () {
        navigator.share({ title: tankName, url: tankLink() })
          .catch(function () { /* передумали — не ошибка */ });
      };
    }

    document.getElementById('m-rename').onclick = function () {
      Modal.prompt({
        title: I18N.t('menu.rename.title'), text: I18N.t('menu.rename.text'),
        value: tankName, maxLength: 60, confirmLabel: I18N.t('menu.rename.ok')
      }).then(function (name) {
        if (name === null) return;
        name = name.trim();
        if (!name || name === tankName) return;
        var save = function (r) {
          if (r.ok) return r.json().then(function (m) { applyName(m.name); });
          if (r.status !== 401 && r.status !== 429) return;
          return Tank.askPass(Tank.id, { title: I18N.t('menu.pass.title') }).then(function (got) {
            if (!got) return;
            return sendName(name).then(function (r2) {
              if (r2.ok) return r2.json().then(function (m) { applyName(m.name); });
            });
          });
        };
        return sendName(name).then(save, function () {
          Modal.alert({ title: I18N.t('menu.rename.fail'), text: I18N.t('menu.fail.server') });
        });
      });
    };

    document.getElementById('m-key').onclick = function () {
      if (!tankLocked) return askNewPass('menu.newpass.first');
      if (Tank.pass()) return showAccess();
      Tank.askPass(Tank.id, { title: I18N.t('menu.pass.title') })
        .then(function (got) { if (got) showAccess(); });
    };

    document.addEventListener('click', function (e) {
      if (menuCard.contains(e.target) || inModal(e.target)) return;
      toggleMenu();
    });
    addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !e.defaultPrevented && !menu.hidden) hideMenu();
    });

    addEventListener('message', function (e) {
      if (e.origin !== location.origin || !e.data) return;
      if (e.data.aqua === 'fish-added') { pollPainted(); wantShot(2); }
      if (e.data.aqua === 'height' && e.data.height > 80) {
        ['capframe', 'printframe', 'fishframe', 'settingsframe'].forEach(function (id) {
          var f = document.getElementById(id);
          if (e.source !== f.contentWindow) return;
          f.style.height = Math.min(e.data.height + 4, innerHeight * 0.78) + 'px';
        });
      }
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'hidden') return;
      if (!sRenderer || !sScene) return;
      if (!shotWanted && shotEver) return;
      takeShot(true, true);
    });

    addEventListener('aqua:lang', applyTexts);
    applyTexts();

    var fail = function (html) {
      var l = document.getElementById('loading');
      if (l) { l.hidden = false; l.innerHTML = html; }
    };

    // Сначала убеждаемся, что пространство есть, — иначе чёрный экран и 404-ки.
    fetch(Tank.api + '/meta').then(function (r) {
      if (!r.ok) {
        Tank.forget(Tank.id);
        fail(wt('tank.notank') +
          '<br><a href="/" style="color:#58d6ff">' + I18N.t('tank.tolist') + '</a>');
        return;
      }
      return r.json().then(function (meta) {
        applyName(meta.name);
        tankLocked = !!meta.locked;
        applyTexts();
        var crash = function (err) {
          console.error(err);
          fail(I18N.t('tank.crash', { msg: String(err && err.message || err) }));
        };
        var ready;
        try { ready = hooks.init(); } catch (err) { return crash(err); }
        // initPainted заодно запускает поток событий, см. startUpdates()
        if (ready && ready.then) ready.then(initPainted, crash); else initPainted();
      });
    }).catch(function () { fail(I18N.t('tank.noserver')); });
  }

  window.WorldPage = {
    boot: boot,
    wt: wt,
    wantShot: wantShot,
    attachShots: attachShots,
    tickShots: tickShots,
    pollPainted: pollPainted,
    hideMenu: hideMenu,
    specsOf: function () { return specs; },
    isTV: function () { return TV; },
    isDemo: function () { return DEMO; }
  };
})();
