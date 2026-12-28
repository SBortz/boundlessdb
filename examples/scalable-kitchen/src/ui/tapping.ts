// Tapping, without swiping setting anything off. The screens redraw all the time, so the touched element often disappears
// before the finger lets go. So we remember the whole path upwards when it is pressed, and look at it when it is released.

export class Path {
  constructor(private el: HTMLElement[]) {}
  static of(target: EventTarget | null): Path {
    const l: HTMLElement[] = [];
    for (let e = target as Element | null; e; e = e.parentElement) if (e instanceof HTMLElement) l.push(e);
    return new Path(l);
  }
  /** Value of the next data attribute on the way up. */
  value(name: string): string | undefined {
    return this.el.find(e => e.dataset[name] !== undefined)?.dataset[name];
  }
  data(name: string): DOMStringMap | undefined {
    return this.el.find(e => e.dataset[name] !== undefined)?.dataset;
  }
  findOne(selection: string): HTMLElement | undefined {
    return this.el.find(e => e.matches(selection));
  }
}

const GAME_PX = 10;

export function onTap(perform: (p: Path) => void) {
  let from: { id: number; x: number; y: number; path: Path } | null = null;
  document.addEventListener('pointerdown', e => {
    from = e.button === 0 && e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY, path: Path.of(e.target) } : null;
  });
  document.addEventListener('pointerup', e => {
    if (from && from.id === e.pointerId && Math.hypot(e.clientX - from.x, e.clientY - from.y) < GAME_PX) perform(from.path);
    from = null;
  });
  // Holding plus or minus keeps counting
  let hold = 0;
  const leave = () => clearInterval(hold);
  document.addEventListener('pointerdown', e => {
    leave();
    const p = Path.of(e.target);
    if (e.button !== 0 || !(p.value('more') ?? p.value('less'))) return;
    let n = 0;
    hold = window.setInterval(() => { if (++n > 4) { from = null; perform(p); } }, 90);
  });
  for (const kind of ['pointerup', 'pointercancel', 'blur']) addEventListener(kind, leave);
  // As soon as the browser scrolls, it was not a tap
  document.addEventListener('pointercancel', () => (from = null));
  // Keyboard: Enter or Space on a button, Enter on an entry in the ledger
  document.addEventListener('click', e => { if (e.detail === 0) perform(Path.of(e.target)); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    // A key held down is one single press
    if (e.repeat) e.preventDefault();
    else if ((e.target as HTMLElement).matches?.('li[tabindex], .device[tabindex]')) perform(Path.of(e.target));
  });
}
