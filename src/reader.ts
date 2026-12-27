/**
 * Reads from the storage, and makes of what is stored what the application sees
 */

import { checkFit, type ConfigMark } from './config/fit.js';
import type { EventStorage } from './storage/interface.js';
import type { PersonalData } from './personal-data.js';
import type { QueryCondition, StoredEvent, Upcasters } from './types.js';

export class EventReader {
  constructor(
    private readonly storage: EventStorage,
    private readonly config: ConfigMark,
    private readonly personalData: PersonalData,
    private readonly upcast?: Upcasters
  ) {}

  async query(
    conditions: QueryCondition[],
    fromPosition?: bigint,
    limit?: number,
    backwards?: boolean
  ): Promise<StoredEvent[]> {
    return this.toPublic(await this.storage.query(conditions, fromPosition, limit, backwards));
  }

  /**
   * For readers that go on for a long time: like query(), but notices if the key index was replaced meanwhile.
   * With the keys of another config it would simply find nothing, and that would look like no news.
   */
  async queryChecked(...query: Parameters<EventReader['query']>): Promise<StoredEvent[]> {
    const events = await this.query(...query);
    // Afterwards: index and hash are replaced together, so with our hash this was our index
    const storage = this.storage as EventStorage & {
      getConfigHash?(): string | null | Promise<string | null>;
    };
    const stored = (await storage.getConfigMark?.()) ?? { hash: await storage.getConfigHash?.() };
    checkFit(stored, this.config);
    return events;
  }

  /** From how it is stored to how the application sees it */
  async toPublic(events: StoredEvent[]): Promise<StoredEvent[]> {
    events = await this.personalData.decrypt(events);
    const { upcast } = this;
    if (!upcast) return events;
    return events.map(event =>
      Object.hasOwn(upcast, event.type)
        ? { ...event, data: upcast[event.type](event.data, event) }
        : event
    );
  }

  getLatestPosition(): Promise<bigint> {
    return this.storage.getLatestPosition();
  }

  onAppend(listener: () => void): () => void {
    return this.storage.onAppend?.(listener) ?? (() => {});
  }

  get projections() {
    return this.storage.projections;
  }
}
