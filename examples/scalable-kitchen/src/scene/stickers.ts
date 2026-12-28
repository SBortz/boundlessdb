// The order number sticks to the bag. All stickers share one picture with 64 fields, each shows its own.
import * as T from 'three';
import { fabric } from './construction';

const FIELDS = 64, COLUMNS = 8, B = 192, H = 128;
export class Sticker {
  private c = document.createElement('canvas');
  private texture: T.CanvasTexture;
  private mesh: T.InstancedMesh;
  private field = new Map<string, number>();
  private content: string[] = [];
  private needed = new Set<number>();
  private n = 0;

  constructor(where: T.Object3D) {
    [this.c.width, this.c.height] = [COLUMNS * B, (FIELDS / COLUMNS) * H];
    this.texture = new T.CanvasTexture(this.c); this.texture.colorSpace = T.SRGBColorSpace; this.texture.anisotropy = 8;
    // Front and back of the bag, below the red band
    const front = new T.PlaneGeometry(0.168, 0.092).translate(0, 0.05, 0.0675), behind = front.clone().rotateY(Math.PI), g = new T.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, new T.BufferAttribute(new Float32Array([...front.attributes[k].array, ...behind.attributes[k].array]), front.attributes[k].itemSize));
    const i = [...front.index!.array]; g.setIndex([...i, ...i.map(x => x + 4)]);
    g.setAttribute('nr', new T.InstancedBufferAttribute(new Float32Array(FIELDS), 1).setUsage(T.DynamicDrawUsage));
    const m = fabric({ map: this.texture, roughness: 0.6 });
    m.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float nr;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv=(uv*.96+.02+vec2(mod(nr,${COLUMNS}.),${FIELDS / COLUMNS - 1}.-floor(nr/${COLUMNS}.)))/vec2(${COLUMNS}.,${FIELDS / COLUMNS}.);`);
    };
    // Otherwise three takes it for the same program as the table numbers after the change in withLamps()
    m.customProgramCacheKey = () => 'sticker';
    this.mesh = new T.InstancedMesh(g, m, FIELDS); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true;
    where.add(this.mesh);
  }
  start() { this.n = 0; this.needed.clear(); }
  /** The same numbers as for the bag. Nobody shows more than 64 at once up close. */
  putAt(text: string, x: number, y: number, z: number, spin: number, dims: number) {
    if (this.n >= FIELDS) return;
    let f = this.field.get(text);
    if (f === undefined) {
      f = Array.from({ length: FIELDS }, (_, i) => i).find(i => !this.needed.has(i) && this.content[i] === undefined) ?? Array.from({ length: FIELDS }, (_, i) => i).find(i => !this.needed.has(i));
      if (f === undefined) return;
      if (this.content[f] !== undefined) this.field.delete(this.content[f]);
      this.content[f] = text; this.field.set(text, f); this.draw(f, text);
    }
    this.needed.add(f);
    (this.mesh.geometry.attributes.nr as T.InstancedBufferAttribute).setX(this.n, f);
    this.mesh.setMatrixAt(this.n++, M.compose(P.set(x, y, z), Q.setFromAxisAngle(HIGH, spin), S.setScalar(dims)));
  }
  private draw(f: number, text: string) {
    const c = this.c.getContext('2d')!, x = (f % COLUMNS) * B, y = Math.floor(f / COLUMNS) * H;
    c.fillStyle = '#fbf8f0'; c.fillRect(x, y, B, H); c.fillStyle = '#23201d'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `800 ${text.length > 5 ? 50 : 58}px "Noto Sans",system-ui,sans-serif`; c.fillText(text, x + B / 2, y + H / 2 + 4);
    this.texture.needsUpdate = true;
  }
  end(far: boolean) {
    this.mesh.count = this.n; this.mesh.visible = this.n > 0 && !far;
    this.mesh.instanceMatrix.needsUpdate = this.mesh.geometry.attributes.nr.needsUpdate = true;
  }
}
const M = new T.Matrix4(), P = new T.Vector3(), Q = new T.Quaternion(), S = new T.Vector3(), HIGH = new T.Vector3(0, 1, 0);
