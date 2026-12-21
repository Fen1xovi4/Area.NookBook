// Scenery used only by the forest and prehistoric valley. Distances are
// relative to the viewer, so the geometry budget stays fixed on long runs.
(function () {
  'use strict';
  const T = THREE, tau = Math.PI * 2;
  const path = z => -1.55 + 1.55 * Math.sin(z * tau / 32);

  function create(scene, forest) {
    // Wind phases arrive folded into 0…2π: no growing time in the shaders,
    // which must not count on highp (see assets/tank-fx.js).
    const root = new T.Group(), wind = { value: new T.Vector3() };
    scene.add(root);
    let seed = 193;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    // Cap vertex load on small displays without changing the route, flower
    // landing logic, or collision geometry.
    const compact = Math.min(innerWidth,innerHeight)<600 && devicePixelRatio>1;
    const floor = forest ? -5.7 : 0;
    const length = 16, count = forest ? 5 : 4, strips = [], flowers = [];
    // One draw per strip. The fourth attribute controls flex at the tips.
    const material = new (forest ? T.MeshBasicMaterial : T.MeshLambertMaterial)({
      vertexColors: true, side: T.DoubleSide, transparent: forest, toneMapped: false
    });
    // Forest only: haze in the colours of the photo behind the scene
    // (scene.background), as a coarse smoothed map of it (see hazeFrom).
    const GX = 8, GY = 16;
    const map = new T.DataTexture(new Uint8Array(GX * GY * 4), GX, GY, T.RGBAFormat);
    map.magFilter = map.minFilter = T.LinearFilter;
    map.generateMipmaps = false;
    const hazeMap = { value: map }, backdropMatrix = { value: new T.Matrix3() };
    const hazeOn = { value: 0 }, exposure = { value: 0 };
    // Tone of the picture: the scenery's colours are made for a daylit
    // forest, and under a night sky they stood out as bright green paper.
    // grade tints and darkens them towards the picture (see hazeFrom).
    const grade = { value: new T.Vector3(1, 1, 1) }, chroma = { value: 1 };
    material.onBeforeCompile = shader => {
      shader.uniforms.wind = wind;
      Object.assign(shader.uniforms, { hazeMap, backdropMatrix, hazeOn, exposure, grade, chroma });
      shader.vertexShader = 'varying vec3 local; uniform vec3 wind; attribute float flex, upright; varying float depth, standing; varying vec3 screen;\n' +
        'attribute vec4 bark; varying vec4 barkV;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', `
          local = position;
          barkV = bark;
          standing = upright;
          vec3 transformed = position;
          transformed.x += flex * (sin(wind.x + position.z*.7 + position.x*.35)
            + .35*sin(wind.y + position.x));
        `).replace('#include <project_vertex>', '#include <project_vertex>\n depth = -mvPosition.z;\n screen = gl_Position.xyw;');
      // Detail stays anchored to the geometry while the strip moves.
      // Bark: trunks and branches carry the angle round their axis (cos, sin)
      // and the length along it; furrows wind lengthwise, with moss at the
      // foot of a trunk. Whole multiples of the angle keep the seam closed.
      shader.fragmentShader = 'varying vec3 local; varying vec4 barkV;\n'+shader.fragmentShader.replace(
        '#include <color_fragment>',`
          #include <color_fragment>
          vec2 uvDetail = local.xz+local.y*vec2(.17,.13);
          uvDetail += .055*sin(uvDetail.yx*6.+sin(uvDetail*4.));
          float bark = sin(uvDetail.x*38.+uvDetail.y*27.+2.*sin(uvDetail.x*6.+local.y));
          float grain = fract(52.982*fract(dot(floor(uvDetail*105.),vec2(.06711,.00584))));
          float lightPatch = sin(uvDetail.x*5.+sin(uvDetail.y*3.))*cos(uvDetail.y*4.+uvDetail.x);
          diffuseColor.rgb *= .89+.19*grain+.13*lightPatch+.045*bark;
          if (barkV.w > .5) {
            float ang = atan(barkV.y, barkV.x), along = barkV.z;
            float wave = ang*13. + 1.1*sin(along*.55 + ang*2.) + .45*sin(along*1.9 + ang*5.);
            float ridge = abs(sin(wave));
            float flake = fract(52.982*fract(dot(floor(vec2(ang*9., along*2.6)), vec2(.06711,.00584))));
            float moss = (1. - smoothstep(.2, 2.6, along + .8*sin(ang*3.))) * smoothstep(-.3, .7, barkV.y);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.075, .13, .035), moss*.55*smoothstep(.2, .7, ridge));
            diffuseColor.rgb *= mix(.5, 1.1, smoothstep(.12, .7, ridge)) * (.9 + .2*flake);
          }
        `);
      // Distant trees, ferns and flowers sink into haze and stay opaque:
      // plain transparency let the photo show through the trunks, and the
      // trees looked like ghosts walking at the viewer. The haze is the
      // photo's broad colour at that place on screen (see hazeFrom), without
      // its detail: the blurred photo itself made smudges like frosted
      // glass. In the haze a thing keeps part of its light and
      // shade — trunks a little darker, leaves a little lighter — or it
      // would turn into a flat cardboard cut-out. The flat ground still
      // dissolves into the photo's own path, and everything dissolves at
      // the very edge of the trail. The background is drawn with ACES tone
      // mapping and this material without it, so the haze goes through the
      // same curve (r128 tonemapping_pars_fragment).
      if (forest) shader.fragmentShader = `varying float depth, standing; varying vec3 screen;
        uniform sampler2D hazeMap; uniform mat3 backdropMatrix; uniform float hazeOn, exposure, chroma; uniform vec3 grade;
        vec3 hazeTone(vec3 c) {
          const mat3 into = mat3(vec3(.59719,.07600,.02840), vec3(.35458,.90834,.13383), vec3(.04823,.01566,.83777));
          const mat3 back = mat3(vec3(1.60475,-.10208,-.02434), vec3(-.53108,1.10813,-.07619), vec3(-.07367,-.00605,1.07602));
          c = into * (c * exposure / .6);
          c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .4329510) + .238081);
          return clamp(back * c, 0., 1.);
        }\n` + shader.fragmentShader.replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );', `
          vec2 seen = screen.xy / screen.z * .5 + .5;
          vec3 behind = sRGBToLinear(texture2D(hazeMap, (backdropMatrix * vec3(seen, 1.)).xy)).rgb;
          if (exposure > 0.) behind = hazeTone(behind);
          outgoingLight = mix(vec3(dot(outgoingLight, vec3(.2126, .7152, .0722))), outgoingLight, chroma) * grade;
          float own = dot(outgoingLight, vec3(.2126, .7152, .0722));
          behind *= clamp(pow(max(own, .001) / .08, .4), .55, 1.25);
          // At night the photo's colour veils even the near things a little.
          outgoingLight = mix(outgoingLight, behind, hazeOn * standing * max(smoothstep(12., 33., depth), (1. - chroma) * .4));
          diffuseColor.a *= 1. - smoothstep(mix(13., 31., standing * hazeOn), 39., depth);
          gl_FragColor = vec4( outgoingLight, diffuseColor.a );`);
    };
    // The page passes its background texture (and renderer, for the tone
    // curve) whenever the picture changes. The haze map is the picture cut
    // into 8×16 cells and smoothed: dark foliage at the sides, pale distance
    // in the middle, and nothing finer. One colour per row could not fit:
    // its average was muddy olive and its palest tones whitish, and either
    // way the trees stood out as pillars against the sides of the picture.
    // Each cell leans a little towards its palest quarter, a third less
    // saturated, as distance does. Colours are mixed in linear light and
    // stored as sRGB, so dark cells keep their precision. A picture that
    // cannot be read (foreign origin) leaves the old plain dissolve.
    const toLinear = c => (c /= 255) <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
    const toByte = c => Math.round(255 * (c <= .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055));
    const lum = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
    function hazeFrom(image) {
      const cw = 12, ch = 8, w = GX * cw, h = GY * ch, canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const g = canvas.getContext('2d');
      g.drawImage(image, 0, 0, w, h);
      const px = g.getImageData(0, 0, w, h).data, cells = [], whole = [0, 0, 0];
      for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) {
        const list = [], mean = [0, 0, 0], pale = [0, 0, 0];
        for (let y = gy * ch; y < (gy + 1) * ch; y++) for (let x = gx * cw; x < (gx + 1) * cw; x++) {
          const i = (y * w + x) * 4, c = [toLinear(px[i]), toLinear(px[i + 1]), toLinear(px[i + 2])];
          list.push(c);
          for (let k = 0; k < 3; k++) { mean[k] += c[k] / (cw * ch); whole[k] += c[k] / (w * h); }
        }
        list.sort((a, b) => lum(b) - lum(a));
        const n = list.length >> 2;
        for (let j = 0; j < n; j++) for (let k = 0; k < 3; k++) pale[k] += list[j][k] / n;
        cells.push([mean, pale]);
      }
      // A dark picture's palest quarter is its glowing lights: leaning to
      // them would grey the night, so the lean fades with the brightness.
      const lean = .3 * Math.min(1, lum(whole) / .215) ** 1.5;
      cells.forEach(([mean, pale], i) => {
        const l = lum(pale);
        cells[i] = mean.map((v, k) => v + (pale[k] + (l - pale[k]) * .35 - v) * lean);
      });
      const at = (x, y) => cells[Math.min(GY - 1, Math.max(0, y)) * GX + Math.min(GX - 1, Math.max(0, x))];
      const out = map.image.data;
      for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) {
        const c = [0, 0, 0];
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const wt = (2 - Math.abs(dx)) * (2 - Math.abs(dy)) / 16, s = at(gx + dx, gy + dy);
          for (let k = 0; k < 3; k++) c[k] += s[k] * wt;
        }
        // Picture rows run top-down; texture rows bottom-up (v = 0 at the bottom).
        const o = ((GY - 1 - gy) * GX + gx) * 4;
        for (let k = 0; k < 3; k++) out[o + k] = toByte(c[k]);
        out[o + 3] = 255;
      }
      map.needsUpdate = true;
      // The scenery was coloured for forest-01: its hue and brightness give
      // no change. A darker picture darkens the scenery (less than itself,
      // the drawings must still read) and drains its colour, as night does:
      // a tint alone cannot turn green leaves blue. Its hue tints the rest.
      // Day pictures (forest-01, -03) stay near 1; below three quarters of
      // forest-01's brightness the scenery falls fast towards night, where
      // its own flat colours would glow grey against the dark photo.
      const l = lum(whole), ref = [.74, 1.1, .75], ratio = l / .215;
      const tint = whole.map((v, k) => Math.min(1.8, Math.max(.75, 1 + (v / l / ref[k] - 1) * .9)));
      const bright = (ratio >= .75 ? Math.min(1.03, (ratio / .75) ** .3) : Math.max(.15, 1 - (.75 - ratio) * 2.4)) / lum(tint);
      chroma.value = Math.min(1, Math.max(.3, 1 - (.75 - ratio) * 1.9));
      grade.value.set(tint[0] * bright, tint[1] * bright, tint[2] * bright);
    }
    function haze(texture, renderer) {
      let ok = !!(texture && texture.isTexture && texture.image);
      if (ok) try { hazeFrom(texture.image); } catch (e) { ok = false; }
      if (!ok) { grade.value.set(1, 1, 1); chroma.value = 1; }
      if (ok) backdropMatrix.value = texture.matrix;   // three updates it when drawing the background
      hazeOn.value = ok ? 1 : 0;
      exposure.value = renderer && renderer.toneMapping === T.ACESFilmicToneMapping ? renderer.toneMappingExposure : 0;
    }

    // The same haze colour for a point on screen (NDC −1…1), in linear light
    // before the tone curve: insects are tone-mapped like the photo, so they
    // take it as is. null when the picture could not be read.
    const probe = new T.Vector3();
    function hazeAt(x, y) {
      if (!hazeOn.value) return null;
      probe.set(x * .5 + .5, y * .5 + .5, 1).applyMatrix3(backdropMatrix.value);
      const d = map.image.data, u = Math.min(GX - 1, Math.max(0, probe.x * GX - .5)), v = Math.min(GY - 1, Math.max(0, probe.y * GY - .5));
      const x0 = Math.floor(u), y0 = Math.floor(v), x1 = Math.min(GX - 1, x0 + 1), y1 = Math.min(GY - 1, y0 + 1), fx = u - x0, fy = v - y0;
      const c = [0, 0, 0];
      for (const [gx, gy, w] of [[x0, y0, (1 - fx) * (1 - fy)], [x1, y0, fx * (1 - fy)], [x0, y1, (1 - fx) * fy], [x1, y1, fx * fy]])
        for (let k = 0; k < 3; k++) c[k] += toLinear(d[(gy * GX + gx) * 4 + k]) * w;
      return c;
    }

    function strip(index) {
      const positions = [], colors = [], flex = [], indices = [], barks = [];
      const color = new T.Color();
      let barkAt = null;   // [cos, sin, along] while building a trunk or branch
      function vertex(x, y, z, tint, light, bend = 0) {
        positions.push(x, floor + y, z);
        if (barkAt) barks.push(barkAt[0], barkAt[1], barkAt[2], 1); else barks.push(0, 0, 0, 0);
        color.setHex(tint).convertSRGBToLinear().multiplyScalar(forest ? light : light*.46);
        colors.push(color.r, color.g, color.b);
        flex.push(bend);
        return flex.length - 1;
      }
      function quad(a, b, c, d) { indices.push(a,b,c, a,c,d); }
      const localZ = z => z-index*length-32*Math.round((z-index*length)/32);
      const center = z => forest ? 1.5 * Math.sin((z - index * length) * tau / 80) : path(z - index * length);
      // Broken sunlight, exposed earth and moss along the trail.
      const cols = compact ? 60 : 78, rows = compact ? 44 : 60;
      for (let j = 0; j <= rows; j++) {
        const z = -length * j / rows;
        for (let i = 0; i <= cols; i++) {
          const x = (i/cols - .5) * (forest ? 50 : 38);
          const edge = Math.abs(x - center(z)) + .16 * Math.sin(z * tau/length*5) + .28*random() * Math.sin(-z*Math.PI/length);
          const soil = edge < (forest ? 2.45 : 1.42);
          const phase = z * tau / length;
          const sun = Math.sin(x*1.3+phase*3)+Math.cos(phase*4-x*.5)+.55*Math.sin(4*x+phase*8);
          const lit = (.87 + .25 * (random()-.5)*Math.sin(-z*Math.PI/length)) * (1 + .25 * sun);
          const tint = forest ? (soil ? 0x90744b : 0x3e622c) : (soil ? 0xd8b37c : 0x789641);
          const hill = Math.max(0, Math.abs(x) - (forest ? 7 : 15));
          const id = vertex(x, .003 + hill * .24 * (1 + .35 * Math.cos(x + z * .393)), z, tint, lit);
          if (j && i) quad(id-cols-2, id-1, id, id-cols-1);
        }
      }
      const ground = flex.length;   // everything after the ground stands upright
      // Curved fern stems with paired, tapered leaflets.
      function fern(x, y, z, scale, angle, tint) {
        const dx = Math.cos(angle), dz = Math.sin(angle);
        let last;
        for (let i = 0; i <= 10; i++) {
          const u = i / 10, h = scale * (.94 * u - .62 * u * u);
          const a = x + dx * scale * u, b = z + dz * scale * u;
          const bend = scale * .038 * u, light = .42 + u * .8;
          const id = vertex(a,y+h,b,tint,light,bend);
          vertex(a+dz*.012*scale,y+h,b-dx*.012*scale,tint,light,bend);
          if (i) quad(last,last+1,id+1,id);
          last = id;
          if (!i || i === 10) continue;
          for (const side of [-1,1]) {
            const w = side * scale * (.05 + .16 * Math.sin(u * Math.PI));
            const tip = vertex(a+dx*.17*scale+dz*w,y+h-.04*scale,b+dz*.17*scale-dx*w,tint,light*1.35,bend);
            const mid = vertex(a+dx*.14*scale+dz*w*.46,y+h+.025*scale,b+dz*.14*scale-dx*w*.46,tint,light,bend);
            indices.push(id,tip,mid);
          }
        }
      }
      for (let i = 0; i < (compact ? 850 : 1450); i++) {
        const x = (random()-.5) * 32, z = -random()*length;
        const edge = Math.abs(x-center(z));
        if (edge < (forest ? 2.4 : 1.35) || (!forest && DinoLand.nearest(x,localZ(z)) < .1)) continue;
        const h = (forest ? .35 : .09) * (.4 + random()*1.7);
        const tint = forest ? 0x9aca52 : 0xb9c958;
        for (let k=0; k<4; k++) {
          const a = vertex(x,0,z,0x344c24,.7);
          vertex(x+h*.14,0,z,tint,.45);
          vertex(x+(random()-.5)*h*1.7,h*random()+h*.4,z+.08,tint,.4+random(),h*.15);
          indices.push(a,a+1,a+2);
        }
        if (i < (compact ? 37 : 56) && (forest || edge > 2.4)) {
          const size = forest ? 1+random()*2.2 : (Math.abs(x)>14 ? 3 : .5+random()*.55);
          for (let k=0;k<8;k++) fern(x,0,z,size*(.6+random()*.5), k*2.4, k%2 ? 0x499344 : 0x76ad39);
        }
      }
      // Flower centres also serve as landing targets in local coordinates.
      if (forest) for (let k=0;k<46;k++) {
        const z = -random()*length, sign = k%2 ? 1 : -1;
        const x = center(z)+sign*(2.5+random()*6);
        const h = 1+random()*1.8;
        const tint = [0xffc448,0xffeee0,0xf78eac,0xb496ed][k%4];
        const stem = vertex(x,0,z,0x356333,.5);
        vertex(x+.1,0,z,0x356333,.6);
        vertex(x+.04,h,z,0x9ec344,1);
        vertex(x-.04,h,z,0x9ec344,1);
        quad(stem,stem+1,stem+2,stem+3);
        for (let i=0;i<9;i++) {
          const a = i*tau/9, dx = Math.cos(a), dz = Math.sin(a);
          const petal = vertex(x,h,z,0xffc138,1);
          vertex(x+.31*dx-.14*dz,h+.08,z+.31*dz+.14*dx,tint,.8);
          vertex(x+.52*dx,h+.14,z+.52*dz,tint,1.4);
          vertex(x+.31*dx+.14*dz,h+.08,z+.31*dz-.14*dx,tint,1);
          quad(petal,petal+1,petal+2,petal+3);
        }
        flowers.push({index,x,y:floor+h+.17,z});
      }
      // A three-toed track in the soil, in alternating left and right steps.
      if (!forest) for (let j=0;j<7;j++) {
        const z = -3-j*1.25, x = center(z)+(j%2 ? .4 : -.15);
        // Long toes growing out of a round heel, only a shade darker than soil.
        for (const [a,len] of [[-.5,.5],[0,.66],[.5,.5]]) {
          const s = Math.sin(a), c = Math.cos(a), toe = vertex(x,.012,z+.06,0xb8935f,1);
          vertex(x+s*len*.55-c*.07,.012,z-c*len*.55-s*.07,0xb8935f,1);
          vertex(x+s*len,.012,z-c*len,0xa98352,1);
          vertex(x+s*len*.55+c*.07,.012,z-c*len*.55+s*.07,0xb8935f,1);
          quad(toe,toe+1,toe+2,toe+3);
        }
        const heel = vertex(x,.013,z,0xb08a58,1);
        for (let i=0;i<=8;i++) {
          const a = i*tau/8;
          vertex(x+Math.sin(a)*.12,.013,z+Math.cos(a)*.15,0xb8935f,1);
          if (i) indices.push(heel,heel+i,heel+i+1);
        }
      }
      // Branches are tapered tubes. Crown leaves curve away from the stem.
      function branch(x,y,z,reach,r) {
        const dz = random()*4-2;
        let prev;
        for (let k=0;k<=5;k++) {
          const u = k/5, start = flex.length;
          const cx = x+reach*u, cy = y+2*u+.4*Math.sin(u*tau), cz = z+dz*u;
          for (let j=0;j<7;j++) {
            const a = j*tau/7, radius = r*(.48-.44*u);
            barkAt = [Math.cos(a), Math.sin(a), u*Math.abs(reach) + 3];
            vertex(cx,cy+Math.cos(a)*radius,cz+Math.sin(a)*radius,0x493627,.68+.31*Math.cos(a));
            if (k) quad(prev+j,prev+(j+1)%7,start+(j+1)%7,start+j);
          }
          barkAt = null;
          prev = start;
          if (k<3) continue;
          for (let j=0;j<(compact ? 12 : 22);j++) {
            const a = random()*tau, length = .45+random()*1.7;
            const dx = Math.cos(a)*length, dz = Math.sin(a)*length;
            const rise = random()*1.6-.85, lit = .48+random()*.84;
            const tint = j%3 ? 0x426e2e : 0x729945;
            const leaf = vertex(cx,cy,cz,tint,lit*.45);
            vertex(cx+dx*.5-dz*.16,cy+rise*.6+.12,cz+dz*.5+dx*.16,tint,lit*.75,.04);
            vertex(cx+dx*.78-dz*.12,cy+rise*.82+.07,cz+dz*.78+dx*.12,tint,lit,.07);
            vertex(cx+dx,cy+rise,cz+dz,tint,lit*1.35,.1);
            vertex(cx+dx*.72+dz*.13,cy+rise*.77+.04,cz+dz*.72-dx*.13,tint,lit,.07);
            vertex(cx+dx*.4+dz*.15,cy+rise*.53+.08,cz+dz*.4-dx*.15,tint,lit*.75,.04);
            quad(leaf,leaf+1,leaf+2,leaf+3);
            quad(leaf,leaf+3,leaf+4,leaf+5);
          }
        }
      }
      // Fluted trunks with buttress roots and spreading branches.
      for (const side of [-1,1]) for (let k=0;k<6;k++) {
        const x = side * (forest ? 6+random()*15 : 17+random()*6);
        const z = -random()*length, r = (forest ? .45 : .4)+random()*.76;
        const lean = random()*3-1.5;
        let last;
        for (const h of [0,1.8,5,9,15,20,23]) {
          const start = flex.length;
          for (let i=0;i<24;i++) {
            const a = i*tau/24, radius = h===23 ? .015 : r*(1.1-h*.038+(h===0 ? (i%3===0 ? 1.4 : .4) : random()*.14));
            barkAt = [Math.cos(a), Math.sin(a), h];
            vertex(x+lean*h*.1+Math.cos(a)*radius,h,z+Math.sin(a)*radius,
              h<2 ? 0x46512c : 0x513f30, (.48+.28*Math.sin(a)+random()*.4)*(h===0?.45:1));
            if (last!==undefined) quad(last+i,last+(i+1)%24,start+(i+1)%24,start+i);
          }
          last = start;
        }
        barkAt = null;
        for (let j=0;j<6;j++) {
          const h = j===5 ? 21 : 6+random()*6, reach = -side*(2+random()*4);
          branch(x+lean*h*.1,h,z,reach,r);
        }
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
      geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
      geo.setAttribute('flex',new T.Float32BufferAttribute(flex,1));
      geo.setAttribute('bark',new T.Float32BufferAttribute(barks,4));
      geo.setAttribute('upright',new T.BufferAttribute(new Float32Array(flex.length).fill(1,ground),1));
      geo.setIndex(indices);
      if (!forest) geo.computeVertexNormals();
      const mesh = new T.Mesh(geo,material);
      mesh.frustumCulled = false;
      mesh.receiveShadow = !forest;
      root.add(mesh);
      return mesh;
    }
    for (let i=0;i<count;i++) strips.push(strip(i));
    // Narrow shafts of sunlight with feathered edges, between the trees.
    const shafts = new T.Mesh(new T.PlaneGeometry(46,27),new T.ShaderMaterial({
      uniforms: {wind, grade}, transparent:true, depthWrite:false, blending:T.AdditiveBlending,
      vertexShader: `varying vec2 v;
        void main(){v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 v; uniform vec3 wind, grade;
        void main(){
          float x = 33.*(v.x-.46*v.y)+.08*sin(wind.z);
          float beam = pow(max(0.,cos(x)),16.)+.32*pow(max(0.,cos(x*3.2)),10.);
          float fade = smoothstep(.18,.62,v.y)*(1.-smoothstep(.72,.99,v.y));
          gl_FragColor=vec4(vec3(1.,.91,.54)*grade,beam*fade*.095);
        }`
    }));
    shafts.renderOrder=2;
    root.add(shafts);
    function move(distance,t,eye) {
      shafts.position.set(0,forest ? 2 : 5,eye-18);
      const w = t*1.25;
      wind.value.set(w % tau, w*2.7 % tau, w*.26 % tau);
      strips.forEach((mesh,i) => {
        let z = distance-i*length;
        z -= Math.ceil((z-eye-length-5)/(count*length))*count*length;
        mesh.position.z = z;
        mesh.visible = z-eye>-40;
        mesh.renderOrder = -10 + Math.floor(z/length);
      });
    }
    function landing(aspect) {
      for (const f of flowers) {
        const z = strips[f.index].position.z+f.z;
        if (z > -6 && z < -3 && Math.abs(f.x)<4.4*aspect)
          return {x:f.x,y:f.y,z};
      }
    }
    return {root,move,landing,haze,hazeAt,grade};
  }
  window.NatureTrail = {create,path};
})();
