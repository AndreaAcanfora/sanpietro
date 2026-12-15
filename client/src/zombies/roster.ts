/**
 * The allies the horde's points buy (shop.ts, allies.ts): what each costs, how strong it is and how its body is made.
 * Plain data, so the shop's rules can be tested without a page.
 */
export type AllyKind = 'police' | 'faris_adept' | 'danilo_adept' | 'faris' | 'danilo';

export interface AllySpec {
  name: string; label: string; price: number; hp: number;
  /** damage of a blow (or a shot), seconds between two, reach (m), how many it fells at once at most */
  dmg: number; gap: number; reach: number; cleave: number;
  /** the body: the character, its overall scale, the upper body's and the legs' (bone scales), the clothes' tint */
  body: string; scale: number; chest: number; legs: number; tint: number;
  move: 'shoot' | 'punch' | 'kick';
  /** one at a time */
  unique?: boolean;
  gone: string;
}
export const ALLY: Record<AllyKind, AllySpec> = {
  police: { name: 'Poliziotto', label: '👮 Agente', price: 1000, hp: 160, dmg: 25, gap: 0.55, reach: 16, cleave: 1, body: 'ragazzo', scale: 1, chest: 1, legs: 1, tint: 0x5266b8, move: 'shoot', gone: 'L\'agente è a terra' },
  faris_adept: { name: 'Adepto di Faris', label: '👊 Adepto di Faris', price: 2000, hp: 280, dmg: 70, gap: 0.8, reach: 1.35, cleave: 1, body: 'ragazzo', scale: 1.06, chest: 1.22, legs: 1.05, tint: 0xb83a2e, move: 'punch', gone: 'L\'adepto di Faris è tornato a casa' },
  danilo_adept: { name: 'Adepto di Danilo', label: '🦵 Adepto di Danilo', price: 2000, hp: 280, dmg: 80, gap: 0.95, reach: 1.6, cleave: 1, body: 'ragazzo', scale: 1.06, chest: 1.05, legs: 1.45, tint: 0x2b2b2e, move: 'kick', gone: 'L\'adepto di Danilo è tornato a casa' },
  faris: { name: 'Faris', label: '💪 FARIS', price: 7500, hp: 950, dmg: 240, gap: 0.7, reach: 1.7, cleave: 3, body: 'ragazzo', scale: 1.16, chest: 1.5, legs: 1.1, tint: 0xd8452f, move: 'punch', unique: true, gone: '💪 Faris è tornato a Cagliari' },
  danilo: { name: 'Danilo', label: '🦵 DANILO', price: 7500, hp: 950, dmg: 260, gap: 0.85, reach: 2.1, cleave: 3, body: 'ragazzo', scale: 1.14, chest: 1.12, legs: 1.95, tint: 0x1d1d22, move: 'kick', unique: true, gone: '🦵 Danilo è tornato in palestra' },
};
export const ALLY_ORDER: AllyKind[] = ['police', 'faris_adept', 'danilo_adept', 'faris', 'danilo'];
export const ALLIES = 6;
