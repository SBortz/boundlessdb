// The visible ledger: every event flies as a card from its place into a row above the kitchen.
import * as T from 'three';
import type { Recorded } from './motion';
import { canvas } from './construction';
import { floorPlan, BEHIND } from './floor-plan';
import { pickupCounter } from './line';
import { plan, tablePlace } from './world';

const STATION = floorPlan(4, 1).streets[0].station;

const NAME: Record<string, [string, string]> = {
  LimitsSet: ['Settings changed', '#8fa3b8'], StockCounted: ['Stock counted', '#c9a36b'], SuppliesOrdered: ['Supplies ordered', '#c9a36b'], DeliveryArrived: ['Delivery arrived', '#c9a36b'], AutomationConfigured: ['Automation set', '#8fa3b8'], HelpCalled: ['Help called', '#7fb2ff'], HelpCancelled: ['Help cancelled', '#7fb2ff'], PersonAssigned: ['Person assigned', '#7fb2ff'], PersonReleased: ['Person released', '#7fb2ff'], BunsRefilled: ['Buns refilled', '#e3c08a'], BunsPutInToaster: ['Buns in toaster', '#e3c08a'], BunsToasted: ['Buns toasted', '#e3c08a'],
  OrderPlaced: ['Order placed', '#ff9a4d'], BurgerOrdered: ['Burger ordered', '#ff9a4d'], PattiesPutOnGrill: ['Patties on grill', '#d08a6a'], PattiesTakenOff: ['Patties done', '#d08a6a'], PattiesDiscarded: ['Patties discarded', '#d08a6a'],
  AssemblyStarted: ['Assembly started', '#5fb3ad'], BurgerFinished: ['Burger ready', '#5fb3ad'], ServiceStarted: ['Order picked up', '#b9a2ff'], OrderServed: ['Order delivered', '#b9a2ff'], TableTaken: ['Table free', '#ff9a4d'], OrderReadyForPickup: ['Ready for pickup', '#b9a2ff'], OrderPickedUp: ['Picked up', '#b9a2ff'],
};
const DEVICE: Record<string, [number, number, number]> = {
  BunsBoard: [STATION.Buns, 2.55, BEHIND + 0.45], GrillBoard: [STATION.Grill, 2.55, BEHIND + 0.45], AssemblyBoard: [STATION.Assembly, 2.55, BEHIND + 0.45], ServiceBoard: [STATION.Service, 2.55, BEHIND + 0.45],
  OrderStatus: [8.75, 2.75, BEHIND + 0.45], ShiftOverview: [2.44, 1.05, -1.12],
};
const HEIGHT = 4.02, DEPTH = -1.7, DISTANCE = 1.5, RIGHT = 5.7;

export class LedgerRow extends T.Group {
  private cards: { m: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>; nr: number }[] = [];
  private beams: T.Mesh<T.CylinderGeometry, T.MeshBasicMaterial>[] = [];
  private rail: T.Mesh<T.BoxGeometry, T.MeshBasicMaterial>;
  private frames = new Map<number, T.Texture>();
  private table = new Map<string, number>();
  private seen = 0;

  constructor(private a: Recorded, private title: (type: string, english: string) => string = (_, en) => en) {
    super();
    this.rail = new T.Mesh(new T.BoxGeometry(40, 0.018, 0.018), new T.MeshBasicMaterial({ color: '#ffd9a8', transparent: true, toneMapped: false }));
    this.rail.position.set(RIGHT - 19.4, HEIGHT - 0.32, DEPTH - 0.02);
    this.add(this.rail);

  }

  private place(i: number): [number, number, number] {
    const e = this.a.events[i];
    if (e.type === 'OrderReadyForPickup' || e.type === 'OrderPickedUp') { const o = pickupCounter(plan); return [o.x, 1.3, o.z]; }
    if (e.type === 'TableTaken') { const [x, z] = tablePlace(e.data.table); return [x, 1.2, z]; }
    if (e.type === 'OrderServed') { const [x, z] = tablePlace(this.table.get(e.data.order)!); return [x, 1.2, z]; }
    if (e.type.startsWith('Order') || e.type === 'BurgerOrdered') { const o = plan.terminals[(e.type === 'OrderPlaced' ? (e.data.terminal ?? 1) : 1) - 1] ?? plan.terminals[0]; return [o.x, 1.5, o.z]; }
    if (e.type.startsWith('Person') || e.type.startsWith('Help') || e.type.startsWith('Automation') || e.type.startsWith('Limits')) return [2.44, 1.1, -1.1];
    if (e.type.startsWith('Patties')) return [STATION.Grill - 0.4, 1.2, -3];
    if (e.type.startsWith('Bun')) return [STATION.Buns, 1.2, -3];
    if (e.type === 'ServiceStarted') return [STATION.Service, 1.3, -3];
    return [STATION.Assembly, 1.3, -3];
  }

