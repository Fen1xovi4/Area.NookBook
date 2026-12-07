// «Запекание» детских раскрасок в стеклянные игрушки (перенесено из demos/xmas-ornament/bake.js).
// bakeKidOrnaments(base) → [{ name, kind, hue, cap, canvas }]: готовые спрайты
// (шапочка с петелькой уже дорисована сверху), их можно рисовать обычным drawImage.
(function () {
const VS = `
attribute vec2 a; uniform vec4 uQuad; uniform vec2 uView; varying vec2 vp;
void main(){ vp = a; vec2 p = uQuad.xy + a*uQuad.zw; gl_Position = vec4(p/uView*2.-1., 0., 1.); gl_Position.y *= -1.; }`;
const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vp;
uniform sampler2D uTex, uNrm, uDist; uniform float uAngle, uGloss, uPx, uFlat, uHue, uMat, uSheen, uTrim, uBlur, uKind, uTime, uRib;
const float PI = 3.14159265;
vec3 rotY(vec3 v, float a){ float c = cos(a), s = sin(a); return vec3(c*v.x + s*v.z, v.y, -s*v.x + c*v.z); }
float box(vec2 p, vec2 b, float soft){ vec2 d = abs(p) - b; return 1. - smoothstep(0., soft, max(d.x, d.y)); }
vec3 hue(vec3 c, float a){                       // поворот оттенка: «другой ребёнок взял другие фломастеры»
  const mat3 toY = mat3(.299,.596,.211, .587,-.274,-.523, .114,-.322,.312);
  const mat3 toR = mat3(1.,1.,1., .956,-.272,-1.106, .621,-.647,1.703);
  vec3 y = toY*c; float cs = cos(a), sn = sin(a);
  y.yz = vec2(cs*y.y - sn*y.z, sn*y.y + cs*y.z);
  return clamp(toR*y, 0., 1.);
}
vec3 env(vec3 R){
  vec3 c = mix(vec3(.04,.10,.20), vec3(.42,.62,.90), smoothstep(-.1, .95, R.y));
  c = mix(vec3(.03,.12,.07), c, smoothstep(-.45, .05, R.y));
  vec2 w = R.xy - vec2(-.40, .50);
  float win = box(w, vec2(.22, .26), .04) * smoothstep(-.3, .1, R.z);
  float bars = max(1. - smoothstep(.012, .028, abs(w.x)), 1. - smoothstep(.012, .028, abs(w.y)));
  c += vec3(1., .98, .94) * win * (1. - bars*.8) * 3.;
  c += vec3(.6,.75,1.) * pow(max(dot(R, normalize(vec3(.8,.15,.6))), 0.), 30.) * .6;
  for (int i = 0; i < 6; i++){
    float fi = float(i);
    vec3 P = normalize(vec3(sin(fi*2.4)*.9, -.25 - .1*cos(fi*1.7), .5 + .3*sin(fi*3.1)));
    c += vec3(1., .72, .35) * smoothstep(.06, .0, distance(R, P)) * 1.5;
  }
  return c;
}
vec3 shade(vec3 c, vec3 n, float rim, float fmax){
  c = hue(c, uHue);
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float sat = (mx - mn)/(mx + 1e-3);
  float paper = smoothstep(.72, .9, mn) * (1. - smoothstep(.1, .28, sat));
  vec3 g = vec3(dot(c, vec3(.299, .587, .114)));
  vec3 col = pow(clamp(mix(g, c, 1.5), 0., 1.), vec3(1.35));
  col = mix(col, vec3(.93, .95, 1.), paper);
  vec3 L = normalize(vec3(-.45, .6, .65));
  float diff = .22 + .9*max(dot(n, L), 0.);
  float ao = mix(.45, 1., smoothstep(0., .55, n.z));
  vec3 E = env(reflect(vec3(0., 0., -1.), n));
  float F = .05 + .95*pow(1. - n.z, 4.);
  return col*diff*ao + E*mix(.10, fmax, F)*uGloss + vec3(.55,.7,1.)*rim*.25*uGloss;
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)))*43758.5453); }

