import { ALLIES, ALLY, type AllyKind } from './roster';

/**
 * What the horde's points buy (mode.ts): first the submachine gun, then the allies. Kept apart from the panel so the
 * rules (prices, one hero of a kind at a time, a few allies at most) can be tested without a page.
 */
export type Item = 'smg' | AllyKind;
/** no NPCs in the mission (Andrea): the shop sells the submachine gun only, no allies */
export const ITEMS: Item[] = ['smg'];
export const SMG_PRICE = 1500;
/** a hero who went home comes back for less than the first call */
export const RECALL = 5000;

export interface ShopState {
  points: number;
  smg: boolean;
  /** the kinds of the allies on their feet */
  allies: AllyKind[];
  /** the heroes called at least once this game (then they are recalled) */
  called: AllyKind[];
}

export function priceOf(item: Item, s: Pick<ShopState, 'called'>): number {
  if (item === 'smg') return SMG_PRICE;
  return ALLY[item].unique && s.called.includes(item) ? RECALL : ALLY[item].price;
}

/** why it cannot be bought now (Italian, for the button), or null */
export function refusal(item: Item, s: ShopState): string | null {
  if (item === 'smg') {
    if (s.smg) return 'Già tuo';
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
  const a = ALLY[item];
  return (a.unique && s.called.includes(item) && !s.allies.includes(item) ? 'Richiama ' : '') + a.label;
}
