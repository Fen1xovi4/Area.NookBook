// Дополнительные обитатели космоса. В покое поза совпадает с контуром на
// бумаге. Двигаем шарниры уже после нанесения рисунка, вместе с их UV.
(function () {
  'use strict';

  const halfPi = Math.PI / 2;
  const sides = [-1, 1];

  // Тела вращения, профиль снизу вверх в координатах [радиус, высота].
  function turned(b, parent, material, x, y, z, profile, segments = 32) {
    const points = profile.map(([r, h]) => new THREE.Vector2(r, h));
    return b.mesh(parent, new THREE.LatheGeometry(points, segments), material, x, y, z);
  }

  // Для маленьких огоньков и заклёпок хватает нескольких секторов.
  function bead(b, parent, material, x, y, z, rx, ry = rx, rz = rx) {
    const m = b.mesh(parent, new THREE.SphereGeometry(1, 10, 7), material, x, y, z);
    m.scale.set(rx, ry, rz);
    return m;
  }

  function saucer(b) {
    const {root, group, ball, ring, rod} = b;
    // Купол с тонким золотым ободком и радиомаяком.
    ball(root, 'glass', 0, .23, 0, .50, .455, .50);
    ring(root, 'gold', 0, .285, 0, .495, .035).rotation.x = halfPi;
    rod(root, 'gold', [0, .665, 0], [0, .83, 0], .022);
    bead(b, root, 'gold', 0, .672, 0, .085, .047, .085);
    bead(b, root, 'amber', 0, .85, 0, .062);

    turned(b, root, 'paint:ivory', 0, 0, 0, [
      [0, -.33], [.45, -.31], [.68, -.245], [.90, -.139], [1.01, -.055],
      [1.035, .004], [.99, .079], [.86, .164], [.65, .25], [.49, .29], [0, .29]
    ], 44);
    const belt = group(root, 'belt', 0, 0, 0);
    turned(b, belt, 'teal', 0, 0, 0, [
      [.94, -.075], [1.019, -.067], [1.047, -.038], [1.047, .037], [1.02, .064], [.94, .071]
    ], 44);
    for (const sign of sides) {
      ring(root, 'gold', 0, sign * .061, 0, 1.012, .018).rotation.x = halfPi;
    }
    for (let i = 0; i < 16; ++i) {
      const a = i * Math.PI / 8;
      bead(b, belt, i % 4 === 0 ? 'amber' : 'cyan',
        1.045 * Math.sin(a), 0, 1.045 * Math.cos(a), .070, .033, .02).rotation.y = a;
    }
    ball(root, 'navy', 0, -.297, 0, .48, .097, .48);
    ring(root, 'gold', 0, -.343, 0, .39, .03).rotation.x = halfPi;
    ball(root, 'cyan', 0, -.368, 0, .33, .061, .33);
    return (p, t) => { p.belt.rotation.y = t * .63; };
  }

  function station(b) {
    const {root, group, ball, ring, tube, rod} = b;
    // Осевой жилой блок и стыковочный купол.
    tube(root, 'teal', 0, 0, -.22, .21, .21, 1.55).rotation.x = halfPi;
    turned(b, root, 'paint:ivory', 0, 0, 0, [
      [0, -.86], [.25, -.86], [.32, -.81], [.35, -.73], [.35, -.5],
      [.29, -.4], [.23, -.34], [.23, .035], [.345, .14], [.39, .24],
      [.39, .66], [.351, .77], [.26, .84], [0, .84]
    ]).rotation.x = halfPi;
    for (const [z, r] of [[-.738, .347], [-.502, .347], [.238, .394], [.665, .394], [.84, .275]]) {
      ring(root, 'gold', 0, 0, z, r, .024);
    }
    ball(root, 'glass', 0, 0, .815, .273, .273, .226);
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      const x = Math.cos(a), y = Math.sin(a);
      const rim = ring(root, 'gold', .39 * x, .39 * y, .448, .086, .016);
      rim.rotation.set(0, halfPi, a, 'ZYX');
      bead(b, root, 'glass', .39 * x, .39 * y, .448, .05, .081, .081).rotation.z = a;
    }
    // Четыре отсека на одном ободе вращаются вокруг продольной оси.
    const rotor = group(root, 'rotor', 0, 0, -.16);
    ring(rotor, 'teal', 0, 0, 0, .777, .088);
    ring(rotor, 'cyan', 0, 0, .078, .777, .02);
    ring(rotor, 'gold', 0, 0, -.078, .777, .021);
    for (let i = 0; i < 4; i++) {
      const a = i * halfPi, x = Math.cos(a), y = Math.sin(a);
      rod(rotor, 'gold', [.18 * x, .18 * y, 0], [.78 * x, .78 * y, 0], .055);
      ball(rotor, 'paint:ivory', .781 * x, .781 * y, 0, .141, .157, .249);
      bead(b, rotor, 'amber', .781 * x, .781 * y, .228, .065, .065, .048);
    }
    return (p, t) => { p.rotor.rotation.z = .36 * t; };
  }

  SpaceModels.register({ saucer, station }, {
    // Купол тарелки: лицо смотрит вперёд-вверх, как из кабины.
    saucer: [{ c: [0, .23, 0], r: [.5, .455, .5], p: [0, .707, .707], up: [0, .707, -.707], a: .55 }],
    station: [{ c: [0, 0, .815], r: [.273, .273, .226], p: [0, 0, 1], up: [0, 1, 0], a: 1.1 }]
  });
})();