// ── вид шара (uKind): 0 стекло, 1 хрусталь, 2 матовый, 3 блёстки; uRib — ребристый ──
// (рёбра совмещаются с любым видом: второй тип шара, 24.11; uKind 4 — старое «рёбра» = стекло с рёбрами)
// Рисунок ребёнка везде один и тот же — меняется поверхность (нормаль nf) и
// то, как она отражает: стекло — эмаль с бликом-окном; хрусталь — ромбические
// грани с искрами (из архивного демо 22.11); матовый — сатин без отражений,
// мягкий широкий блик; блёстки — шар обсыпан мелкими зёрнами, у каждого свой
// наклон: зерно вспыхивает, когда ловит свет, при покачивании искры бегут
// (24.11 — вместо «мятой фольги»); рёбра — выпуклые дольки от
// макушки к низу, блик бежит полосками.
float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7)))*43758.5453); }
// поверхность шара: o — точка в координатах шара, n — экранная нормаль;
// nf — нормаль поверхности на экране, duv — сдвиг рисунка (преломление), edge/glint — для хрусталя
void surface(vec3 o, vec3 n, out vec3 nf, out vec2 duv, out float edge, out float glint){
  nf = n; duv = vec2(0.); edge = 0.; glint = 0.;
  if (uKind > .5 && uKind < 1.5){                    // хрусталь: ромбические грани
    float lat = asin(clamp(o.y, -1., 1.)), lon = atan(o.x, o.z);
    float rows = 11., cols = 22.;
    vec2 ab = vec2((lat/PI + .5)*rows, (lon/(2.*PI) + .5)*cols);
    vec2 q = vec2(ab.x + ab.y, ab.x - ab.y), cq = floor(q) + .5, f = fract(q) - .5;
    vec2 c = vec2((cq.x + cq.y)*.5, (cq.x - cq.y)*.5);
    float latc = (c.x/rows - .5)*PI, lonc = (c.y/cols - .5)*2.*PI;
    nf = rotY(vec3(cos(latc)*sin(lonc), sin(latc), cos(latc)*cos(lonc)), uAngle);
    nf = normalize(nf + (fract(sin(dot(cq, vec2(3.1, 7.7)))*917.3) - .5)*vec3(.12, .12, 0.));
    edge = 1. - smoothstep(.0, .035, .5 - max(abs(f.x), abs(f.y)));
    float h = fract(sin(dot(cq, vec2(12.9898, 78.233)))*43758.5453);
    float tw = pow(max(sin(uTime*1.7 + h*60.), 0.), 24.) * step(.82, h);
    float cross = exp(-abs(f.x)*60.)*exp(-abs(f.y)*9.) + exp(-abs(f.y)*60.)*exp(-abs(f.x)*9.);
    glint = tw * (cross + exp(-dot(f, f)*90.)) * smoothstep(.1, .5, n.z);
    duv = (nf.xy - n.xy)*vec2(.05, -.05);
  } else if (uKind > 2.5 && uKind < 3.5){            // блёстки: зерно — клетка, наклон случайный
    vec3 cell = floor(o*95.);
    vec3 rn = vec3(h3(cell + 1.7), h3(cell + 5.3), h3(cell + 9.1))*2. - 1.;
    nf = rotY(normalize(o + rn*.95), uAngle);
    glint = h3(cell + 3.3);                          // «сорт» зерна: одни ярче, другие тусклее
  }
  if (uRib > .5 || uKind > 3.5){                     // рёбра: 10 долек от макушки к низу, поверх вида
    float lon = atan(o.x, o.z), k = 10.;             // ложбинки — lon = m·18° (их же пунктиром печатает лист)
    vec3 t = rotY(vec3(cos(lon), 0., -sin(lon)), uAngle);
    float r = sin(lon*k);
    float sharp = sign(r)*pow(abs(r), .6);           // дольки выпуклые, ложбинки уже
    nf = normalize(nf + t*sharp*.8*sqrt(max(0., 1. - o.y*o.y)));
  }
}
vec3 ballShade(vec3 c, vec3 n, vec3 nf, float rim, float edge, float glint){
  c = hue(c, uHue);
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float sat = (mx - mn)/(mx + 1e-3);
  float paper = smoothstep(.72, .9, mn) * (1. - smoothstep(.1, .28, sat));
  vec3 g = vec3(dot(c, vec3(.299, .587, .114)));
  vec3 col = pow(clamp(mix(g, c, 1.5), 0., 1.), vec3(1.35));
  col = mix(col, vec3(.93, .95, 1.), paper);
  vec3 L = normalize(vec3(-.45, .6, .65));
  float ao = mix(.45, 1., smoothstep(0., .55, n.z));
  vec3 E = env(reflect(vec3(0., 0., -1.), nf));
  float F = .05 + .95*pow(1. - nf.z, 4.);
  if (uKind > 1.5 && uKind < 2.5){                   // матовый: сатин
    float wrap = max(dot(nf, L)*.6 + .4, 0.);
    vec3 H = normalize(L + vec3(0., 0., 1.));
    float sp = pow(max(dot(nf, H), 0.), 9.);
    vec3 cm = pow(col, vec3(.9));
    return cm*(.12 + .95*wrap)*ao + mix(cm, vec3(1.), .55)*sp*.3 + cm*pow(1. - n.z, 2.)*.22;
  }
  float diff = .22 + .9*max(dot(nf, L), 0.);
  if (uKind > 2.5 && uKind < 3.5){                   // блёстки: вся поверхность — зерно, искры в цвет рисунка
    float lit = .42 + .75*max(dot(n, L), 0.);                     // шар целиком: светлая сторона и тень (светлее с 24.11)
    float grain = .78 + .5*glint*glint;                           // каждое зерно своей яркости (разброс меньше — узор читается)
    float face = max(dot(nf, L), 0.);                             // зерно повёрнуто к свету
    vec3 H = normalize(L + vec3(0., 0., 1.));
    float sp = pow(max(dot(nf, H), 0.), 12.);
    float win = max(dot(E, vec3(.333)) - .8, 0.)*.5;             // отблеск окна и огоньков
    float tw = .8 + .2*sin(uTime*3. + glint*40.);
    vec3 cg = pow(col, vec3(.75));
    cg = clamp(mix(vec3(dot(cg, vec3(.299, .587, .114))), cg, 1.3), 0., 1.);   // цветная блёстка: белые искры не разбавляют бледный цвет в серый
    float m = lit*ao*grain*(.72 + .45*face);
    m = m < .9 ? m : .9 + (m - .9)*.3;                            // мягкий потолок: светлый узор не выгорает в белое
    vec3 o = cg*m;
    o += mix(cg, vec3(1.), .25)*(sp*1.5 + win)*tw*lit;
    o += vec3(1.)*pow(sp, 3.)*step(.93, glint)*1.2*tw;            // редкие белые искорки
    return o;
  }
  vec3 o = col*diff*ao + E*mix(.10, .95, F)*uGloss + vec3(.55, .7, 1.)*rim*.25*uGloss;
  if (uKind > .5 && uKind < 1.5) o += edge*(E*.18 + .03) + vec3(1., .97, .9)*glint*1.6;
  return o;
}

