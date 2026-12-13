// Фото пилота для иллюминатора: выбрать или снять (на телефоне откроется
// фронтальная камера), подогнать под круг и отдать квадратом 256 px.
// Общий для управления моделями (admin.html) и страницы телефона (pilot.html).
//
//   PilotPhoto.pick(save)        — открыть камеру/выбор файла, затем редактор
//   save(dataUrl) → Promise<bool> — true: сохранено, редактор закрывается
//
// Нужны I18N и Modal.
(function () {
  'use strict';
  var W = 480, R = 200, OUT = 256;
  var box, canvas, zoom, input, err, useBtn;
  var bmp = null, x = 0, y = 0, drag = null, onSave = null;

  var CSS =
    '#pilot{position:fixed;inset:0;width:100%;box-sizing:border-box;z-index:50;overflow:auto;background:#040c1a;' +
    'padding:18px 16px 24px;display:flex;flex-direction:column;align-items:center;gap:12px}' +
    '#pilot[hidden]{display:none}' +
    '#pilot h2{margin:0;font-size:20px}' +
    '#pilot p{margin:0;color:var(--muted);font-size:13.5px;text-align:center;max-width:340px}' +
    '#pilot canvas{width:min(100%,320px);aspect-ratio:1;border-radius:18px;background:#0a2233;' +
    'touch-action:none;cursor:grab}' +
    '#pilot .zoomrow{display:flex;align-items:center;gap:10px;width:min(100%,320px);' +
    'color:var(--muted);font-size:13px}' +
    '#pilot .zoomrow input{flex:1}' +
    '#pilot .btns{display:flex;flex-direction:column;gap:8px;width:min(100%,320px)}' +
    '#pilot .go{background:#ffc96a;color:#2b1c00;border-color:#ffc96a;font-weight:600}' +
    '#pilot .pilot-err{position:static;color:var(--danger,#ff6b7a);min-height:1em}';

  function build() {
    if (box) return;
    var style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    box = document.createElement('div');
    box.id = 'pilot';
    box.hidden = true;
    box.innerHTML =
      '<h2 data-t="adm.pilot.title"></h2>' +
      '<p data-t="adm.pilot.hint"></p>' +
      '<canvas width="' + W + '" height="' + W + '"></canvas>' +
      '<div class="zoomrow"><label for="pilot-zoom" data-t="adm.pilot.zoom"></label>' +
      '<input type="range" id="pilot-zoom" min="100" max="320" value="130"></div>' +
      '<p class="pilot-err"></p>' +
      '<div class="btns">' +
      '<button class="go" type="button" data-t="adm.pilot.use"></button>' +
      '<button class="retake" type="button" data-t="adm.pilot.retake"></button>' +
      '<button class="cancel" type="button" data-t="adm.pilot.cancel"></button>' +
      '</div>';
    document.body.appendChild(box);
    input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture', 'user');
    input.hidden = true;
    document.body.appendChild(input);
    I18N.apply(box);

    canvas = box.querySelector('canvas');
    zoom = box.querySelector('#pilot-zoom');
    err = box.querySelector('.pilot-err');
    useBtn = box.querySelector('.go');

    input.onchange = function () { if (input.files && input.files[0]) open(input.files[0]); };
    zoom.oninput = paint;
    canvas.addEventListener('pointerdown', function (e) {
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!drag || !bmp) return;
      var k = W / canvas.clientWidth;
      x += (e.clientX - drag.x) * k;
      y += (e.clientY - drag.y) * k;
      drag = { x: e.clientX, y: e.clientY };
      paint();
    });
    canvas.addEventListener('pointerup', function () { drag = null; });
    canvas.addEventListener('pointercancel', function () { drag = null; });
    box.querySelector('.cancel').onclick = close;
    box.querySelector('.retake').onclick = function () { input.value = ''; input.click(); };
    useBtn.onclick = use;
  }

  // Рисует фото со сдвигом и масштабом в квадрат стороной size, где круг
  // иллюминатора занимает долю k стороны.
  function draw(ctx, size, k) {
    var s = Math.max(W / bmp.width, W / bmp.height) * zoom.value / 100;
    var w = bmp.width * s, h = bmp.height * s;
    x = Math.min((w - 2 * R) / 2, Math.max(-(w - 2 * R) / 2, x));
    y = Math.min((h - 2 * R) / 2, Math.max(-(h - 2 * R) / 2, y));
    var f = size * k / (2 * R);
    ctx.drawImage(bmp, size / 2 + (x - w / 2) * f, size / 2 + (y - h / 2) * f, w * f, h * f);
  }

  function paint() {
    if (!bmp) return;
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, W);
    draw(ctx, W, 2 * R / W);
    // затемняем всё, что не попадёт в иллюминатор
    ctx.fillStyle = 'rgba(4, 14, 30, 0.72)';
    ctx.beginPath();
    ctx.rect(0, 0, W, W);
    ctx.arc(W / 2, W / 2, R, 0, Math.PI * 2, true);
    ctx.fill();
    ctx.strokeStyle = '#ffc96a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(W / 2, W / 2, R, 0, Math.PI * 2);
    ctx.stroke();
  }

  function close() {
    if (!box) return;
    box.hidden = true;
    if (bmp && bmp.close) bmp.close();
    bmp = null;
  }

  function open(file) {
    var ready = function (image) {
      if (bmp && bmp.close) bmp.close();
      bmp = image;
      x = y = 0;
      zoom.value = 130;
      err.textContent = '';
      box.hidden = false;
      paint();
    };
    var bad = function () {
      Modal.alert({ title: I18N.t('adm.pilot.fail'), text: I18N.t('adm.pilot.badphoto') });
    };
    // createImageBitmap сам учитывает поворот из EXIF; старым браузерам — <img>.
    if (window.createImageBitmap) return createImageBitmap(file).then(ready, bad);
    var img = new Image();
    img.onload = function () { ready(img); };
    img.onerror = bad;
    img.src = URL.createObjectURL(file);
  }

  function use() {
    if (!bmp || !onSave) return;
    var out = document.createElement('canvas');
    out.width = out.height = OUT;
    draw(out.getContext('2d'), OUT, 1);
    useBtn.disabled = true;
    var failed = function () { err.textContent = I18N.t('adm.pilot.fail'); };
    Promise.resolve(onSave(out.toDataURL('image/jpeg', 0.86)))
      .then(function (ok) { if (ok) close(); else failed(); }, failed)
      .then(function () { useBtn.disabled = false; });
  }

  // Звать прямо из обработчика нажатия: иначе браузер не откроет камеру.
  function pick(save) {
    build();
    onSave = save;
    input.value = '';
    input.click();
  }

  addEventListener('aqua:lang', function () { if (box) I18N.apply(box); });
  window.PilotPhoto = { pick: pick, close: close };
})();
