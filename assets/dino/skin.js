// Smooth, weighted surfaces for the walking models. All sections are sampled
// in the rest pose, before the first IK step. Only the skeleton moves per frame.
(function () {
  'use strict';
  const T = THREE;
  const templates = new Map();

  function build(root, chains, bones) {
    const position = [], uv = [], index = [], joints = [], weights = [];
    const bounds = new T.Box3(), v = new T.Vector3();
    root.traverse(o => {
      if (!o.isMesh) return;
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        bounds.expandByPoint(v.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld));
      }
    });
    const span = bounds.getSize(new T.Vector3());
    for (const chain of chains) {
      const sections = [];
      for (const mesh of chain) {
        const {rows, axis} = mesh.geometry.userData.profile;
        const bone = bones.indexOf(mesh.parent);
        const scale = mesh.getWorldScale(v).x;
        for (const [t,x,q,w,h] of rows) {
          const center = new T.Vector3(x,axis === 'y' ? t : q,axis === 'y' ? q : t);
          center.applyMatrix4(mesh.matrixWorld);
          const previous = sections[sections.length-1];
          // Adjacent lofts overlap slightly at a pivot. Use one ring there.
          if (previous && previous.center.distanceTo(center) < .16*scale) {
            previous.center.lerp(center,.5);
            previous.next = bone;
            continue;
          }
          sections.push({center,w:w*scale,h:h*scale,bone,next:bone});
        }
      }
      const leg = chain[0].parent.name.startsWith('leg');
      const first = sections[0], end = sections[sections.length-1];
      if (leg) {
        // The last rings at either end follow the foot and the chest. Keep
        // the ankle rounded as it flexes and bury the upper seam in the flank.
        const foot = bones.findIndex(o=>o.name===chain[1].parent.name+'f');
        const chest = bones.findIndex(o=>o.name==='chest');
        const heel = first.center.clone();
        heel.y -= first.w*.55;
        heel.z += first.w*.14;
        sections.unshift({center:heel,w:first.w*.72,h:first.h*.9,bone:foot,next:foot});
        first.next = foot;
        const shoulder = end.center.clone();
        shoulder.y += end.w*.86;
        shoulder.x *= .72;
        end.next = chest;
        sections.push({center:shoulder,w:end.w*.4,h:end.h*.48,bone:chest,next:chest});
      } else {
        const tip = first.center.clone();
        tip.z -= first.w*1.6;
        sections.unshift({...first,center:tip,w:first.w*.12,h:first.h*.12});
        const head = bones.findIndex(o=>o.name==='head');
        end.next = head;
        const throat = end.center.clone();
        throat.z += end.w*.64;
        sections.push({center:throat,w:end.w*.74,h:end.h*.7,bone:head,next:head});
      }
      const sides = leg ? 16 : 24;
      const curve = new T.CatmullRomCurve3(sections.map(s=>s.center));
      const radii = new T.CatmullRomCurve3(sections.map((s,i)=>new T.Vector3(s.w,s.h,i)),false,'catmullrom');
      const rings = (sections.length-1)*5;
      const base = position.length/3;
      const horizontal = new T.Vector3(), vertical = new T.Vector3();
      for (let i = 0; i <= rings; i++) {
        const u = i/rings, t = u*(sections.length-1);
        const a = sections[Math.floor(t)], b = sections[Math.ceil(t)];
        const mix = t-Math.floor(t), smooth = mix*mix*(3-2*mix);
        const center = curve.getPoint(u), tangent = curve.getTangent(u);
        horizontal.set(1,0,0).addScaledVector(tangent,-tangent.x).normalize();
        vertical.crossVectors(tangent,horizontal);
        const radiiAt = radii.getPoint(u);
        for (let j = 0; j < sides; j++) {
          const angle = j*2*Math.PI/sides;
          v.copy(center).addScaledVector(horizontal, radiiAt.x*Math.cos(angle))
            .addScaledVector(vertical, radiiAt.y*Math.sin(angle));
          position.push(v.x,v.y,v.z);
          uv.push(T.MathUtils.clamp((v.z-bounds.min.z)/span.z,0,1),
            T.MathUtils.clamp((v.y-bounds.min.y)/span.y,0,1));
          joints.push(a.bone,a.next,b.bone,b.next);
          weights.push((1-smooth)/2,(1-smooth)/2,smooth/2,smooth/2);
          if (!i) continue;
          const p = base+(i-1)*sides+j, q = base+(i-1)*sides+(j+1)%sides;
          index.push(p,q,q+sides, p,q+sides,p+sides);
        }
      }
      // Close the tail tip and sink the other ends inside the head or feet.
      const last = base+rings*sides;
      for (let i=1;i<sides-1;i++) {
        index.push(base,base+i+1,base+i,last,last+i,last+i+1);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setIndex(index);
    geo.setAttribute('position',new T.Float32BufferAttribute(position,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(joints,4));
    geo.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
    geo.computeVertexNormals();
    return geo;
  }

  function attach(model,kind) {
    const {root,parts} = model;
    root.updateMatrixWorld(true);
    const surface = name => parts[name]?.children.find(o=>o.isMesh && o.geometry.userData.profile);
    const spine = ['tail4','tail3','tail2','tail1','chest','neck','neck2'].map(surface).filter(Boolean);
    const chains = [spine];
    for (const leg of DinoModels.rigs[kind].legs) {
      chains.push([surface(leg.name+'k'),surface(leg.name)]);
    }
    const bones = chains.flat().map(mesh=>mesh.parent);
    bones.push(parts.head);
    for (const leg of DinoModels.rigs[kind].legs) bones.push(parts[leg.name+'f']);
    if (!templates.has(kind)) templates.set(kind,build(root,chains,bones));
    const material = surface('chest').material.clone();
    material.skinning = true;
    const skin = new T.SkinnedMesh(templates.get(kind),material);
    skin.name = 'skin';
    skin.frustumCulled = false;
    root.add(skin);
    skin.bind(new T.Skeleton(bones));
    for (const mesh of chains.flat()) mesh.parent.remove(mesh);
    return skin;
  }

  window.DinoSkin = {attach};
})();
