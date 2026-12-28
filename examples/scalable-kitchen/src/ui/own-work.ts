/** What the screens need to know when a human works at a station. */
export const ownWork = {
  self: false,
  /** Your own handling that is running. Until it is done all buttons are grey, and the one that was pressed counts down. */
  running: null as { button: string; still: number } | null,
};
