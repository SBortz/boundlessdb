/**
 * Reads from the storage
 */

import { checkConfigHash } from './errors.js';
import type { EventStorage } from './storage/interface.js';
import type { QueryCondition, StoredEvent } from './types.js';

export class EventReader {
  constructor(
    private readonly storage: EventStorage,
    private readonly configHash?: string
  ) {}

  async query(
    conditions: QueryCondition[],
    fromPosition?: bigint,
    limit?: number,
    backwards?: boolean
  ): Promise<StoredEvent[]> {
    return await this.storage.query(conditions, fromPosition, limit, backwards);
  }

  /**
   * For readers that go on for a long time: like query(), but notices if the key index was replaced meanwhile.
   * With the keys of another config it would simply find nothing, and that would look like no news.
   */
  async queryChecked(...query: Parameters<EventReader['query']>): Promise<StoredEvent[]> {
    const events = await this.query(...query);
    // Afterwards: index and hash are replaced together, so with our hash this was our index
    const storage = this.storage as { getConfigHash?(): string | null | Promise<string | null> };
    checkConfigHash(await storage.getConfigHash?.(), this.configHash);
    return events;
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
