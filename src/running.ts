/**
 * Work in the background that must not end unnoticed
 */

export class Running {
  private observed = false;
  private failure: unknown;

  constructor(
    private readonly work: Promise<void>,
    /** e.g. `Projection "seats"` */
    describe: () => string,
    onError?: (error: unknown) => void
  ) {
    work.catch(error => {
      this.failure = error;
      if (onError) return onError(error);
      // Whoever waits for `done` gets the error there
      if (!this.observed) {
        console.error(
          `[BoundlessDB] ${describe()} has ended because of an error. ` +
            `To handle this yourself, use onError or wait for done.`,
          error
        );
      }
    });
  }

  get done(): Promise<void> {
    this.observed = true;
    return this.work;
  }

  /** The same without taking over responsibility for the error */
  get settled(): Promise<void> {
    return this.work;
  }

  get error(): unknown {
    return this.failure;
  }
}
