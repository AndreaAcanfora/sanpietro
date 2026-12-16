/**
 * The edit-mode inventory catalogue: every library asset with an Italian name a player
 * recognises, grouped in sections (Minecraft-style), searchable by name.
 *
 * The assets themselves come from `library/index.json` (assets/src/library.py); this module
 * only names and groups them. An asset with no entry here still shows up, under "Altro"
 * with a name made from its id, so a new library asset is never hidden from the editor —
 * the test in client/test/editor-catalog.test.ts keeps the table complete instead.
 */

export interface CatalogEntry {
  /** library asset id, e.g. `cafe_chair` */
  name: string;
  /** Italian display name, e.g. `Sedia da bar bianca` */
  label: string;
  category: CategoryId;
  /** footprint from the library index, metres [x, y, z], when known */
  size?: [number, number, number];
}

export type CategoryId =
  | 'sedie' | 'tavoli' | 'panchine' | 'piante' | 'lampioni'
  | 'segnali' | 'ombrelloni' | 'arredo' | 'strutture' | 'altro';

export const CATEGORIES: { id: CategoryId | 'tutte'; label: string }[] = [
  { id: 'tutte', label: 'Tutte' },
  { id: 'sedie', label: 'Sedie' },
  { id: 'tavoli', label: 'Tavoli' },
  { id: 'panchine', label: 'Panchine' },
  { id: 'piante', label: 'Piante e cespugli' },
  { id: 'lampioni', label: 'Lampioni' },
  { id: 'segnali', label: 'Segnali' },
  { id: 'ombrelloni', label: 'Ombrelloni' },
  { id: 'arredo', label: 'Arredo urbano' },
  { id: 'strutture', label: 'Strutture' },
  { id: 'altro', label: 'Altro' },
];

/** Italian names for the library assets, as a player would call them looking at the thing. */
const LABELS: Record<string, string> = {
  lamp_three_lanterns: 'Lampione a tre lanterne',
  cabin_ormeggiatori: 'Casetta degli ormeggiatori',
  bins_recycling: 'Cestini raccolta differenziata',
  crane_molo: 'Gru del molo',
  kerb_block_yellow: 'Blocco cordolo giallo',
  lamp_double_bell_grey: 'Lampione doppio a campana',
  bollard_chain_grey: 'Paletto con catena',
  catena: 'Catena',
  panchina_anello: 'Panchina ad anello',
  aiuola: 'Aiuola',
  albero_eroe: 'Albero',
  muro_contenimento: 'Muro di contenimento',
  cavo: 'Cavo aereo',
  sedia_napoleone: 'Sedia del Bar Napoleone',
  tavolo_napoleone: 'Tavolo del Bar Napoleone',
  banner_screen_napoleone: 'Schermo / striscione Napoleone',
  parasol_square_dark: 'Ombrellone quadrato scuro',
  chair_textilene_grey: 'Sedia textilene grigia',
  table_round_beige: 'Tavolo tondo beige',
  planter_box_hedge: 'Fioriera con siepe',
  menu_board_black: 'Lavagna menù nera',
  planter_round_palm: 'Fioriera tonda con palma',
  bench_stone_block: 'Panchina blocco di pietra',
  sign_keep_right: 'Segnale: passaggio obbligatorio a destra',
  sign_stop: 'Segnale: stop',
  sign_give_way: 'Segnale: dare precedenza',
  sign_no_entry: 'Segnale: divieto di accesso',
  sign_no_transit: 'Segnale: divieto di transito',
  sign_no_parking: 'Segnale: divieto di sosta',
  sign_no_stopping: 'Segnale: divieto di fermata',
  sign_speed_30: 'Segnale: limite 30',
  sign_speed_50: 'Segnale: limite 50',
  sign_keep_left: 'Segnale: passaggio obbligatorio a sinistra',
  sign_ahead_only: 'Segnale: direzione obbligatoria dritto',
  sign_turn_left: 'Segnale: svolta obbligatoria a sinistra',
  sign_turn_right: 'Segnale: svolta obbligatoria a destra',
  sign_no_left_turn: 'Segnale: vietata svolta a sinistra',
  sign_no_right_turn: 'Segnale: vietata svolta a destra',
  sign_danger_bend: 'Segnale: curva pericolosa',
  sign_parking: 'Segnale: parcheggio',
  sign_pedestrian_crossing: 'Segnale: attraversamento pedonale',
  sign_one_way: 'Segnale: senso unico',
  sign_dead_end: 'Segnale: strada senza uscita',
  sign_ztl: 'Segnale: ZTL',
  sign_bus_stop: 'Segnale: fermata bus',
  kerb_nose_striped: 'Nasello cordolo a strisce',
  lamp_lungomare_double: 'Lampione lungomare doppio',
  lamp_lungomare_swan: 'Lampione lungomare a collo di cigno',
  lamp_piazza_four: 'Lampione piazza a quattro luci',
  lamp_quay_lantern: 'Lanterna da banchina',
  bin_cast_iron: 'Cestino in ghisa',
  granite_cube: 'Cubo di granito',
  bollard_quay: 'Bitta da banchina',
  bitta: 'Bitta',
  barrier_yellow: 'Barriera gialla',
  barrier_arm: 'Sbarra',
  chair_resin_black: 'Sedia in resina nera',
  chair_resin_beige: 'Sedia in resina beige',
  table_mosaic: 'Tavolo a mosaico',
  table_black: 'Tavolo nero',
  parasol_large: 'Ombrellone grande',
  bench_black_metal: 'Panchina nera in metallo',
  pot_topiary: 'Vaso con topiaria',
  pot_ficus_variegated: 'Vaso con ficus variegato',
  planter_rect_ficus: 'Fioriera rettangolare con ficus',
  sign_cipollina: 'Insegna Cipollina',
  canopy_cipollina: 'Pensilina Cipollina',
  gazebo: 'Gazebo',
  cafe_table: 'Tavolo da bar quadrato',
  cafe_chair: 'Sedia da bar bianca',
  monument_carlo_emanuele: 'Monumento Carlo Emanuele',
  lamp_wall_bracket: 'Lampione a muro con braccio',
  lamp_wall_lantern: 'Lanterna a muro',
  lamp_hanging: 'Lampada appesa',
  cafe_umbrella: 'Ombrellone da bar',
  cafe_chair_rattan: 'Sedia da bar in rattan',
  cafe_table_round: 'Tavolo da bar tondo',
  lattice_screen: 'Grigliato / paravento',
  planter_terracotta: 'Fioriera in terracotta',
  planter_barrel_cactus: 'Fioriera botte con cactus',
  planter_square_white: 'Fioriera quadrata bianca',
  cafe_chair_wood: 'Sedia da bar in legno',
  pergola_bunker: 'Pergola del bunker',
  planter_pot_round: 'Vaso tondo',
  bollard_ornate: 'Paletto ornamentale',
  planter_palm: 'Fioriera con palma',
  bench_lungomare: 'Panchina del lungomare',
  railing_segment: 'Tratto di ringhiera',
  madonna_stella_maris: 'Madonna Stella Maris',
  palma_partenope: 'Palma del Partenope',
  ficus_lungomare: 'Ficus del lungomare',
  olivo_lungomare: 'Olivo del lungomare',
  cespuglio: 'Cespuglio',
  albero: 'Albero',
  pino: 'Pino',
};

