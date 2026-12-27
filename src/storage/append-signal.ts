/**
 * Tells listeners that something was appended. Only a hint to look again: it carries no events and may be coalesced.
 */
export class AppendSignal {
  private readonly listeners = new Set<() => void>();

  /** Returns a function that stops listening */
  listen(listener: () => void): () => void {
    // A wrapper per call, so the same function can listen twice
    const own = () => listener();
    this.listeners.add(own);
    return () => void this.listeners.delete(own);
  }

  get size(): number {
    return this.listeners.size;
  }

  fire(): void {
    for (const listener of this.listeners) listener();
  }
}
