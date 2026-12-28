// The light of all lamps, computed right in the material. The lamps are in a small map of fields, a point only looks into the
// fields around it. So 200 lamps cost as much as 20.
import * as T from 'three';

const B = 40, H = 48, FIELD = [2.5, 2.25], CORNER = [-12, -50];
const data = new Float32Array(B * H * 4);
const card = new T.DataTexture(data, B, H, T.RGBAFormat, T.FloatType);
export const light = { lampMap: { value: card }, strength: { value: 1 } };

/** kind 1: warm table lamp, 2: bright kitchen lamp. */
export function setLamps(l: { x: number; y: number; z: number; kind: 1 | 2; bright: number }[]) {
  data.fill(0);
  for (const p of l) {
    const i = Math.floor((p.x - CORNER[0]) / FIELD[0]), j = Math.floor((p.z - CORNER[1]) / FIELD[1]);
    // Two in the same field only happen during a rebuild: then next to it
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const k = ((j + b) * B + i + a) * 4;
      if (i + a < 0 || i + a >= B || j + b < 0 || j + b >= H || data[k + 3]) continue;
      data.set([p.x, p.y, p.z, p.bright * (p.kind === 2 ? -1 : 1)], k);
      break;
    }
  }
  card.needsUpdate = true;
}

export function withLamps<M extends T.Material>(m: M): M {
  if (m.userData.lamps) return m;
  m.userData.lamps = true;
  const before = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (s, r) => {
    before(s, r);
    Object.assign(s.uniforms, light);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace; varying vec3 vNormalW;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 o=vec4(transformed,1.); vec3 w=objectNormal;
        #ifdef USE_INSTANCING
          o=instanceMatrix*o; w=mat3(instanceMatrix)*w;
        #endif
        vPlace=(modelMatrix*o).xyz; vNormalW=mat3(modelMatrix)*w; }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace; varying vec3 vNormalW; uniform highp sampler2D lampMap; uniform float strength;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      if(strength>.001){ vec3 n=normalize(vNormalW), l=vec3(0.); if(!gl_FrontFacing) n=-n;
        ivec2 f=ivec2(floor((vPlace.xz-vec2(${CORNER.map(x => x.toFixed(2))}))/vec2(${FIELD.map(x => x.toFixed(2))})));
        for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){ ivec2 k=f+ivec2(i,j); if(k.x<0||k.y<0||k.x>=${B}||k.y>=${H}) continue;
          vec4 p=texelFetch(lampMap,k,0); if(p.w==0.) continue; vec3 d=p.xyz-vPlace; float q=dot(d,d); vec3 r=d*inversesqrt(q);
          l+=(p.w<0.?vec3(1.,.9,.74):vec3(1.,.74,.45))*abs(p.w)*max(dot(n,r)*.85+.15,0.)*smoothstep(.12,.7,r.y)*smoothstep(4.5,3.,length(d.xz))/(q+.35); }
        reflectedLight.directDiffuse+=l*strength*BRDF_Lambert(material.diffuseColor); }`);
  };
  m.needsUpdate = true;
  return m;
}