// Бархат: ни бликов, ни отражений. Ворс ловит свет вскользь — светятся края и
// изгибы («налёт»), а обращённое к нам темнее и гуще. Штрихи фломастера ворс
// прячет: цвет берём размытым. По краю ленты — золотой витой кант.
vec3 velvet(vec2 uv, vec3 n){
  // два размытия: ближнее — цвет ткани, дальнее — чем залить недокрашенное
  vec3 c = vec3(0.), cf = vec3(0.); float wf = 0.;
  for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++){
    vec2 o = vec2(float(i), float(j));
    c += texture2D(uTex, uv + o*uBlur).rgb;
    vec3 t = texture2D(uTex, uv + o*uBlur*5.).rgb;
    float tm = min(t.r, min(t.g, t.b)), tx = max(t.r, max(t.g, t.b));
    float w = smoothstep(.12, .3, (tx - tm)/(tx + 1e-3));          // только закрашенное
    cf += t*w; wf += w;
  }
  c /= 25.;
  float mn = min(c.r, min(c.g, c.b)), mx = max(c.r, max(c.g, c.b));
  float paper = smoothstep(.6, .85, mn) * (1. - smoothstep(.1, .3, (mx - mn)/(mx + 1e-3)));
  if (wf > .5) c = mix(c, cf/wf, paper);                            // дырку заливаем тканью вокруг
  c = hue(c, uHue);
  vec3 g = vec3(dot(c, vec3(.299, .587, .114)));
  vec3 col = pow(clamp(mix(g, c, 1.8), 0., 1.), vec3(1.9));         // глубокий, «поглощающий» цвет
  vec3 L = normalize(vec3(-.45, .6, .65));
  float ndl = max(dot(n, L), 0.);
  float fib = hash(floor(uv*520.)), fib2 = hash(floor(uv*900.) + 7.);
  float face = pow(max(n.z, 0.), 2.5);                              // смотрит на нас — ворс «стоит», темнее
  vec3 o = col*(.10 + .75*ndl)*mix(1., .55, face)*(.86 + .26*fib);
  float rim = pow(1. - n.z, 1.15);
  o += mix(col, vec3(1., .9, .9), .35) * rim * (.25 + .9*ndl) * uSheen * 1.1;
  o += vec3(1., .9, .85) * step(.994, fib2) * ndl * .5;
  // золотой витой кант
  float d = texture2D(uDist, uv).r*10.;
  float band = (1. - smoothstep(2.4, 3.0, d)) * uTrim;
  if (band > 0.){
    float tw = sin((uv.x - uv.y)*260. + d*3.)*.5 + .5;                // вита шнура
    float bump = sin(clamp(d/2.7, 0., 1.)*3.14159);                  // шнур круглый в сечении
    vec3 nb = normalize(n + vec3(0., 0., .6*bump));
    vec3 gold = vec3(1., .76, .32);
    vec3 E = env(reflect(vec3(0., 0., -1.), nb));
    vec3 gc = gold*(.25 + .75*max(dot(nb, L), 0.))*(.45 + .55*tw) + gold*E*.7;
    gc += vec3(1., .95, .8)*pow(tw, 8.)*.35*max(dot(nb, L), 0.);
    float inner = smoothstep(2.4, 2.75, d) - smoothstep(2.75, 3.0, d); // тень между кантом и тканью
    o = mix(o, gc, band) * (1. - .35*inner);
  }
  return o;
}

