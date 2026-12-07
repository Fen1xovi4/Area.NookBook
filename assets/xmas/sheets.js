/* Листы ёлки для сканера (capture.html, tools/test-capture.html).

   Сканеру (assets/capture.js) игрушка выдаётся за «рыбку»: круг вместо
   контура, рамка — квадрат вокруг круга. Тогда весь путь — выравнивание,
   баланс белого, срез обводки, «Ярче цвета» — общий.

   ВАЖНО: складывать листы ёлки со ВСЕМИ нашими в один список нельзя. Коды
   меток им раздавал апстрим, не зная про сад и космос, и семь углов совпали
   с бабочкой, пчелой, божьей коровкой, стрекозой, кораблём и спутником.
   Сканер ищет точное совпадение, поэтому одни листы заслонили бы другие.
   С аквариумными рыбками совпадений нет — с ними и распознаём (рыбку можно
   сфотографировать к ёлке). Новый аквариумный лист проверять на совпадение
   с assets/xmas/manifest.json — это делает tools/test-capture.html.

   XmasSheets.fish(x)          — записи для сканера
   XmasSheets.split(m, x, xmas) → { main, other }: чем распознаём в этом мире
                                 и чем проверяем, не чужой ли это лист */
(function () {
  'use strict';

  function fish(x) {
    var b = x.ball, R = b.r + 0.4, circle = [];
    for (var i = 0; i < 120; i++) {
      var a = i / 120 * Math.PI * 2;
      circle.push([Math.cos(a) * b.r, Math.sin(a) * b.r]);
    }
    return (x.ornaments || []).map(function (o) {
      var r = {
        name: o.name, title: o.titles.ru, titles: o.titles, markers: o.markers,
        svg: o.sheets.ru, world: 'xmas', ornament: o
      };
      if (o.shape === 'model') {
        // Контур — силуэт модели спереди, кадр — рамка тела (мм листа, y вниз).
        var body = (o.body || []).slice().sort(function (p, q) { return q.length - p.length; })[0] || [];
        var bb = o.bbox;
        r.sheetTransform = { scale: 1, ox: 0, oy: 0 };
        r.bboxModel = { z: [bb[0], bb[2]], y: [-bb[3], -bb[1]] };
        r.contourModel = body.map(function (p) { return [p[0], -p[1]]; });
      } else if (o.shape === 'garland') {
        var f = o.frame, hw = (f.x1 - f.x0) / 2, hh = (f.y1 - f.y0) / 2;
        r.sheetTransform = { scale: 1, ox: f.x0 + hw, oy: f.y0 + hh };
        r.bboxModel = { z: [-hw, hw], y: [-hh, hh] };
        r.contourModel = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
      } else {
        r.sheetTransform = { scale: 1, ox: b.cx, oy: b.cy };
        r.bboxModel = { z: [-R, R], y: [-R, R] };
        r.contourModel = circle;
      }
      return r;
    });
  }

  function withFish(m, list) { return Object.assign({}, m, { fish: list }); }

  function split(m, x, xmas) {
    var orn = x ? fish(x) : [];
    if (!xmas) return { main: m, other: withFish(m, orn) };
    var sea = function (f) { return (f.world || 'aquarium') === 'aquarium'; };
    return {
      main: withFish(m, m.fish.filter(sea).concat(orn)),
      other: withFish(m, m.fish.filter(function (f) { return !sea(f); }))
    };
  }

  window.XmasSheets = { fish: fish, split: split };
})();
