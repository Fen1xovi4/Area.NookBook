// Траектории, позы и выхлоп. Размер модели в покое равен двум единицам.
(function () {
  'use strict';
  const T = THREE;
  const profiles = {
    nova:       { size: 1.22, pace: 0.235, climb: 1.48, jet: 0.19 },
    shuttle:    { size: 1.42, pace: 0.185, climb: 1.18, jet: 0.105 },
    orbiter:    { size: 1.46, pace: 0.064, climb: 0.43 },
    saucer:     { size: 1.20, pace: 0.155, climb: 1.24 },
    station:    { size: 1.36, pace: 0.042, climb: 0.30 }
  };

  // Все частицы одной струи рисуются одним вызовом. Ширина в пикселях
  // зависит от расстояния до камеры и размера сопла, как у самой модели.
  const sparks = new T.BufferGeometry();
  const seeds = [];
  for (let i = 0; i < 38; i++) seeds.push(i / 38, Math.sin(i * 42.37), Math.cos(i * 77.29));
  sparks.setAttribute('position', new T.Float32BufferAttribute(seeds, 3));
  function exhaust(socket, name, radius, time) {
    const warm = name === 'nova';
    const material = new T.ShaderMaterial({
      uniforms: {
        time, radius: { value: radius }, height: { value: 1 },
        tint: { value: new T.Color(warm ? 0xff6816 : 0x10caff) }
      },
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      vertexShader: `
        uniform float time, radius, height;
        varying float life, spark;
        void main() {
          life = fract(position.x + time * 1.8);
          spark = step(0.68, position.x);
          float d = life * (4.1 + spark * 3.7);
          vec3 pos = radius * vec3(position.yz * (0.18 + spark * life * 1.4), -d);
          vec4 view = modelViewMatrix * vec4(pos, 1.);
          float pixels = length(modelViewMatrix[0].xyz) * height * projectionMatrix[1][1] / max(0.1, -view.z);
          gl_PointSize = max(1., pixels * radius * mix(1.9 - life, 0.16, spark));
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        uniform vec3 tint;
        varying float life, spark;
        void main() {
          float r = length(gl_PointCoord * 2. - 1.);
          float glow = (1. - smoothstep(0., 1., r)) * (1. - life);
          vec3 color = mix(tint, vec3(1.), 0.56 * glow);
          gl_FragColor = vec4(color, glow * glow * mix(0.32, 1., spark));
        }`
    });
    const jet = new T.Points(sparks, material);
    jet.frustumCulled = false;
    jet.onBeforeRender = renderer => { material.uniforms.height.value = renderer.domElement.height; };
    socket.add(jet);
    return material;
  }

  // Уже снятые первые три листа привязаны к старым glTF. Планарную
  // развёртку готовим один раз, позы и движение берём из новой коллекции.
  const oldModels = new Map();
  function legacy(info, texture, done) {
    if (!oldModels.has(info.name)) {
      oldModels.set(info.name, new Promise(resolve => {
        const spec = { url: info.model, length: info.length, frame: info.frame };
        FishGLB.load([spec], () => {
          if (!spec.gltf) return resolve(null);
          const pivot = new T.Group();
          pivot.scale.setScalar(spec.info.scale);
          pivot.quaternion.copy(spec.info.quat);
          pivot.add(spec.gltf.scene);
          const root = new T.Group();
          root.add(pivot);
          root.traverse(o => {
            if (o.isMesh && !o.geometry.attributes.normal) o.geometry.computeVertexNormals();
          });
          PaintedUV.applyPlanar(root, info.projection);
          resolve(root);
        });
      }));
    }
    oldModels.get(info.name).then(template => {
      if (!template) {
        oldModels.delete(info.name);
        texture.dispose();
        return done(null);
      }
      const root = template.clone(true);
      const paint = new T.MeshStandardMaterial({ map: texture, roughness: 0.58, side: T.DoubleSide });
      root.traverse(o => { if (o.isMesh) o.material = paint; });
      done({ root, parts: {}, update() {}, dispose() { paint.dispose(); texture.dispose(); } });
    });
  }

  // Глубина сцены: у каждой модели свой «слой», который медленно ходит
  // от переднего плана к дальнему и обратно. Камера стоит на z = 15.5.
  const Z_MID = -8.5, Z_HALF = 11, SWING = 2.2, SHIFT = 6;
  // Верх процедурной планеты (центр [0, -44, -20], радиус 42) на глубине z.
  const ground = z => -44 + Math.sqrt(Math.max(0, 1764 - (z + 20) * (z + 20)));

  const target = new T.Vector3(), ahead = new T.Vector3();
  class Ship {
    constructor(model, kind, size, legacySheet) {
      this.model = model;
      this.root = model.root;
      this.kind = kind;
      this.profile = profiles[kind];
      this.scale = (legacySheet ? 1 : this.profile.size) * (size || 1);
      this.phase = Math.random() * Math.PI * 2;
      this.rate = this.profile.pace * (0.88 + Math.random() * 0.24);
      this.direction = Math.random() < 0.5 ? -1 : 1;
      this.legacySheet = legacySheet;
      // Полный проход слоя туда и обратно занимает 75–120 секунд.
      this.laneRate = 2 * Math.PI / (75 + Math.random() * 45);
      this.lanePhase = Math.random() * Math.PI * 2;
      this.depth = Z_MID;
      this.shift = 0;   // уход по глубине при встрече с другой моделью
      this.screen = new T.Vector2();
      this.time = { value: 0 };
      this.jets = [model.parts.jet1, model.parts.jet2].filter(Boolean)
        .map(socket => exhaust(socket, kind, this.profile.jet, this.time));
    }

    lane(t) { return Z_MID + Z_HALF * Math.cos(this.lanePhase + t * this.laneRate); }

    // Эллипс вокруг своего слоя; петля разворота проходит внутри кадра.
    // Дальние слои шире: на экране размах тот же, что у ближних.
    point(u, camera, out) {
      const phase = this.phase, e = camera.projectionMatrix.elements;
      // На телефоне сокращаем качание по глубине, иначе почти весь полёт
      // зритель будет видеть корабль с носа или со стороны двигателей.
      const z = this.depth + SWING * Math.min(1, camera.aspect * camera.aspect) * Math.cos(u);
      const half = (camera.position.z - z) / e[5];
      const laneHalf = (camera.position.z - this.depth) / e[5];
      const radius = Math.max(0.55, 0.87 * laneHalf * camera.aspect - this.scale * 1.1);
      const climb = this.profile.climb * Math.sin(u * 1.87 + phase) * half / 5.95;
      const y = camera.position.y + 0.38 * Math.sin(phase) * half + climb;
      return out.set(this.direction * radius * Math.sin(u),
        Math.max(y, ground(z) + this.scale * 1.2), z);
    }

    // Новая модель занимает самый свободный слой глубины (первая — ближний),
    // а внутри него — место, где не перекрывает уже видимые рисунки.
    launch(camera, others, t) {
      this.shift = 0;
      let best = -Infinity, lane = 0;
      for (let i = 0; i < 12; i++) {
        const a = (i + Math.random() * 0.5) * Math.PI / 6;
        const z = Z_MID + Z_HALF * Math.cos(a);
        let score = Z_HALF;
        for (const other of others) score = Math.min(score, Math.abs(z - other.depth));
        score += 0.3 * Z_HALF * Math.cos(a);
        if (score > best) { best = score; lane = a; }
      }
      this.lanePhase = lane - t * this.laneRate;
      this.depth = this.lane(t);
      best = -Infinity;
      for (let i = 0; i < 10; i++) {
        const u = (Math.random() - 0.5) * 2.45;
        this.point(u, camera, target).project(camera);
        let score = 2;
        for (const other of others) {
          ahead.copy(other.root.position).project(camera);
          score = Math.min(score, Math.hypot((target.x - ahead.x) * camera.aspect, target.y - ahead.y));
        }
        if (score > best) { best = score; this.start = u - t * this.rate; }
      }
      this.fly(t, camera);
    }

    fly(t, camera) {
      const u = this.start + t * this.rate;
      const obj = this.root, kind = this.kind;
      this.depth = Math.min(Z_MID + Z_HALF, this.lane(t) + this.shift);
      this.point(u, camera, obj.position);
      const wave = Math.sin(t * 0.71 + this.phase);
      if (kind === 'nova' || kind === 'shuttle') {
        this.point(u + 0.018, camera, ahead);
        ahead.sub(obj.position);
        const side = ahead.x / Math.max(0.001, ahead.length());
        obj.lookAt(ahead.add(obj.position));
        // На вираже показываем верх крыльев, где находится раскраска.
        obj.rotateZ(side * ((kind === 'shuttle' ? 0.89 : 0.21) + wave * 0.13));
      } else {
        // Спутник, тарелка и станция редко отворачиваются от зрителя.
        obj.lookAt(camera.position);
        if (kind === 'orbiter' && this.legacySheet) obj.rotateX(1.17);
        else obj.rotateX(kind === 'saucer' ? 0.33 : 0.11);
        obj.rotateY((kind === 'station' ? 0.81 : 0) + wave * 0.42);
        obj.rotateZ(0.19 * Math.cos(t * 0.52 + this.phase));
      }
      if (kind === 'shuttle' && this.model.turn) this.model.turn();
      this.animate(t);
    }

    // Фото пилота в иллюминаторе; у старых glTF-кораблей окна под него нет.
    face(photo) {
      if (this.model.face) this.model.face(photo);
      else if (photo) photo.dispose();
    }

    // Имя корабля — табличка под моделью. Это спрайт в сцене, а не часть
    // модели: модель крутится, а подпись должна стоять ровно.
    name(text) {
      if (this.tag) {
        if (this.tag.parent) this.tag.parent.remove(this.tag);
        this.tag.material.map.dispose();
        this.tag.material.dispose();
        this.tag = null;
      }
      if (!text) return;
      const c = document.createElement('canvas');
      c.width = 512; c.height = 112;
      const ctx = c.getContext('2d');
      let size = 64;
      do { ctx.font = '600 ' + size + 'px "Segoe UI", system-ui, sans-serif'; size -= 4; }
      while (ctx.measureText(text).width > 452 && size > 24);
      const w = Math.min(500, ctx.measureText(text).width + 56), x = (512 - w) / 2;
      ctx.fillStyle = 'rgba(5, 19, 41, 0.72)';
      ctx.beginPath();
      ctx.moveTo(x + 50, 6); ctx.arcTo(x + w, 6, x + w, 106, 50); ctx.arcTo(x + w, 106, x, 106, 50);
      ctx.arcTo(x, 106, x, 6, 50); ctx.arcTo(x, 6, x + w, 6, 50);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, 256, 60);
      const map = new T.CanvasTexture(c);
      map.encoding = T.sRGBEncoding;
      this.tag = new T.Sprite(new T.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
    }

    animate(t) {
      this.time.value = t + this.phase;
      this.model.update(this.time.value);
    }

    dispose() {
      this.name(null);
      this.jets.forEach(m => m.dispose());
      this.model.dispose();
    }
  }

  // На экране модели друг друга не толкают. Если две сходятся в кадре на
  // близкой глубине, одна плавно уходит на передний план, другая — вглубь,
  // и они расходятся одна за другой. Потом сдвиг медленно отпускается.
  function update(ships, camera, t, dt) {
    if (!ships.length) return;
    const aspect = camera.aspect;
    // Модели чуть меньше своего полного размера, а в людном космосе ещё мельче.
    const density = 0.85 * Math.min(1, aspect + 0.27, Math.sqrt(6 * aspect / ships.length));
    const release = Math.exp(-0.3 * dt), step = 1 - Math.exp(-5 * dt);
    for (const ship of ships) {
      ship.shift *= release;
      ship.fly(t, camera);
      ship.root.scale.setScalar(ship.scale * density);
      const p = ship.root.position;
      const half = (camera.position.z - p.z) / camera.projectionMatrix.elements[5];
      ship.radius = ship.root.scale.x / half;
      // Край кадра: модель целиком остаётся на экране.
      const x = Math.max(0, aspect - ship.radius) * half, y = Math.max(0, 1 - ship.radius) * half;
      p.x = T.MathUtils.clamp(p.x, -x, x);
      p.y = camera.position.y + T.MathUtils.clamp(p.y - camera.position.y, -y, y);
      ship.screen.set(p.x, p.y - camera.position.y).divideScalar(half);
      if (ship.tag) {
        const s = ship.root.scale.x;
        if (ship.tag.parent !== ship.root.parent && ship.root.parent) ship.root.parent.add(ship.tag);
        ship.tag.position.set(p.x, p.y - s * 1.12, p.z);
        ship.tag.scale.set(s * 1.8, s * 0.39, 1);
      }
    }
    for (const ship of ships) ship.want = 0;
    for (let i = 0; i < ships.length; i++) {
      const a = ships[i];
      for (let j = 0; j < i; j++) {
        // Начинаем расходиться заранее, пока силуэты ещё не соприкоснулись.
        const b = ships[j], min = (a.radius + b.radius) * 2.2;
        const d = a.screen.distanceTo(b.screen);
        if (d >= min) continue;
        const reach = (a.root.scale.x + b.root.scale.x) * 1.5;
        const gap = a.root.position.z - b.root.position.z;
        if (Math.abs(gap) >= reach) continue;
        const move = (gap >= 0 ? 1 : -1) * (reach - Math.abs(gap)) * Math.min(1, 2 * (1 - d / min)) * step;
        a.want += move;
        b.want -= move;
      }
    }
    // Не быстрее 4 единиц в секунду: без скачков размера.
    const limit = 4 * dt;
    for (const ship of ships) {
      ship.shift = T.MathUtils.clamp(ship.shift + T.MathUtils.clamp(ship.want, -limit, limit), -SHIFT, SHIFT);
    }
  }

  function create(info, texture, size, done) {
    if (texture) {
      texture.encoding = T.sRGBEncoding;
      texture.flipY = true;
    }
    const kind = SpaceModels.stock(info.name);
    if (info.legacy && texture) {
      legacy(info, texture, model => done(model && new Ship(model, kind, size, true)));
    } else {
      done(new Ship(SpaceModels.create(kind, texture), kind, size, false));
    }
  }
  window.SpaceFlight = { create, update };
})();
