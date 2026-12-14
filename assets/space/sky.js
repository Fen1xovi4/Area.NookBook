// Живое небо космоса: мерцающие звёзды и редкая падающая звезда.
// SpaceSky.create(scene) → { setImage(img|null), fit(texture|null), update(dt, t) }.
//
// Оба слоя рисуются в координатах экрана на дальней глубине: корабли и
// процедурная планета их заслоняют, а с фоном-картинкой они сливаются.
//  · Мерцание. На картинке звёзды уже нарисованы — искру ставим поверх них
//    (pick ищет яркие точки на тёмном), так мерцает сама нарисованная звезда,
//    а не случайное место на боку планеты. Звёзды привязаны к координатам
//    картинки и при смене пропорций экрана остаются на своих местах.
//  · Падающая звезда — раз в 16–38 с короткий росчерк в верхней части кадра.
(function () {
  'use strict';

  const T = THREE, TAU = Math.PI * 2;
  const STARS = 42;
  // Мерцание идёт по кругу в PERIOD секунд, все частоты — целое число волн на
  // круг: время в шейдере не растёт без конца, а стык круга не виден.
  const PERIOD = 600;
  const FAR = '0.9999';

  // Яркие точки картинки. lum — яркость 0…1 построчно сверху вниз, w×h.
  // Точка годится, если она ярче ВСЕХ соседей по кольцу: у звезды так, а у
  // освещённого края планеты и колец вдоль линии яркость та же — их пропускаем.
  // Не набралось — добираем случайными местами тёмного неба.
  // Ответ: [{ u, v, gain }], u,v — доли картинки, v снизу вверх (как у текстуры).
  function pick(lum, w, h, count, rnd) {
    const R = 3, ring = [[R, 0], [-R, 0], [0, R], [0, -R], [2, 2], [-2, 2], [2, -2], [-2, -2]];
    const found = [];
    for (let y = R; y < h - R; y++) {
      for (let x = R; x < w - R; x++) {
        const c = lum[y * w + x];
        if (c < 0.5) continue;
        let top = 0, sum = 0;
        for (const [dx, dy] of ring) {
          const s = lum[(y + dy) * w + x + dx];
          sum += s;
          if (s > top) top = s;
        }
        if (c - top > 0.1) found.push({ x, y, score: c - sum / ring.length });
      }
    }
    found.sort((a, b) => b.score - a.score);
    const out = [], gap = w * 0.045;
    const free = (x, y) => out.every(o => Math.hypot(o.x - x, o.y - y) >= gap);
    for (const f of found) {
      if (out.length >= count) break;
      if (free(f.x, f.y)) out.push({ x: f.x, y: f.y, gain: 1 });
    }
    for (let tries = 0; out.length < count && tries < 400; tries++) {
      const x = R + Math.floor(rnd() * (w - 2 * R)), y = R + Math.floor(rnd() * (h - 2 * R));
      if (lum[y * w + x] < 0.3 && free(x, y)) out.push({ x, y, gain: 0.65 });
    }
    return out.map(o => ({ u: (o.x + 0.5) / w, v: 1 - (o.y + 0.5) / h, gain: o.gain }));
  }

  // Яркость картинки в уменьшенном виде. Не вышло (нет canvas, чужой домен) — null.
  function luminance(img) {
    try {
      const w = 512, h = Math.max(8, Math.round(w * img.height / img.width));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data, lum = new Float32Array(w * h);
      for (let i = 0; i < lum.length; i++) {
        lum[i] = (0.3 * d[i * 4] + 0.55 * d[i * 4 + 1] + 0.15 * d[i * 4 + 2]) / 255;
      }
      return { lum, w, h };
    } catch (e) { return null; }
  }

  function twinkles() {
    const geo = new T.BufferGeometry();
    const mat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      uniforms: {
        rep: { value: new T.Vector2(1, 1) }, off: { value: new T.Vector2(0, 0) },
        time: { value: 0 }, px: { value: 1 }
      },
      vertexShader: `
        attribute vec4 beat;            // фаза и число волн на круг: вспышка, дыхание
        attribute float size;
        uniform vec2 rep, off;
        uniform float time, px;
        varying float glow;
        void main() {
          float w = ${(TAU / PERIOD).toFixed(8)} * time;
          float flash = .5 + .5 * sin(beat.y * w + beat.x);
          float breath = .5 + .5 * sin(beat.w * w + beat.z);
          glow = flash * flash * flash * (.4 + .6 * breath) * position.z;
          gl_PointSize = px * size * (.5 + .5 * glow);
          gl_Position = vec4((position.xy - off) / rep * 2. - 1., ${FAR}, 1.);
        }`,
      fragmentShader: `
        varying float glow;
        void main() {
          vec2 q = gl_PointCoord * 2. - 1.;
          float r = length(q), fade = max(0., 1. - r);
          float core = exp(-r * r * 16.);
          float rays = exp(-abs(q.x * q.y) * 80.) * fade * fade;
          gl_FragColor = vec4(vec3(.86, .93, 1.) * (core + .6 * rays) * glow, 1.);
        }`
    });
    const points = new T.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = -0.5;         // после затемняющей вуали фона, до всего остального
    points.onBeforeRender = renderer => { mat.uniforms.px.value = renderer.getPixelRatio(); };
    return points;
  }

  function place(points, list) {
    const n = list.length;
    const pos = new Float32Array(n * 3), beat = new Float32Array(n * 4), size = new Float32Array(n);
    list.forEach((s, i) => {
      pos.set([s.u, s.v, s.gain], i * 3);
      // вспышка раз в 4–12 с, дыхание — раз в 15–35 с
      beat.set([
        Math.random() * TAU, 50 + Math.floor(Math.random() * 100),
        Math.random() * TAU, 17 + Math.floor(Math.random() * 23)
      ], i * 4);
      size[i] = 16 + Math.random() * 18;
    });
    const geo = points.geometry;
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('beat', new T.BufferAttribute(beat, 4));
    geo.setAttribute('size', new T.BufferAttribute(size, 1));
  }

  // Росчерк: прямоугольник от хвоста (x = 0) к голове (x = 1), чуть с запасом
  // за голову, чтобы её свечение не обрезалось. Координаты — в полувысотах
  // экрана: y от −1 до 1, x от −aspect до aspect.
  function streak() {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(
      new Float32Array([0, -1, 0, 1.1, -1, 0, 0, 1, 0, 1.1, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    const mat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      side: T.DoubleSide,              // летит и влево, и вправо — обход вершин меняется
      uniforms: {
        head: { value: new T.Vector2() }, dir: { value: new T.Vector2(1, 0) },
        len: { value: 0.3 }, wid: { value: 0.01 }, aspect: { value: 1 }, alpha: { value: 0 }
      },
      vertexShader: `
        uniform vec2 head, dir;
        uniform float len, wid, aspect;
        varying vec2 q;
        void main() {
          q = position.xy;
          vec2 p = head - dir * len * (1. - q.x) + vec2(-dir.y, dir.x) * wid * q.y;
          gl_Position = vec4(p.x / aspect, p.y, ${FAR}, 1.);
        }`,
      fragmentShader: `
        uniform float len, wid, alpha;
        varying vec2 q;
        void main() {
          float along = clamp(q.x, 0., 1.);
          float tail = pow(along, 2.4) * exp(-q.y * q.y * (5. + 26. * (1. - along)));
          float back = (1. - q.x) * len / wid;
          tail *= exp(-pow(max(0., -back), 2.) * 3.);          // нос скруглён, а не обрублен
          float spark = exp(-(back * back + q.y * q.y) * 3.2);
          vec3 color = mix(vec3(.55, .78, 1.), vec3(1.), along * along);
          gl_FragColor = vec4(color * (tail * .75 + spark) * alpha, 1.);
        }`
    });
    const mesh = new T.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -0.5;
    mesh.visible = false;
    return mesh;
  }

  const ease = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

  window.SpaceSky = {
    pick,
    create(scene) {
      const stars = twinkles(), meteor = streak();
      scene.add(stars, meteor);
      let next = 5 + Math.random() * 8, shot = null;

      // Без картинки небо своё: искры — где попало в верхних двух третях
      // кадра, ниже всё равно планета.
      const scatter = () => place(stars, Array.from({ length: STARS }, () => (
        { u: Math.random(), v: 0.3 + Math.random() * 0.7, gain: 0.8 })));
      scatter();

      return {
        setImage(img) {
          const data = img && luminance(img);
          if (data) place(stars, pick(data.lum, data.w, data.h, STARS, Math.random));
          else scatter();
        },
        // Картинка кадрируется через repeat/offset текстуры — звёзды едут вместе с ней.
        fit(tex) {
          const u = stars.material.uniforms;
          if (tex && tex.isTexture) { u.rep.value.copy(tex.repeat); u.off.value.copy(tex.offset); }
          else { u.rep.value.set(1, 1); u.off.value.set(0, 0); }
        },
        update(dt, t) {
          stars.material.uniforms.time.value = t % PERIOD;

          const aspect = innerWidth / innerHeight, m = meteor.material.uniforms;
          if (!shot && t > next) {
            const side = Math.random() < 0.5 ? -1 : 1;
            const slope = (16 + Math.random() * 22) * Math.PI / 180;
            const travel = 0.8 + Math.random() * 0.5;
            shot = {
              t0: t, dur: 0.75 + Math.random() * 0.4, travel,
              len: 0.32 + Math.random() * 0.18,
              dx: side * Math.cos(slope), dy: -Math.sin(slope),
              // стартуем так, чтобы весь путь уместился в кадре
              x: (Math.random() * 1.4 - 0.7) * aspect - side * travel * 0.5,
              y: 0.3 + Math.random() * 0.6
            };
            m.dir.value.set(shot.dx, shot.dy);
            m.wid.value = 0.011 + Math.random() * 0.005;
            meteor.visible = true;
          }
          if (shot) {
            const k = (t - shot.t0) / shot.dur;
            if (k >= 1) {
              shot = null;
              meteor.visible = false;
              next = t + 16 + Math.random() * 22;
            } else {
              m.aspect.value = aspect;
              m.head.value.set(shot.x + shot.dx * shot.travel * k, shot.y + shot.dy * shot.travel * k);
              m.len.value = shot.len * ease(0, 0.3, k);
              m.alpha.value = ease(0, 0.12, k) * (1 - ease(0.6, 1, k));
            }
          }
        }
      };
    }
  };
})();
