import { ALLIES, ALLY, type AllyKind } from './roster';

/**
 * What the horde's points buy (mode.ts): first the submachine gun, then the Gatling in its place, the allies who fight
 * beside you (roster.ts), a motorbike to run the dead over, and a Gatling post to hold a street. Kept apart from the
 * panel so the rules (prices, one hero of a kind at a time, a few allies and posts at most) can be tested without a page.
 */
export type Item = 'smg' | 'gatling' | AllyKind | 'moto' | 'post';
/** the order of the shop's list */
export const ITEMS: Item[] = ['smg', 'gatling', 'police', 'faris_adept', 'danilo_adept', 'faris', 'danilo', 'moto', 'post'];
export const SMG_PRICE = 1500;
export const GATLING_PRICE = 6000;
export const MOTO_PRICE = 3500;
export const POST_PRICE = 9000;
/** Gatling posts standing at once, at most */
export const POSTS = 2;
/** a hero who went home comes back for less than the first call */
export const RECALL = 5000;

export interface ShopState {
  points: number;
  smg: boolean;
  /** the Gatling is in the hands (it takes the submachine gun's place) */
  gatling?: boolean;
  /** the kinds of the allies on their feet */
  allies: AllyKind[];
  /** the heroes called at least once this game (then they are recalled) */
  called: AllyKind[];
  /** a motorbike bought and not yet wrecked */
  moto?: boolean;
  /** Gatling posts still standing */
  posts?: number;
}

export function priceOf(item: Item, s: Pick<ShopState, 'called'>): number {
  if (item === 'smg') return SMG_PRICE;
  if (item === 'gatling') return GATLING_PRICE;
  if (item === 'moto') return MOTO_PRICE;
  if (item === 'post') return POST_PRICE;
  return ALLY[item].unique && s.called.includes(item) ? RECALL : ALLY[item].price;
}

/** why it cannot be bought now (Italian, for the button), or null */
export function refusal(item: Item, s: ShopState): string | null {
  if (item === 'smg') {
    if (s.smg) return 'Già tuo';
  } else if (item === 'gatling') {
    if (!s.smg) return 'Prima il mitra';
    if (s.gatling) return 'Già tua';
  } else if (item === 'moto') {
    if (s.moto) return 'Già in campo';
  } else if (item === 'post') {
    if ((s.posts ?? 0) >= POSTS) return `Massimo ${POSTS} postazioni`;
  } else {
    if (!s.smg) return 'Prima il mitra';
    if (ALLY[item].unique && s.allies.includes(item)) return 'Già in campo';
    if (s.allies.length >= ALLIES) return `Massimo ${ALLIES} alleati`;
  }
  const p = priceOf(item, s);
  return s.points < p ? `Servono ${p} 💰` : null;
}

export function itemName(item: Item, s: Pick<ShopState, 'called' | 'allies'>): string {
  if (item === 'smg') return '🔫 Mitra';
  if (item === 'gatling') return '🔥 Gatling';
  if (item === 'moto') return '🏍️ Moto';
  if (item === 'post') return '🛡️ Postazione Gatling';
  const a = ALLY[item];
  return (a.unique && s.called.includes(item) && !s.allies.includes(item) ? 'Richiama ' : '') + a.label;
}
