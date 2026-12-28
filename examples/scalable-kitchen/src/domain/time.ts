// Restaurant time is text («12:05:10»), so times can be compared as they are

export function seconds(time: string): number {
  const [h, m, s] = time.split(':').map(Number);
  return h * 3600 + m * 60 + s;
}

/** Simply goes on after midnight (24:00:05), so that later is always greater. */
export function time(sec: number): string {
  const s = Math.floor(sec);
  return [s / 3600, (s / 60) % 60, s % 60].map(x => String(Math.floor(x)).padStart(2, '0')).join(':');
}

export const plus = (t: string, sec: number) => time(seconds(t) + sec);

export function duration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
