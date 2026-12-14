// Вода в аквариуме: лучи света с поверхности и взвесь в толще.
// TankFx.create(scene, { camPos, target, fov, zNear, zFar }) → { update(dt, t) }.
//
// Оба слоя — отдельные объекты сцены, рыб и фон не трогают:
//  · лучи — экранный прямоугольник на дальней глубине: проходит проверку
//    глубины только там, где рыб нет, то есть ложится на фон ЗА рыбками и
//    детский рисунок не засвечивает. Где на картинке дно — знать не нужно,
//    поэтому годится любой фон, и загруженный тоже;
//  · взвесь — сотня точек в объёме кадра, рыбы их заслоняют как положено.
//
// Шейдер лучей обходится без highp: на ТВ-приставках его во фрагментном
// шейдере нет (см. assets/xmas/water.js). Поэтому узор — сумма синусов, а
// фазы приходят уже свёрнутыми в 0…2π: время в шейдер не попадает вовсе.
(function () {
  'use strict';

  var TAU = Math.PI * 2;
  var RAYS = 0.16;       // яркость лучей: добавка к фону, не больше
  var DUST = 110;        // пылинок в кадре

  function rays() {
    var mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: {
        aspect: { value: 1 }, amount: { value: RAYS },
        p1: { value: 0 }, p2: { value: 0 }, p3: { value: 0 }
      },
      vertexShader: [
        'varying vec2 v;',
        'void main() {',
        '  v = position.xy;',
        '  gl_Position = vec4(v, 0.99999, 1.);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec2 v;',
        'uniform float aspect, amount, p1, p2, p3;',
        'void main() {',
        // источник — над кадром и чуть сбоку: лучи расходятся веером, косо
        '  vec2 d = vec2(v.x * aspect + 0.5, v.y - 2.2);',
        '  float a = atan(d.x, -d.y);',
        '  float s = sin(a * 19. + p1) + .7 * sin(a * 37. - p2) + .45 * sin(a * 71. + p3);',
        '  float ray = smoothstep(.1, 1.75, s);',
        // к низу свет рассеивается; у самого верха тоже гасим — там поверхность
        '  float fall = smoothstep(-1.05, .85, v.y);',
        '  float c = ray * fall * fall * amount;',
        '  gl_FragColor = vec4(vec3(.66, .92, 1.) * c, 1.);',
        '}'
      ].join('\n')
    });
    var mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    return mesh;
  }

  // Пылинка живёт в координатах кадра: nx, ny ∈ −1…1 — доля от полуширины и
  // полувысоты обзора на своей глубине z. Объём у сцены — пирамида, и в
  // обычных координатах дальние пылинки сбились бы к центру экрана.
  function dust(o) {
    var pos = new Float32Array(DUST * 3), look = new Float32Array(DUST * 2);
    var drift = [];
    for (var i = 0; i < DUST; i++) {
      pos[i * 3] = Math.random() * 2.3 - 1.15;
      pos[i * 3 + 1] = Math.random() * 2.3 - 1.15;
      pos[i * 3 + 2] = o.zFar + Math.random() * (o.zNear + 2 - o.zFar);
      look[i * 2] = 0.05 + Math.random() * 0.07;           // размер, в единицах сцены
      look[i * 2 + 1] = 0.22 + Math.random() * 0.38;       // непрозрачность
      drift.push({
        fall: 0.006 + Math.random() * 0.016,               // долей кадра в секунду
        sway: 0.004 + Math.random() * 0.01,
        rate: 0.15 + Math.random() * 0.3,
        phase: Math.random() * TAU
      });
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('look', new THREE.BufferAttribute(look, 2));
    var mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: {
        aspect: { value: 1 }, height: { value: 1 },
        tanHalf: { value: Math.tan(o.fov / 2 * Math.PI / 180) },
        cam: { value: new THREE.Vector3().fromArray(o.camPos) },
        centerY: { value: o.target[1] },
        zRange: { value: new THREE.Vector2(o.zNear, o.zFar) }
      },
      vertexShader: [
        'attribute vec2 look;',
        'uniform float aspect, height, tanHalf, centerY;',
        'uniform vec3 cam;',
        'uniform vec2 zRange;',
        'varying float alpha;',
        'void main() {',
        '  float d = cam.z - position.z;',
        '  float half_ = d * tanHalf;',
        '  vec3 world = vec3(cam.x + position.x * half_ * aspect, centerY + position.y * half_, position.z);',
        '  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);',
        '  gl_PointSize = max(1.5, look.x * height / (2. * tanHalf * d));',
        // дальние тонут в толще воды — как рыбки в тумане сцены
        '  float deep = clamp((zRange.x - position.z) / (zRange.x - zRange.y), 0., 1.);',
        // у краёв кадра пылинка гаснет, а не выскакивает при переносе на другую сторону
        '  float edge = 1. - smoothstep(.95, 1.15, max(abs(position.x), abs(position.y)));',
        '  alpha = look.y * mix(1., .3, deep) * edge;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying float alpha;',
        'void main() {',
        '  float r = length(gl_PointCoord * 2. - 1.);',
        '  float soft = 1. - smoothstep(0., 1., r);',
        '  gl_FragColor = vec4(vec3(.82, .95, 1.) * soft * soft * alpha, 1.);',
        '}'
      ].join('\n')
    });
    var points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.onBeforeRender = function (renderer) {
      mat.uniforms.height.value = renderer.domElement.height;
    };
    points.drift = drift;
    return points;
  }

  function wrap(x) { return x > 1.15 ? x - 2.3 : (x < -1.15 ? x + 2.3 : x); }

  window.TankFx = {
    create: function (scene, o) {
      var light = rays(), snow = dust(o);
      scene.add(light, snow);
      var pos = snow.geometry.attributes.position;

      return {
        update: function (dt, t) {
          var aspect = innerWidth / innerHeight;
          var u = light.material.uniforms;
          u.aspect.value = aspect;
          u.p1.value = (t * 0.11) % TAU;
          u.p2.value = (t * 0.17) % TAU;
          u.p3.value = (t * 0.07) % TAU;

          snow.material.uniforms.aspect.value = aspect;
          var a = pos.array, current = 0.004 * Math.sin(t * 0.05);
          for (var i = 0; i < DUST; i++) {
            var k = snow.drift[i];
            a[i * 3] = wrap(a[i * 3] + (current + k.sway * Math.sin(t * k.rate + k.phase)) * dt);
            a[i * 3 + 1] = wrap(a[i * 3 + 1] - k.fall * dt);
          }
          pos.needsUpdate = true;
        }
      };
    }
  };
})();
