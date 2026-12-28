// Construction kit: collect coloured shapes and merge them into a few large meshes.
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';


const colour = new T.Color();
/** Below 1, curves get coarser. For figures that are far away. */
export const NORMAL = 0.62;
export const exact = { k: NORMAL };
export const corners = (n: number) => (exact.k >= 1 ? n : Math.max(4, Math.round(n * exact.k)));
export class Builder {
  private parts: T.BufferGeometry[] = [];
  shape(g: T.BufferGeometry, f: string | number, x = 0, y = 0, z = 0, spin?: [number, number, number], dims?: [number, number, number]) {
    const k = g.index ? g.toNonIndexed() : g.clone();
    for (const n of Object.keys(k.attributes)) if (!['position', 'normal'].includes(n)) k.deleteAttribute(n);
    if (dims) k.scale(...dims);
    if (spin) k.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...spin)));
    k.translate(x, y, z);
    colour.set(f as T.ColorRepresentation);
    const n = k.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([colour.r, colour.g, colour.b], i * 3);
    k.setAttribute('color', new T.BufferAttribute(a, 3));
    this.parts.push(k);
    return this;
  }
  /** Box with bevelled edges, bottom centre at (x, y, z). */
  crate(b: number, h: number, t: number, f: string | number, x = 0, y = 0, z = 0, r = 0.02, spin?: [number, number, number]) {
    return this.shape(exact.k < 0.5 || Math.min(b, h, t) < 0.045 ? new T.BoxGeometry(b, h, t) : new RoundedBoxGeometry(b, h, t, 1, Math.min(r, b / 2.01, h / 2.01, t / 2.01)), f, x, y + h / 2, z, spin);
  }
  pipe(r1: number, r2: number, h: number, f: string | number, x = 0, y = 0, z = 0, n = 24, spin?: [number, number, number]) {
    return this.shape(new T.CylinderGeometry(r1, r2, h, corners(n)), f, x, y + h / 2, z, spin);
  }
  sphere(r: number, f: string | number, x = 0, y = 0, z = 0, dims?: [number, number, number]) {
    // Sesame and lettuce need no fine curves
    const [n, m] = r < 0.02 ? [6, 4] : r < 0.06 ? [10, 7] : r < 0.2 ? [16, 10] : [24, 16];
    return this.shape(new T.SphereGeometry(r, corners(n), corners(m)), f, x, y, z, undefined, dims);
  }
  capsule(r: number, l: number, f: string | number, x = 0, y = 0, z = 0, spin?: [number, number, number]) {
    return this.shape(new T.CapsuleGeometry(r, l, exact.k < 0.5 ? 2 : 3, corners(14)), f, x, y, z, spin);
  }
  geo() {
    const g = mergeGeometries(this.parts)!;
    this.parts = [];
    return g;
  }
  mesh(m: T.Material) {
    const n = new T.Mesh(this.geo(), m);
    n.castShadow = n.receiveShadow = true;
    return n;
  }
}

/** In the game only steel reflects. On paving, walls and figures you hardly see reflections, but they cost almost half the graphics time. */
export function fabric(p: T.MeshStandardMaterialParameters): T.MeshStandardMaterial | T.MeshLambertMaterial {
  return new T.MeshLambertMaterial({ map: p.map ?? null, color: p.color ?? '#ffffff', vertexColors: p.vertexColors ?? false });
}
export const isFabric = (m: unknown): m is T.MeshStandardMaterial | T.MeshLambertMaterial => m instanceof T.MeshStandardMaterial || m instanceof T.MeshLambertMaterial;
export const MATT = fabric({ vertexColors: true, roughness: 0.72, metalness: 0 });
export const PAINT = fabric({ vertexColors: true, roughness: 0.32, metalness: 0 });
export const STEEL = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.92, envMapIntensity: 1.7 });
/** Glows by itself; colours above 1 give a glow around the lamp. */
export const glows = (f: string, strong = 1) => new T.MeshBasicMaterial({ color: new T.Color(f).multiplyScalar(strong), toneMapped: false });

export function canvas(b: number, h: number, paint: (c: CanvasRenderingContext2D) => void, clean = false) {
  const c = document.createElement('canvas');
  [c.width, c.height] = [b, h];
  paint(c.getContext('2d')!);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8;
  if (!clean) t.wrapS = t.wrapT = T.RepeatWrapping;
  return t;
}