/** which section an asset belongs to, from its id (new assets land in a sensible section) */
export function categoryOf(name: string): CategoryId {
  if (/(^|_)chair(_|$)/.test(name)) return 'sedie';
  if (/(^|_)table(_|$)/.test(name)) return 'tavoli';
  if (name.startsWith('bench_')) return 'panchine';
  if (name.startsWith('planter_') || name.startsWith('pot_')) return 'piante';
  if (name.startsWith('lamp_') || name === 'lampione') return 'lampioni';
  if (name.startsWith('sign_')) return 'segnali';
  if (name.startsWith('parasol_') || name.endsWith('_umbrella')) return 'ombrelloni';
  if (/^(gazebo|canopy_|pergola_|cabin_|crane_|monument_|madonna_)/.test(name)) return 'strutture';
  if (/^(bin|bollard|bitta|barrier|kerb|granite|railing|menu_board|lattice|banner)/.test(name)) return 'arredo';
  return 'altro';
}

/** the display name: the table above, or the id made readable for an asset not in it yet */
export function labelOf(name: string): string {
  return LABELS[name] ?? name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

/** build the catalogue from the library index, sorted by section then Italian name */
export function buildCatalog(index: { name: string; size_m?: [number, number, number] }[]): CatalogEntry[] {
  const order = new Map(CATEGORIES.map((c, i) => [c.id, i]));
  return index
    .filter((a) => !a.name.endsWith('_lo'))
    .map((a) => ({ name: a.name, label: labelOf(a.name), category: categoryOf(a.name), size: a.size_m }))
    .sort((a, b) => (order.get(a.category)! - order.get(b.category)!) || a.label.localeCompare(b.label, 'it'));
}

/** lower-case, accents off, so "citta" finds "città" and "SEDIA" finds the chairs */
export const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * The tiles to show: one section (or all) and a search term matched against the Italian
 * name, the section name and the asset id (so "cafe_chair" and "sedia bianca" both work).
 * Every word of the term must match somewhere.
 */
export function filterCatalog(entries: CatalogEntry[], category: CategoryId | 'tutte', query: string): CatalogEntry[] {
  const words = fold(query).replace(/_/g, ' ').split(/\s+/).filter(Boolean);
  const catLabel = new Map(CATEGORIES.map((c) => [c.id, fold(c.label)]));
  return entries.filter((e) => {
    if (category !== 'tutte' && e.category !== category) return false;
    if (!words.length) return true;
    const hay = `${fold(e.label)} ${catLabel.get(e.category)} ${e.name.replace(/_/g, ' ')}`;
    return words.every((w) => hay.includes(w));
  });
}

/**
 * Where a duplicate lands: beside the original, to the player's right, same yaw, so a row
 * of chairs or tables grows sideways and the copy is never hidden inside the original.
 * `heading` is the player's heading (forward = (-sin h, -cos h), right = (cos h, -sin h)).
 */
export function duplicatePose<T extends { x: number; y: number; z: number; yaw: number }>(
  pose: T, heading: number, step = 1.2,
): T {
  return { ...pose, x: pose.x + Math.cos(heading) * step, z: pose.z - Math.sin(heading) * step };
}
