/**
 * The key index was built with a different consistency config.
 */
export class ConfigMismatchError extends Error {
  constructor(
    public readonly storedHash: string,
    public readonly currentHash: string
  ) {
    super(
      `Config hash mismatch (stored: ${storedHash}, current: ${currentHash}). ` +
        `Run the reindex script before starting the application.`
    );
    this.name = 'ConfigMismatchError';
  }
}

/** Throws if the key index belongs to another config. Nothing stored yet is fine. */
export function checkConfigHash(
  stored: string | null | undefined,
  expected: string | undefined
): void {
  if (stored && expected && stored !== expected) throw new ConfigMismatchError(stored, expected);
}
