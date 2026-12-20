// Динозавры. Лист — вид сбоку, нос вправо. Строятся тем же набором, что и
// корабли космоса (SpaceModels): тело из «колбасок» по сечениям, ноги, шея
// и хвост — на шарнирах. Земля в единицах модели — y = 0.
//
// Ноги описаны в RIGS и ставятся обратной кинематикой (reach): и поза на
// листе, и шаги в сцене (assets/dino/walk.js) считаются одной функцией,
// поэтому рисунок с листа ложится на ту же ногу, что потом шагает.
(function () {
  'use strict';
  const T = THREE, PI = Math.PI, sides = [-1, 1];

  const skin = (color, rough = 0.66, env = 0.22) => ({ color, rough, env });
  const colors = {
    iris: skin('#935022',.31,.45), eye: skin('#fff6de', 0.2, 0.9), pupil: skin('#16131a', 0.2, 0.9),
    claw: skin('#efe6cf', 0.4, 0.5), horn: skin('#f4ecd8', 0.38, 0.5),
    moss: skin('#6cae4f'), pine: skin('#5a9c4c'), sand: skin('#e8b45a'), rust: skin('#c9703c'),
    clay: skin('#d98b52'), peach: skin('#f2b47c'), olive: skin('#8fa64a'), tangerine: skin('#f58a3a'),
    lagoon: skin('#4fa7b8'), mist: skin('#7fc4cf')
  };

  // Ноги: hip — тазобедренный/плечевой шарнир, upper/lower — длины бедра и
  // голени, bend — куда гнётся колено (+1 вперёд, −1 назад), rest — сдвиг
  // стопы вдоль тела в покое (чтобы на листе были видны все ноги), r — радиусы
  // у шарниров, foot — [длина, ширина, высота]. stride — длина шага.
  const leg = (name, hip, upper, lower, bend, rest, r, foot) => ({ name, hip, upper, lower, bend, rest, r, foot });
  const RIGS = {
    trex: {
      stride: 0.95, sway: 1, legs: [
        leg('legL', [-0.3, 1.5, -0.05], 0.8, 0.75, 1, 0.26, [0.27, 0.16, 0.1], [0.56, 0.17, 0.14]),
        leg('legR', [0.3, 1.5, -0.05], 0.8, 0.75, 1, -0.26, [0.27, 0.16, 0.1], [0.56, 0.17, 0.14])
      ]
    },
    raptor: {
      stride: 0.8, sway: 1.3, legs: [
        leg('legL', [-0.2, 1.22, -0.05], 0.66, 0.64, 1, 0.24, [0.17, 0.1, 0.065], [0.42, 0.11, 0.1]),
        leg('legR', [0.2, 1.22, -0.05], 0.66, 0.64, 1, -0.24, [0.17, 0.1, 0.065], [0.42, 0.11, 0.1])
      ]
    },
    triceratops: {
      stride: 0.62, sway: 0.7, legs: [
        leg('legFL', [-0.42, 0.98, 0.62], 0.5, 0.5, -1, 0.14, [0.2, 0.17, 0.15], [0.36, 0.19, 0.12]),
        leg('legFR', [0.42, 0.98, 0.62], 0.5, 0.5, -1, -0.14, [0.2, 0.17, 0.15], [0.36, 0.19, 0.12]),
        leg('legBL', [-0.44, 1.05, -0.72], 0.54, 0.53, 1, -0.14, [0.24, 0.19, 0.16], [0.38, 0.2, 0.12]),
        leg('legBR', [0.44, 1.05, -0.72], 0.54, 0.53, 1, 0.14, [0.24, 0.19, 0.16], [0.38, 0.2, 0.12])
      ]
    },
    stegosaurus: {
      stride: 0.6, sway: 0.8, legs: [
        leg('legFL', [-0.36, 0.86, 0.6], 0.44, 0.44, -1, 0.13, [0.18, 0.15, 0.13], [0.32, 0.17, 0.11]),
        leg('legFR', [0.36, 0.86, 0.6], 0.44, 0.44, -1, -0.13, [0.18, 0.15, 0.13], [0.32, 0.17, 0.11]),
        leg('legBL', [-0.4, 1.24, -0.68], 0.66, 0.6, 1, -0.15, [0.25, 0.18, 0.15], [0.38, 0.19, 0.12]),
        leg('legBR', [0.4, 1.24, -0.68], 0.66, 0.6, 1, 0.15, [0.25, 0.18, 0.15], [0.38, 0.19, 0.12])
      ]
    },
    brachiosaurus: {
      stride: 0.68, sway: 0.5, legs: [
        leg('legFL', [-0.44, 2.02, 0.78], 1.02, 0.96, -1, 0.2, [0.24, 0.19, 0.17], [0.4, 0.22, 0.14]),
        leg('legFR', [0.44, 2.02, 0.78], 1.02, 0.96, -1, -0.2, [0.24, 0.19, 0.17], [0.4, 0.22, 0.14]),
        leg('legBL', [-0.46, 1.66, -0.66], 0.84, 0.78, 1, -0.2, [0.27, 0.2, 0.18], [0.42, 0.23, 0.14]),
        leg('legBR', [0.46, 1.66, -0.66], 0.84, 0.78, 1, 0.2, [0.27, 0.2, 0.18], [0.42, 0.23, 0.14])
      ]
    }
  };
  // Нейтральная точка стопы — под шарниром, чуть шире него.
  for (const rig of Object.values(RIGS)) {
    for (const l of rig.legs) {
      l.side = Math.sign(l.hip[0]);
      l.home = [l.hip[0] + l.side * 0.03, l.hip[2] + l.rest];
      l.ankle = l.foot[2];
    }
  }

  // Обратная кинематика ноги из двух звеньев. Цель — щиколотка, в единицах
  // модели. toe — наклон стопы (носок вниз при отрыве от земли).
  function reach(l, parts, x, y, z, toe = 0) {
    const dx = x - l.hip[0], dy = y - l.hip[1], dz = z - l.hip[2];
    const roll = Math.atan2(dx, -dy), down = Math.hypot(dx, dy);
    const a = l.upper, b = l.lower;
    const c = Math.min(a + b - 0.002, Math.max(Math.abs(a - b) + 0.002, Math.hypot(down, dz)));
    const aim = Math.atan2(dz, down);
    const atHip = Math.acos((a * a + c * c - b * b) / (2 * a * c));
    const atKnee = PI - Math.acos((a * a + b * b - c * c) / (2 * a * b));
    const hip = parts[l.name], knee = parts[l.name + 'k'], foot = parts[l.name + 'f'];
    hip.rotation.set(-(aim + l.bend * atHip), 0, roll, 'ZXY');
    knee.rotation.x = l.bend * atKnee;
    foot.rotation.x = toe - hip.rotation.x - knee.rotation.x;
  }

  // ── детали ───────────────────────────────────────────────────────────────
  function spike(b, parent, mat, base, tip, r) {
    const p = new T.Vector3(...base), dir = new T.Vector3(...tip).sub(p), len = dir.length();
    p.addScaledVector(dir, 0.5);
    const o = b.mesh(parent, new T.CylinderGeometry(r * 0.08, r, len, 10), mat, p.x, p.y, p.z);
    o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
    return o;
  }

  function eyes(b, parent, x, y, z, r) {
    for (const s of sides) {
      const lid = b.group(parent, s < 0 ? 'eyeL' : 'eyeR', s*x, y, z);
      b.ball(lid, 'eye', s*r*.12, 0, 0, r*1.12,r*1.16,r*1.13);
      b.ball(lid, 'iris', s*r*.63, 0, r*.26, r*.78,r*.99,r*.98);
      b.ball(lid, 'pupil', s*r*.95, .04*r, r*.36, r*.52,r*.75,r*.66);
      b.ball(lid, 'eye', s*r*1.32, r*.39, r*.56, r*.18);
    }
  }

  function legs(b, kind, mat) {
    const parts = {};
    for (const l of RIGS[kind].legs) {
      const [r0, r1, r2] = l.r, [len, w, h] = l.foot;
      const hip = parts[l.name] = b.group(b.root, l.name, ...l.hip);
      // Tapered thighs blend into the flank, with a calf and a narrower ankle.
      b.mesh(hip, b.loft([
        [-l.upper,0,0,r1,r1*1.08],
        [-l.upper*.64,0,l.bend*r0*.15,r0*.88,r0*1.09],
        [-l.upper*.24,-l.side*r0*.12,0,r0*1.13,r0*1.44],
        [0,-l.side*r0*.29,0,r0*1.22,r0*1.52],
        [r0*.66,-l.side*r0*.5,0,r0*.94,r0*1.15]
      ],'y',18), mat);
      const knee = parts[l.name + 'k'] = b.group(hip, l.name + 'k', 0, -l.upper, 0);
      b.mesh(knee, b.loft([
        [-l.lower,0,0,r2*1.12,r2*1.13],
        [-l.lower*.72,0,0,r2,r2],
        [-l.lower*.32,0,-l.bend*r1*.19,r1*1.04,r1*1.17],
        [0,0,0,r1,r1*1.08]
      ],'y',16), mat);
      const foot = parts[l.name + 'f'] = b.group(knee, l.name + 'f', 0, -l.lower, 0);
      b.ball(foot, mat, 0, -h*.24, len*.045, w*.91, h*.76, len*.36);
      b.ball(foot, mat, 0, -h*.46, len*.2, w, h*.54, len*.5);
      for (const k of [-1, 0, 1]) {
        b.ball(foot,mat,k*w*.56,-h*.58,len*.46,w*.44,h*.4,len*.32);
        spike(b, foot, 'claw', [k * w * 0.55, -h * 0.55, len * 0.56], [k * w * 0.72, -h * 0.92, len * 0.56 + h * 1.1], h * 0.34);
      }
      reach(l, parts, l.home[0], l.ankle, l.home[1]);
    }
  }

  // Цепочка звеньев (хвост, шея): каждое следующее сидит на конце предыдущего.
  // links: [имя, [dx?, y, z] шарнира от предыдущего, сечения звена, ось].
  function chain(b, parent, mat, links) {
    const out = [];
    for (const [name, at, rows, axis] of links) {
      parent = b.group(parent, name, 0, at[0], at[1]);
      b.mesh(parent, b.loft(rows, axis || 'z', 18), mat);
      out.push(parent);
    }
    return out;
  }

  // ── тираннозавр ──────────────────────────────────────────────────────────
  function theropod(b, kind, s) {
    const { root, group, mesh, ball, loft } = b;
    mesh(group(root, 'chest', 0,0,0), loft(s.torso, 'z', 22), 'paint:' + s.paint[0]);
    const [neck] = chain(b, root, 'paint:' + s.paint[0], [['neck', s.neck.at, s.neck.rows]]);
    const head = group(neck, 'head', 0, s.head.at[0], s.head.at[1]);
    mesh(head, loft(s.head.skull, 'z', 18), 'paint:' + s.paint[0]);
    const jaw = group(head, 'jaw', 0, s.head.jaw[0], s.head.jaw[1]);
    mesh(jaw, loft(s.head.chin, 'z', 14), 'paint:' + s.paint[1]);
    eyes(b, head, ...s.head.eye);
    const snout = kind === 'trex' ? [.215,.122,.91,.036] : [.074,.015,.64,.018];
    for (const sign of sides) {
      const [x,y,z,r] = snout;
      ball(head,'pupil',sign*x,y,z,r*.62,r,r*1.6);
    }
    ball(head, 'paint:' + s.paint[1], 0, s.head.eye[1] + s.head.eye[3] * 1.12, s.head.eye[2],
      s.head.eye[0] * 1.07, s.head.eye[3] * 0.91, s.head.eye[3] * 1.9);        // надбровье
    for (const side of sides) {
      for (let i = 0; i < s.head.teeth[0]; i++) {
        const k = i / (s.head.teeth[0] - 1), z = s.head.teeth[1] + (s.head.teeth[2] - s.head.teeth[1]) * k;
        const x = side * (s.head.teeth[3] - k * s.head.teeth[4]), y = s.head.teeth[5];
        spike(b, head, 'claw', [x, y, z], [x, y - s.head.teeth[6], z], s.head.teeth[6] * 0.3);
      }
      // Передние лапки.
      const arm = group(root, side < 0 ? 'armL' : 'armR', side * s.arm.at[0], s.arm.at[1], s.arm.at[2]);
      mesh(arm, loft([[-s.arm.len, 0, 0, s.arm.r * 0.7, s.arm.r * 0.7], [0, 0, 0, s.arm.r, s.arm.r]], 'y', 10), 'paint:' + s.paint[1]);
      for (const k of [-1, 1]) {
        spike(b, arm, 'claw', [k * s.arm.r * 0.5, -s.arm.len, 0], [k * s.arm.r * 0.7, -s.arm.len - s.arm.r * 1.6, s.arm.r * 1.2], s.arm.r * 0.4);
      }
      arm.rotation.x = -s.arm.tilt;
      if (kind === 'raptor') for (let i=0;i<6;i++) {
        const feather = ball(arm,'paint:rust',side*.045,-.1-i*.055,-.1,.035,.055,.23-i*.013);
        feather.rotation.x = -.3-i*.07;
      }
    }
    chain(b, root, 'paint:' + s.paint[0], s.tail);
    legs(b, kind, 'paint:' + s.paint[0]);
  }

  function trex(b) {
    theropod(b, 'trex', {
      paint: ['moss', 'pine'],
      torso: [[-0.75, 0, 1.6, 0.34, 0.4], [-0.2, 0, 1.64, 0.47, 0.56], [0.45, 0, 1.72, 0.46, 0.55], [0.95, 0, 1.84, 0.35, 0.42]],
      neck: { at: [1.86, 0.92], rows: [[-0.05, 0, 0, 0.31, 0.36], [0.3, 0, 0.14, 0.27, 0.31], [0.5, 0, 0.22, 0.25, 0.28]] },
      head: {
        at: [0.24, 0.5], jaw: [-0.1, 0.02],
        skull: [[-0.14, 0, 0.02, 0.28, 0.29], [0.18, 0, 0.07, 0.34, 0.34], [0.55, 0, 0.03, 0.29, 0.245], [0.88, 0, 0.04, 0.25, 0.21], [0.98, 0, 0, 0.21, 0.17]],
        chin: [[-0.06, 0, -0.1, 0.22, 0.11], [0.4, 0, -0.12, 0.21, 0.1], [0.84, 0, -0.09, 0.15, 0.07]],
        eye: [0.285, 0.18, 0.22, 0.105], teeth: [6, 0.32, 0.94, 0.24, 0.075, -0.08, 0.12]
      },
      arm: { at: [0.33, 1.52, 0.8], len: 0.3, r: 0.075, tilt: 0.7 },
      tail: [
        ['tail1', [1.6, -0.72], [[-0.6, 0, -0.02, 0.26, 0.29], [0, 0, 0, 0.33, 0.38]]],
        ['tail2', [-0.02, -0.6], [[-0.58, 0, -0.01, 0.18, 0.2], [0, 0, 0, 0.26, 0.29]]],
        ['tail3', [-0.01, -0.58], [[-0.5, 0, 0, 0.1, 0.11], [0, 0, 0, 0.18, 0.2]]],
        ['tail4', [0, -0.5], [[-0.42, 0, 0.01, 0.035, 0.04], [0, 0, 0, 0.1, 0.11]]]
      ]
    });
  }

  function raptor(b) {
    theropod(b, 'raptor', {
      paint: ['sand', 'rust'],
      torso: [[-0.6, 0, 1.3, 0.22, 0.26], [-0.15, 0, 1.36, 0.29, 0.34], [0.35, 0, 1.44, 0.27, 0.31], [0.72, 0, 1.56, 0.19, 0.22]],
      neck: { at: [1.6, 0.68], rows: [[-0.04, 0, 0, 0.18, 0.21], [0.25, 0, 0.26, 0.14, 0.16], [0.4, 0, 0.46, 0.13, 0.14]] },
      head: {
        at: [0.5, 0.42], jaw: [-0.07, 0.02],
        skull: [[-0.12, 0, 0.02, 0.15, 0.15], [0.12, 0, 0.04, 0.16, 0.16], [0.42, 0, 0.01, 0.12, 0.11], [0.68, 0, -0.02, 0.08, 0.075]],
        chin: [[-0.04, 0, -0.05, 0.12, 0.06], [0.3, 0, -0.06, 0.1, 0.05], [0.6, 0, -0.05, 0.065, 0.035]],
        eye: [0.115, 0.1, 0.14, 0.055], teeth: [5, 0.26, 0.66, 0.115, 0.045, -0.045, 0.065]
      },
      arm: { at: [0.23, 1.3, 0.56], len: 0.42, r: 0.055, tilt: 1.0 },
      tail: [
        ['tail1', [1.3, -0.58], [[-0.6, 0, 0.01, 0.15, 0.17], [0, 0, 0, 0.21, 0.25]]],
        ['tail2', [0.01, -0.6], [[-0.6, 0, 0.01, 0.1, 0.11], [0, 0, 0, 0.15, 0.17]]],
        ['tail3', [0.01, -0.6], [[-0.6, 0, 0.01, 0.06, 0.065], [0, 0, 0, 0.1, 0.11]]],
        ['tail4', [0.01, -0.6], [[-0.55, 0, 0.01, 0.025, 0.03], [0, 0, 0, 0.06, 0.065]]]
      ]
    });
    // Гребешок из перьев на затылке — его тоже раскрашивают.
    const head = b.root.getObjectByName('head');
    for (let i = 0; i < 3; i++) {
      const o = b.mesh(head, b.blade([[0, -0.07], [0.16 - i * 0.02, -0.05], [0.3 - i * 0.04, 0], [0.16 - i * 0.02, 0.05], [0, 0.07]], 0.03),
        'paint:rust', 0, 0.13 - i * 0.02, -0.02 - i * 0.1);
      o.rotation.set(0, 0, PI / 2 + 0.0);
      o.rotation.x = -0.5 - i * 0.25;
    }
  }

  // ── четвероногие ─────────────────────────────────────────────────────────
  function triceratops(b) {
    const { root, group, mesh, ball, loft } = b;
    mesh(group(root, 'chest', 0,0,0), loft([[-1.05, 0, 1.22, 0.38, 0.4], [-0.4, 0, 1.3, 0.58, 0.6], [0.3, 0, 1.28, 0.58, 0.6], [0.92, 0, 1.2, 0.44, 0.48]], 'z', 24), 'paint:clay');
    const neck = group(root, 'neck', 0, 1.24, 0.95);
    const head = group(neck, 'head', 0, 0, 0.12);
    // Воротник: наклонённый назад щит с зубчиками по краю.
    const frill = ball(head, 'paint:peach', 0, 0.42, 0.02, 0.75, 0.69, 0.14);
    frill.rotation.x = -0.42;
    for (const side of sides) {
      ball(head,'paint:clay',side*.31,.75,-.03,.22,.21,.045).rotation.x = -.42;
      ball(head,'paint:peach',side*.31,.75,.002,.135,.13,.035).rotation.x = -.42;
    }
    for (let i = 0; i < 9; i++) {
      const a = (i - 4) * 0.36, x = 0.7 * Math.sin(a), y = 0.42 + 0.63 * Math.cos(a);
      ball(head, 'horn', x, y + 0.02, 0.02 - (y - 0.42) * 0.45, 0.07, 0.085, 0.05);
    }
    mesh(head, loft([[-0.05, 0, 0.02, 0.36, 0.37], [0.38, 0, -0.05, 0.29, 0.3], [0.76, 0, -0.16, 0.19, 0.2], [1.02, 0, -0.24, 0.11, 0.13]], 'z', 20), 'paint:clay');
    const jaw = group(head, 'jaw', 0, -0.2, 0.1);
    mesh(jaw, loft([[0, 0, -0.06, 0.22, 0.09], [0.5, 0, -0.1, 0.16, 0.07], [0.82, 0, -0.12, 0.08, 0.05]], 'z', 14), 'paint:peach');
    eyes(b, head, 0.27, 0.08, 0.42, 0.087);
    for (const s of sides) spike(b, head, 'horn', [s * 0.2, 0.25, 0.4], [s * 0.3, 0.68, 1.02], 0.1);
    spike(b, head, 'horn', [0, 0.0, 0.8], [0, 0.26, 1.0], 0.085);
    chain(b, root, 'paint:clay', [
      ['tail1', [1.2, -1.02], [[-0.5, 0, -0.06, 0.24, 0.25], [0, 0, 0, 0.37, 0.39]]],
      ['tail2', [-0.06, -0.5], [[-0.5, 0, -0.08, 0.13, 0.13], [0, 0, 0, 0.24, 0.25]]],
      ['tail3', [-0.08, -0.5], [[-0.45, 0, -0.06, 0.04, 0.04], [0, 0, 0, 0.13, 0.13]]]
    ]);
    legs(b, 'triceratops', 'paint:clay');
  }

  // Пластина стегозавра: «листик», стоящий ребром вдоль спины.
  function plate(b, parent, mat, x, y, z, size, lean) {
    const o = b.mesh(parent, b.blade([[0, -0.36 * size], [0.3 * size, -0.42 * size], [0.72 * size, -0.2 * size],
      [1.0 * size, 0], [0.72 * size, 0.2 * size], [0.3 * size, 0.42 * size], [0, 0.36 * size]], 0.115), mat, x, y, z);
    o.rotation.set(lean, 0, PI / 2, 'ZXY');
    return o;
  }

  function stegosaurus(b) {
    const { root, group, mesh, loft } = b;
    mesh(group(root, 'chest', 0,0,0), loft([[-1.0, 0, 1.36, 0.36, 0.42], [-0.3, 0, 1.52, 0.52, 0.62], [0.4, 0, 1.36, 0.46, 0.52], [0.95, 0, 1.06, 0.3, 0.32]], 'z', 24), 'paint:olive');
    const [neck, head] = chain(b, root, 'paint:olive', [
      ['neck', [1.02, 0.92], [[-0.05, 0, 0, 0.27, 0.27], [0.45, 0, -0.1, 0.18, 0.18]]],
      ['head', [-0.12, 0.5], [[-0.06, 0, 0, 0.17, 0.16], [0.28, 0, -0.03, 0.14, 0.12], [0.5, 0, -0.05, 0.085, 0.075]]]
    ]);
    const jaw = group(head, 'jaw', 0, -0.07, 0.05);
    mesh(jaw, loft([[0, 0, -0.02, 0.1, 0.045], [0.4, 0, -0.04, 0.07, 0.035]], 'z', 12), 'paint:olive');
    eyes(b, head, 0.125, 0.05, 0.18, 0.055);
    // Два ряда пластин: левый и правый чередуются вдоль спины.
    [[0.72, 1.36, 0.34, 0.2], [0.32, 1.84, 0.5, 0.08], [-0.14, 2.1, 0.62, 0], [-0.6, 1.98, 0.56, -0.1], [-1.0, 1.72, 0.44, -0.2]]
      .forEach(([z, y, size, lean], i) => plate(b, root, 'paint:tangerine', i % 2 ? 0.07 : -0.07, y, z, size, lean));
    const tail = chain(b, root, 'paint:olive', [
      ['tail1', [1.36, -0.98], [[-0.6, 0, -0.1, 0.22, 0.25], [0, 0, 0, 0.34, 0.4]]],
      ['tail2', [-0.1, -0.6], [[-0.6, 0, -0.1, 0.12, 0.13], [0, 0, 0, 0.22, 0.25]]],
      ['tail3', [-0.1, -0.6], [[-0.55, 0, -0.06, 0.04, 0.04], [0, 0, 0, 0.12, 0.13]]]
    ]);
    plate(b, tail[0], 'paint:tangerine', 0.06, 0.24, -0.26, 0.36, -0.3);
    plate(b, tail[1], 'paint:tangerine', -0.06, 0.12, -0.22, 0.26, -0.32);
    // Шипы на конце хвоста.
    for (const s of sides) {
      spike(b, tail[2], 'horn', [s * 0.05, 0, -0.2], [s * 0.42, 0.26, -0.34], 0.06);
      spike(b, tail[2], 'horn', [s * 0.04, 0, -0.38], [s * 0.36, 0.22, -0.56], 0.055);
    }
    legs(b, 'stegosaurus', 'paint:olive');
  }

  function brachiosaurus(b) {
    const { root, group, mesh, ball, loft } = b;
    mesh(group(root, 'chest', 0,0,0), loft([[-0.95, 0, 1.72, 0.4, 0.45], [-0.2, 0, 1.96, 0.6, 0.65], [0.5, 0, 2.2, 0.58, 0.62], [1.0, 0, 2.42, 0.42, 0.46]], 'z', 24), 'paint:lagoon');
    // Шея уходит круто вверх — её звенья тянутся вдоль Y.
    const [, , head] = chain(b, root, 'paint:lagoon', [
      ['neck', [2.5, 0.98], [[-0.1, 0, -0.05, 0.4, 0.4], [0.5, 0, 0.26, 0.31, 0.31], [1.0, 0, 0.5, 0.26, 0.26]], 'y'],
      ['neck2', [1.0, 0.5], [[-0.05, 0, -0.02, 0.27, 0.27], [0.5, 0, 0.26, 0.22, 0.22], [1.0, 0, 0.4, 0.19, 0.19]], 'y'],
      ['head', [1.02, 0.42], [[-0.14, 0, 0.02, 0.2, 0.19], [0.2, 0, 0.03, 0.21, 0.2], [0.5, 0, -0.03, 0.17, 0.13], [0.66, 0, -0.05, 0.13, 0.1]]]
    ]);
    ball(head, 'paint:mist', 0, 0.2, 0.08, 0.13, 0.12, 0.2);     // шишка на макушке
    const jaw = group(head, 'jaw', 0, -0.1, 0.02);
    mesh(jaw, loft([[0, 0, -0.03, 0.15, 0.06], [0.56, 0, -0.06, 0.11, 0.045]], 'z', 12), 'paint:mist');
    eyes(b, head, 0.17, 0.06, 0.2, 0.067);
    chain(b, root, 'paint:lagoon', [
      ['tail1', [1.72, -0.92], [[-0.7, 0, -0.16, 0.25, 0.27], [0, 0, 0, 0.38, 0.43]]],
      ['tail2', [-0.16, -0.7], [[-0.7, 0, -0.2, 0.14, 0.15], [0, 0, 0, 0.25, 0.27]]],
      ['tail3', [-0.2, -0.7], [[-0.65, 0, -0.18, 0.045, 0.045], [0, 0, 0, 0.14, 0.15]]]
    ]);
    legs(b, 'brachiosaurus', 'paint:lagoon');
  }

  const kinds = { trex, raptor, triceratops, stegosaurus, brachiosaurus };
  // Камера карточки смотрит с +Z: динозавр стоит боком, носом вправо, чуть к зрителю.
  const poses = {};
  for (const name of Object.keys(kinds)) poses[name] = [0.1, 1.08, 0];
  // Keep the original cross sections for the animated skin. The static
  // meshes still define the printable silhouette and the thumbnail pose.
  const builders = {};
  for (const [name, build] of Object.entries(kinds)) {
    builders[name] = b => build({
      ...b,
      loft(rows, axis, ...options) {
        const geometry = b.loft(rows, axis, ...options);
        geometry.userData.profile = { rows, axis };
        return geometry;
      }
    });
  }
  SpaceModels.register(builders, {}, { colors, poses });
  window.DinoModels = { rigs: RIGS, reach, kinds: Object.keys(kinds) };
})();
