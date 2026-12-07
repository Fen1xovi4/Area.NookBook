// Гирлянда из раскраски: лист «garland» (demos/xmas-ornament/make-sheets.js) —
// провод с 8 лампочками. Скан хранится как у шаров: текстура = кадр frame листа.
// Из неё берём только цвет каждой лампочки — на ёлке лампочка в несколько пикселей.
//
//   Garland.read(img, entry)    → ['#rrggbb' | null, …] — по лампочке; null — не закрашена
//   Garland.colors(img, entry)  → то же, незакрашенные — тёплые белые
//   Garland.strip(colors, cap)  → канвас-превью: горящие стеклянные лампочки на проводе
//
// entry — запись garland из assets/xmas/manifest.json (frame, bulbs в мм листа).
(function () {
  var WARM = '#ffe2a8';                           // незакрашенная лампочка — как обычная тёплая

  function hsv(r, g, b) {
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d) {
      if (mx === r) h = ((g - b) / d + 6) % 6;
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
    }
    return [h / 6, mx ? d / mx : 0, mx / 255];
  }
  function hex(c) { return '#' + c.map(function (v) { v = Math.round(Math.max(0, Math.min(255, v))); return (v < 16 ? '0' : '') + v.toString(16); }).join(''); }
  function fromHsv(h, s, v) {
    var i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    var c = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][((i % 6) + 6) % 6];
    return c.map(function (x) { return x * 255; });
  }

  // Цвет одной лампочки. Берём пиксели внутри круга (без печатной обводки и
  // блика-подсказки), отбрасываем бумагу (светлое и бесцветное). Если закрашено
  // мало — лампочка «не раскрашена». Иначе — самый частый оттенок (дети любят
  // две краски в одном кружке; среднее дало бы грязь), и цвет вытягивается в
  // сочный: лампочка светится, бледный карандаш на ёлке был бы серым.
  function bulbColor(d, W, H, cx, cy, r) {
    var BINS = 18, bins = [], dark = { n: 0, c: [0, 0, 0] }, inked = 0, total = 0;
    for (var k = 0; k < BINS; k++) bins.push({ n: 0, c: [0, 0, 0], s: 0, v: 0 });
    var rr = r * 0.78, x0 = Math.max(0, Math.floor(cx - rr)), x1 = Math.min(W - 1, Math.ceil(cx + rr));
    var y0 = Math.max(0, Math.floor(cy - rr)), y1 = Math.min(H - 1, Math.ceil(cy + rr));
    for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
      if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > rr * rr) continue;
      total++;
      var i = (y * W + x) * 4, R = d[i], G = d[i + 1], B = d[i + 2], q = hsv(R, G, B);
      if (q[1] > 0.22 && q[2] > 0.2) {                 // цветное
        var b = bins[Math.floor(q[0] * BINS) % BINS];
        b.n++; b.c[0] += R; b.c[1] += G; b.c[2] += B; b.s += q[1]; b.v += q[2]; inked++;
      } else if (q[2] < 0.42) {                        // чёрный/тёмный фломастер
        dark.n++; dark.c[0] += R; dark.c[1] += G; dark.c[2] += B; inked++;
      }
    }
    if (!total || inked / total < 0.12) return null;
    // самый частый оттенок — вместе с соседними корзинами (граница корзины режет цвет пополам)
    var best = -1, bn = 0;
    for (k = 0; k < BINS; k++) {
      var n = bins[k].n + 0.5 * (bins[(k + 1) % BINS].n + bins[(k + BINS - 1) % BINS].n);
      if (n > bn) { bn = n; best = k; }
    }
    if (dark.n > bn * 1.5 || best < 0 || !bins[best].n) {
      return dark.n ? '#3a3f5c' : null;                 // чёрная лампочка горела бы серым — делаем ночную синеву
    }
    var c = [0, 0, 0], nn = 0;
    for (var j = -1; j <= 1; j++) {
      var bb = bins[(best + j + BINS) % BINS];
      c[0] += bb.c[0]; c[1] += bb.c[1]; c[2] += bb.c[2]; nn += bb.n;
    }
    var h = hsv(c[0] / nn, c[1] / nn, c[2] / nn);
    var s = Math.min(0.95, h[1] * 1.1 + 0.08), v = Math.max(0.8, Math.min(1, h[2] * 1.15));
    return hex(fromHsv(h[0], s, v));
  }

  function pixels(img) {
    var c = document.createElement('canvas');
    c.width = img.width || img.naturalWidth; c.height = img.height || img.naturalHeight;
    var x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    return { d: x.getImageData(0, 0, c.width, c.height).data, W: c.width, H: c.height };
  }

  function read(img, entry) {
    var p = pixels(img), f = entry.frame, sx = p.W / (f.x1 - f.x0), sy = p.H / (f.y1 - f.y0);
    return entry.bulbs.map(function (b) {
      return bulbColor(p.d, p.W, p.H, (b[0] - f.x0) * sx, (b[1] - f.y0) * sy, b[2] * Math.min(sx, sy));
    });
  }
  function colors(img, entry) {
    return read(img, entry).map(function (c) { return c || WARM; });
  }

  // Превью для съёмки: провод дугой и горящие стеклянные лампочки (bakeBall —
  // то же стекло, что на ёлке). Без WebGL — плоские светящиеся кружки.
  // clear — без тёмного фона (моток гирлянды у рыбки в пасти)
  function strip(list, cap, W, clear) {
    W = W || 640;
    var H = Math.round(W * 0.42), c = document.createElement('canvas');
    c.width = W; c.height = H;
    var x = c.getContext('2d'), n = list.length, top = H * 0.12, sag = H * 0.34;
    if (!clear) { x.fillStyle = '#0a1a30'; x.fillRect(0, 0, W, H); }
    var wy = function (u) { return top + sag * (1 - Math.pow(2 * u - 1, 2)); };
    x.strokeStyle = 'rgba(205,215,222,.6)'; x.lineWidth = 2; x.beginPath();
    for (var u = 0; u <= 1.0001; u += 0.02) { var px = W * (0.04 + 0.92 * u); u ? x.lineTo(px, wy(u)) : x.moveTo(px, wy(u)); }
    x.stroke();
    var bw = W * 0.92 / n * 0.74;
    list.forEach(function (col, k) {
      var u = (k + 0.5) / n, px = W * (0.04 + 0.92 * u), py = wy(u);
      var rgb = [1, 3, 5].map(function (i) { return parseInt(col.slice(i, i + 2), 16); });
      var g = x.createRadialGradient(px, py + bw, 0, px, py + bw, bw * 1.8);
      g.addColorStop(0, 'rgba(' + rgb + ',.55)'); g.addColorStop(1, 'rgba(' + rgb + ',0)');
      x.globalCompositeOperation = 'lighter'; x.fillStyle = g; x.fillRect(px - bw * 1.8, py + bw - bw * 1.8, bw * 3.6, bw * 3.6);
      x.globalCompositeOperation = 'source-over';
      var sp = null;
      try {
        if (cap && window.bakeBall) {
          var s = document.createElement('canvas'); s.width = s.height = 64;
          var sx = s.getContext('2d'); sx.fillStyle = 'rgb(' + rgb.map(function (v) { return Math.round(v + (255 - v) * 0.3); }) + ')'; sx.fillRect(0, 0, 64, 64);
          sp = bakeBall(s, cap, { size: 128 });
        }
      } catch (e) { sp = null; }
      if (sp) {
        var bh = bw * sp.height / sp.width;
        x.drawImage(sp, px - bw / 2, py - bh * 0.08, bw, bh);
      } else {
        x.fillStyle = col; x.beginPath(); x.arc(px, py + bw * 0.8, bw / 2, 0, 7); x.fill();
      }
    });
    return c;
  }

  // Бухта гирлянды — смотанный провод кольцом, на витках лампочки цветов листа
  // (погашенные, но в своём цвете — видно, чью гирлянду несут). left 0..1 —
  // сколько ещё не размотано: витков и лампочек меньше, кольцо тоньше.
  // Верх кольца — у края холста: за него рыбка и держит бухту.
  // Рисунок витков постоянный (seed), чтобы при перерисовке не дрожал.
  function coil(list, left, S) {
    S = S || 256;
    var c = document.createElement('canvas'); c.width = c.height = S;
    var x = c.getContext('2d'), cx = S / 2, cy = S * 0.5, R = S * 0.36;
    var seed = 7, rnd = function () { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
    var loops = 7, shown = Math.max(1, Math.round(loops * Math.max(0.15, left)));
    var L = [];
    for (var i = 0; i < loops; i++) L.push({ rx: R * (0.8 + rnd() * 0.22), ry: R * (0.72 + rnd() * 0.22), rot: (rnd() - 0.5) * 0.6, dx: (rnd() - 0.5) * S * 0.07, dy: (rnd() - 0.5) * S * 0.06, a0: rnd() * 6.28 });
    L = L.slice(0, shown);
    var pt = function (l, a) {
      var ex = Math.cos(a) * l.rx, ey = Math.sin(a) * l.ry, cr = Math.cos(l.rot), sr = Math.sin(l.rot);
      return [cx + l.dx + ex * cr - ey * sr, cy + l.dy + ex * sr + ey * cr];
    };
    var rgbOf = function (col) { return [1, 3, 5].map(function (i) { return parseInt(col.slice(i, i + 2), 16); }); };
    var bulbs = [], k = 0;
    L.forEach(function (l) {
      for (var j = 0; j < 3; j++) { var a = l.a0 + j * 2.09; bulbs.push({ l: l, a: a, col: list[k++ % list.length], back: Math.sin(a) < 0 }); }
    });
    var br = S * 0.055;
    function bulb(b) {
      var p = pt(b.l, b.a), rgb = rgbOf(b.col), bx = p[0] + Math.cos(b.a) * br * 0.6, by = p[1] + Math.sin(b.a) * br * 0.6 + br * 0.3;
      var g = x.createRadialGradient(bx - br * 0.35, by - br * 0.4, br * 0.1, bx, by, br);
      g.addColorStop(0, 'rgb(' + rgb.map(function (v) { return Math.round(v + (255 - v) * 0.55); }) + ')');
      g.addColorStop(0.5, 'rgb(' + rgb + ')');
      g.addColorStop(1, 'rgb(' + rgb.map(function (v) { return Math.round(v * 0.45); }) + ')');
      x.globalAlpha = b.back ? 0.75 : 1;
      x.fillStyle = g; x.beginPath(); x.arc(bx, by, br, 0, 7); x.fill();
      x.fillStyle = '#d4a43e'; x.fillRect(p[0] - br * 0.35, p[1] - br * 0.25, br * 0.7, br * 0.5);   // цоколь
      x.fillStyle = 'rgba(255,255,255,.7)'; x.beginPath(); x.arc(bx - br * 0.35, by - br * 0.35, br * 0.22, 0, 7); x.fill();
      x.globalAlpha = 1;
    }
    bulbs.filter(function (b) { return b.back; }).forEach(bulb);
    L.forEach(function (l) {                         // провод: тёмная обводка + серебро
      for (var pass = 0; pass < 2; pass++) {
        x.strokeStyle = pass ? 'rgba(215,224,230,.95)' : 'rgba(40,50,60,.7)'; x.lineWidth = pass ? S * 0.016 : S * 0.028;
        x.beginPath();
        for (var a = 0; a <= 6.30; a += 0.12) { var p = pt(l, a); a ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]); }
        x.closePath(); x.stroke();
      }
    });
    bulbs.filter(function (b) { return !b.back; }).forEach(bulb);
    return c;
  }

  window.Garland = { read: read, colors: colors, strip: strip, coil: coil, WARM: WARM };
})();
