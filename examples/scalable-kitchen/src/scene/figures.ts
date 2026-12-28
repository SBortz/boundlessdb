// The people: plain toy figures with big heads.
import * as T from 'three';
import { Builder, corners, exact, MATT, NORMAL } from './construction';
import { Swarm } from './swarm';

const SKIN = ['#f0c39c', '#c68a5e', '#e2ab82', '#8a5638', '#f3cfae', '#a9714a'];
const HAIR = ['#3a2a20', '#6f4322', '#1e1b1a', '#b58644', '#8c3b22', '#54402f'];
const SHIRT = ['#6f8fb0', '#c98a5b', '#7fa37c', '#b07a94', '#d9b45f', '#5e7a83', '#c46a5a', '#8b86b8'];
export type Mood = 'quiet' | 'grumpy' | 'happy';

const faces = new Map<string, T.BufferGeometry>();
function face(l: Mood, closed: boolean) {
  const k = l + closed;
  if (!faces.has(k)) {
    const b = new Builder(), d = '#231c1a', z = 0.262;
    for (const s of [-1, 1]) {
      if (closed) b.crate(0.05, 0.012, 0.012, d, s * 0.095, 0.0, z - 0.012, 0.005);
      else b.sphere(0.027, d, s * 0.095, 0.01, z - 0.018, [1, 1.25, 0.6]);
      if (l === 'grumpy') b.crate(0.085, 0.02, 0.02, d, s * 0.095, 0.062, z - 0.01, 0.008, [0, 0, s * 0.42]);
    }
    const arc = new T.TorusGeometry(l === 'quiet' ? 0.06 : 0.058, 0.011, 8, 16, l === 'quiet' ? 0.9 : 2.3);
    if (l === 'happy') b.shape(arc, d, 0, -0.055, z - 0.022, [0, 0, Math.PI + (Math.PI - 2.3) / 2]);
    else if (l === 'grumpy') b.shape(arc, d, 0, -0.145, z - 0.028, [0, 0, (Math.PI - 2.3) / 2]);
    else b.shape(arc, d, 0, -0.045, z - 0.016, [0, 0, Math.PI + (Math.PI - 0.9) / 2]);
    faces.set(k, b.geo());
  }
  return faces.get(k)!;
}

export interface Pose { walk?: number; sits?: boolean; armL?: number; armR?: number; before?: number; mood?: Mood; nod?: number; carries?: boolean;
  /** Point in the world that the hand touches. */
  targetL?: T.Vector3; targetR?: T.Vector3 }

/** The shift lead always looks the same, so that you recognise her. */
export const LEAD = 1000;

/** Body parts for each look, built only once: skin, hair, shirt and trousers repeat after 24 numbers. */
const body = new Map<string, Record<'torso' | 'head' | 'arm' | 'leg', T.BufferGeometry>>();
function build(nr: number, works: boolean, coarse: 0 | 1 | 2) {
  const lead = nr === LEAD, id = `${lead ? 'lead' : nr % 24}/${works}/${coarse}`, here = body.get(id);
  if (here) return here;
  exact.k = [NORMAL, 0.34, 0.22][coarse];
  const skin = SKIN[(nr * 7 + 1) % 6], hair = lead ? '#a8432a' : HAIR[(nr * 5 + 2) % 6], shirt = lead ? '#12807a' : works ? '#d6d1c6' : SHIRT[(nr * 3) % 8], trousers = works ? '#2f3a44' : ['#3b4757', '#5a4a3f', '#44484c'][nr % 3];
  const b = new Builder();
  b.shape(new T.CylinderGeometry(0.17, 0.235, 0.5, corners(24)), shirt, 0, 0.74, 0).sphere(0.172, shirt, 0, 0.985, 0, [1, 0.6, 1]).shape(new T.CylinderGeometry(0.236, 0.225, 0.06, corners(24)), trousers, 0, 0.47, 0);
  if (works) {
    b.shape(new T.CylinderGeometry(0.19, 0.252, 0.42, corners(24), 1, false, -0.85, 1.7), '#37444f', 0, 0.68, 0.004).crate(0.17, 0.14, 0.02, '#37444f', 0, 0.86, 0.178, 0.01, [-0.13, 0, 0]);
    for (const s of [-1, 1]) b.crate(0.03, 0.2, 0.012, '#37444f', s * 0.075, 0.92, 0.15, 0.005, [-0.55, 0, 0]);
    b.crate(0.3, 0.035, 0.03, '#37444f', 0, 0.63, -0.215, 0.01);
  }
  b.pipe(0.06, 0.07, 0.1, skin, 0, 1.03, 0);
  const k = new Builder();
  k.sphere(0.262, skin, 0, 0, 0, [1, 1.02, 0.98]);
  k.shape(new T.SphereGeometry(0.277, corners(28), corners(16), 0, Math.PI * 2, 0, 1.25), hair, 0, 0.012, -0.018, [-0.42, 0, 0]);
  for (const s of [-1, 1]) k.sphere(0.05, skin, s * 0.262, -0.01, 0, [0.5, 1, 0.8]);
  if (nr % 3 === 0) k.shape(new T.SphereGeometry(0.285, corners(24), corners(16), 0, Math.PI * 2, 0.2, 2.0), hair, 0, -0.05, -0.075, [-0.62, 0, 0]).sphere(0.17, hair, 0, -0.22, -0.13, [1.3, 1.1, 0.6]);
  else if (nr % 3 === 1 && !works) k.sphere(0.1, hair, 0, 0.27, -0.06);
  if (works) k.shape(new T.SphereGeometry(0.29, corners(28), corners(12), 0, Math.PI * 2, 0, 1.12), '#c8452f', 0, 0.045, 0).shape(new T.CylinderGeometry(0.17, 0.19, 0.022, corners(24), 1, false, -1.2, 2.4), '#a93824', 0, 0.165, 0.17, [0.12, 0, 0]);
  const arm = new Builder().capsule(0.052, 0.25, shirt, 0, -0.14, 0).capsule(0.046, 0.1, skin, 0, -0.33, 0).sphere(0.06, skin, 0, -0.42, 0);
  const leg = new Builder().capsule(0.075, 0.28, trousers, 0, -0.17, 0).crate(0.13, 0.08, 0.21, works ? '#1d2226' : '#4b3a31', 0, -0.47, 0.03, 0.03);
  const fresh = { torso: b.geo(), head: k.geo(), arm: arm.geo(), leg: leg.geo() };
  exact.k = NORMAL;
  body.set(id, fresh);
  return fresh;
}

