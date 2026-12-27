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

/** An event with this id is already stored */
export class DuplicateEventError extends Error {
  constructor(options?: { cause?: unknown }) {
    super('An event with the same id is already stored, nothing was appended', options);
    this.name = 'DuplicateEventError';
  }
}

/** Others were faster every time */
export class TooManyConflictsError extends Error {
  constructor(public readonly attempts: number) {
    super(`The command was tried ${attempts} times, and there was a conflict each time`);
    this.name = 'TooManyConflictsError';
  }
}

/** SQLite, sql.js and PostgreSQL each say it in their own way */
export function asDuplicate(error: any): unknown {
  const text = `${error?.message} ${error?.constraint}`;
  const unique = error?.code === '23505' || text.includes('UNIQUE constraint failed');
  return unique && text.includes('event_id') ? new DuplicateEventError({ cause: error }) : error;
}
