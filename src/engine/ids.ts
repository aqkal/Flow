/**
 * Identifiers.
 *
 * The server used a UUID slice. A counter is used alongside the random part
 * here because history import mints thirty events inside one millisecond, and
 * two events sharing an id would silently collapse into one in the store.
 */

let sequence = 0;

export const uniqueId = (prefix: string): string => {
  sequence += 1;
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${sequence.toString(36)}${random}`;
};
