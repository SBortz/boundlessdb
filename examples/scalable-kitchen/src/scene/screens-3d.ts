// The screens in 3D are the real screens of the application, as a texture.
import * as T from 'three';

let css = '';
export function setStyle(s: string) { css = s; }
const EXTRA = `.screen{height:100%!important;width:100%;border-radius:0!important;box-shadow:none!important}.screen::after{display:none}.device{all:unset;display:block;width:100%;height:100%;font-size:14px;font-family:system-ui,'Noto Sans',sans-serif}.hint{display:none}*{animation:none!important;transition:none!important}`;

export class Screen {
  readonly texture: T.CanvasTexture;
  readonly material: T.MeshBasicMaterial;
  private c = document.createElement('canvas');
  private shown = '';
  constructor(private kind: string, private b: number, private h: number, fine = 2.4, bright = 1) {
    this.c.width = b * fine; this.c.height = h * fine;
    this.texture = new T.CanvasTexture(this.c);
    this.texture.colorSpace = T.SRGBColorSpace; this.texture.anisotropy = 16;
    this.material = new T.MeshBasicMaterial({ map: this.texture, color: new T.Color(bright, bright, bright), toneMapped: false });
  }
  private bright?: T.Color;
  /** Without power. */
  darken(dark: boolean) {
    if (dark) { this.bright ??= this.material.color.clone(); this.material.color.setScalar(0); }
    else if (this.bright) { this.material.color.copy(this.bright); this.bright = undefined; }
  }
  async show(html: string) {
    if (html === this.shown) return;
    this.shown = html;
    const d = document.createElement('div');
    d.innerHTML = `<div class="device ${this.kind}"><div class="screen">${html}</div></div>`;
    d.style.cssText = 'width:100%;height:100%';
    const x = new XMLSerializer().serializeToString(d);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${this.c.width}" height="${this.c.height}" viewBox="0 0 ${this.b} ${this.h}"><style><![CDATA[${css}${EXTRA}]]></style><foreignObject width="${this.b}" height="${this.h}">${x}</foreignObject></svg>`;
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await image.decode();
    const c = this.c.getContext('2d')!;
    c.clearRect(0, 0, this.c.width, this.c.height);
    c.drawImage(image, 0, 0);
    this.texture.needsUpdate = true;
  }
}
