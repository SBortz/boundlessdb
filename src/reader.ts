/**
 * Reads from the storage
 */

import type { EventStorage } from './storage/interface.js';
import type { QueryCondition, StoredEvent } from './types.js';

export class EventReader {
  constructor(private readonly storage: EventStorage) {}

  async query(
    conditions: QueryCondition[],
    fromPosition?: bigint,
    limit?: number,
    backwards?: boolean
  ): Promise<StoredEvent[]> {
    return await this.storage.query(conditions, fromPosition, limit, backwards);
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