type Part = 'torso' | 'head' | 'arm' | 'leg';
const swarms = new Map<T.BufferGeometry, Swarm>();
function swarm(where: T.Object3D, g: T.BufferGeometry, shadow = true) {
  let x = swarms.get(g);
  if (!x) swarms.set(g, (x = new Swarm(where, g, MATT, 16, false, shadow)));
  return x;
}

const BOTTOM = new T.Vector3(0, -1, 0), DIRECTION = new T.Vector3();

/** A figure is not in the scene itself. It only works out where its parts are, and puts them into the swarms. */
export class Figure extends T.Group {
  private torso = new T.Object3D(); private head = new T.Object3D(); private aL = new T.Object3D(); private aR = new T.Object3D(); private bL = new T.Object3D(); private bR = new T.Object3D();
  private expression: T.BufferGeometry = face('quiet', false);
  private seedOf: number;

  constructor(private nr: number, private works = false) {
    super();
    this.seedOf = nr;
    this.head.position.y = 1.33;
    this.aL.position.set(-0.222, 0.965, 0); this.aR.position.set(0.222, 0.965, 0);
    this.bL.position.set(-0.1, 0.47, 0); this.bR.position.set(0.1, 0.47, 0);
    this.add(this.torso, this.head, this.aL, this.aR, this.bL, this.bR);
    this.scale.setScalar(0.96 + ((nr * 13) % 7) * 0.014);
  }

  pose(t: number, h: Pose) {
    const g = h.walk ?? 0, s = Math.sin(t * 9 + this.seedOf) * g, breath = Math.sin(t * 1.7 + this.seedOf * 1.3);
    this.bL.rotation.x = h.sits ? -1.5 : s * 0.62; this.bR.rotation.x = h.sits ? -1.5 : -s * 0.62;
    this.aL.rotation.set(h.armL ?? -s * 0.6, 0, -0.12); this.aR.rotation.set(h.armR ?? s * 0.6, 0, 0.12);
    this.aL.scale.y = this.aR.scale.y = 1;
    this.fresh = true;
    this.torso.rotation.x = h.before ?? 0;
    this.torso.position.y = Math.abs(Math.cos(t * 9 + this.seedOf)) * 0.03 * g + breath * 0.004;
    const v = h.before ?? 0;
    this.head.position.set(0, 1.33 + this.torso.position.y * 1.3 - v * 0.1, v * 1.1);
    for (const a of [this.aL, this.aR]) { a.position.y = 0.965 + this.torso.position.y; a.position.z = v * 0.9; }
    if (h.targetL || h.targetR) {
      this.updateMatrixWorld(true);
      for (const [arm, target] of [[this.aL, h.targetL], [this.aR, h.targetR]] as const) {
        if (!target) continue;
        // The arm points from the shoulder exactly at the thing and gets a little longer for it, as in a cartoon
        const d = this.worldToLocal(DIRECTION.copy(target)).sub(arm.position), long = d.length();
        arm.quaternion.setFromUnitVectors(BOTTOM, d.divideScalar(long || 1));
        arm.scale.y = Math.min(2.1, Math.max(0.75, long / 0.44));
      }
    }
    this.head.rotation.set((h.nod ?? 0) + breath * 0.02, Math.sin(t * 0.43 + this.seedOf * 2.1) * 0.22 * (1 - g), Math.sin(t * 0.31 + this.seedOf) * 0.05);
    const blinks = (t * 0.27 + this.seedOf * 0.37) % 1 < 0.035;
    this.expression = face(h.mood ?? 'quiet', blinks);
  }

  /** Already sits at the table. Then not every frame has to be computed again. */
  sat = false;
  private fresh = true;
  /** coarse: 0 close, 1 in the room, 2 from the wide shot. Whoever has not moved is put down again with the old places. */
  draw(where: T.Object3D, coarse: 0 | 1 | 2) {
    if (this.fresh) this.updateMatrixWorld(true);
    this.fresh = false;
    const g: Record<Part, T.BufferGeometry> = build(this.nr, this.works, coarse);
    for (const [part, o] of [['torso', this.torso], ['head', this.head], ['arm', this.aL], ['arm', this.aR], ['leg', this.bL], ['leg', this.bR]] as const) swarm(where, g[part], part === 'torso' || part === 'head').put(o.matrixWorld);
    // From afar you see no face
    if (!coarse) swarm(where, this.expression).put(this.head.matrixWorld);
  }
}
