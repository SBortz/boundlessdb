// Many equal things in a single draw call: guests, tables, burgers. They are put down anew for every frame.
import * as T from 'three';

const all: Swarm[] = [];
export class Swarm {
  private mesh!: T.InstancedMesh;
  private n = 0;
  constructor(private where: T.Object3D, private g: T.BufferGeometry, private m: T.Material, private capacity = 32, private colourful = false, private shadow = true, private fromAfar?: T.BufferGeometry) {
    this.build();
    all.push(this);
  }
  private build() {
    const old = this.mesh;
    this.mesh = new T.InstancedMesh(this.g, this.m, this.capacity);
    // In the game, tomato slices and cups cast no shadow that anybody would see
    if (!this.g.boundingSphere) this.g.computeBoundingSphere();
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = this.shadow && this.g.boundingSphere!.radius > 0.2;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    if (this.colourful) this.mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(this.capacity * 3).fill(1), 3);
    if (old) {
      this.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      if (old.instanceColor) this.mesh.instanceColor!.array.set(old.instanceColor.array);
      old.removeFromParent();
      old.dispose();
    }
    this.where.add(this.mesh);
  }
  put(m: T.Matrix4, colour?: T.Color) {
    if (this.n >= this.capacity) { this.capacity *= 2; this.build(); }
    this.mesh.setMatrixAt(this.n, m);
    if (colour) this.mesh.setColorAt(this.n, colour);
    this.n++;
  }
  /** Short form for things that are only turned and scaled evenly. */
  putAt(x: number, y: number, z: number, spin = 0, dims = 1, colour?: T.Color) {
    this.put(M.compose(P.set(x, y, z), Q.setFromAxisAngle(HIGH, spin), S.setScalar(dims)), colour);
  }
  static start() { for (const s of all) s.n = 0; }
  static end(far = false) {
    for (const s of all) {
      if (s.fromAfar) s.mesh.geometry = far ? s.fromAfar : s.g;
      s.mesh.count = s.n;
      s.mesh.visible = s.n > 0;
      s.mesh.instanceMatrix.needsUpdate = true;
      if (s.mesh.instanceColor) s.mesh.instanceColor.needsUpdate = true;
    }
  }
}
const M = new T.Matrix4(), P = new T.Vector3(), Q = new T.Quaternion(), S = new T.Vector3(), HIGH = new T.Vector3(0, 1, 0);
