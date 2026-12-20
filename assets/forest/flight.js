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
  const Z_MID = -2, Z_HALF = 5.5;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  // «Размер» с листа (0.5–1.5) меняет насекомое не больше чем на треть:
  // вблизи камеры оно и так крупное, втрое большая бабочка закрыла бы пол-леса.
  const grow = size => 1 + (clamp(size || 1, 0.5, 1.5) - 1) * 0.6;
  const wrap = a => { a = (a + PI) % TAU; return (a < 0 ? a + TAU : a) - PI; };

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
      this.kind = kind;
      this.profile = profiles[kind];
      this.scale = this.profile.size * grow(size);
      this.seed = Math.random() * 100;
      this.x = this.y = 0;
      this.z = Z_MID;
      this.heading = Math.random() * TAU;
      this.speed = 0;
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

    lane(t) { return Z_MID + Z_HALF * Math.cos(this.lanePhase + t * this.laneRate); }

    // Половина кадра на своей глубине, за вычетом собственного размаха.
    box(camera, size) {
      const halfH = (camera.position.z - this.z) / camera.projectionMatrix.elements[5];
      this.halfW = halfH * camera.aspect;
      this.halfH = halfH;
      this.mx = Math.max(0.4, this.halfW - size);
      this.my = Math.max(0.4, halfH - size);
    }

    // Новая цель: подальше от нынешнего места, чтобы не топтаться, и от
    // остальных — и от них самих, и от мест, куда они летят. Иначе все
    // дороги ведут через середину кадра и насекомые сбиваются там в кучу.
    pick(t, others) {
      let best = -Infinity;
      for (let i = 0; i < 8; i++) {
        const x = (Math.random() * 2 - 1) * this.mx * 0.92, y = (Math.random() * 2 - 1) * this.my * 0.88;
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
      this.passAt = null;
      this.approach = 0;
      // Самый свободный слой глубины.
      let best = -Infinity;
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * TAU, z = Z_MID + Z_HALF * Math.cos(a);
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
      const normalZ = this.lane(t)*(1-near)+near*8.6;
      if (!this.rest && !this.arrival) this.z += (normalZ-this.z)*(1-Math.exp(-dt*1.35));
      this.box(camera, size);
      this.settled = 0;
      if (this.arrival || this.rest) {
        const target = this.rest || {x:camera.position.x,y:.35,z:7,until:this.arrival+6};
        const remaining = target.until-t;
        const blend = 1-Math.exp(-dt*(this.rest ? 3.2 : 1.05));
        this.heading = wrap(this.heading+wrap(Math.atan2(target.y-this.y,target.x-this.x)-this.heading)*blend);
        this.x += (target.x-this.x)*blend;
        this.y += (target.y-this.y)*blend;
        this.z += (target.z-this.z)*blend;
        this.bank *= 1-blend;
        this.settled = clamp((3.5-remaining)*1.5,0,1)*clamp(remaining*2,0,1);
        this.phase += p.rate*dt*(1-.94*this.settled);
        this.power = 1-.91*this.settled;
        if (remaining<=0) { this.arrival = null; this.rest = null; }
        return;
      }
      const out = Math.abs(this.x) > this.mx || Math.abs(this.y - camera.position.y) > this.my;
      const ax = this.aim[0] - this.x, ay = this.aim[1] + camera.position.y - this.y, far = Math.hypot(ax, ay);
      if (t > this.aimUntil || far < 0.7) {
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
      // Далеко за кадр не улетает никто.
      const fx = this.halfW + size * 2, fy = this.halfH + size * 2;
      this.x = clamp(this.x, -fx, fx);
      this.y = camera.position.y + clamp(this.y - camera.position.y, -fy, fy);
      this.bank += (clamp(-step / Math.max(dt, 1e-4) * 0.22, -0.6, 0.6) - this.bank) * (1 - Math.exp(-5 * dt));
      this.phase += rate * dt;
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
      const normalTilt = p.tilt-.24+.36*Math.sin(t*.84+this.seed);
      const tilt = this.rest ? normalTilt*(1-this.settled) :
        this.arrival ? 1.36 : normalTilt+(1.32-normalTilt)*(this.approach || 0);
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

    dispose() {
      for (const material of this.wingMaterials) material.dispose();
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
    const ease = 1 - Math.exp(-3 * dt);
    for (let i = 0; i < insects.length; i++) {
      const a = insects[i];
      for (let j = 0; j < i; j++) {
        const b = insects[j];
        if (Math.abs(a.z - b.z) > 2.5) continue;
        const dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy) || 1e-4;
        const min = (a.root.scale.x + b.root.scale.x) * 0.9;
        if (d >= min) continue;
        const push = (min - d) * 0.5 * ease;
        if (!a.rest) { a.x += dx / d * push; a.y += dy / d * push; }
        if (!b.rest) { b.x -= dx / d * push; b.y -= dy / d * push; }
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

  window.ForestFlight = { create, update, grow, profiles, Z_MID, Z_HALF };
})();
