// Живая вода под ёлкой: фон-картинка + каустика на песке + тёплое пятно света под ёлкой.
// Water.init(canvas, img, opts) → { cover(), st } ; рисует сам, в своём requestAnimationFrame.
// Всё в координатах картинки: лунки, горизонт — в пикселях исходника, cover() пересчитывает.
// st.tree = [x, y основания, радиус света] — в CSS-пикселях, ставит сцена ёлки.
(function () {
const VS = `attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;
// highp во фрагментном шейдере есть не везде: ТВ-приставка HiSilicon Hi3751 (Mali,
// Android 9) на нём падала при старте ёлки (отчёт /xmas-demo 26.11.2026).
const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uImg; uniform vec2 uRes, uImgSize, uOff; uniform float uScale, uTime, uHorizon;
uniform vec3 uHoles[3];                                   // лунки: x, y, радиус — в пикселях экрана
uniform vec3 uTree;                                       // ёлка: x, y основания, радиус света
vec2 hash2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p)*43758.5453); }
// клеточный шум: расстояние до границы ячеек; точки ячеек плавают — жилки «текут»
float cells(vec2 x, float t){
  vec2 n = floor(x), f = fract(x); float d1 = 8., d2 = 8.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){
    vec2 g = vec2(float(i), float(j)), o = hash2(n + g);
    o = .5 + .42*sin(t + 6.2831*o);
    vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1){ d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return sqrt(d2) - sqrt(d1);
}
float caustic(vec2 p, float t){
  p += .18*vec2(sin(p.y*1.7 + t*.8), cos(p.x*1.3 - t*.7));     // лёгкое «дыхание» воды
  float a = 1. - smoothstep(.0, .16, cells(p, t*.9));
  float b = 1. - smoothstep(.0, .2, cells(p*1.63 + 3.1, t*1.15));
  return a*b*1.6 + .22*(a + b);
}
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  // на сверхшироком экране по бокам — зеркальное продолжение картинки
  vec2 uv = (p - uOff)/uScale/uImgSize;
  uv.x = uv.x < 0. ? -uv.x : (uv.x > 1. ? 2. - uv.x : uv.x);
  vec3 col = texture2D(uImg, uv).rgb;
  float depth = (p.y - uHorizon)/max(uRes.y - uHorizon, 1.);
  if (depth <= 0.){ gl_FragColor = vec4(col, 1.); return; }  // выше дна — только картинка

  // каустика на песке: плоскость пола в мягкой перспективе — у горизонта мельче
  float t = uTime, v = 1./(depth + .45);
  vec2 g = vec2((p.x - uRes.x*.5)/uRes.y * v * 1.5, v * 1.15);
  float c = caustic(g*4.2, t);
  float lum = dot(col, vec3(.3, .55, .15));
  float pool = 0.;
  for (int i = 0; i < 3; i++){ float dx = (p.x - uHoles[i].x)/uRes.x; pool += exp(-dx*dx*9.); }   // под лунками светлее
  float k = smoothstep(0., .12, depth) * (.45 + .55*min(pool, 1.)) * smoothstep(.35, .75, lum);
  float dx = (p.x - uTree.x)/uTree.z, dy = (p.y - uTree.y)/(uTree.z*.36);
  float near = exp(-dx*dx - pow((p.y - uTree.y)/(uTree.z*.32), 2.));
  col += mix(vec3(.72, .95, 1.), vec3(1., .78, .45), clamp(near*1.6, 0., 1.)) * c * k * .55;   // у ёлки блики тёплые

  // тёплый свет гирлянды на песке вокруг ёлки — «дышит»
  float wp = exp(-dx*dx - dy*dy) * smoothstep(-2.5, -.2, dy);
  col += vec3(1., .66, .32) * wp * (.30 + .03*sin(t*1.3) + .02*sin(t*3.7)) * smoothstep(.3, .8, dot(col, vec3(.33)));
  col += vec3(1., .7, .4) * exp(-dx*dx*.6 - pow((p.y - uTree.y + uTree.z*.9)/(uTree.z*1.3), 2.)) * .07;
  gl_FragColor = vec4(col, 1.);
}`;

window.Water = {
  init(canvas, img, opts) {
    const gl = canvas.getContext('webgl', { antialias: false });
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr); gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    const al = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(al); gl.vertexAttribPointer(al, 2, gl.FLOAT, false, 0, 0);
    // Без highp время в шейдере — 16-битное: через минуту шаг уже 1/16 с и вода
    // дёргается. Там гоняем время по кругу в 60 с — раз в минуту узор каустики
    // перескакивает, зато течёт ровно.
    const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    const T_WRAP = hp && hp.precision > 0 ? 0 : 60;
    const U = {};
    for (const n of ['uRes', 'uImgSize', 'uOff', 'uScale', 'uTime', 'uHorizon', 'uHoles', 'uTree']) U[n] = gl.getUniformLocation(pr, n);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // res — доля разрешения экрана для воды (на слабых устройствах можно снизить)
    const st = { tree: [0, 0, 1], res: 1 };
    // Картинка закрывает экран (cover) и прижата к низу — дно видно всегда. Но масштаб не
    // больше, чем нужно, чтобы по высоте влезла полоса от льда (opts.keepTop) до низа:
    // иначе на сверхшироком экране лёд и макушка ёлки уходят за верх. Пустые бока
    // тогда заполняет зеркальное продолжение (в шейдере).
    const cover = (W, H) => {
      const s = Math.min(Math.max(W/img.width, H/img.height), H/(img.height - (opts.keepTop || 0)));
      return { s, ox: (W - img.width*s)/2, oy: H - img.height*s };
    };
    const frame = ms => {
      const dpr = Math.min(devicePixelRatio || 1, 2) * st.res, W = innerWidth, H = innerHeight;
      const cw = Math.round(W*dpr), ch = Math.round(H*dpr);
      if (canvas.width !== cw || canvas.height !== ch){ canvas.width = cw; canvas.height = ch; gl.viewport(0, 0, cw, ch); }
      const c = cover(cw, ch);
      gl.uniform2f(U.uRes, cw, ch); gl.uniform2f(U.uImgSize, img.width, img.height);
      gl.uniform2f(U.uOff, c.ox, c.oy); gl.uniform1f(U.uScale, c.s);
      gl.uniform1f(U.uTime, T_WRAP ? (ms/1000) % T_WRAP : ms/1000); gl.uniform1f(U.uHorizon, c.oy + opts.horizon*c.s);
      gl.uniform3f(U.uTree, st.tree[0]*dpr, st.tree[1]*dpr, st.tree[2]*dpr);
      gl.uniform3fv(U.uHoles, opts.holes.flatMap(h => [c.ox + h[0]*c.s, c.oy + h[1]*c.s, h[2]*c.s]));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    return { cover, st };
  }
};
})();