void main(){
  if (uFlat > .5){
    vec2 uv = vp*.5 + .5;
    vec4 nm = texture2D(uNrm, uv);
    if (nm.a < .02) discard;
    vec3 n0 = nm.rgb*2. - 1.;
    n0 = normalize(vec3(n0.xy*.75, max(n0.z, .25)));
    vec3 nn = normalize(rotY(n0, uAngle));
    vec3 o = uMat > .5 ? velvet(uv, nn) : shade(texture2D(uTex, uv).rgb, nn, 0., .55);
    gl_FragColor = vec4(o*nm.a, nm.a);
    return;
  }
  float r2 = dot(vp, vp);
  if (r2 > 1.) discard;
  vec3 n = vec3(vp.x, -vp.y, sqrt(1. - r2));
  vec3 o = rotY(n, -uAngle);
  float th = acos(clamp(o.z, -1., 1.));
  float rho = th < PI*.5 ? th/(PI*.5) : (PI - th)/(PI*.5);
  vec2 dir = length(o.xy) > 1e-5 ? normalize(o.xy) : vec2(0.);
  vec2 uv = vec2(dir.x, -dir.y)*rho*.48 + .5;
  vec3 nf; vec2 duv; float edge, glint;
  surface(o, n, nf, duv, edge, glint);
  vec3 outc = ballShade(texture2D(uTex, uv + duv).rgb, n, nf, smoothstep(.93, 1., sqrt(r2)), edge, glint);
  float aa = clamp((1. - sqrt(r2))*uPx, 0., 1.);
  gl_FragColor = vec4(outc*aa, aa);
}`;

const load = src => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });

// материал по умолчанию; opts.material = { bow: 'glass' } и т. п. переопределяет
const MATERIAL = { bow: 'velvet' };

// Шапочка шара: ширина в долях радиуса. Было .42 — на ёлке шапочку не видно,
// шар не «висит» (сравнение с эталоном 24.11.2026); .63 ≈ треть диаметра, как у настоящих.
const BALL_CAP = window.BALL_CAP = { w: .63 };

// Виды шара (uKind в шейдере). Рисунок тот же — другая поверхность.
const BALL_FINISH = window.BALL_FINISH = { glass: 0, crystal: 1, matte: 2, glitter: 3, ribs: 4 };   // ribs — старое имя: стекло с рёбрами
const finishOf = f => BALL_FINISH[f] ?? (typeof f === 'number' ? f : 0);

// Один WebGL-контекст запекания на всю страницу: игрушки приходят по одной
// весь вечер, и заводить контекст на каждую — значит упереться в предел
// браузера. Раньше был контекст на каждый размер (шары, лампочки, звезда,
// крупный шар для показа) — 3–4 штуки на всю жизнь страницы; на телевизоре
// (Philips PUS7000, Chrome 112, предел ~8 контекстов) из-за них браузер гасил
// самые старые — воду и рыб (замер 26.11.2026). Теперь размер меняется
// на месте: холст другого размера, тот же контекст и шейдер.
let BAKER = null;
function baker(S, opts){
  if (!BAKER) BAKER = makeGL(S, S, opts);
  const b = BAKER, gl = b.gl;
  if (b.S !== S){
    b.glc.width = b.glc.height = S; b.S = S;
    gl.viewport(0, 0, S, S); gl.uniform2f(b.u('uView'), S, S);
  }
  gl.uniform1f(b.u('uSheen'), opts.sheen ?? 1); gl.uniform1f(b.u('uTrim'), opts.trim ?? 1);
  return b;
}
function makeGL(Wd, Ht, opts){
  const glc = document.createElement('canvas'); glc.width = Wd; glc.height = Ht;
  const gl = glc.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl) throw new Error('нет WebGL');
  const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog); gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  const aL = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(aL); gl.vertexAttribPointer(aL, 2, gl.FLOAT, false, 0, 0);
  const u = n => gl.getUniformLocation(prog, n);
  gl.uniform1i(u('uTex'), 0); gl.uniform1i(u('uNrm'), 1); gl.uniform1i(u('uDist'), 2);
  gl.uniform1f(u('uSheen'), opts.sheen ?? 1); gl.uniform1f(u('uTrim'), opts.trim ?? 1);
  gl.uniform2f(u('uView'), Wd, Ht); gl.uniform1f(u('uGloss'), 1);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.viewport(0, 0, Wd, Ht);
  const tex = (img, mip) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    if (mip){ gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
    else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  return { S: Wd, gl, glc, u, tex };
}

// рисунок шара → текстура: белая подложка (вне круга шейдер всё равно не смотрит)
function ballTex(b, img, n = 512){                 // n — сторона текстуры (BallLive берёт меньше: шаров много)
  const cc = document.createElement('canvas'); cc.width = cc.height = n;
  const x = cc.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, n, n); x.drawImage(img, 0, 0, n, n);
  return b.tex(cc, true);
}

// один кадр игрушки: шапочка с петелькой + стекло, обрезано по содержимому
function render(b, it, T, N, D, imgW, cap, h, ang, mat, box, kind = 0, rib = 0){
  const { S, gl, glc, u } = b;
  gl.uniform1f(u('uKind'), kind); gl.uniform1f(u('uTime'), 0); gl.uniform1f(u('uRib'), rib);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T);
  let hw, hh; const cy = S*.56;
  if (it.kind === 'ball'){ hw = hh = S*.4; gl.uniform1f(u('uFlat'), 0); gl.uniform1f(u('uPx'), hw); }
  else {
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, N);
    hh = S*.4; hw = hh*it.aspect; if (hw > S*.46){ hh *= S*.46/hw; hw = S*.46; }
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, D);
    gl.uniform1f(u('uBlur'), 2.2/imgW);
    gl.uniform1f(u('uFlat'), 1); hw *= Math.abs(Math.cos(ang));
  }
  gl.uniform1f(u('uHue'), h); gl.uniform1f(u('uAngle'), ang); gl.uniform1f(u('uMat'), mat);
  gl.uniform4f(u('uQuad'), S/2, cy, hw, hh);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  const c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d');
  const top = cy - hh;
  if (it.cap && cap){
    const cw = it.kind === 'ball' ? hh*BALL_CAP.w : Math.min(hh*.28, S*.12), ch = cw*cap.height/cap.width;
    x.drawImage(cap, S/2 - cw/2, top - ch*.78, cw, ch);
  }
  x.drawImage(glc, 0, 0);
  return trim(c, box);
}

window.bakeKidOrnaments = async function (base, hues = [0, 2.1, -1.7], angles = [0], opts = {}) {
  const b = baker(opts.size || 320, opts);
  const cap = await load(base + '../tex/cap.png');
  const list = await (await fetch(base + 'list.json')).json();
  const out = [];
  const mats = { ...MATERIAL, ...(opts.material || {}) };
  for (const it of list){
    if (opts.only && !opts.only.includes(it.name)) continue;
    const img = await load(base + it.name + '.png');
    let T, N = null, D = null;
    if (it.kind === 'ball') T = ballTex(b, img);
    else { T = b.tex(img, false); N = b.tex(await load(base + it.name + '-n.png'), false); D = b.tex(await load(base + it.name + '-d.png'), false); }
    const mat = mats[it.name] === 'velvet' ? 1 : 0;
    for (const h of hues){
      const frames = angles.map(ang => render(b, it, T, N, D, img.width, cap, h, ang, mat));
      out.push({ name: it.name, kind: it.kind, cap: it.cap, hue: h, canvas: frames[0], frames });
    }
    for (const t of [T, N, D]) if (t) b.gl.deleteTexture(t);
  }
  return out;
};

// Шар из детского рисунка (квадрат вокруг круга, как режет сканер) → спрайт.
// cap — картинка шапочки с петелькой (грузится один раз снаружи).
// .box у спрайта — где он лежал в квадрате S×S до обрезки (нужно BallLive).
// opts.finish — вид шара: 'glass' (по умолчанию) | 'crystal' | 'matte' | 'glitter'; opts.ribs — ребристый
window.bakeBall = function (img, cap, opts = {}) {
  const b = baker(opts.size || 320, opts);
  const T = ballTex(b, img);
  const c = render(b, { kind: 'ball', cap: true }, T, null, null, img.width, cap, 0, 0, 0, undefined, finishOf(opts.finish), opts.ribs ? 1 : 0);
  b.gl.deleteTexture(T);
  return c;
};

// Живое покачивание шаров (как «Покачивание» в архивном демо 22.11): рисунок
// поворачивается вокруг вертикальной оси, блики стоят. Заранее запечённые кадры
// дёргались, поэтому шары рисуются шейдером каждый кадр — все сразу, за один
// проход, в общий холст-атлас (клетка S×S на шар; свой WebGL-контекст).
// Шар внутри непрозрачный, так что поверх неподвижного спрайта bakeBall того же
// размера S достаточно положить живой шар: шапочка остаётся от спрайта.
//   const L = BallLive(S); const h = L.add(img); … L.draw([[h, angle], …]);
//   ctx.drawImage(L.canvas, ...L.src(h, sprite.box), dx, dy, dw, dh); L.remove(h);
window.BallLive = function (S, opts = {}) {
  const COLS = Math.max(1, Math.min(opts.cols || 16, Math.floor(4096/S)));   // холст не шире 4096
  const b = makeGL(S*COLS, S, opts);
  const cells = [], free = [];                     // клетка → handle
  function size(n){
    const rows = Math.max(1, Math.ceil(n/COLS)), h = rows*S;
    if (b.glc.height < h){
      b.glc.height = h; b.gl.viewport(0, 0, b.glc.width, h);
      b.gl.uniform2f(b.u('uView'), b.glc.width, h);
    }
  }
  return {
    canvas: b.glc,
    add(img, finish, ribs){
      const cell = free.length ? free.pop() : cells.length;
      const h = { cell, T: ballTex(b, img, S > 160 ? 512 : 256), kind: finishOf(finish), rib: ribs ? 1 : 0 };
      cells[cell] = h; size(cells.length);
      return h;
    },
    remove(h){
      if (!h || cells[h.cell] !== h) return;
      b.gl.deleteTexture(h.T); cells[h.cell] = null; free.push(h.cell);
    },
    draw(list){
      const { gl, u } = b;
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(u('uFlat'), 0); gl.uniform1f(u('uHue'), 0); gl.uniform1f(u('uMat'), 0);
      gl.uniform1f(u('uPx'), S*.4); gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(u('uTime'), performance.now()/1000);    // искры хрусталя
      for (const [h, ang] of list){
        if (!h || cells[h.cell] !== h) continue;
        gl.bindTexture(gl.TEXTURE_2D, h.T);
        gl.uniform1f(u('uAngle'), ang); gl.uniform1f(u('uKind'), h.kind); gl.uniform1f(u('uRib'), h.rib);
        gl.uniform4f(u('uQuad'), (h.cell % COLS)*S + S/2, Math.floor(h.cell/COLS)*S + S*.56, S*.4, S*.4);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    },
    // откуда брать шар для спрайта с рамкой box: [sx, sy, sw, sh]
    src(h, box){ return [(h.cell % COLS)*S + box.x0, Math.floor(h.cell/COLS)*S + box.y0, box.w, box.h]; },
  };
};

// обрезка по содержимому; box — готовая рамка (кадры одного шара), без чтения пикселей
function trim(c, box){
  if (!box){
    const x = c.getContext('2d'), d = x.getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
    for (let y = 0; y < c.height; y++) for (let i = 0; i < c.width; i++){
      if (d[(y*c.width + i)*4 + 3] > 8){ if (i < x0) x0 = i; if (i > x1) x1 = i; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    box = { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  const o = document.createElement('canvas'); o.width = box.w; o.height = box.h;
  o.getContext('2d').drawImage(c, -box.x0, -box.y0);
  o.box = box;
  return o;
}
})();
