/**
 * Commands that got into each other's way take turns
 *
 * Without this, the one who has just appended knows the newest state and wins again, while the others get one conflict
 * after the other. A line only exists as long as somebody is in it, so commands without conflicts never wait here.
 *
 * It is only about fairness and speed. What keeps decisions correct is the append condition.
 *
 * This line is within one process. Whoever has the turn here and gets a conflict all the same was not alone: then there
 * are other processes, and it goes on in the line of the storage, if it has one (see EventStorage.takeTurn).
 */

/** Then it goes on without its turn, for example if a decision takes long or executes another command itself */
export const MAX_WAIT_MS = 1000;

/** How long after a conflict with another process the next commands line up there at once */
const CROWDED_MS = 1000;

export interface Turn {
  /** Others were first, so what was read before may be old */
  waited: boolean;
  end(): void;
}

export class Turns {
  /** Who is waiting, by what they are about. An entry without anybody waiting means that somebody has the turn */
  private readonly lines = new Map<string, (() => void)[]>();

  /** What other processes are after too, and until when we assume that */
  private readonly crowded = new Map<string, number>();

  /** Others who come later must not get in ahead, only because they do not know yet that there is a line */
  markCrowded(topics: string[]): void {
    const now = Date.now();
    for (const [topic, until] of this.crowded) if (until < now) this.crowded.delete(topic);
    for (const topic of topics) this.crowded.set(topic, now + CROWDED_MS);
  }

  whatIsCrowded(topics: string[]): string[] {
    if (this.crowded.size === 0) return [];
    const now = Date.now();
    return topics.filter(topic => (this.crowded.get(topic) ?? 0) > now);
  }

  isBusy(topics: string[]): boolean {
    return topics.some(topic => this.lines.has(topic));
  }

  async take(topics: string[]): Promise<Turn> {
    const until = Date.now() + MAX_WAIT_MS;
    const mine: string[] = [];
    let waited = false;
    // Always in the same order, otherwise two could wait for each other
    for (const topic of [...new Set(topics)].sort()) {
      const line = this.lines.get(topic);
      if (!line) this.lines.set(topic, []);
      else {
        waited = true;
        if (!(await this.wait(line, until - Date.now()))) continue;
      }
      mine.push(topic);
    }
    return { waited, end: () => mine.splice(0).forEach(topic => this.next(topic)) };
  }

  private wait(line: (() => void)[], ms: number): Promise<boolean> {
    return new Promise(resolve => {
      const called = () => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(
        () => {
          line.splice(line.indexOf(called), 1);
          resolve(false);
        },
        Math.max(0, ms)
      );
      line.push(called);
    });
  }

  private next(topic: string): void {
    const called = this.lines.get(topic)?.shift();
    if (called) called();
    else this.lines.delete(topic);
  }
}
