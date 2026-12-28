// Your own orders, so that you find them on every screen.
export const mine = new Set<string>();
/** «O-012» or «O-012-2» */
export const isMine = (nr: string) => mine.has(nr.split('-').slice(0, 2).join('-'));