  private image(i: number) {
    let t = this.frames.get(i);
    if (t) return t;
    const e = this.a.events[i], [title, f] = NAME[e.type], d = e.data as unknown as Record<string, unknown>;
    const who = String(d.burger ?? d.order ?? d.person ?? (d.count ? `+${d.count}` : ''));
    t = canvas(420, 176, c => {
      c.fillStyle = 'rgba(14,18,24,.94)'; c.beginPath(); c.roundRect(4, 4, 412, 168, 20); c.fill(); c.lineWidth = 5; c.strokeStyle = f; c.stroke();
      c.fillStyle = f; c.font = '700 43px "Noto Sans",sans-serif'; c.fillText(this.title(e.type, title), 26, 70, 372);
      c.fillStyle = '#e8edf2'; c.font = '500 36px "Noto Sans",sans-serif'; c.fillText(who, 26, 132, 220); c.fillStyle = '#8d9aa6'; c.textAlign = 'right'; c.fillText(String(d.at), 394, 132);
    }, true);
    this.frames.set(i, t);
    if (this.frames.size > 90) { const [k, old] = this.frames.entries().next().value!; old.dispose(); this.frames.delete(k); }
    return t;
  }

  /** sight 0..1, since: film seconds since a moment of the evening */
  putAt(sight: number, tau: number, since: (u: number) => number) {
    this.visible = sight > 0.002;
    if (!this.visible) return;
    this.rail.material.opacity = 0.75 * sight;
    const e = this.a.events;
    for (; this.seen < e.length; this.seen++) { const x = e[this.seen]; if ((x.type === 'OrderPlaced' || x.type === 'TableTaken') && x.data.table) this.table.set(x.data.order, x.data.table); }
    let n = e.length;
    while (n > 0 && e[n - 1].t > tau) n--;
    const age: number[] = [];
    let done = 0;
    for (let i = n - 1; i >= Math.max(0, n - 26); i--) { age[i] = since(e[i].t); done += Math.min(1, age[i] / 0.55); }
    const number = Math.max(0, n - 26) + done;
    let k = 0, s = 0;
    for (let i = n - 1; i >= Math.max(0, n - 26); i--) {
      const x = RIGHT - (number - i - 1) * DISTANCE, f = Math.min(1, age[i] / 0.95), soft = f * f * (3 - 2 * f), [ox, oy, oz] = this.place(i);
      const card = (this.cards[k] ??= this.newCard()); k++;
      card.m.visible = true;
      if (card.nr !== i) { card.nr = i; card.m.material.map = this.image(i); }
      card.m.position.set(ox + (x - ox) * soft, oy + (HEIGHT - oy) * soft + Math.sin(soft * Math.PI) * 0.5, oz + (DEPTH - oz) * soft);
      card.m.scale.setScalar(0.25 + 0.75 * soft);
      card.m.material.opacity = sight * Math.min(1, Math.max(0, (x + 9.5) / 2.5));
      const h = 1.15 + 1.1 * Math.max(0, 1 - age[i] / 1.6); card.m.material.color.setRGB(h, h, h);
      // After that the screens read along
      const l = (age[i] - 0.95) / 1.1;
      if (l > 0 && l < 1) for (const g of e[i].changed) {
        const z = DEVICE[g]; if (!z) continue;
        const st = (this.beams[s] ??= this.newBeam()); s++;
        const a = new T.Vector3(x, HEIGHT - 0.29, DEPTH), b = new T.Vector3(...z), len = a.distanceTo(b);
        st.visible = true; st.position.lerpVectors(a, b, 0.5); st.scale.set(1, len, 1); st.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.clone().sub(a).normalize());
        st.material.color.set(NAME[e[i].type][1]).multiplyScalar(1.5); st.material.opacity = sight * 0.6 * Math.sin(l * Math.PI);
      }
    }
    for (; k < this.cards.length; k++) this.cards[k].m.visible = false;
    for (; s < this.beams.length; s++) this.beams[s].visible = false;
  }
  /** Releases the pictures and cards on the graphics card. */
  clearAway() {
    this.removeFromParent();
    for (const t of this.frames.values()) t.dispose();
    for (const m of [this.rail, ...this.cards.map(k => k.m), ...this.beams]) { m.geometry.dispose(); m.material.dispose(); }
  }
  private newCard() {
    const m = new T.Mesh(new T.PlaneGeometry(1.4, 0.587), new T.MeshBasicMaterial({ transparent: true, toneMapped: false, side: T.DoubleSide, depthWrite: false })); m.renderOrder = 5; this.add(m);
    return { m, nr: -1 };
  }
  private newBeam() {
    const m = new T.Mesh(new T.CylinderGeometry(0.009, 0.009, 1, 6), new T.MeshBasicMaterial({ transparent: true, toneMapped: false, blending: T.AdditiveBlending, depthWrite: false })); m.renderOrder = 4; this.add(m);
    return m;
  }
}
