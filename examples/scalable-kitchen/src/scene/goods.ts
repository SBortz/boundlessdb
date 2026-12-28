// Everything you can eat, and the devices.
import * as T from 'three';
import { Builder, PAINT, glows, MATT, STEEL } from './construction';

const BUN = '#dc9440';
const hood = new T.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2);
export const G_BUN = (() => { const b = new Builder(); b.shape(hood, BUN, 0, 0.05, 0, undefined, [0.1, 0.075, 0.1]).pipe(0.1, 0.092, 0.045, '#e8b26c', 0, 0.004, 0, 28); for (let i = 0; i < 9; i++) { const w = i * 2.4, r = 0.02 + (i % 3) * 0.022; b.sphere(0.0075, '#fff0cc', Math.cos(w) * r, 0.05 + 0.075 * Math.sqrt(1 - (r / 0.1) ** 2), Math.sin(w) * r); } return b.geo(); })();
export const G_PATTY = new Builder().pipe(0.098, 0.098, 0.034, '#ffffff', 0, 0, 0, 28).geo();
export const G_BURGER = (() => {
  const b = new Builder();
  b.pipe(0.12, 0.108, 0.045, '#e2a357', 0, 0, 0, 32).pipe(0.122, 0.122, 0.036, '#6b3b22', 0, 0.045, 0, 32).crate(0.2, 0.008, 0.2, '#f6bb35', 0, 0.081, 0, 0.004, [0, 0.4, 0]);
  for (let i = 0; i < 14; i++) { const w = (i / 14) * Math.PI * 2; b.sphere(0.036, i % 2 ? '#7cb653' : '#69a445', Math.cos(w) * 0.1, 0.098, Math.sin(w) * 0.1, [1, 0.42, 1]); }
  b.pipe(0.105, 0.105, 0.016, '#d5473a', 0, 0.1, 0, 28).shape(hood, BUN, 0, 0.113, 0, undefined, [0.123, 0.092, 0.123]);
  for (let i = 0; i < 13; i++) { const w = i * 2.4, r = 0.015 + (i % 4) * 0.022; b.sphere(0.0085, '#fff0cc', Math.cos(w) * r, 0.113 + 0.092 * Math.sqrt(1 - (r / 0.123) ** 2), Math.sin(w) * r); }
  return b.geo();
})();
/** The layers one by one, so that you can watch the burger being made. */
export const G_BOTTOM = new Builder().pipe(0.12, 0.108, 0.045, '#e2a357', 0, 0, 0, 32).geo();
export const G_CHEESE = new Builder().crate(0.2, 0.01, 0.2, '#f6bb35', 0, 0, 0, 0.004, [0, 0.4, 0]).geo();
export const G_LETTUCE = (() => { const b = new Builder(); for (let i = 0; i < 14; i++) { const w = (i / 14) * Math.PI * 2; b.sphere(0.036, i % 2 ? '#7cb653' : '#69a445', Math.cos(w) * 0.09, 0.006, Math.sin(w) * 0.09, [1, 0.42, 1]); } return b.geo(); })();
export const G_TOMATO = new Builder().pipe(0.105, 0.105, 0.016, '#d5473a', 0, 0, 0, 28).geo();
export const G_LID = (() => { const b = new Builder(); b.shape(hood, BUN, 0, 0, 0, undefined, [0.123, 0.092, 0.123]); for (let i = 0; i < 13; i++) { const w = i * 2.4, r = 0.015 + (i % 4) * 0.022; b.sphere(0.0085, '#fff0cc', Math.cos(w) * r, 0.092 * Math.sqrt(1 - (r / 0.123) ** 2), Math.sin(w) * r); } return b.geo(); })();
/** Wrapped in paper. */
export const G_PAPER = new Builder().crate(0.25, 0.17, 0.25, '#f4ead2', 0, 0, 0, 0.05).crate(0.255, 0.05, 0.255, '#c8452f', 0, 0.06, 0, 0.03).geo();
export const G_SPATULA = new Builder().crate(0.17, 0.012, 0.15, '#cfd4d6', 0, -0.012, 0, 0.004).pipe(0.012, 0.012, 0.36, '#2b3035', 0, -0.03, 0.2, 10, [1.05, 0, 0]).geo();
export const G_CLOTH = new Builder().crate(0.2, 0.02, 0.16, '#6fb0c9', 0, 0, 0, 0.01).geo();
export const G_EMBERS = new T.BoxGeometry(0.4, 0.012, 0.26);
export const G_BAG = (() => { const b = new Builder(); b.crate(0.2, 0.25, 0.13, '#cfa06a', 0, 0, 0, 0.012).crate(0.204, 0.05, 0.134, '#c8452f', 0, 0.1, 0, 0.01).crate(0.2, 0.03, 0.02, '#b98a57', 0, 0.25, 0, 0.006); return b.geo(); })();
export const G_PLATE = new Builder().pipe(0.17, 0.12, 0.018, '#f6f1e6', 0, 0, 0, 32).geo();
export const G_METAL = new Builder().crate(0.98, 0.02, 0.56, '#c3c8ca', 0, 0, 0, 0.01).geo();

