// What a language has to provide. en.ts and de.ts are two objects of this type, so a missing sentence is a compile error.

import type { KitchenEvent, Station } from '../domain/events';
import type { Activities, Outcomes, Reasons, Rejections } from '../domain/messages';

/** One function for each kind of message: it gets the values and returns the sentence. */
type Sentences<Messages> = { [K in keyof Messages]: (values: Messages[K]) => string };

export interface Texts {
  /** For the lang attribute, and the name of the other language as it calls itself. */
  code: 'en' | 'de';
  stations: Record<Station, string>;
  /** Whoever acts without being a person with a name. */
  actors: Record<string, string>;
  rejections: Sentences<Rejections>;
  reasons: Sentences<Reasons>;
  /** What people see of each other: «making O-001-1». */
  activities: Sentences<Activities>;
  /** The same, said to the person themselves: «You make O-001-1». */
  yourActivities: Sentences<Activities>;
  outcomes: Sentences<Outcomes>;
  /** The ledger, told as a story. */
  events: { [E in KitchenEvent as E['type']]: (data: E['data']) => string };
  francs(amount: number): string;
}
