// Как летают насекомые леса. Размер модели в покое равен двум единицам.
//
// Рисунок лежит на крыльях сверху, поэтому насекомое летит «в плоскости
// экрана» спинкой к зрителю и лишь немного заваливается назад (tilt): так
// рисунок виден почти всё время, а взмахи читаются объёмом.
// У каждого вида своя повадка (style):
//   flutter — бабочки и мотылёк: порхают, подпрыгивая на каждом взмахе,
//             и ненадолго планируют с поднятыми крыльями;
//   dart    — стрекоза: рывок по прямой, потом зависает и осматривается;
//   buzz    — шмель: летит вразвалку, тяжёлым брюшком вниз;
//   cruise  — божья коровка: ровно, с раскрытыми надкрыльями.
(function () {
  'use strict';
  const T = THREE, PI = Math.PI, TAU = 2 * PI;
  const profiles = {
    butterfly:   { size: 1.25, speed: 1.9, turn: 2.6, style: 'flutter', rate: 9, tilt: 1.12 },
    swallowtail: { size: 1.4, speed: 2.1, turn: 2.2, style: 'flutter', rate: 7.5, tilt: 1.12 },
    moth:        { size: 1.15, speed: 1.7, turn: 3.0, style: 'flutter', rate: 11, tilt: 1.15 },
    darter:      { size: 1.4, speed: 6.5, turn: 5.5, style: 'dart', rate: 38, tilt: 1.0 },
    bumblebee:   { size: 0.95, speed: 1.5, turn: 2.4, style: 'buzz', rate: 55, tilt: 0.95 },
    ladybird:    { size: 0.85, speed: 1.6, turn: 1.8, style: 'cruise', rate: 48, tilt: 1.08 }
  };

  // Глубина сцены: у каждого свой «слой», который медленно ходит от
  // переднего плана к дальнему. Камера стоит на z = 16 и смотрит вдоль −Z.
  // Ближняя половина хода — до Z_NEAR; дальняя уходит в глубину леса, до
  // Z_FAR (≈ 35 от камеры, среди дальних деревьев в дымке), но там слой
  // бывает недолго: ход растянут четвёртой степенью, у середины он прежний.
  const Z_MID = -2, Z_HALF = 5.5, Z_DEEP = 11.5;
  const Z_NEAR = Z_MID + Z_HALF, Z_FAR = Z_MID - Z_HALF - Z_DEEP;
  const depthAt = c => Z_MID + Z_HALF * c - (c < 0 ? Z_DEEP * c * c * c * c : 0);
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  // «Размер» с листа (0.5–1.5) меняет насекомое не больше чем на треть:
  // вблизи камеры оно и так крупное, втрое большая бабочка закрыла бы пол-леса.
  const grow = size => 1 + (clamp(size || 1, 0.5, 1.5) - 1) * 0.6;
  const wrap = a => { a = (a + PI) % TAU; return (a < 0 ? a + TAU : a) - PI; };
  const ease = x => x * x * (3 - 2 * x);
  // Скорость к цели: пропорционально остатку пути, с потолком и с
  // ограниченным ускорением — без рывка на старте и с мягкой остановкой.
  const follow = (v, err, k, top, accel, dt) =>
    v + clamp(clamp(err * k, -top, top) - v, -accel * dt, accel * dt);

  const up = new T.Vector3(), fwd = new T.Vector3(), right = new T.Vector3(), basis = new T.Matrix4();
  const AXIS_X = new T.Vector3(1, 0, 0), AXIS_Z = new T.Vector3(0, 0, 1), spin = new T.Quaternion();

  function membrane(shader,flex) {
    shader.uniforms.flex = flex;
    shader.vertexShader = 'uniform float flex; attribute vec4 membrane; varying vec4 wing;\n'+
      shader.vertexShader.replace('#include <beginnormal_vertex>',`
        #include <beginnormal_vertex>
        objectNormal.x -= objectNormal.y*2.*position.x*flex;
      `).replace('#include <begin_vertex>',`
        #include <begin_vertex>
        wing = membrane;
        transformed.y += flex*position.x*position.x;
      `);
    shader.fragmentShader = 'varying vec4 wing;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',`
        #include <color_fragment>
        float radius = wing.y;
        vec2 p = wing.zw;
        float angle = atan(p.y,p.x+.015)+.09*sin(4.*p.x);
        float branches = abs(sin(17.*angle + 1.8*p.x));
        float vein = 1.-smoothstep(.0,.075+fwidth(branches),branches);
        float fleck = fract(52.982*fract(dot(floor(p*480.),vec2(.06711,.00584))));
        #ifdef FILM
          float cells = abs(sin(46.*p.x+sin(54.*p.y)));
          float grid = 1.-smoothstep(.01,.12+fwidth(cells),cells);
          diffuseColor.rgb *= vec3(.73,.96,1.)*(1.-.52*vein-.19*grid);
          diffuseColor.a = min(1.,diffuseColor.a+.4*vein+.15*grid);
          diffuseColor.rgb *= 1.-.73*smoothstep(.945,.99,radius);
        #else
          float fringe = smoothstep(.78,.89,radius+.035*sin(wing.x*100.53));
          vec2 offset = vec2(fract(wing.x*16.)-.5,(radius-.91)*4.);
          float spot = 1.-smoothstep(.115,.19,length(offset));
          #ifdef USE_MAP
            diffuseColor.rgb *= 1.-.20*vein-.14*fringe;
          #else
            vec3 ink = vec3(.021,.013,.028);
            diffuseColor.rgb *= (.64+.50*smoothstep(.05,.46,p.x))*(.87+.22*fleck);
            diffuseColor.rgb = mix(diffuseColor.rgb,ink,.68*vein);
            diffuseColor.rgb = mix(diffuseColor.rgb,ink,fringe);
            diffuseColor.rgb = mix(diffuseColor.rgb,vec3(1.,.88,.59),spot);
          #endif
        #endif
      `);
  }

  class Insect {
    constructor(model, kind, size) {
      this.model = model;
      this.root = model.root;
      this.parts = model.parts;
      this.wingMaterials = [];
      model.root.traverse(mesh => {
        if (!mesh.isMesh || !mesh.geometry.attributes.membrane) return;
        const material = mesh.material = mesh.material.clone();
        this.wingMaterials.push(material);
        const flex = mesh.parent.userData.flex || {value:0};
        mesh.parent.userData.flex = flex;
        material.side = T.DoubleSide;
        material.defines = {...material.defines};
        if (mesh.userData.film) {
          material.defines.FILM = 1;
          material.transparent = true;
          material.opacity = material.map ? .82 : .54;
          material.depthWrite = false;
        }
        material.onBeforeCompile = shader => membrane(shader,flex);
      });
      // Штатные материалы у моделей общие, а дымка у каждого своя (mist):
      // свои копии. Материал с рисунком и так свой у экземпляра.
      this.ownMaterials = [];
      this.tints = [];
      const copies = new Map();
      model.root.traverse(mesh => {
        if (!mesh.isMesh) return;
        let material = mesh.material;
        if (!this.wingMaterials.includes(material) && !material.map) {
          if (!copies.has(material)) { copies.set(material, material.clone()); this.ownMaterials.push(copies.get(material)); }
          material = mesh.material = copies.get(material);
        }
        if (material.emissive && !this.tints.some(x => x.material === material))
          this.tints.push({ material, color: material.color.clone(), emissive: material.emissive.clone() });
      });
      this.misted = 0;
      this.mistColor = new T.Color();
      this.kind = kind;
      this.profile = profiles[kind];
      this.scale = this.profile.size * grow(size);
      this.seed = Math.random() * 100;
      this.x = this.y = 0;
      this.z = Z_MID;
      this.heading = Math.random() * TAU;
      this.speed = 0;
      this.vx = this.vy = this.vz = 0;       // скорость по пути, без покачиваний
      this.pose = 0;                         // 1 — показывает зрителю спинку (прилёт)
      this.settled = 0;                      // 1 — сидит на цветке или замер в позе
      this.guide = null;                     // подлёт к цели: к объективу или к цветку
      this.low = -Infinity;                  // ниже земли цели не выбирает
      this.reel = 0;                         // тяга обратно в кадр, 0…1
      this.bank = 0;
      this.phase = Math.random() * TAU;      // фаза взмаха
      this.power = 1;                        // размах взмаха: в планировании падает
      this.aim = [0, 0];
      this.aimUntil = 0;
      this.glideAt = 2 + Math.random() * 4;
      this.glideUntil = 0;
      this.hover = false;
      this.hoverUntil = 0;
      this.awayX = this.awayY = 0;           // куда отвернуть от соседей (считает update)
      // Полный проход слоя туда и обратно — полторы-две с половиной минуты.
      this.laneRate = TAU / (90 + Math.random() * 60);
      this.lanePhase = Math.random() * TAU;
      this.last = -1;
    }

    lane(t) { return depthAt(Math.cos(this.lanePhase + t * this.laneRate)); }

    // Половина кадра на своей глубине, за вычетом собственного размаха.
    box(camera, size) {
      const halfH = (camera.position.z - this.z) / camera.projectionMatrix.elements[5];
      this.halfW = halfH * camera.aspect;
      this.halfH = halfH;
      this.mx = Math.max(0.4, this.halfW - size);
      this.my = Math.max(0.4, halfH - size);
      const floor = camera.userData.floor;
      this.low = floor === undefined ? -Infinity : floor + size * 0.6 - camera.position.y;
    }

    // Новая цель: подальше от нынешнего места, чтобы не топтаться, и от
    // остальных — и от них самих, и от мест, куда они летят. Иначе все
    // дороги ведут через середину кадра и насекомые сбиваются там в кучу.
    pick(t, others) {
      let best = -Infinity;
      for (let i = 0; i < 8; i++) {
        const x = (Math.random() * 2 - 1) * this.mx * 0.92;
        const y = Math.max(this.low, (Math.random() * 2 - 1) * this.my * 0.88);
        let room = 9;
        for (const o of others) {
          if (o === this) continue;
          room = Math.min(room, Math.hypot(x - o.x, y - o.y), Math.hypot(x - o.aim[0], y - o.aim[1]));
        }
        const score = room + 0.35 * Math.min(8, Math.hypot(x - this.x, y - this.y));
        if (score > best) { best = score; this.aim = [x, y]; }
      }
      this.aimUntil = t + 5 + Math.random() * 5;
    }

    // Появление: instant — сразу в кадре, на свободном месте (экран только
    // открыли); иначе влетает из-за бокового края.
    launch(camera, others, t, instant) {
      this.settled = 0;
      this.pose = 0;
      this.guide = null;
      this.vx = this.vy = this.vz = 0;
      this.passAt = null;
      this.approach = 0;
      // Самый свободный слой глубины.
      let best = -Infinity;
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * TAU, z = depthAt(Math.cos(a));
        let score = Z_HALF;
        for (const o of others) score = Math.min(score, Math.abs(z - o.z));
        score += 0.25 * Z_HALF * Math.cos(a);
        if (score > best) { best = score; this.lanePhase = a - t * this.laneRate; }
      }
      this.z = this.lane(t);
      this.box(camera, this.scale);
      best = -Infinity;
      for (let i = 0; i < 12; i++) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const x = instant ? (Math.random() * 2 - 1) * this.mx : side * (this.halfW + this.scale * 1.3);
        const y = (Math.random() * 2 - 1) * this.my * 0.9;
        let score = 99;
        for (const o of others) score = Math.min(score, Math.hypot(x - o.x, y - o.y) + Math.abs(this.z - o.z) * 0.5);
        if (score > best) { best = score; this.x = x; this.y = y; }
      }
      if (!instant) this.heading = this.x > 0 ? PI : 0;
      this.speed = this.profile.speed * 0.6;
      this.pick(t, others);
      this.last = t;
      this.place(t, camera);
    }

    fly(t, dt, camera, size, others) {
      const p = this.profile, style = p.style;
      // A passing insect arcs towards the lens and then drifts back into its
      // lane. Actual uploads and landings always take priority.
      const progress = this.passAt == null ? 0 : clamp((t-this.passAt)/9,0,1);
      const near = this.approach = Math.sin(progress*PI)**2;
      this.box(camera, size);
      this.pose += ((this.arrival ? 1 : 0) - this.pose) * (1 - Math.exp(-1.6 * dt));
      if (this.arrival || this.rest) return this.steer(t, dt, camera, size);
      this.guide = null;
      this.settled = 0;
      // Глубина идёт за своим слоем (или за дугой пролёта к объективу) с
      // ограниченной скоростью: после позы у объектива или после цветка
      // насекомое уходит вглубь плавно, а не отпрыгивает.
      const normalZ = this.lane(t)*(1-near)+near*8.6;
      this.vz = follow(this.vz, normalZ - this.z, 1.1, 4.2, 3, dt);
      this.z += this.vz * dt;
      const out = Math.abs(this.x) > this.mx || Math.abs(this.y - camera.position.y) > this.my;
      const ax = this.aim[0] - this.x, ay = this.aim[1] + camera.position.y - this.y, far = Math.hypot(ax, ay);
      // Цель, выбранная в глубине, где кадр шире, при подлёте к зрителю
      // может оказаться за краем: тогда новая.
      if (t > this.aimUntil || far < 0.7 || Math.abs(this.aim[0]) > this.mx || this.aim[1] > this.my || this.aim[1] < Math.max(this.low, -this.my) - 1e-3) {
        this.pick(t, others);
        if (style === 'dart' && !this.hover) { this.hover = true; this.hoverUntil = t + 0.9 + Math.random() * 1.8; }
      }
      // Курс — к цели, с поправкой от соседей: встречные расходятся заранее.
      const k = out ? 0 : 1.6;
      let want = Math.atan2(ay / (far || 1) + this.awayY * k, ax / (far || 1) + this.awayX * k);
      let pace = p.speed, turn = p.turn, rate = p.rate;
      this.power += (1 - this.power) * (1 - Math.exp(-6 * dt));
      if (style === 'flutter') {
        // Планирование: крылья замирают приподнятыми, бабочка скользит.
        if (t > this.glideAt) { this.glideUntil = t + 0.35 + Math.random() * 0.5; this.glideAt = this.glideUntil + 1.5 + Math.random() * 4.5; }
        const gliding = t < this.glideUntil;
        if (gliding) { rate = 0; this.power += (0.25 - this.power) * (1 - Math.exp(-14 * dt)); pace *= 1.15; }
        else rate *= 0.85 + 0.3 * Math.sin(t * 0.9 + this.seed);
        if (!out) want += 0.75 * Math.sin(t * 1.7 + this.seed) + 0.35 * Math.sin(t * 4.3 + this.seed * 2);
        pace *= 0.8 + 0.25 * Math.sin(this.phase);
      } else if (style === 'dart') {
        if (this.hover) {
          pace = 0;
          turn *= 0.5;
          if (t > this.hoverUntil) this.hover = false;
        }
      } else if (style === 'buzz') {
        if (!out) want += 0.9 * Math.sin(t * 2.3 + this.seed);
        pace *= 0.85 + 0.2 * Math.sin(t * 3.1 + this.seed);
      } else if (!out) want += 0.4 * Math.sin(t * 0.9 + this.seed);

      // Над землёй отворачивает вверх заранее, а не упирается в неё.
      const above = this.y - camera.position.y - this.low;
      if (above < 1.5) want += wrap(PI / 2 - want) * ease(clamp(1 - above / 1.5, 0, 1));
      if (near>.01) {
        const toCenter = Math.atan2(camera.position.y+.45-this.y, camera.position.x-this.x);
        const farFromLens = clamp(Math.hypot(this.x-camera.position.x,this.y)-.5,0,1);
        want += wrap(toCenter-want)*near*farFromLens;
        pace *= 1-.71*near;
      }
      const diff = wrap(want - this.heading), step = clamp(diff, -turn * dt, turn * dt);
      this.heading = wrap(this.heading + step);
      // Стрекоза срывается с места и тормозит резко, остальные — плавно.
      const grip = style === 'dart' ? (pace ? 9 : 5) : 2.5;
      this.speed += (pace * (Math.abs(diff) > 1.2 ? 0.55 : 1) - this.speed) * (1 - Math.exp(-grip * dt));
      this.x += Math.cos(this.heading) * this.speed * dt;
      this.y += Math.sin(this.heading) * this.speed * dt;
      // Далеко за кадр не улетает никто: из-за края мягко тянет обратно
      // (край и сам сужается, когда насекомое летит к объективу). Тяга
      // набирает силу за секунду — взлетевший с цветка у края не дёрнется.
      const fx = this.halfW + size * 2, fy = this.halfH + size * 2;
      const ox = Math.abs(this.x) - fx, oy = Math.abs(this.y - camera.position.y) - fy;
      this.reel = ox > 0 || oy > 0 ? Math.min(1, this.reel + dt) : 0;
      const pull = (1 - Math.exp(-3 * dt)) * ease(this.reel);
      if (ox > 0) this.x -= Math.sign(this.x) * ox * pull;
      if (oy > 0) this.y -= Math.sign(this.y - camera.position.y) * oy * pull;
      this.bank += (clamp(-step / Math.max(dt, 1e-4) * 0.22, -0.6, 0.6) - this.bank) * (1 - Math.exp(-5 * dt));
      this.phase += rate * dt;
      this.vx = Math.cos(this.heading) * this.speed;
      this.vy = Math.sin(this.heading) * this.speed;
    }

    // Подлёт к цели: новый рисунок — к объективу показать себя, посадка — на
    // цветок. Скорость набирается и гаснет плавно, курс поворачивает за ней.
    // У цели насекомое замирает (на цветке — складывает крылья), потом так
    // же плавно возвращается в обычный полёт.
    steer(t, dt, camera, size) {
      const p = this.profile, resting = !!this.rest, key = this.rest || this.arrival;
      if (!this.guide || this.guide.key !== key) {
        this.guide = { key, start: t, touch: null, last: null, lift: null };
        // Прилёт начинается из-за бокового края кадра на своей глубине.
        if (!resting && t - this.arrival < 0.1) {
          const side = this.x < camera.position.x ? -1 : 1;
          this.x = camera.position.x + side * (this.halfW + size * 1.3);
          this.heading = side > 0 ? PI : 0;
          this.vx = this.vy = this.vz = 0;
        }
      }
      const g = this.guide;
      const tx = resting ? this.rest.x : camera.position.x;
      const ty = resting ? this.rest.y : camera.position.y + 0.35;
      const tz = resting ? this.rest.z : 7;
      // Цветок едет вместе с тропой: его скорость добавляем, иначе догоняли бы.
      const step = Math.max(dt, 1e-4), last = g.last;
      const tvx = last ? (tx - last[0]) / step : 0, tvy = last ? (ty - last[1]) / step : 0, tvz = last ? (tz - last[2]) / step : 0;
      g.last = [tx, ty, tz];
      const ex = tx - this.x, ey = ty - this.y, ez = tz - this.z, dist = Math.hypot(ex, ey, ez) || 1e-6;
      const top = resting ? 1.2 + p.speed : 6.5, s = Math.min(top, dist * 1.2);
      const ax = tvx + ex / dist * s - this.vx, ay = tvy + ey / dist * s - this.vy, az = tvz + ez / dist * s - this.vz;
      const most = (resting ? 3.5 : 5) * dt, need = Math.hypot(ax, ay, az), k = need > most ? most / need : 1;
      this.vx += ax * k; this.vy += ay * k; this.vz += az * k;
      this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;

      if (g.touch === null && dist < (resting ? 0.06 : 0.3)) g.touch = t;
      const hold = resting ? 3.5 : 2.6;      // сидит на цветке / позирует
      let settle = 0, done = false;
      if (g.touch !== null) {
        const since = t - g.touch;
        settle = ease(clamp(since / 0.6, 0, 1)) * ease(clamp((hold + 0.5 - since) / 0.5, 0, 1));
        done = since >= hold + 0.5;
      } else done = t - g.start > (resting ? 9 : 12);   // не долетел — летит дальше

      // Курс — за скоростью. Сидя не вертится, перед взлётом смотрит вверх.
      let want = null;
      if (resting && g.touch !== null) {
        if (t - g.touch > hold - 0.4) want = g.lift === null ? (g.lift = PI / 2 + (Math.random() - 0.5) * 1.4) : g.lift;
      } else if (Math.hypot(this.vx - tvx, this.vy - tvy) > 0.3) want = Math.atan2(this.vy - tvy, this.vx - tvx);
      if (want !== null) this.heading = wrap(this.heading + clamp(wrap(want - this.heading), -p.turn * dt, p.turn * dt));
      this.bank *= Math.exp(-3 * dt);
      this.settled = settle;
      this.phase += p.rate * dt * (1 - 0.94 * settle);
      this.power = 1 - 0.91 * settle;
      if (done) {
        // Дальше обычный полёт — с той же скоростью вдоль курса.
        this.speed = Math.max(0, this.vx * Math.cos(this.heading) + this.vy * Math.sin(this.heading));
        this.rest = this.arrival = this.guide = null;
        this.aimUntil = 0;
      }
    }

    // Поза в сцене: место, наклон, взмах.
    place(t, camera) {
      const p = this.profile, style = p.style, s = this.root.scale.x || this.scale;
      const beat = Math.sin(this.phase);
      let bob = 0, pitch = 0;
      if (style === 'flutter') { bob = 0.16 * this.power * Math.sin(this.phase - 1.3); pitch = 0.16 * this.power * beat; }
      else if (style === 'buzz') { bob = 0.1 * Math.sin(t * 5 + this.seed); pitch = -0.38; }
      else if (style === 'dart') bob = this.hover ? 0.05 * Math.sin(t * 7 + this.seed) : 0;
      else { bob = 0.06 * Math.sin(t * 3 + this.seed); pitch = -0.18; }
      this.root.position.set(this.x, this.y + bob * s, this.z);
      // Спинка смотрит на зрителя и немного вверх, нос — по курсу.
      // Прилёт и пролёт разворачивают спинку к зрителю, посадка кладёт
      // насекомое на цветок; все переходы плавные (pose, approach, settled).
      const normalTilt = p.tilt-.24+.36*Math.sin(t*.84+this.seed);
      const flying = normalTilt+(1.32-normalTilt)*(this.approach || 0);
      const shown = flying+(1.36-flying)*this.pose;
      const tilt = this.rest ? shown*(1-this.settled) : shown;
      if (this.rest) {
        bob *= 1-this.settled;
        pitch *= 1-this.settled;
        this.root.position.y = this.y + bob*s;
      }
      up.set(0, Math.cos(tilt), Math.sin(tilt));
      // Turn continuously into the horizontal plane when alighting.
      const sin = Math.sin(this.heading);
      fwd.set(Math.cos(this.heading), sin*up.z, -sin*up.y);
      right.crossVectors(up, fwd);
      basis.makeBasis(right, up, fwd);
      this.root.quaternion.setFromRotationMatrix(basis);
      this.root.quaternion.multiply(spin.setFromAxisAngle(AXIS_Z, this.bank));
      if (pitch) this.root.quaternion.multiply(spin.setFromAxisAngle(AXIS_X, pitch));
      ForestModels.flap(this.kind, this.parts, this.phase, this.rest ? 1-this.settled : 1, this.power);
    }

    // Для витрины: крылья машут на месте (позу ставит SpacePreview.arrange).
    animate(t) {
      const p = this.profile;
      ForestModels.flap(this.kind, this.parts, t * (p.style === 'flutter' ? p.rate * 0.6 : p.rate), 1, 1);
    }

    // Дымка вдали (k 0…1, цвет — линейный, из trail.hazeAt): цвет
    // материала гаснет, а свечение тянется к цвету дымки — то же, что
    // смешать с ней освещённый цвет, без своего шейдера.
    mist(color, k) {
      if (!color) k = 0;
      const m = this.mistColor, same = !k || (Math.abs(m.r - color[0]) + Math.abs(m.g - color[1]) + Math.abs(m.b - color[2]) < 0.003);
      if (Math.abs(k - this.misted) < 0.004 && same) return;
      this.misted = k;
      if (k) m.fromArray(color);
      for (const tint of this.tints) {
        tint.material.color.copy(tint.color).multiplyScalar(1 - k);
        tint.material.emissive.copy(tint.emissive).lerp(this.mistColor, k);
      }
    }

    dispose() {
      for (const material of this.wingMaterials) material.dispose();
      for (const material of this.ownMaterials) material.dispose();
      this.model.dispose();
    }
  }

  function update(insects, camera, t, dt) {
    if (!insects.length) return;
    const aspect = camera.aspect;
    // Чуть меньше полного размера, а в людном лесу ещё мельче.
    const density = 0.85 * Math.min(1, aspect + 0.27, Math.sqrt(7 * aspect / insects.length));
    // Кто рядом на экране (глубина не важна — глаз её не различает), того
    // обходят: чем ближе сосед, тем сильнее поправка к курсу.
    for (const a of insects) a.awayX = a.awayY = 0;
    for (let i = 0; i < insects.length; i++) {
      const a = insects[i];
      for (let j = 0; j < i; j++) {
        const b = insects[j];
        const dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy) || 1e-4;
        const reach = (a.scale + b.scale) * density * 1.7;
        if (d >= reach) continue;
        const w = (1 - d / reach) / d;
        a.awayX += dx * w; a.awayY += dy * w;
        b.awayX -= dx * w; b.awayY -= dy * w;
      }
    }
    for (const a of insects) {
      a.fly(t, dt, camera, a.scale * density, insects);
      a.root.scale.setScalar(a.scale * density);
    }
    // Насекомые друг друга не толкают, но и не слипаются: сошедшиеся на
    // близкой глубине мягко расходятся в стороны.
    const soft = 1 - Math.exp(-3 * dt);
    for (let i = 0; i < insects.length; i++) {
      const a = insects[i];
      for (let j = 0; j < i; j++) {
        const b = insects[j];
        // По глубине и по посадке толчок нарастает и гаснет плавно: включись
        // он сразу на полную, разошлись бы рывком.
        const depth = clamp(2.5 - Math.abs(a.z - b.z), 0, 1);
        if (!depth) continue;
        const dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy) || 1e-4;
        const min = (a.root.scale.x + b.root.scale.x) * 0.9;
        if (d >= min) continue;
        const push = (min - d) * 0.5 * soft * depth;
        const pa = a.rest ? 1 - a.settled : 1, pb = b.rest ? 1 - b.settled : 1;
        a.x += dx / d * push * pa; a.y += dy / d * push * pa;
        b.x -= dx / d * push * pb; b.y -= dy / d * push * pb;
      }
    }
    for (const a of insects) {
      if (camera.userData.floor !== undefined) a.y = Math.max(a.y,camera.userData.floor);
      a.place(t, camera);
    }
  }

  function create(info, texture, size, done) {
    if (texture) {
      texture.encoding = T.sRGBEncoding;
      texture.flipY = true;
    }
    done(new Insect(SpaceModels.create(info.name, texture), info.name, size));
  }

  window.ForestFlight = { create, update, grow, profiles, Z_MID, Z_HALF, Z_NEAR, Z_FAR };
})();
