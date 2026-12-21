// Как динозавры ходят по долине.
//
// 1. Поле. Ходить можно там, где землю видно в кадре (frame считает трапецию
//    по камере), кроме препятствий из DinoLand.
// 2. Дорога. От динозавра по сетке (клетка 0.5) разливается «волна»: клетка
//    проходима, если до препятствия дальше радиуса тела, а другие динозавры
//    считаются временными препятствиями. Цель выбирается только там, куда
//    волна дошла, — значит, дорога к ней есть. Потом путь спрямляется.
// 3. Шаг. Динозавр идёт только туда, куда смотрит, и поворачивает не быстрее
//    своей скорости поворота; перед встречным притормаживает и отворачивает.
// 4. Страховка. Тело — три круга вдоль хребта. После каждого шага круги
//    выталкиваются друг из друга, из препятствий и из-за края поля (settle),
//    так что пройти насквозь нельзя, даже если дорога подвела.
// 5. Ноги. Стопа стоит на земле в одной точке, пока тело идёт над ней, и
//    переступает, когда отстала на полшага; ставит её обратная кинематика
//    (DinoModels.reach). Пары ног шагают по очереди.
(function () {
  'use strict';
  const T = THREE, PI = Math.PI, TAU = 2 * PI;
  const Land = DinoLand;

  // size — половина длины в сцене (модель в покое длиной 2), speed — шаг в
  // единицах сцены в секунду, turn — поворот, рад/с, graze — наклон головы
  // к земле, voice — как часто подаёт голос.
  const profiles = {
    trex:          { size: 2.5, speed: 1.6, turn: 1.3, meat: true, graze: 0.5, voice: 0.35 },
    raptor:        { size: 1.45, speed: 2.4, turn: 2.5, meat: true, graze: 0.55, voice: 0.3 },
    triceratops:   { size: 2.15, speed: 1.2, turn: 1.1, graze: 0.5, voice: 0.12 },
    stegosaurus:   { size: 2.15, speed: 1.05, turn: 1.0, graze: 0.45, voice: 0.1 },
    brachiosaurus: { size: 3.1, speed: 1.2, turn: 0.8, graze: 0.55, voice: 0.15 }
  };
  const RAD = 0.36, SPINE = [-0.6, 0, 0.6];   // круги тела в долях половины длины
  // «Размер» с листа (0.5–1.5) меняет динозавра не больше чем на треть:
  // великан в полтора роста не пролез бы между камнями.
  const grow = size => 1 + (Math.min(1.5, Math.max(0.5, size || 1)) - 1) * 0.6;

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const wrap = a => { a = (a + PI) % TAU; return (a < 0 ? a + TAU : a) - PI; };

  // ── поле ─────────────────────────────────────────────────────────────────
  const field = { see0: 20, seeZ: -1, near: 6, far: Land.Z_FAR + 0.5 };
  function frame(camera) {
    const e = camera.matrixWorld.elements, c = camera.position;   // столбцы: вправо, вверх, назад
    const fy = -e[9], fz = -e[10], uy = e[5], uz = e[6];
    const tanV = 1 / camera.projectionMatrix.elements[5], tanH = tanV * camera.aspect;
    // Глубина точки земли (0, 0, z) вдоль взгляда — линейна по z.
    field.see0 = (-c.y * fy - c.z * fz) * tanH;
    field.seeZ = fz * tanH;
    // Где нижний край кадра ложится на землю.
    const ry = fy - uy * tanV, rz = fz - uz * tanV;
    const low = ry < -1e-4 ? c.z + rz * (-c.y / ry) : Land.Z_NEAR;
    field.near = Math.min(Land.Z_NEAR - 1, low - 0.9);
  }
  const seen = z => field.see0 + field.seeZ * z;                      // полуширина кадра на земле
  const wide = z => Math.min(Land.X_HALF - 1, seen(z) - 0.5);         // полуширина поля
  // Сколько от точки до края поля (меньше нуля — снаружи).
  const edge = (x, z) => Math.min(wide(z) - Math.abs(x), z - field.far, field.near - z);
  const area = () => (wide(field.far) + wide(field.near)) * (field.near - field.far);

  // ── сетка дорог ──────────────────────────────────────────────────────────
  const CELL = 0.5;
  const COLS = Math.round(2 * Land.X_HALF / CELL), ROWS = Math.round((Land.Z_NEAR - Land.Z_FAR) / CELL);
  const N = COLS * ROWS;
  const cellX = i => -Land.X_HALF + (i + 0.5) * CELL, cellZ = j => Land.Z_FAR + (j + 0.5) * CELL;
  const colOf = x => clamp(Math.floor((x + Land.X_HALF) / CELL), 0, COLS - 1);
  const rowOf = z => clamp(Math.floor((z - Land.Z_FAR) / CELL), 0, ROWS - 1);
  const cellOf = (x, z) => rowOf(z) * COLS + colOf(x);
  const clear = new Float32Array(N);          // до ближайшего препятствия
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) clear[j * COLS + i] = Land.nearest(cellX(i), cellZ(j));
  const busy = new Uint8Array(N);             // занято другими динозаврами

  function stamp(dinos, self, margin) {
    busy.fill(0);
    // Зритель и пара шагов перед ним — тоже препятствие.
    if (self.viewer) {
      const z = self.viewer.z - 3, x = NatureTrail.path(z), r = margin + 2.6;
      if (z > Land.Z_FAR && z - r < Land.Z_NEAR) {
        for (let j = rowOf(z - r); j <= rowOf(z + r); j++) for (let i = colOf(x - r); i <= colOf(x + r); i++) {
          if (Math.hypot(cellX(i) - x, cellZ(j) - z) < r) busy[j * COLS + i] = 1;
        }
      }
    }
    for (const d of dinos) {
      if (d === self || d.state === 'new') continue;
      // Идущего обходим ближе: он успеет уйти.
      const r = d.rad + margin - (d.speed > 0.2 ? 0.3 * d.rad : 0);
      for (let k = 0; k < 3; k++) {
        const x = d.cx(k), z = d.cz(k);
        const i0 = colOf(x - r), i1 = colOf(x + r), j0 = rowOf(z - r), j1 = rowOf(z + r);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          if (Math.hypot(cellX(i) - x, cellZ(j) - z) < r) busy[j * COLS + i] = 1;
        }
      }
    }
  }

  // Место перед зрителем на тропе: туда не ходят и там не стоят.
  const ahead = (d, x, z, gap) => {
    const dz = d.viewer ? d.viewer.z - z : -1;
    return dz > -1 && dz < 9 && Math.abs(x - NatureTrail.path(z)) < gap;
  };

  // Тому, кто ещё идёт в поле из-за кадра, боковой край не помеха (sides).
  let sides = true;
  const inside = (x, z) => sides ? edge(x, z) : Math.min(z - field.far, field.near - z);
  const free = (i, j, r) => {
    const n = j * COLS + i;
    return clear[n] >= r + 0.15 && !busy[n] && inside(cellX(i), cellZ(j)) >= r * 0.9;
  };
  // То же для произвольной точки — препятствия считаем точно, без сетки.
  const freeAt = (x, z, r) => Land.nearest(x, z) >= r + 0.12 && inside(x, z) >= r * 0.9 && !busy[cellOf(x, z)];
  function open(ax, az, bx, bz, r) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.3);
    for (let k = 1; k < n; k++) if (!freeAt(ax + (bx - ax) * k / n, az + (bz - az) * k / n, r)) return false;
    return true;
  }

  // Ближайшая проходимая клетка: стоящий вплотную к камню не «заперт».
  function around(i, j, r, reach) {
    if (free(i, j, r)) return j * COLS + i;
    for (let ring = 1; ring <= reach; ring++) {
      let best = -1, bestD = Infinity;
      for (let dj = -ring; dj <= ring; dj++) for (let di = -ring; di <= ring; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== ring) continue;
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= COLS || b >= ROWS || !free(a, b, r)) continue;
        const d = di * di + dj * dj;
        if (d < bestD) { bestD = d; best = b * COLS + a; }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  // Очередь с приоритетом: ключ лежит рядом с клеткой.
  const heapN = [], heapK = [];
  function push(n, key) {
    let k = heapN.length;
    heapN.push(n); heapK.push(key);
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapK[p] <= key) break;
      heapN[k] = heapN[p]; heapK[k] = heapK[p];
      k = p;
    }
    heapN[k] = n; heapK[k] = key;
  }
  function pop() {
    const top = heapN[0], n = heapN.pop(), key = heapK.pop(), size = heapN.length;
    if (size) {
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= size) break;
        if (c + 1 < size && heapK[c + 1] < heapK[c]) c++;
        if (heapK[c] >= key) break;
        heapN[k] = heapN[c]; heapK[k] = heapK[c];
        k = c;
      }
      heapN[k] = n; heapK[k] = key;
    }
    return top;
  }

  // Волна от точки: mark = 2 там, куда можно дойти, cost — длина дороги,
  // from — откуда пришли. Возвращает клетку старта или -1, если встать негде.
  const cost = new Float32Array(N), from = new Int32Array(N), mark = new Uint8Array(N), pass = new Uint8Array(N);
  function flood(x, z, r) {
    mark.fill(0);
    pass.fill(0);
    const ok = (i, j) => {
      const n = j * COLS + i;
      if (!pass[n]) pass[n] = free(i, j, r) ? 1 : 2;
      return pass[n] === 1;
    };
    const start = around(colOf(x), rowOf(z), r, 8);
    if (start < 0) return -1;
    heapN.length = heapK.length = 0;
    cost[start] = 0; from[start] = -1; mark[start] = 1;
    push(start, 0);
    while (heapN.length) {
      const n = pop();
      if (mark[n] === 2) continue;
      mark[n] = 2;
      const i = n % COLS, j = (n / COLS) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= COLS || b >= ROWS) continue;
        const m = b * COLS + a;
        if (mark[m] === 2 || !ok(a, b)) continue;
        // По диагонали — только если не срезаем угол препятствия.
        if (di && dj && (!ok(a, j) || !ok(i, b))) continue;
        // Вплотную к препятствиям дороже: путь держится середины прохода.
        const g = cost[n] + (di && dj ? 1.4142 : 1) + (clear[m] < r + 0.9 ? 0.6 : 0);
        if (mark[m] === 1 && g >= cost[m]) continue;
        cost[m] = g; from[m] = n; mark[m] = 1;
        push(m, g);
      }
    }
    return start;
  }
  // Точка, до которой волна дошла и где можно стоять.
  const reached = (x, z, r) => mark[cellOf(x, z)] === 2 && freeAt(x, z, r);

  // Дорога по следам волны, спрямлённая: из точки идём к самой дальней,
  // до которой свободно по прямой.
  function pathTo(x, z, gx, gz, r) {
    const cells = [];
    for (let n = cellOf(gx, gz); n >= 0; n = from[n]) cells.push([cellX(n % COLS), cellZ((n / COLS) | 0)]);
    cells.reverse();
    cells.push([gx, gz]);
    const path = [];
    let at = [x, z], k = 0;
    while (k < cells.length) {
      let far = k;
      for (let m = Math.min(cells.length - 1, k + 40); m > k; m--) {
        if (open(at[0], at[1], cells[m][0], cells[m][1], r)) { far = m; break; }
      }
      path.push(cells[far]);
      at = cells[far];
      k = far + 1;
    }
    return path;
  }

  // Волна от середины поля — «большая земля»: появляться и выбираться из
  // угла можно только туда.
  function mainland(r) {
    const mid = around(colOf(0), rowOf((field.far + field.near) / 2), r, 20);
    if (mid < 0) { mark.fill(0); return false; }
    flood(cellX(mid % COLS), cellZ((mid / COLS) | 0), r);
    return true;
  }

  // ── динозавр ─────────────────────────────────────────────────────────────
  const v = new T.Vector3(), hit = { d: 0, x: 0, z: 0 };
  let plans = 0, shadowMat = null;

  class Dino {
    constructor(model, kind, size) {
      this.model = model;
      this.root = model.root;
      this.body = model.root.children[0];
      this.parts = model.parts;
      this.kind = kind;
      this.rig = DinoModels.rigs[kind];
      this.profile = profiles[kind];
      this.base = this.profile.size * grow(size);
      this.scale = this.base;
      this.rad = RAD * this.scale;
      this.unit = this.body.scale.x;        // единица модели в единицах корня
      this.x = this.z = this.heading = this.speed = 0;
      this.px = this.pz = this.ph = 0;
      this.vx = this.vz = this.spin = 0;
      this.state = 'new';
      this.guest = false;
      this.path = null;
      this.step = 0;
      this.until = 0;
      this.fails = 0;
      this.act = 'look';
      this.face = null;
      this.spot = null;
      this.via = null;
      this.seed = Math.random() * 100;
      this.feet = this.rig.legs.map(() => ({ x: 0, z: 0, hx: 0, hz: 0, vx: 0, vz: 0, air: false, s: 0, fx: 0, fz: 0, time: 0.3, lift: 0, toe: 0 }));
      // Как далеко от «дома» стопа ещё достаёт до земли (в единицах модели).
      this.reach = this.rig.legs.map(l => 0.9 * Math.sqrt(Math.max(0.01, (l.upper + l.lower) ** 2 - (l.hip[1] - l.ankle) ** 2)) - Math.abs(l.rest) * 0.35);
      this.twist = 0;
      this.pairs = this.rig.legs.length === 2 ? [[0], [1]] : [[0, 3], [1, 2]];
      this.lastPair = 1;
      this.gait = 0;
      this.still = 0;
      this.roll = this.bend = this.nod = this.gape = this.glance = this.drop = 0;
      this.armRest = this.parts.armL ? this.parts.armL.rotation.x : 0;
      this.tail = ['tail1', 'tail2', 'tail3', 'tail4'].map(n => this.parts[n]).filter(Boolean);
      this.necks = ['neck', 'neck2'].map(n => this.parts[n]).filter(Boolean);
      // Мягкая тень-подложка: прижимает к земле и там, где теней от солнца нет.
      if (typeof document !== 'undefined') {
        if (!shadowMat) {
          shadowMat = new T.MeshBasicMaterial({ map: Land.puffTexture(), color: 0x000000, transparent: true, opacity: 0.26, depthWrite: false });
        }
        this.blob = new T.Mesh(new T.PlaneGeometry(1, 1), shadowMat);
        this.blob.rotation.x = -PI / 2;
        this.blob.scale.set(0.95, 2.2, 1);
        this.blob.renderOrder = 1;
        this.root.add(this.blob);
      }
    }

    // Круги тела: k-й вдоль хребта.
    cx(k) { return this.x + Math.sin(this.heading) * SPINE[k] * this.scale; }
    cz(k) { return this.z + Math.cos(this.heading) * SPINE[k] * this.scale; }
    // Запас от края поля, с которым тело помещается целиком при любом повороте.
    get room() { return this.scale * 0.96 + 0.2; }

    // Появление. instant — сразу на свободном месте (экран только открыли),
    // иначе динозавр встаёт за краем кадра и приходит в поле сам, той же
    // дорогой в обход препятствий, что и все (guest — «ещё не в поле»).
    enter(camera, others, t, instant) {
      frame(camera);
      // Сразу в том размере, какой сейчас у всех: в людной долине — мельче.
      this.scale = this.base * crowd(others.concat(this), camera);
      this.rad = RAD * this.scale;
      const r = this.rad + 0.25, m = this.room;
      stamp(others, this, r);
      sides = true;
      mainland(r);
      this.state = 'new';
      this.guest = false;
      for (let n = 0; instant && n < 120; n++) {
        const z = field.far + m + Math.random() * Math.max(0, field.near - field.far - 2 * m);
        const x = (Math.random() * 2 - 1) * Math.max(0.3, wide(z) - m);
        const heading = Math.random() * TAU;
        if (!reached(x, z, r) || !this.fits(x, z, heading, others)) continue;
        this.x = x; this.z = z; this.heading = heading;
        this.state = 'idle';
        this.until = t + 0.5 + Math.random() * 3;
        break;
      }
      if (this.state === 'new') {
        // Все места за обоими краями кадра, где тело не задевает препятствий.
        const rows = [];
        for (const side of [-1, 1]) {
          for (let z = field.far + m; z <= field.near - m; z += 0.5) {
            const x = side * (seen(z) + this.scale + 0.6);
            let gap = Infinity;
            for (const k of SPINE) gap = Math.min(gap, Land.nearest(x + k * this.scale, z) - this.rad - 0.3);
            if (gap < 0) continue;
            for (const o of others) gap = Math.min(gap, Math.hypot(o.x - x, o.z - z) - o.scale - this.scale - 0.5);
            rows.push({ x, z, side, gap });
          }
        }
        // Из трёх случайных свободных берём ближнее к полю; все заняты — то,
        // где просторнее.
        let pick = null;
        const clearRows = rows.filter(o => o.gap > 0);
        for (let n = 0; n < 3 && clearRows.length; n++) {
          const o = clearRows[Math.floor(Math.random() * clearRows.length)];
          if (!pick || Math.abs(o.x) < Math.abs(pick.x)) pick = o;
        }
        for (const o of rows) if (!clearRows.length && (!pick || o.gap > pick.gap)) pick = o;
        if (!pick) pick = { x: seen(0) + this.scale + 0.6, z: (field.far + field.near) / 2, side: 1 };
        this.x = pick.x; this.z = pick.z;
        this.heading = pick.side > 0 ? -PI / 2 : PI / 2;
        this.state = 'idle';
        this.guest = true;
        this.until = t;
      }
      this.speed = 0;
      this.px = this.x; this.pz = this.z; this.ph = this.heading;
      this.plant();
      this.pose(t, 0);
    }

    fits(x, z, heading, others) {
      for (const k of SPINE) {
        const px = x + Math.sin(heading) * k * this.scale, pz = z + Math.cos(heading) * k * this.scale;
        if (Land.nearest(px, pz) < this.rad + 0.2 || edge(px, pz) < this.rad) return false;
        for (const o of others) {
          for (let m = 0; m < 3; m++) if (Math.hypot(px - o.cx(m), pz - o.cz(m)) < this.rad + o.rad + 0.3) return false;
        }
      }
      return true;
    }

    // Куда идти дальше: к воде, к зелени или просто по долине.
    roam(dinos, t) {
      if (plans <= 0) return;
      plans--;
      const r = this.rad + 0.2, s = this.scale, m = this.room;
      this.release();
      stamp(dinos, this, r);
      sides = !this.guest;
      if (flood(this.x, this.z, r) < 0) return this.wait(dinos, t);
      let goal = null, spot = null, via = null;
      // New arrivals prefer a reachable spot beside the trail in front of
      // the viewer. Keep the usual collision checks, even in a crowded scene.
      if (this.viewer && t < this.welcome) {
        const ahead = clamp(this.viewer.z-10,field.far+m,field.near-m);
        let best = Infinity;
        for (let n=0;n<N;n++) {
          if (mark[n]!==2) continue;
          const x = cellX(n%COLS), z = cellZ(Math.floor(n/COLS));
          if (edge(x,z)<m || Math.hypot(x-this.x,z-this.z)<1) continue;
          const score = Math.abs(z-ahead)+Math.abs(Math.abs(x-NatureTrail.path(z))-2.3);
          if (score<best) { best=score; goal=[x,z]; }
        }
      }
      const front = this.viewer ? this.viewer.z - this.z : -1;
      const shown = front > 0 && front < 20;
      // 1 — идти прямо на зрителя, −1 — прочь от него.
      // Отставший не обгоняет зрителя: иначе в кадр он входит хвостом.
      const overtakes = z => this.viewer && front <= 0 && front > -16 && z < this.viewer.z + 1;
      const toward = (x, z) => {
        const vx = this.viewer.x - this.x, dx = x - this.x, dz = z - this.z;
        return (vx * dx + front * dz) / ((Math.hypot(vx, front) * Math.hypot(dx, dz)) || 1);
      };
      if (!goal && Math.random() < 0.4) {
        const want = this.profile.meat ? 'drink' : Math.random() < 0.65 ? 'graze' : 'drink';
        const list = Land.SPOTS.filter(o => o.kind === want && !o.taken && !overtakes(o.at[1]) && (!shown || toward(o.at[0], o.at[1]) > -0.3));
        spot = list[Math.floor(Math.random() * list.length)];
        if (spot) {
          // Встаём так, чтобы морда дотянулась, а тело не упёрлось в берег.
          let ux = spot.at[0] - spot.to[0], uz = spot.at[1] - spot.to[1];
          const len = Math.hypot(ux, uz);
          ux /= len; uz /= len;
          for (let back = 0; back <= 4 && !goal; back += 0.25) {
            const x = spot.at[0] + ux * back, z = spot.at[1] + uz * back;
            if (Land.nearest(x - ux * 0.6 * s, z - uz * 0.6 * s) > this.rad + 0.1 && edge(x, z) > this.rad + 0.2 && reached(x, z, r)) goal = [x, z];
          }
          // Подходим уже лицом к цели, чтобы не разворачиваться на месте.
          if (goal) {
            const ax = goal[0] + ux * 1.3 * s, az = goal[1] + uz * 1.3 * s;
            if (reached(ax, az, r) && open(ax, az, goal[0], goal[1], r)) via = [ax, az];
          } else spot = null;
        }
      }
      // На виду у зрителя из нескольких мест выбираем то, куда идти поперёк
      // и чуть навстречу: виден бок с рисунком, а не хвост.
      let best = -Infinity, found = 0;
      for (let n = 0; n < 24 && (shown ? found < 8 : !goal); n++) {
        if (spot) break;
        const z = field.far + m + Math.random() * Math.max(0, field.near - field.far - 2 * m);
        const x = (Math.random() * 2 - 1) * Math.max(0.3, wide(z) - m);
        if (Math.hypot(x - this.x, z - this.z) > 3.5 && edge(x, z) > this.rad + 0.3 && reached(x, z, r + 0.3)
          && ((n > 16 && !goal) || !(ahead(this, x, z, s + 1.2) || overtakes(z)))) {
          const score = shown ? -Math.abs(toward(x, z) - 0.2) : 0;
          found++;
          if (score > best) { best = score; goal = [x, z]; }
        }
      }
      if (!goal) return this.wait(dinos, t);
      // Все дороги ведут прочь от зрителя — постоит лицом к нему, пропустит.
      if (shown && !spot && best > -Infinity && best < -0.6 && !ahead(this, this.x, this.z, s * 0.6 + 0.8)) return this.stop(t, true);
      if (spot) { spot.taken = true; this.spot = spot; }
      this.fails = 0;
      this.goal = goal;
      this.via = via;
      this.go(this.route(r), t);
    }

    // Дорога к цели по только что разлитой волне.
    route(r) {
      if (!this.via) return pathTo(this.x, this.z, this.goal[0], this.goal[1], r);
      const path = pathTo(this.x, this.z, this.via[0], this.via[1], r);
      this.via = path[path.length - 1];
      path.push(this.goal);
      return path;
    }

    go(path, t) {
      this.path = path;
      this.step = 0;
      this.state = 'walk';
      this.replan = t + 2.4 + Math.random() * 1.8;
      this.check = t + 1.4;
      this.checkX = this.x; this.checkZ = this.z;
      this.stuck = 0;
    }

    // Идти некуда. Несколько раз подряд — значит, заперт (окно сузили или
    // вытолкнули в угол): тогда напрямик к ближайшему месту «большой земли».
    wait(dinos, t) {
      this.until = t + 0.6 + Math.random() * 1.4;
      if (++this.fails < 4) return;
      this.fails = 0;
      busy.fill(0);
      sides = true;
      if (!mainland(this.rad + 0.2)) return;
      let best = -1, bestD = Infinity;
      for (let n = 0; n < N; n++) {
        if (mark[n] !== 2) continue;
        const d = Math.hypot(cellX(n % COLS) - this.x, cellZ((n / COLS) | 0) - this.z);
        if (d < bestD) { bestD = d; best = n; }
      }
      if (best < 0 || bestD < 0.4) return;
      this.goal = [cellX(best % COLS), cellZ((best / COLS) | 0)];
      this.via = null;
      this.go([this.goal], t);
    }

    release() {
      if (this.spot) { this.spot.taken = false; this.spot = null; }
    }

    stop(t, long) {
      this.state = 'idle';
      this.path = null;
      this.via = null;
      this.face = null;
      this.act = 'look';
      if (long && this.viewer && t<this.welcome) {
        this.face = Math.atan2(this.viewer.x-this.x,this.viewer.z-this.z);
        this.welcome = t+5;
      } else if (long && this.spot) {
        this.act = this.spot.kind;
        this.face = Math.atan2(this.spot.to[0] - this.x, this.spot.to[1] - this.z);
      } else if (long) {
        const dice = Math.random();
        this.act = dice < this.profile.voice ? 'roar' : dice < 0.75 ? 'look' : 'rest';
        // Остановился на виду — повернулся к зрителю вполоборота.
        const dz = this.viewer ? this.viewer.z - this.z : -1;
        if (dz > 2 && dz < 18) {
          const at = Math.atan2(this.viewer.x - this.x, dz);
          this.face = at + clamp(wrap(this.heading - at), -0.7, 0.7);
        }
      }
      this.until = t + (long ? 3.5 + Math.random() * 5 : 0.7 + Math.random() * 1.2);
      if (this.act === 'roar') this.until = t + 2.6;
      if (!long) this.release();
    }

    think(dinos, t) {
      if (this.guest) {
        // Вошёл целиком — дальше край поля для него закрыт, как для всех.
        let least = Infinity;
        for (let k = 0; k < 3; k++) least = Math.min(least, edge(this.cx(k), this.cz(k)));
        if (least >= this.rad * 0.9) this.guest = false;
      } else if (edge(this.x, this.z) < -0.6) {
        // Окно сузили — оказавшийся за краем возвращается в кадр той же дорогой.
        this.guest = true;
        this.stop(t, false);
        this.until = t;
      }
      if (this.state === 'idle') {
        // Стоит на тропе перед зрителем — уступает дорогу.
        if (t > this.until || (!(t < this.welcome) && ahead(this, this.x, this.z, this.scale * 0.6 + 0.8))) this.roam(dinos, t);
        return;
      }
      // Идём. Раз в пару секунд сверяем дорогу с тем, кто где стоит сейчас.
      if (t > this.check) {
        const moved = Math.hypot(this.x - this.checkX, this.z - this.checkZ);
        this.stuck = moved < 0.25 * this.profile.speed * Math.sqrt(this.scale / this.profile.size) ? this.stuck + 1 : 0;
        if (this.stuck) this.replan = 0;          // упёрлись — дорогу пересчитать сейчас
        this.check = t + 1.4;
        this.checkX = this.x; this.checkZ = this.z;
        if (this.stuck >= 3) return this.stop(t, false);
      }
      if (t > this.replan && plans > 0) {
        plans--;
        const r = this.rad + 0.2;
        stamp(dinos, this, r);
        sides = !this.guest;
        this.replan = t + 2.4 + Math.random() * 1.8;
        if (flood(this.x, this.z, r) < 0 || mark[cellOf(this.goal[0], this.goal[1])] !== 2) return this.stop(t, false);
        if (this.via && mark[cellOf(this.via[0], this.via[1])] !== 2) this.via = null;
        this.path = this.route(r);
        this.step = 0;
      }
    }

    // Куда повернуть и с какой скоростью идти в этот кадр.
    move(dinos, dt) {
      const p = this.profile;
      // Мелкий динозавр идёт медленнее крупного того же вида: шаг короче.
      const top = p.speed * Math.sqrt(this.scale / p.size);
      let want = this.heading, pace = 0;
      if (this.state === 'walk') {
        let node = this.path[this.step], dist = Math.hypot(node[0] - this.x, node[1] - this.z);
        const last = this.step === this.path.length - 1;
        if (dist < (last ? 0.22 : 0.75)) {
          if (node === this.via) this.via = null;
          if (last) { this.stop(this.now, true); node = null; }
          else { node = this.path[++this.step]; dist = Math.hypot(node[0] - this.x, node[1] - this.z); }
        }
        if (node) {
          want = Math.atan2(node[0] - this.x, node[1] - this.z);
          pace = this.step === this.path.length - 1 ? Math.min(top, 0.35 + dist * 0.9) : top;
        }
      }
      if (this.state === 'idle' && this.face !== null) want = this.face;

      // Встречные: чем ближе и чем точнее по курсу, тем сильнее тормозим
      // и отворачиваем. Оба отворачивают в одну сторону и расходятся бортами.
      let slow = 1, steer = 0;
      if (pace > 0) {
        const hx = Math.sin(this.heading), hz = Math.cos(this.heading);
        const look = 1.1 + this.speed * 1.3;
        for (const o of dinos) {
          if (o === this || o.state === 'new') continue;
          const dx = o.x - this.x, dz = o.z - this.z, dist = Math.hypot(dx, dz) || 1e-6;
          const gap = dist - (this.scale + o.scale) * 0.8;
          if (gap > look) continue;
          const ahead = (dx * hx + dz * hz) / dist;
          if (ahead < 0.25) continue;
          const close = 1 - Math.max(0, gap) / look;
          slow = Math.min(slow, 1 - close * ahead);
          steer += (hx * dz - hz * dx >= 0 ? 1 : -1) * close * ahead;
        }
        // Перед зрителем — так же: не вплотную к объективу.
        if (this.viewer) {
          const dx = this.viewer.x - this.x, dz = this.viewer.z - this.z, dist = Math.hypot(dx, dz) || 1e-6;
          const gap = dist - this.scale - 2, ahead = (dx * hx + dz * hz) / dist;
          if (gap < look && ahead > 0.25) {
            const close = 1 - Math.max(0, gap) / look;
            slow = Math.min(slow, 1 - 0.8 * close * ahead);
            steer += (hx * dz - hz * dx >= 0 ? 1 : -1) * close * ahead;
          }
        }
        want += clamp(steer, -1, 1) * 0.9;
      }
      const diff = wrap(want - this.heading);
      const turn = clamp(diff, -p.turn * dt, p.turn * dt);
      this.px = this.x; this.pz = this.z; this.ph = this.heading;
      this.heading = wrap(this.heading + turn);
      // На крутом повороте почти останавливаемся: разворот на месте.
      const corner = Math.abs(diff) > 1.3 ? 0.12 : Math.abs(diff) > 0.6 ? 0.55 : 1;
      const target = pace * corner * Math.max(0, slow);
      this.speed += clamp(target - this.speed, -3.5 * dt, 1.8 * dt);
      this.x += Math.sin(this.heading) * this.speed * dt;
      this.z += Math.cos(this.heading) * this.speed * dt;
    }

    // Сдвиг одного круга тела. Вдоль хребта тело едет целиком; поперёк —
    // половину сдвига берёт поворот вокруг середины (но не больше отпущенного
    // на кадр — twist), остальное добирает сдвиг: круг встаёт ровно туда,
    // куда его вытолкнули.
    shove(k, px, pz) {
      const o = SPINE[k] * this.scale;
      if (!o) { this.x += px; this.z += pz; return; }
      const ax = Math.sin(this.heading), az = Math.cos(this.heading);
      const along = px * ax + pz * az, sx = px - along * ax, sz = pz - along * az;
      const want = 0.5 * (az * sx - ax * sz) / o, turn = clamp(want, -this.twist, this.twist);
      const share = want ? 0.5 * turn / want : 0;
      this.twist -= Math.abs(turn);
      this.x += along * ax + sx * (1 - share);
      this.z += along * az + sz * (1 - share);
      this.heading = wrap(this.heading + turn);
    }

    // Ставит все стопы под себя — при появлении.
    plant() {
      this.rig.legs.forEach((l, i) => {
        const f = this.feet[i];
        this.home(l, f);
        f.x = f.hx; f.z = f.hz; f.vx = f.vz = 0; f.air = false; f.lift = f.toe = 0;
      });
    }

    // Где стопе стоять в покое: под своим шарниром, чуть вразбежку.
    home(l, f) {
      const s = this.scale;
      const lx = (this.body.position.x + this.unit * l.home[0]) * s;
      const lz = (this.body.position.z + this.unit * (l.hip[2] + l.rest * 0.35)) * s;
      const sin = Math.sin(this.heading), cos = Math.cos(this.heading);
      f.hx = this.x + lx * cos + lz * sin;
      f.hz = this.z - lx * sin + lz * cos;
    }

    walk(dt) {
      if (dt <= 0) return;
      this.vx = (this.x - this.px) / dt; this.vz = (this.z - this.pz) / dt;
      this.spin = wrap(this.heading - this.ph) / dt;
      const pace = Math.hypot(this.vx, this.vz);
      const stride = this.rig.stride * this.unit * this.scale;
      this.still = pace > 0.15 || Math.abs(this.spin) > 0.25 ? 0 : this.still + dt;
      this.gait += pace * dt / stride * TAU / 1.58;

      let airborne = false;
      const ease = 1 - Math.exp(-dt / 0.12);
      const need = [0, 0];
      this.rig.legs.forEach((l, i) => {
        const f = this.feet[i], hx = f.hx, hz = f.hz;
        this.home(l, f);
        // «Дом» стопы едет вместе с телом — и по прямой, и на развороте.
        // Скорость сглажена, а упреждение растёт с ней плавно: иначе точка
        // приземления прыгает на каждом повороте и нога дёргается в воздухе.
        f.vx += ((f.hx - hx) / dt - f.vx) * ease;
        f.vz += ((f.hz - hz) / dt - f.vz) * ease;
        const speed = Math.hypot(f.vx, f.vz), moving = speed > 0.15;
        const lead = speed > 1e-6 ? clamp((speed - 0.05) / 0.55, 0, 1) / speed : 0;
        const ux = f.vx * lead, uz = f.vz * lead;
        if (f.air) {
          airborne = true;
          f.s = Math.min(1, f.s + dt / f.time);
          // Приземляемся на полшага впереди места, где «дом» будет к концу шага.
          const rest = f.time * (1 - f.s);
          const tx = f.hx + f.vx * rest + ux * stride * 0.5, tz = f.hz + f.vz * rest + uz * stride * 0.5;
          const e = f.s * f.s * (3 - 2 * f.s);
          f.x = f.fx + (tx - f.fx) * e; f.z = f.fz + (tz - f.fz) * e;
          f.lift = Math.sin(PI * f.s) * stride * 0.2;
          f.toe = Math.sin(PI * f.s) * (1 - f.s) * 1.1;
          if (f.s >= 1) { f.air = false; f.lift = f.toe = 0; }
        }
        let dx = f.hx - f.x, dz = f.hz - f.z, off = Math.hypot(dx, dz);
        // Дальше нога не достаёт: стопа подтягивается, а не отрывается от ноги.
        const limit = this.reach[i] * this.unit * this.scale;
        if (off > limit) {
          f.x = f.hx - dx / off * limit; f.z = f.hz - dz / off * limit;
          dx *= limit / off; dz *= limit / off; off = limit;
        }
        if (f.air) return;
        // Стопа отстала по ходу на полшага — или уехала вбок.
        // Или вот-вот перестанет доставать: шагаем раньше, чем её потащит.
        const lag = Math.max(off / (limit * 0.85), moving
          ? Math.max(dx * f.vx + dz * f.vz, Math.abs(dx * f.vz - dz * f.vx) * 1.2) / speed / (stride * 0.48)
          : off / (stride * (this.still > 0.35 ? 0.1 : 0.5)));
        f.time = moving ? clamp(0.6 * stride / speed, 0.16, 0.5) : 0.3;
        const pair = this.pairs[0].includes(i) ? 0 : 1;
        need[pair] = Math.max(need[pair], lag);
      });
      if (airborne) return;
      // Обе пары отстали разом (тронулись с места, разворот): первая шагает
      // раньше срока, и пары расходятся по фазе.
      const both = Math.min(need[0], need[1]) > 0.25, next = 1 - this.lastPair;
      const pair = need[next] >= (both ? 0.3 : 1) ? next : need[this.lastPair] >= (both ? 0.3 : 1.5) ? this.lastPair : -1;
      if (pair < 0) return;
      this.lastPair = pair;
      for (const i of this.pairs[pair]) {
        const f = this.feet[i];
        if (Math.hypot(f.hx - f.x, f.hz - f.z) < stride * 0.06) continue;
        f.air = true; f.s = 0; f.fx = f.x; f.fz = f.z;
      }
    }

    pose(t, dt) {
      const s = this.scale, p = this.parts, k = 1 - Math.exp(-6 * dt);
      const pace = Math.hypot(this.vx, this.vz), walking = clamp(pace / this.profile.speed, 0, 1);
      // Тело чуть приседает, когда ноги широко расставлены, и качается с шага на шаг.
      let spread = 0, lean = 0;
      this.rig.legs.forEach((l, i) => {
        const f = this.feet[i];
        spread += Math.hypot(f.hx - f.x, f.hz - f.z);
        if (f.air) lean += l.side;
      });
      const stride = this.rig.stride * this.unit * s;
      const drop = clamp(spread / this.feet.length / stride, 0, 1) * 0.07 * this.unit * s;
      this.drop += (drop - this.drop) * k;
      this.roll += ((this.feet.length === 2 ? 0.06 : 0.025) * lean - this.roll) * k;
      this.bend += (clamp(this.spin, -1.5, 1.5) - this.bend) * (1 - Math.exp(-3 * dt));

      // Чем занята голова.
      const idle = this.state === 'idle';
      let nod = 0, gape = 0, glance = 0;
      if (idle && (this.act === 'graze' || this.act === 'drink') && this.still > 0.3) {
        nod = this.profile.graze;
        gape = this.act === 'graze' ? 0.1 + 0.1 * Math.sin(t * 7 + this.seed) : 0.12;
      } else if (idle && this.act === 'roar') {
        const u = clamp(1 - (this.until - t) / 2.6, 0, 1), swell = Math.sin(PI * clamp(u * 1.25, 0, 1));
        nod = -0.34 * swell;
        gape = 0.6 * swell;
        glance = 0.12 * Math.sin(t * 22) * swell;
      } else if (idle && this.act === 'look') {
        glance = 0.5 * Math.sin(t * 0.7 + this.seed);
      } else if (idle) {
        nod = 0.12 + 0.03 * Math.sin(t * 1.3 + this.seed);       // дремлет
      } else {
        glance = clamp(this.bend * 0.3, -0.4, 0.4);
        nod = 0.03 * Math.sin(this.gait * 2);
      }
      if (this.viewer) {
        const dx = this.viewer.x-this.x, dz = this.viewer.z-this.z;
        const angle = wrap(Math.atan2(dx,dz)-this.heading);
        if (Math.hypot(dx,dz)<8 && Math.abs(angle)<1.9) {
          glance = clamp(angle,-.72,.72);
          nod = this.kind==='brachiosaurus' ? .35 : -.08;
        }
      }
      const breath = Math.sin(t*2.2+this.seed);
      nod += .018*breath;
      if (p.chest) p.chest.scale.x = 1+.022*breath;
      const blink = Math.min(1,.06+Math.abs(((t+this.seed)%4.7)-.14)*11);
      for (const eye of [p.eyeL,p.eyeR]) if (eye) {
        eye.scale.y = blink;
        eye.rotation.y = .26*this.glance+.04*Math.sin(t*2.7+this.seed);
      }
      this.nod += (nod - this.nod) * k;
      this.gape += (gape - this.gape) * (1 - Math.exp(-10 * dt));
      this.glance += (glance - this.glance) * (1 - Math.exp(-4 * dt));
      const share = 1 / this.necks.length;
      for (const n of this.necks) n.rotation.set(this.nod * share, this.glance * 0.6 * share, 0);
      if (p.head) p.head.rotation.set(-this.nod * 0.35, this.glance * 0.5, 0);
      if (p.jaw) p.jaw.rotation.x = this.gape;
      if (p.armL) {
        const swing = 0.16 * walking * Math.sin(this.gait);
        p.armL.rotation.x = this.armRest + swing; p.armR.rotation.x = this.armRest - swing;
      }
      // Хвост: волна от шага, плюс занос на повороте и ленивое покачивание стоя.
      const sway = this.rig.sway;
      this.tail.forEach((seg, i) => {
        const wave = 0.07 * sway * walking * Math.sin(this.gait - i * 0.7);
        const lazy = 0.05 * (1 - walking) * Math.sin(t * 0.9 + this.seed - i * 0.6);
        seg.rotation.y = wave + lazy - this.bend * 0.11;
        seg.rotation.x = 0.02 * walking * Math.sin(this.gait * 2 - i);
      });

      this.root.scale.setScalar(s);
      this.root.position.set(this.x, -this.body.position.y * s - this.drop, this.z);
      this.root.rotation.set(0, this.heading, this.roll, 'YXZ');
      // Подложка остаётся на земле, а не приседает вместе с телом.
      if (this.blob) this.blob.position.y = this.body.position.y + (0.015 + this.drop) / s;
      this.root.updateMatrixWorld(true);
      this.rig.legs.forEach((l, i) => {
        const f = this.feet[i];
        v.set(f.x, l.ankle * this.unit * s + f.lift, f.z);
        this.body.worldToLocal(v);
        DinoModels.reach(l, p, v.x, v.y, v.z, f.toe);
      });
    }

    dispose() {
      this.release();
      this.model.skin.skeleton.dispose();
      this.model.skin.material.dispose();
      this.model.dispose();
    }
  }

  // Страховка: никакой круг тела не остаётся внутри другого динозавра,
  // в препятствии или за краем поля. Препятствия и край — последними:
  // их слово главнее.
  function settle(dinos) {
    let most = 0;
    for (let a = 0; a < dinos.length; a++) {
      const d = dinos[a];
      if (d.state === 'new') continue;
      for (let b = 0; b < a; b++) {
        const o = dinos[b];
        if (o.state === 'new') continue;
        const reach = (d.scale + o.scale) * (0.6 + RAD);
        if (Math.abs(d.x - o.x) > reach || Math.abs(d.z - o.z) > reach) continue;
        // Стоящего сдвинуть труднее: идущие обходят его, а не расталкивают.
        const md = d.scale * d.scale * (d.state === 'idle' ? 3 : 1), mo = o.scale * o.scale * (o.state === 'idle' ? 3 : 1);
        for (let k = 0; k < 3; k++) for (let m = 0; m < 3; m++) {
          const dx = d.cx(k) - o.cx(m), dz = d.cz(k) - o.cz(m), dist = Math.hypot(dx, dz) || 1e-6;
          const over = d.rad + o.rad - dist;
          if (over <= 0) continue;
          most = Math.max(most, over);
          const nx = dx / dist, nz = dz / dist, wd = mo / (md + mo);
          d.shove(k, nx * over * wd, nz * over * wd);
          o.shove(m, -nx * over * (1 - wd), -nz * over * (1 - wd));
        }
      }
    }
    for (const d of dinos) {
      if (d.state === 'new') continue;
      for (let k = 0; k < 3; k++) {
        if (d.viewer) {
          const dx = d.cx(k)-d.viewer.x, dz = d.cz(k)-d.viewer.z;
          const dist = Math.hypot(dx,dz) || .001;
          const over = d.rad+.76-dist;
          if (over>0) {
            most = Math.max(most,over);
            d.shove(k,dx*over/dist,dz*over/dist);
          }
        }
        const x = d.cx(k), z = d.cz(k);
        const side = wide(z) - Math.abs(x) - d.rad * 0.9;
        if (side < 0 && !d.guest) d.shove(k, x > 0 ? side : -side, 0);
        const back = z - field.far - d.rad * 0.9, front = field.near - z - d.rad * 0.9;
        if (back < 0) d.shove(k, 0, -back);
        if (front < 0) d.shove(k, 0, front);
      }
      // Препятствие — последним: оно твёрдое, а край поля — нет. В щель
      // между ними, что уже тела (у гнезда), не пускаем: сдвигаем вдоль края
      // ровно на столько, сколько не хватает места.
      for (let k = 0; k < 3; k++) {
        const over = d.rad - Land.nearest(d.cx(k), d.cz(k), hit);
        if (over <= 0) continue;
        most = Math.max(most, over);
        d.shove(k, hit.x * over, hit.z * over);
        const lack = d.rad * 0.9 - wide(d.cz(k)) + Math.abs(d.cx(k));
        if (lack > 0 && !d.guest) d.z += (hit.z < 0 ? -1 : 1) * Math.min(0.15, lack / Math.max(0.3, Math.abs(hit.z)));
      }
    }
    return most;
  }

  // В людной долине все становятся мельче: место должно оставаться.
  function crowd(dinos, camera) {
    let sum = 0;
    for (const d of dinos) sum += 4 * d.base * d.base;
    return clamp(Math.sqrt(0.3 * area() / sum), 0.4, 1) * Math.min(1, camera.aspect + 0.3);
  }

  function update(dinos, camera, t, dt) {
    frame(camera);
    if (!dinos.length) return;
    const density = crowd(dinos, camera);
    plans = 2;
    for (const d of dinos) {
      d.now = t;
      d.scale += (d.base * density - d.scale) * (1 - Math.exp(-2.5 * dt));
      d.rad = RAD * d.scale;
      d.think(dinos, t);
    }
    for (const d of dinos) { d.move(dinos, dt); d.twist = 2.5 * dt; }
    // В толчее одного прохода мало: повторяем, пока кто-то ещё кого-то задевает.
    for (let n = 0; n < 12 && settle(dinos) > 0.002; n++);
    for (const d of dinos) { d.walk(dt); d.pose(t, dt); }
  }

  // The planar coordinates follow the pose. Leave uploaded artwork intact.
  function markings(shader) {
    shader.vertexShader = 'varying vec2 skinUV;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n skinUV = uv;');
    shader.fragmentShader = 'varying vec2 skinUV;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',`
        #include <color_fragment>
        vec2 p = skinUV;
        vec2 q = p + .009*vec2(sin(53.*p.y+sin(62.*p.x)),sin(35.*p.x));
        float patchiness = sin(q.x*51.+sin(q.y*13.))*sin(q.y*34.+1.8*cos(q.x*21.));
        float back = smoothstep(.28,.65,p.y);
        float belly = 1.-smoothstep(.2,.52,p.y+.024*sin(28.*p.x));
        #if defined(BRACHIOSAURUS)
          float pigment = smoothstep(.2,.68,patchiness);
        #elif defined(TRICERATOPS)
          float pigment = .35*patchiness+.55*smoothstep(.18,.84,sin(27.*q.x-4.*q.y));
        #elif defined(STEGOSAURUS)
          float pigment = .45*sin(q.y*26.+6.*q.x)+.45*patchiness;
        #elif defined(RAPTOR)
          float pigment = smoothstep(.18,.85,sin(93.*q.x+10.*q.y+patchiness));
        #else
          float pigment = smoothstep(.12,.95,sin(q.x*48.+2.5*sin(q.y*13.)+patchiness));
        #endif
        vec2 scaleUV = q*vec2(235.,134.);
        scaleUV.x += .5*mod(floor(scaleUV.y),2.);
        float textureGrain = smoothstep(.26,.55,length(fract(scaleUV)-.5));
        diffuseColor.rgb *= (1.-.39*pigment*back)*(1.-.09*textureGrain);
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.88,.73,.43),.32*belly);
      `);
  }

  function create(info, texture, size, done) {
    if (texture) {
      texture.encoding = T.sRGBEncoding;
      texture.flipY = true;
    }
    const model = SpaceModels.create(info.name, texture);
    model.skin = DinoSkin.attach(model, info.name);
    model.root.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true;
      if (!texture && o.material.name.startsWith('paint:')) {
        o.material.defines[info.name.toUpperCase()] = 1;
        o.material.onBeforeCompile = markings;
      }
    });
    done(new Dino(model, info.name, size));
  }

  // Для проверки расстановки (tools/dino.test.js): сколько свободных клеток
  // поля отрезано от «большой земли» для тела радиуса r.
  function cutoff(camera, r) {
    frame(camera);
    busy.fill(0);
    sides = true;
    mainland(r);
    let all = 0, lost = 0;
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
      if (!free(i, j, r)) continue;
      all++;
      if (mark[j * COLS + i] !== 2) lost++;
    }
    return { all, lost };
  }

  window.DinoWalk = { create, update, cutoff, grow, profiles, field, edge, wide, RAD, SPINE };
})();
