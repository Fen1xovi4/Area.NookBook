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

  function rover(b) {
    const {root, group, box, rod, ring} = b;
    box(root, 'teal', 0, -.147, 0, .93, .285, 1.78, .115);
    box(root, 'paint:ivory', 0, .082, 0, .98, .51, 1.72, .16);
    // Панорамное остекление с передней стороны, площадка для антенны сзади.
    box(root, 'gold', 0, .324, .257, .88, .156, .982, .075);
    box(root, 'glass', 0, .435, .257, .858, .423, .946, .169);
    box(root, 'paint:ivory', 0, .609, .221, .668, .107, .669, .053);
    box(root, 'navy', 0, .016, .847, .844, .188, .095, .046);
    for (const sign of sides) {
      bead(b, root, 'amber', sign * .289, .019, .886, .089, .069, .037);
      bead(b, root, 'red', sign * .31, .035, -.84, .065, .061, .04);
      rod(root, 'gold', [sign * .428, .382, .108], [sign * .416, .541, .108], .023);
      for (let k = 0; k < 3; k++) {
        bead(b, root, 'teal', sign * .49, .119, -.579 + .085 * k, .013, .055, .02);
      }
    }

    // Пары колёс вращаются на общей оси. Асимметричная риска показывает ход.
    for (let i = 0; i < 3; ++i) {
      const axle = group(root, 'axle' + i, 0, -.255, (i - 1) * .635);
      rod(axle, 'navy', [-.51, 0, 0], [.51, 0, 0], .071);
      for (const sign of sides) {
        turned(b, axle, 'rubber', sign * .553, 0, 0, [
          [0, -.124], [.204, -.124], [.251, -.096], [.269, -.057],
          [.269, .057], [.251, .096], [.204, .124], [0, .124]
        ], 20).rotation.z = halfPi;
        ring(axle, 'gold', sign * .674, 0, 0, .158, .019).rotation.y = halfPi;
        bead(b, axle, 'paint:teal', sign * .672, 0, 0, .041, .154, .154);
        bead(b, axle, 'cyan', sign * .711, .075, 0, .015, .034, .034);
      }
    }
    rod(root, 'gold', [0, .299, -.528], [0, .592, -.528], .041);
    const antenna = group(root, 'antenna', 0, .574, -.528);
    const dish = turned(b, antenna, 'paint:teal', 0, 0, 0, [
      [0, -.063], [.094, -.043], [.207, .03], [.26, .119],
      [.257, .143], [.236, .146], [.178, .068], [.086, .011], [0, 0]
    ], 22);
    dish.rotation.x = -.52;
    rod(antenna, 'gold', [0, 0, 0], [0, .188, -.107], .018);
    bead(b, antenna, 'amber', 0, .198, -.114, .044);
    return (p, t) => {
      p.antenna.rotation.y = .76 * Math.sin(t * .93);
      p.axle0.rotation.x = p.axle1.rotation.x = p.axle2.rotation.x = 2.3 * t;
    };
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

  // Плавные поперечные сечения кита: [продольная позиция, высота центра,
  // радиус по X, радиус по Y]. Отдельная дуга для светлого брюшка.
  function whaleSkin(b, mat, from, to, arcs) {
    const sections = [
      [-.85, .139, .009, .009], [-.77, .119, .108, .089], [-.61, .004, .145, .131],
      [-.40, -.033, .235, .217], [-.19, -.011, .328, .311], [.068, .031, .417, .409],
      [.316, .063, .449, .445], [.556, .074, .412, .409], [.738, .079, .303, .301],
      [.853, .081, .134, .135], [.87, .081, .001, .001]
    ];
    const pts = [], index = [];
    // Удваиваем частоту колец, сглаживая профиль у носа и хвоста.
    const midpoints = sections.map((p, i) => {
      if (i === sections.length - 1) return [p];
      const a = sections[Math.max(i - 1, 0)], c = sections[i + 1];
      const d = sections[Math.min(i + 2, sections.length - 1)];
      return [p, p.map((v, j) => (9 * (v + c[j]) - a[j] - d[j]) / 16)];
    });
    for (const [z, y, rx, ry] of midpoints.flat()) {
      for (let j = 0; j <= arcs; ++j) {
        const angle = from + (to - from) * j / arcs;
        const n = pts.length / 3;
        pts.push(rx * Math.sin(angle), y + ry * Math.cos(angle), z);
        if (j && n > arcs) {
          const m = n - arcs - 1;
          index.push(m - 1, n - 1, n, m - 1, n, m);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    b.mesh(b.root, geometry, mat, 0, 0, 0);
  }

  function spacewhale(b) {
    const {root, group, ball} = b;
    const seam = 2.05;
    whaleSkin(b, 'paint:blue', -seam, seam, 24);
    whaleSkin(b, 'paint:ivory', seam, 2 * Math.PI - seam, 14);
    ball(root, 'paint:teal', 0, .307, -.146, .054, .16, .096).rotation.x = -.48;
    const tail = group(root, 'tail', 0, .091, -.709);
    for (const sign of sides) {
      // Хвост приподнят и немного развёрнут, обе лопасти видны в полёте.
      ball(tail, 'paint:teal', sign * .203, .125, -.177, .342, .085, .146)
        .rotation.set(.35, sign * .53, sign * .36, 'YXZ');
      const fin = group(root, sign > 0 ? 'rightFin' : 'leftFin', sign * .33, -.082, .145);
      ball(fin, 'paint:teal', sign * .153, -.091, -.113, .303, .09, .125)
        .rotation.set(0, sign * .53, -sign * .426, 'YXZ');
      // Глаза и блики остаются видны даже поверх тёмной раскраски.
      bead(b, root, 'navy', sign * .395, .06, .583, .062, .081, .076);
      bead(b, root, 'ivory', sign * .443, .088, .604, .018);
      bead(b, root, 'pink', sign * .399, -.041, .49, .025, .038, .068);
      for (let i = 0; i < 3; ++i) {
        bead(b, root, 'cyan', sign * [.322, .276, .224][i], [.137, .061, .045][i],
          [-.14, -.279, -.389][i], .022 - .003 * i);
      }
    }
    const smile = new THREE.CatmullRomCurve3([
      [-.162, -.048, .819], [-.086, -.093, .826], [0, -.112, .826],
      [.086, -.093, .826], [.162, -.048, .819]
    ].map(p => new THREE.Vector3(...p)));
    b.mesh(root, new THREE.TubeGeometry(smile, 12, .012, 6), 'navy', 0, 0, 0);
    return (p, t) => {
      p.tail.rotation.x = .42 * Math.sin(2.4 * t);
      p.tail.rotation.z = .26 * Math.cos(1.7 * t);
      p.leftFin.rotation.z = .28 * Math.sin(2.4 * t + 1);
      p.rightFin.rotation.z = -p.leftFin.rotation.z;
    };
  }

  function astrobot(b) {
    const {root, group, box, ball, rod, tube} = b;
    const head = group(root, 'helmet', 0, .416, 0);
    box(head, 'paint:ivory', 0, 0, 0, 1.06, .739, .737, .278);
    box(head, 'gold', 0, .004, .259, .928, .557, .309, .15);
    box(head, 'glass', 0, .004, .292, .879, .512, .298, .148);
    rod(head, 'gold', [0, .345, 0], [0, .54, 0], .027);
    bead(b, head, 'amber', 0, .56, 0, .076);
    box(root, 'teal', 0, -.239, -.26, .825, .467, .393, .121);
    box(root, 'paint:ivory', 0, -.254, 0, .763, .658, .642, .216);
    tube(root, 'gold', 0, .045, 0, .276, .287, .084);
    tube(root, 'teal', 0, -.533, 0, .299, .278, .129);
    for (const sign of sides) {
      bead(b, head, 'cyan', sign * .162, .025, .442, .044, .086, .016);
      bead(b, head, 'pink', sign * .264, -.067, .441, .044, .018, .013);
      ball(head, 'teal', sign * .517, 0, 0, .092, .19, .186);
      bead(b, head, 'gold', sign * .595, 0, 0, .034, .104, .104);

      const arm = group(root, sign < 0 ? 'arm' : 'wave', sign * .367, -.145, 0);
      ball(arm, 'teal', 0, 0, 0, .128, .125, .127);
      ball(arm, 'paint:ivory', sign * .215, 0, 0, .194, .123, .13);
      tube(arm, 'gold', sign * .333, 0, 0, .116, .116, .065).rotation.z = halfPi;
      ball(arm, 'paint:teal', sign * .448, 0, 0, .142, .14, .137);
      bead(b, arm, 'teal', sign * .417, .1, .075, .077);
      arm.rotation.z = sign > 0 ? .58 : .91;

      const leg = group(root, sign > 0 ? 'rightLeg' : 'leftLeg', sign * .17, -.52, 0);
      tube(leg, 'navy', 0, -.092, 0, .098, .103, .218);
      box(leg, 'paint:ivory', 0, -.245, .058, .287, .277, .39, .125);
      box(leg, 'teal', 0, -.343, .058, .294, .105, .396, .051);
      leg.rotation.z = sign * .19;
      group(root, sign > 0 ? 'jet1' : 'jet2', sign * .263, -.35, -.454);
    }
    return (p, t) => {
      p.helmet.rotation.y = .225 * Math.sin(1.23 * t);
      p.helmet.rotation.z = .096 * Math.cos(1.71 * t);
      p.wave.rotation.z = .58 + .28 * Math.sin(t * 4.1);
      p.arm.rotation.z = .91 + .21 * Math.sin(t * 1.63);
      p.leftLeg.rotation.x = .46 * Math.sin(t * 2.2);
      p.rightLeg.rotation.x = -p.leftLeg.rotation.x;
    };
  }

  SpaceModels.register({ saucer, rover, station, spacewhale, astrobot });
})();