export const G_CUP = new Builder().pipe(0.05, 0.04, 0.1, '#f6f1e6', 0, 0, 0, 20).pipe(0.044, 0.044, 0.004, '#4a2c1c', 0, 0.094, 0, 20).geo();

/** A coach, front to the left. */
export function bus(colour: string) {
  const g = new T.Group(), b = new Builder(), l = new Builder(), f = new Builder();
  b.crate(9.6, 2.35, 2.5, colour, 0, 0.42, 0, 0.22).crate(9.3, 0.12, 2.3, '#efe6d2', 0, 2.75, 0, 0.05).crate(9.7, 0.16, 2.54, '#efe6d2', 0, 1.12, 0, 0.05);
  for (const x of [-3.2, 3.0]) for (const z of [-1.12, 1.12]) b.shape(new T.CylinderGeometry(0.5, 0.5, 0.3, 28), '#1c1f23', x, 0.5, z, [Math.PI / 2, 0, 0]).shape(new T.CylinderGeometry(0.24, 0.24, 0.32, 20), '#b9bfc2', x, 0.5, z, [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 6; i++) for (const z of [-1.262, 1.262]) f.crate(1.18, 0.82, 0.02, '#ffffff', -3.1 + i * 1.36, 1.58, z, 0.01);
  f.crate(0.02, 0.95, 2.05, '#ffffff', -4.81, 1.5, 0, 0.01);
  for (const z of [-0.85, 0.85]) l.sphere(0.13, '#ffffff', -4.8, 0.85, z);
  g.add(b.mesh(PAINT), new T.Mesh(f.geo(), glows('#ffdba0', 0.95)), new T.Mesh(l.geo(), glows('#fff3d6', 6)));
  return g;
}

export function monitor(b: number, h: number, image: T.Material) {
  const g = new T.Group(), r = new Builder();
  r.crate(b + 0.1, h + 0.13, 0.07, '#cdd1d3', 0, -h / 2 - 0.075, -0.045, 0.03).crate(0.09, 0.09, 0.3, '#9ea4a7', 0, -0.05, -0.2, 0.02);
  const s = new T.Mesh(new T.PlaneGeometry(b, h), image); s.position.z = -0.004;
  g.add(r.mesh(STEEL), s, new Builder().crate(b + 0.03, h + 0.03, 0.012, '#101417', 0, -h / 2 - 0.015, -0.014, 0.005).mesh(PAINT));
  return g;
}

export function terminal(image: T.Material) {
  const g = new T.Group(), b = new Builder();
  b.crate(0.72, 1.16, 0.12, '#f6f1e8', 0, 0.78, 0, 0.05).crate(0.26, 0.8, 0.09, '#d8d1c4', 0, 0.02, -0.01, 0.03).crate(0.62, 0.04, 0.46, '#b9b1a3', 0, 0, 0, 0.02).crate(0.17, 0.1, 0.08, '#23282c', 0, 0.82, 0.08, 0.02);
  const s = new T.Mesh(new T.PlaneGeometry(0.6, 0.957), image); s.position.set(0, 1.42, 0.0625);
  g.add(b.mesh(PAINT), s, new Builder().crate(0.64, 0.99, 0.01, '#15181a', 0, 0.925, 0.055, 0.004).mesh(MATT));
  return g;
}

export function tablet(image: T.Material) {
  const g = new T.Group();
  const s = new T.Mesh(new T.PlaneGeometry(0.56, 0.3), image); s.position.z = 0.0125;
  g.add(new Builder().crate(0.62, 0.36, 0.022, '#1f2326', 0, -0.18, 0, 0.01).mesh(PAINT), s);
  return g;
}

/** The van, front to the left, open at the back. */
export function van() {
  const g = new T.Group(), b = new Builder(), l = new Builder();
  b.crate(3.3, 2.1, 2.05, '#f3ead8', 0.75, 0.42, 0, 0.08).crate(1.5, 1.5, 1.95, '#c8452f', -1.6, 0.42, 0, 0.22).crate(3.32, 0.22, 2.07, '#c8452f', 0.75, 0.86, 0, 0.03);
  b.crate(0.03, 0.62, 1.6, '#2b3440', -2.36, 1.12, 0, 0.01, [0, 0, 0]).crate(0.8, 0.5, 1.97, '#2b3440', -1.75, 1.2, 0, 0.03);
  for (const x of [-1.6, 1.5]) for (const z of [-0.92, 0.92]) b.shape(new T.CylinderGeometry(0.38, 0.38, 0.26, 24), '#1c1f23', x, 0.38, z, [Math.PI / 2, 0, 0]).shape(new T.CylinderGeometry(0.17, 0.17, 0.28, 16), '#b9bfc2', x, 0.38, z, [Math.PI / 2, 0, 0]);
  // A burger as a sign on the side, no lettering
  for (const z of [-1.035, 1.035]) b.crate(0.9, 0.2, 0.02, '#d99a4e', 0.75, 1.92, z, 0.01).crate(1, 0.07, 0.02, '#6fae4e', 0.75, 1.83, z, 0.01).crate(0.94, 0.12, 0.02, '#6b3b22', 0.75, 1.7, z, 0.01).crate(0.9, 0.12, 0.02, '#d99a4e', 0.75, 1.56, z, 0.01);
  for (const z of [-0.7, 0.7]) l.sphere(0.11, '#ffffff', -2.34, 0.8, z);
  g.add(b.mesh(PAINT), new T.Mesh(l.geo(), glows('#fff3d6', 6)));
  return g;
}
/** Crates in the storage: buns on top, or meat in the white box. */
export const G_CRATE_BUN = (() => { const b = new Builder(); b.crate(0.56, 0.24, 0.4, '#d9a055', 0, 0, 0, 0.02).crate(0.48, 0.02, 0.32, '#8a5a2c', 0, 0.225, 0, 0.005); for (let i = 0; i < 6; i++) b.sphere(0.075, '#e2a457', -0.16 + (i % 3) * 0.16, 0.25, i < 3 ? -0.08 : 0.08, [1, 0.7, 1]); return b.geo(); })();
export const G_CRATE_PATTY = new Builder().crate(0.56, 0.26, 0.4, '#f1f4f5', 0, 0, 0, 0.02).crate(0.565, 0.07, 0.405, '#c8452f', 0, 0.1, 0, 0.01).crate(0.58, 0.03, 0.42, '#d5dadc', 0, 0.26, 0, 0.01).geo();
