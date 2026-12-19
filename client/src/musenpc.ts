import { pickSpawn, SPAWNS } from './combat';
import { Knockdown, runOverDamage } from './runover';
import type { NpcBrainFields } from './npclog';
import { sandSpeedFactor } from './sand';

/**
 * Muse NPC brain (free, no API): Italian chat commands + autonomous wandering.
 * Pure (no three.js/DOM) so it is tested alone and can be imported by the server
 * to recognise commands and broadcast the action to every client.
 */
export interface MusePlace { id: string; name: string; x: number; z: number; aliases: string[] }
export const MUSE_PLACES: MusePlace[] = [
  { id: 'statua', name: 'la statua', x: 3404.3, z: -631.5, aliases: ['statua', 'piazza carlo emanuele'] },
  { id: 'napoleone', name: 'il Bar Napoleone', x: 3440, z: -690, aliases: ['napoleone', 'bar napoleone'] },
  { id: 'partenope', name: 'la Pizzeria Partenope', x: 3445, z: -718, aliases: ['partenope', 'pizzeria'] },
  { id: 'traghetto', name: 'il traghetto', x: 3462, z: -600, aliases: ['traghetto', 'ferry', 'porto'] },
  { id: 'repubblica', name: 'Piazza della Repubblica', x: 3314.6, z: -648.8, aliases: ['repubblica', 'piazza dei 4 alberi', 'quattro alberi'] },
  { id: 'pegli', name: 'Piazza Pegli', x: 3241.5, z: -342.5, aliases: ['pegli'] },
  { id: 'faro', name: 'il faro di Capo Sandalo', x: -3837.5, z: -925.2, aliases: ['faro', 'capo sandalo'] },
  { id: 'giunco', name: 'il Giunco', x: 3291.2, z: 1716, aliases: ['giunco'] },
  { id: 'caletta', name: 'La Caletta', x: -975.4, z: 2563.8, aliases: ['caletta', 'la caletta'] },
  { id: 'guidi', name: 'Guidi', x: 2610.5, z: 4305.8, aliases: ['guidi'] },
];
/** lungomare/piazza stroll, in order (game metres). The loop reaches about
 * 100 m further than it used to (Andrea, from the online NPC tracks: 96% of
 * their time within 150 m of the statue): north along the lungomare to
 * 3450,-810, west to the Municipio at 3210,-655, south to the ferry side at
 * 3435,-535. The new points sit on foot-graph nodes, so the router walks
 * real streets to them, never across water or through blocks. */
export const MUSE_WANDER: [number, number][] = [
  [3404, -628], [3438, -665], [3418, -680], [3442, -700], [3446, -730], [3450, -810],
  [3446, -730], [3438, -665], [3418, -660], [3404, -628], [3350, -646],
  [3316, -650], [3210, -655], [3316, -650], [3350, -646], [3404, -628],
  [3435, -535], [3404, -628],
];
export const MUSE_ASSETS: Record<string, string> = {
  panchina: 'bench_lungomare', lampione: 'lamp_lungomare_double', albero: 'ficus_lungomare',
  sedia: 'cafe_chair', tavolo: 'cafe_table', ombrellone: 'cafe_umbrella',
  fioriera: 'planter_square_white', cestino: 'bin_cast_iron', palma: 'planter_palm',
};
export type MuseCommand =
  | { k: 'follow' } | { k: 'stop' } | { k: 'come' } | { k: 'wander' }
  | { k: 'goto'; place: MusePlace } | { k: 'teleport'; place?: MusePlace }
  | { k: 'fly' } | { k: 'land' } | { k: 'emote'; emote: 'wave' | 'dance' | 'sit' }
  | { k: 'place'; asset: string; label: string } | { k: 'remove' } | { k: 'hunt'; target: string }
  | { k: 'trip'; vehicle: NpcVehicle } | { k: 'passenger' } | { k: 'getout' }
  | { k: 'bar'; partner?: string; venue?: NpcBar }
  | { k: 'talk'; topic: 'how' | 'who' | 'where' | 'doing' | 'thanks' | 'joke' | 'bye' }
  | { k: 'greet' } | { k: 'help' } | { k: 'refly' } | { k: 'unknown'; text: string };
export interface NpcPersona { id: string; name: string; character: string; tint: number; colour: string; route: [number, number][]; start: number; trait: string; hello: string; lines: string[] }
/** The eleven companions (#311): Lisanna is Andrea's Muse; the other ten are scripted
 * companions with their own look, personality and stroll. Only four female character
 * models exist, so the new seven reuse them with a strong tint of their own (outfit and
 * hair read a different colour) and their own ride colour. Each route is her own
 * district of the widened roaming area — centre plus one far side of town (Piazza
 * Pegli, San Carlo, Via Roma, Santa Teresa, the Battellieri towards the salt pans) —
 * so with eleven of them the town is alive in more zones, not just round the statue.
 * Every route point sits on a foot-graph node, so the router walks real streets.
 * Some routes deliberately cut through the old-town streets parallel to the
 * lungomare and the Tagliafico — Via Giuseppe Garibaldi (Lisanna, Valeria, Carla,
 * Francesca), Via Vittorio Porcile (Sara, Giulia, Francesca) and Via Venti
 * Settembre (Elena, Giada, Daniela): with no route point on them the shortest-path
 * router never chose them, and the track map showed those three streets empty
 * (Andrea). A few companions each, not all eleven, so it stays a stroll.
 * Via Porcile's west half goes to Sara and Francesca: a moto and a scooter are
 * parked on its centreline at 3397,-712, and companions whose lane offset takes
 * them south of the centreline bump into them, get stuck and skip the waypoint
 * (measured in game, all eleven tried) — the north-side lanes walk through. */
export const NPC_PERSONAS: NpcPersona[] = [
  { id: 'lisanna', name: 'Lisanna', character: 'manager', tint: 0xffffff, colour: '#b03030', route: MUSE_WANDER, start: 0, trait: 'la ragazza che sistema le cose in paese', hello: 'Ciao! Che bello vederti in giro.', lines: ['Se vedi qualcosa da sistemare, dimmelo pure.', 'Carloforte è più bella a piedi, secondo me.', 'Oggi il lungomare è perfetto.'] },
  { id: 'valeria', name: 'Valeria', character: 'bagnante', tint: 0xffd9c2, colour: '#e8e4da', start: 0,
    route: [[3438,-665],[3418,-660],[3404,-628],[3350,-646],[3316,-650],[3293,-685],[3212,-687],[3210,-655],[3316,-650],[3404,-628],[3435,-535],[3404,-628]], trait: 'sempre pronta per un tuffo al Giunco', hello: 'Ciao! Giornata da mare, eh?', lines: ['Io al Giunco ci andrei adesso.', 'Hai visto che acqua oggi?', 'Un gelato e poi si nuota, che dici?'] },
  { id: 'elena', name: 'Elena', character: 'escursionista', tint: 0xd7e8ff, colour: '#2a5a8a', start: 0,
    route: [[3316,-650],[3350,-646],[3404,-628],[3438,-665],[3404,-628],[3276,-608],[3210,-655],[3316,-650],[3350,-646]], trait: 'escursionista, conosce ogni sentiero', hello: 'Ciao, bella giornata per camminare.', lines: ['Dal faro di Capo Sandalo il tramonto è uno spettacolo.', 'Conosco una scorciatoia per Piazza Pegli.', 'Camminare fa bene, parola mia.'] },
  { id: 'sara', name: 'Sara', character: 'meccanica', tint: 0xe2ffd7, colour: '#3a7a4a', start: 4,
    route: [[3446,-730],[3348,-712],[3442,-700],[3438,-665],[3418,-660],[3438,-665],[3442,-700],[3450,-810],[3446,-730]], trait: 'meccanica, aggiusta scooter e barche', hello: 'Ciao! Tutto a posto col mezzo?', lines: ['Se lo scooter fa un rumore strano, chiamami.', 'Le barche vanno ascoltate, come le persone.', 'Un giro in macchina sul lungomare ci sta sempre.'] },
  { id: 'rossana', name: 'Rossana', character: 'manager', tint: 0xffc2d1, colour: '#d6336c', start: 0,
    route: [[3245,-335],[3316,-650],[3404,-628],[3438,-665],[3404,-628],[3316,-650],[3263,-658],[3245,-335]], trait: 'insegnante, conosce ogni bambino di Carloforte', hello: 'Ciao! Che bella giornata, vero?', lines: ['A Piazza Pegli i bambini giocano fino a tardi.', 'Un buon libro e il lungomare: non chiedo altro.', 'Carloforte si vive con calma, senza correre.'] },
  { id: 'carla', name: 'Carla', character: 'bagnante', tint: 0xffe3a3, colour: '#e8590c', start: 0,
    route: [[3263,-658],[3264,-686],[3354,-683],[3404,-628],[3435,-535],[3404,-628],[3350,-646],[3263,-658]], trait: 'panettiera, sveglia prima dell\'alba', hello: 'Ciao! Hai già fatto colazione?', lines: ['La focaccia calda la mattina è un\'altra cosa.', 'San Carlo la sera è la piazza più bella.', 'Chi dorme troppo si perde il paese vero.'] },
  { id: 'francesca', name: 'Francesca', character: 'escursionista', tint: 0xc2f2e0, colour: '#0ca678', start: 0,
    route: [[3400,-969],[3450,-810],[3446,-730],[3438,-665],[3404,-628],[3438,-665],[3386,-682],[3348,-712],[3446,-730],[3450,-810],[3400,-969]], trait: 'fotografa, sempre con la macchina al collo', hello: 'Ciao! Fermati, la luce è perfetta.', lines: ['Da Santa Teresa il paese è una cartolina.', 'Ogni vicolo ha la sua storia da fotografare.', 'Il tramonto sul porto non stanca mai.'] },
  { id: 'giada', name: 'Giada', character: 'meccanica', tint: 0xd0bfff, colour: '#7048e8', start: 0,
    route: [[3467,-221],[3435,-535],[3331,-595],[3404,-628],[3438,-665],[3404,-628],[3435,-535],[3467,-221]], trait: 'salinaia, lavora alle saline', hello: 'Ciao! Arrivo dalle saline.', lines: ['I fenicotteri alle saline sono tornati.', 'Il sale di Carloforte è il migliore, parola mia.', 'Verso le saline si cammina che è una meraviglia.'] },
  { id: 'daniela', name: 'Daniela', character: 'bagnante', tint: 0xa5d8ff, colour: '#1971c2', start: 0,
    route: [[3128,-536],[3210,-655],[3316,-650],[3404,-628],[3350,-646],[3263,-658],[3231,-619],[3158,-610],[3128,-536]], trait: 'musicista, suona la chitarra in piazza', hello: 'Ciao! Vuoi sentire una canzone?', lines: ['Via Roma la sera profuma di cena.', 'Una chitarra e due amici: serata perfetta.', 'Carloforte ha il ritmo del mare.'] },
  { id: 'giulia', name: 'Giulia', character: 'manager', tint: 0xffd8a8, colour: '#f08c00', start: 0,
    route: [[3446,-730],[3413,-711],[3442,-700],[3450,-810],[3442,-700],[3438,-665],[3418,-660],[3404,-628],[3438,-665],[3446,-730]], trait: 'barista, sa i gusti di tutti', hello: 'Ciao! Il solito?', lines: ['Al bar si sa tutto del paese, prima dei giornali.', 'Un caffè in piedi e via, come i veri carlofortini.', 'Il lungomare nord è il mio posto preferito.'] },
  { id: 'carolina', name: 'Carolina', character: 'escursionista', tint: 0xffc9c9, colour: '#c2255c', start: 0,
    route: [[3435,-535],[3404,-628],[3316,-650],[3245,-335],[3316,-650],[3404,-628],[3435,-535]], trait: 'marinaia, arriva e riparte col traghetto', hello: 'Ciao! Appena sbarcata.', lines: ['Il traghetto è casa mia, quasi.', 'Da Pegli al porto conosco ogni scorciatoia.', 'Il mare decide i miei orari.'] },
];
/** transport the companions take now and then: a scooter or a car round the lungomare, then
 * parked where it started; a boat out of the harbour and back to its mooring. Boarding points
 * are snapped onto car roads; scooter/car loops are only anchors — the actual ride is planned
 * leg by leg on the car road graph (nav.ts, one-ways included) and followed point to point, so
 * they never leave the roads. The boat is the exception: its loop is harbour water. */
export type NpcVehicle = 'scooter' | 'car' | 'boat' | 'helicopter';
export interface NpcTrip { vehicle: NpcVehicle; board: [number, number]; loop: [number, number][]; pace: number; label: string;
  /** false: the loop already ends at the destination, do not drive back to board (patrol) */
  returnToBoard?: boolean }
export const NPC_TRIPS: Record<NpcVehicle, NpcTrip> = {
  scooter: { vehicle: 'scooter', label: 'lo scooter', board: [3453.2, -698.6], pace: 8,
    loop: [[3435, -610]] },
  car: { vehicle: 'car', label: 'la macchina', board: [3448.4, -644.6], pace: 7,
    loop: [[3453, -699], [3435, -610]] },
  boat: { vehicle: 'boat', label: 'la barca', board: [3462, -642], pace: 4,
    loop: [[3506, -648], [3546, -700], [3560, -780], [3596, -720], [3600, -600], [3560, -540], [3520, -590], [3506, -648]] },
  // Eliporto d'emergenza Carloforte (Diga Nord breakwater): a sightseeing loop over the lungomare
  helicopter: { vehicle: 'helicopter', label: "l'elicottero", board: [3796, -835], pace: 18,
    loop: [[3700, -760], [3560, -700], [3460, -660], [3440, -720], [3560, -800], [3700, -860], [3796, -835]] },
};
/**
 * Bars the companions go to in pairs, at FIXED tables with FIXED chairs (Andrea:
 * always the same seats, so the sitting can be checked properly). Coordinates are
 * the real dehors furniture: Cipollina from the hero props, Napoleone, Partenope,
 * 1738 (the bar opposite Napoleone, Piazza Carlo Emanuele 28) and La Fontana from
 * their models' editable dehors furniture, converted to world. La Fontana has
 * several tables under its umbrellas (#356), so it lists them all in `tables` and
 * outings rotate through them; the other venues have the one fixed table.
 * A future venue joins by adding one entry here with its table and two chairs.
 */
export interface NpcBarTable { table: [number, number]; chairs: [[number, number], [number, number]]; via: [number, number][][] }
export interface NpcBar extends NpcBarTable { id: string; name: string; aliases: string[];
  /** staging corridor on open paving into the dehors (entry gap, then the clear aisle
   * beside the tables): the pair walks it point by point, then the short last leg to
   * the chairs, instead of cutting in a straight line across the raised palm planters
   * and hedge beds (Andrea's photo of Lisanna and her companion stuck jumping inside
   * the Napoleone planter). Napoleone and Partenope have a north and a south corridor
   * (she takes the nearer gap, then the free aisle east of the tables); 1738 is entered
   * from the south, between its planters; Cipollina is open paving; La Fontana is
   * entered radially from the square, between the umbrella groups. */
  tables?: NpcBarTable[] }
/** the venue at its index-th table (0 = the venue's own table/chairs/via) */
export function barAt(bar: NpcBar, index: number): NpcBar {
  const tables = bar.tables;
  if (!tables?.length) return bar;
  const i = ((index % tables.length) + tables.length) % tables.length;
  return i === 0 ? bar : { ...bar, ...tables[i] };
}
export function barTableCount(bar: NpcBar): number { return bar.tables?.length ?? 1; }
export const NPC_BARS: NpcBar[] = [
  { id: 'cipollina', name: 'il Bar Cipollina', aliases: ['cipollina'], table: [3341.87, -640.99], chairs: [[3342.09, -640.41], [3341.64, -641.57]], via: [[[3347, -636], [3345, -641]]] },
  { id: 'napoleone', name: 'il Bar Napoleone', aliases: ['napoleone'], table: [3425.88, -698.78], chairs: [[3425.2, -699.02], [3426.56, -698.54]], via: [[[3438, -684], [3427, -685], [3427, -694]], [[3438, -710], [3427, -708], [3427, -702]]] },
  { id: '1738', name: 'la Locanda 1738', aliases: ['1738', 'locanda'], table: [3410.13, -672.76], chairs: [[3409.43, -672.91], [3410.84, -672.62]], via: [[[3410, -666], [3410.8, -670.5]]] },
  // La Fontana (#356): the cafe around the fountain itself (3389.8, -568.6), NOT the
  // gazebos by the statue 50 m south where this venue used to sit. One table under
  // each of the four burgundy umbrellas (the model's tavolo_2_1, tavolo_1_0,
  // tavolo_0_1, tavolo_3_0), the side and outward chairs (adjacent, both reached from the open square without crossing the table); entered
  // radially from the open square east/south of the fountain. The last three are the
  // tables under the umbrellas Andrea added himself with the editor on the west side
  // (2026-12-16, shared edits at 3382.93,-570.255 / 3382.661,-565.376 / 3386.019,-574.933;
  // the model's tavolo_ovest_0_1, tavolo_ovest_1_0, tavolo_ovest_2_1), entered radially
  // from the open square west of the fountain.
  { id: 'fontana', name: 'il caffè della Fontana', aliases: ['fontana', 'la fontana'],
    table: [3394.41, -566.09], chairs: [[3394.19, -565.51], [3394.99, -565.88]], via: [[[3397.85, -565.57]]],
    tables: [
      { table: [3394.41, -566.09], chairs: [[3394.19, -565.51], [3394.99, -565.88]], via: [[[3397.85, -565.57]]] },
      { table: [3394.41, -571.11], chairs: [[3394.19, -571.69], [3394.99, -571.32]], via: [[[3397.85, -571.63]]] },
      { table: [3393.01, -572.75], chairs: [[3393.55, -572.44], [3393.32, -573.29]], via: [[[3394.07, -576.06]]] },
      { table: [3393.01, -564.45], chairs: [[3393.55, -564.76], [3393.32, -563.91]], via: [[[3394.07, -561.14]]] },
      { table: [3383.1, -570.95], chairs: [[3383.24, -571.56], [3382.5, -571.1]], via: [[[3379.82, -571.0]]] },
      { table: [3382.96, -564.72], chairs: [[3383.21, -564.15], [3382.39, -564.46]], via: [[[3379.74, -564.06]]] },
      { table: [3386.64, -575.3], chairs: [[3387.17, -575.62], [3386.32, -575.83]], via: [[[3384.38, -577.68]]] },
    ] },
  { id: 'partenope', name: 'la Pizzeria Partenope', aliases: ['partenope'], table: [3432.67, -721.52], chairs: [[3431.79, -721.36], [3433.26, -720.83]], via: [[[3439, -711], [3433.5, -713], [3433.5, -718], [3432.7, -719.3]], [[3439, -730], [3434, -729], [3433.5, -724], [3432.7, -723.8]]] },
];
/** her staging point at the venue entry: offset to her seat's side of the entry->table
 * axis, so the pair arrives in two lanes instead of converging on one point and
 * shoving each other into the furniture */
export function barEntry(bar: NpcBar, seat: number): { x: number; z: number } {
  return bar.via.length ? barViaPoint(bar, seat, 0, 0) : barApproach(bar, seat);
}
/** the idx-th corridor point, in her own lane beside her partner's. The lane offset
 * points from the table towards her own chair and stays fixed along the whole
 * corridor: a per-leg perpendicular offset flips sides when the corridor turns,
 * and the pair then cross each other's path and deadlock in the aisle (Partenope). */
export function barViaPoint(bar: NpcBar, seat: number, corridor: number, idx: number): { x: number; z: number } {
  const [ex, ez] = bar.via[corridor][idx];
  const [cx, cz] = bar.chairs[seat];
  const dx = cx - bar.table[0], dz = cz - bar.table[1], d = Math.hypot(dx, dz) || 1;
  return { x: ex + dx / d * 0.8, z: ez + dz / d * 0.8 };
}
/** where she stands just before sitting / just after standing: behind her chair, clear of the table */
export function barApproach(bar: NpcBar, seat: number): { x: number; z: number } {
  const [cx, cz] = bar.chairs[seat], dx = cx - bar.table[0], dz = cz - bar.table[1], d = Math.hypot(dx, dz) || 1;
  return { x: cx + dx / d * 0.55, z: cz + dz / d * 0.55 };
}
/**
 * Which venue and which pair go out next, as one rotating turn. The online
 * tracks showed every session restarting at the first venue with the same
 * first free pair (Cipollina, Valeria+Elena, 4 outings out of 4), because
 * the turn lived in a module variable reset on every load. The turn is now
 * seeded from the wall clock — one slot per outing interval — so a session
 * starting at a different time starts at a different venue with a different
 * pair, and npc.ts persists the next turn in localStorage so even a quick
 * reload does not repeat the last outing. Venue cycles every 5 turns, the pair
 * through all 55 combinations of the eleven companions before repeating.
 */
export const BAR_OUTING_EVERY_S = 170;
/** every pair of the eleven companions (55), in round-robin order (the circle
 * method): consecutive outings never repeat a name back to back more than the
 * rota forces, everybody goes out in turn, and no combination repeats until
 * all 55 have had their outing. Generated from the roster, so a future
 * companion joins the rota by being added to NPC_PERSONAS alone. */
export const BAR_PAIRS: [string, string][] = (() => {
  const ids = NPC_PERSONAS.map((p) => p.id);
  const ring: (string | null)[] = ids.length % 2 ? [...ids, null] : [...ids];
  const pairs: [string, string][] = [];
  for (let round = 0; round < ring.length - 1; round++) {
    for (let i = 0; i < ring.length / 2; i++) {
      const a = ring[i], b = ring[ring.length - 1 - i];
      if (a && b) pairs.push([a, b]);
    }
    ring.splice(1, 0, ring.pop()!);
  }
  return pairs;
})();
export function barTurnSeed(nowMs: number): number {
  return Math.floor(nowMs / (BAR_OUTING_EVERY_S * 1000));
}
export function barVenueForTurn(turn: number): NpcBar {
  return NPC_BARS[((turn % NPC_BARS.length) + NPC_BARS.length) % NPC_BARS.length];
}
/** the pair whose turn it is, if both are free; otherwise the next pair in
 * the rotation that is free, so a busy companion does not freeze the rota
 * on the same two names. Null when fewer than two are free. */
export function barPairForTurn(turn: number, freeIds: readonly string[]): [string, string] | null {
  if (freeIds.length < 2) return null;
  for (let k = 0; k < BAR_PAIRS.length; k++) {
    const pair = BAR_PAIRS[(((turn + k) % BAR_PAIRS.length) + BAR_PAIRS.length) % BAR_PAIRS.length];
    if (freeIds.includes(pair[0]) && freeIds.includes(pair[1])) return pair;
  }
  return [freeIds[0], freeIds[1]];
}
/** a bar outing that has not sat down within this long is given up: one
 * stuck pair must never block every future outing (updateBarOutings waits
 * while anybody is in bar mode). The longest honest walk is now a far district
 * (Piazza Pegli, the salt-pan side) to a centre venue, over 400 m at bar pace. */
export const BAR_GO_TIMEOUT_S = 300;
/** boarding: still (net displacement under 2 m) this long means she is
 * wedged — the Cipollina dehors exit in the online tracks — so she first
 * detours to a clear stroll point, and gives the trip up if it happens
 * again. The total cap scales with the walk she signed up for. */
export const BOARD_STILL_TIMEOUT_S = 8;
export function boardTimeoutS(boardDistM: number): number {
  return Math.max(25, Math.min(210, boardDistM / 3.9 * 1.8 + 10));
}
/** braking like a player (car/physics.ts BRAKE_G): gentle slowing for bends and parking
 * stays under NPC_GENTLE_DECEL, but an emergency stop (somebody in the road ahead, or a
 * sudden "fermati" while riding) brakes at up to NPC_HARD_DECEL and the tyres leave
 * skid marks (car/effects.ts), as a real player's do when they slam the brakes */
export const NPC_GENTLE_DECEL = 3.2;
export const NPC_HARD_DECEL = 7.5;
/** how dark a skid mark this braking leaves, 0 (none) .. 1: only a real slam at speed
 * marks the road, never ordinary slowing for a bend or the parking approach */
export function npcSkidK(decel: number, speed: number): number {
  if (speed < 1.8 || decel < 4.5) return 0;
  return Math.min(1, 0.6 + (decel - 4.5) / 3);
}
export const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
/** is this chat line addressed to Muse? returns the rest, or null */
const NPC_NAMES = 'muse|' + NPC_PERSONAS.map((p) => p.id).join('|');
/** is this chat line addressed to an NPC? returns who and the rest, or null */
export function addressedToNpc(text: string): { id: string; name: string; rest: string } | null {
  const who = (n: string) => n.toLowerCase() === 'muse' ? NPC_PERSONAS[0] : NPC_PERSONAS.find((p) => p.id === n.toLowerCase())!;
  const m = text.match(new RegExp(`^\\s*@?(${NPC_NAMES})\\b[:,]?\\s*(.*)$`, 'i'));
  if (m) { const p = who(m[1]); return { id: p.id, name: p.name, rest: m[2].trim() }; }
  const m2 = text.match(new RegExp(`^(.*?)[, ]+(${NPC_NAMES})\\s*[.!?]*$`, 'i'));
  if (m2 && m2[1].trim()) { const p = who(m2[2]); return { id: p.id, name: p.name, rest: m2[1].trim() }; }
  return null;
}
export function addressedToMuse(text: string): string | null {
  const a = addressedToNpc(text);
  return a && a.id === 'lisanna' ? a.rest : null;
}
export function parseMuseCommand(raw: string): MuseCommand {
  const t = norm(raw);
  if (!t || /^(ciao|buongiorno|buonasera|hey|ehi|salve)$/.test(t)) return { k: 'greet' };
  if (/\b(aiuto|help|cosa sai fare|comandi)\b/.test(t)) return { k: 'help' };
  // redo the first flight mission to check it (main.ts allows Andrea/admin only)
  if (/\b(rifai|ripeti|rifacciamo|ricomincia|riproponi|riproponimi|voglio rifare)\b.*\b(missione|volo|cerchi)\b/.test(t)) return { k: 'refly' };
  if (/\b(sali|siediti|vieni|monta)\b.*\b(passegger|in auto|in macchina|con me in)\b/.test(t) || /\bcome passegger/.test(t)) return { k: 'passenger' };
  if (/\b(scendi|scendi dall|esci dall auto|lascia la macchina)\b/.test(t)) return { k: 'getout' };
  if (/\b(come stai|come va|tutto bene)\b/.test(t)) return { k: 'talk', topic: 'how' };
  if (/\b(chi sei|come ti chiami|che fai nella vita)\b/.test(t)) return { k: 'talk', topic: 'who' };
  if (/\b(dove sei|dove ti trovi)\b/.test(t)) return { k: 'talk', topic: 'where' };
  if (/\b(che fai|cosa fai|che stai facendo)\b/.test(t)) return { k: 'talk', topic: 'doing' };
  if (/\b(grazie)\b/.test(t)) return { k: 'talk', topic: 'thanks' };
  if (/\b(barzelletta|fammi ridere|battuta)\b/.test(t)) return { k: 'talk', topic: 'joke' };
  if (/^(arrivederci|a dopo|ci vediamo|ciao ciao)$/.test(t)) return { k: 'talk', topic: 'bye' };
  if (/\b(seguimi|seguici|vieni con me|accompagnami)\b/.test(t)) return { k: 'follow' };
  if (/\b(fermati|stop|aspetta|resta qui|lascia stare|basta|smettila|non sparare)\b/.test(t)) return { k: 'stop' };
  if (/\b(uccidimi|ammazzami|sparami|combatti con me|inseguimi e sparami)\b/.test(t)) return { k: 'hunt', target: '__self__' };
  const hunt = t.match(/\b(?:ammazza|ammazzare|uccidi|uccidere|spara|sparare|elimina|insegui)\s+(?:a\s+|il\s+|la\s+)?(.+)$/);
  if (hunt && hunt[1].trim()) return { k: 'hunt', target: hunt[1].trim() };
  if (/\b(bar|sediamoci|sedetevi|siediti al tavolo|al tavolo)\b/.test(t) || NPC_BARS.some((b) => b.aliases.some((a) => t.includes(a))) && /\b(vai|andiamo|siedi|sediamoci|sedetevi)\b/.test(t)) {
    const partner = NPC_PERSONAS.find((p) => new RegExp(`\\bcon ${p.id}\\b`).test(t))?.id;
    const venue = NPC_BARS.find((b) => b.aliases.some((a) => t.includes(a)));
    if (/\b(vai|andiamo|siedi|sediamoci|sedetevi|bar)\b/.test(t)) return { k: 'bar', partner, venue };
  }
  const trip = t.match(/\b(?:prendi|vai in|vai con|guida|fai un giro in|fai un giro con|giretto in)\s+(?:lo |la |il |in )?(scooter|motorino|macchina|auto|barca|gozzo|elicottero)\b/);
  if (trip) return { k: 'trip', vehicle: /scooter|motorino/.test(trip[1]) ? 'scooter' : /barca|gozzo/.test(trip[1]) ? 'boat' : /elicottero/.test(trip[1]) ? 'helicopter' : 'car' };
  if (/\b(vai in giro|passeggia|cammina|gira per il paese|libero)\b/.test(t)) return { k: 'wander' };
  if (/\b(balla|danza)\b/.test(t)) return { k: 'emote', emote: 'dance' };
  if (/\b(siediti|sediti)\b/.test(t)) return { k: 'emote', emote: 'sit' };
  if (/\b(saluta|fai ciao)\b/.test(t)) return { k: 'emote', emote: 'wave' };
  if (/\b(vola|volare|decolla)\b/.test(t)) return { k: 'fly' };
  if (/\b(atterra|scendi a terra)\b/.test(t)) return { k: 'land' };
  const place = MUSE_PLACES.find((p) => p.aliases.some((a) => t.includes(norm(a))));
  if (/\b(teletrasportati|teletrasporto|trasportati)\b/.test(t)) return { k: 'teleport', place };
  if (/^(vieni|vieni qui|vieni da me|raggiungimi|avvicinati)$/.test(t) || /\b(vieni qui|vieni da me|raggiungimi)\b/.test(t)) return { k: 'come' };
  if (place && /\b(vai|andiamo|portami|raggiungi|visita)\b/.test(t)) return { k: 'goto', place };
  if (/\b(rimuovi|elimina|cancella|togli)\b/.test(t)) return { k: 'remove' };
  const assetWord = Object.keys(MUSE_ASSETS).find((w) => new RegExp(`\\b${w}\\b`).test(t));
  if (assetWord && /\b(metti|aggiungi|posa|piazza|crea)\b/.test(t))
    return { k: 'place', asset: MUSE_ASSETS[assetWord], label: assetWord };
  return { k: 'unknown', text: raw.trim() };
}
export function museReply(cmd: MuseCommand, name = '', npc = 'Lisanna', seen = 0): string {
  const persona = NPC_PERSONAS.find((p) => p.name === npc) ?? NPC_PERSONAS[0];
  const who = name ? ` ${name}` : '';
  switch (cmd.k) {
    case 'greet': return seen > 1 ? `Ciao di nuovo${who}! Mi fa piacere rivederti. ${persona.lines[seen % persona.lines.length]}` : `${persona.hello} Sono ${npc}, ${persona.trait}. Scrivimi "${npc} aiuto" per i comandi.`;
    case 'help': return 'Comandi: seguimi · fermati · vieni qui · vai al faro/statua/traghetto · teletrasportati da me · vola · atterra · balla · siediti · saluta · metti una panchina qui · sali in macchina come passeggera · scendi · prendi lo scooter/la macchina/la barca/elicottero · vai al bar con Sara (Cipollina, Napoleone, 1738, Fontana, Partenope) · ammazzare Roy · uccidimi · come stai. Per il resto scrivimi pure: leggo e rispondo io.';
    case 'follow': return `Va bene${who}, ti seguo.`;
    case 'stop': return 'Mi fermo qui.';
    case 'come': return 'Arrivo da te.';
    case 'wander': return 'Vado a fare un giro per il paese.';
    case 'goto': return `Vado verso ${cmd.place.name}.`;
    case 'teleport': return cmd.place ? `Mi teletrasporto a ${cmd.place.name}.` : 'Eccomi, teletrasportato da te.';
    case 'refly': return 'Va bene, te la ripropongo subito: arrivo!';
    case 'fly': return 'Decollo!';
    case 'land': return 'Atterro.';
    case 'emote': return cmd.emote === 'dance' ? 'Si balla!' : cmd.emote === 'sit' ? 'Mi siedo un attimo.' : 'Ciao a tutti!';
    case 'place': return `Metto ${cmd.label === 'albero' || cmd.label === 'lampione' || cmd.label === 'tavolo' || cmd.label === 'ombrellone' || cmd.label === 'cestino' ? 'un' : 'una'} ${cmd.label} qui.`;
    case 'remove': return 'Lo rimuovo.';
    case 'hunt': return cmd.target === '__self__' ? 'Va bene, combatto con te.' : `Vado a prendere ${cmd.target}.`;
    case 'bar': return `Andiamo a sederci ${cmd.venue ? 'a ' + cmd.venue.name : 'al bar'}${cmd.partner ? ' con ' + (NPC_PERSONAS.find((p) => p.id === cmd.partner)?.name ?? cmd.partner) : ''}.`;
    case 'trip': return `Prendo ${NPC_TRIPS[cmd.vehicle].label} e faccio un giro, poi parcheggio e torno a piedi.`;
    case 'passenger': return `Salgo${who}, guidi tu. Dimmi "${npc} scendi" quando devo scendere.`;
    case 'getout': return 'Scendo, grazie del passaggio!';
    case 'talk': switch (cmd.topic) {
      case 'how': return `Benissimo${who}, grazie! ${persona.lines[seen % persona.lines.length]} Tu come stai?`;
      case 'who': return `Sono ${npc}, ${persona.trait}. Giro per Carloforte e aiuto chi passa di qui.`;
      case 'where': return 'Sono in giro per il paese: cercami sulla mappa, ci sono col mio nome.';
      case 'doing': return `Faccio un giro, guardo che tutto sia a posto. ${persona.lines[(seen + 1) % persona.lines.length]}`;
      case 'thanks': return `Di niente${who}, quando vuoi!`;
      case 'joke': return 'Perché i pesci non usano il computer? Perché hanno paura della rete!';
      case 'bye': return `A dopo${who}, ci vediamo in piazza!`;
    }
    case 'unknown': return NPC_THINKING_LINES[persona.id][0];
  }
}
/** what a companion says while she thinks about a question the script cannot answer:
 * a few ways each, so it never sounds like a canned fallback */
export const NPC_THINKING_LINES: Record<string, string[]> = {
  lisanna: ['mmm fammi pensare', 'aspetta un attimo…', 'ci penso un secondo', 'uhm, vediamo…', 'fammi ragionare un attimo'],
  valeria: ['mmm fammi pensare', 'un attimo, eh…', 'ci penso un secondo', 'uhm, vediamo…'],
  elena: ['mmm fammi pensare', 'aspetta un attimo…', 'ci ragiono un secondo', 'uhm, vediamo…'],
  sara: ['mmm fammi pensare', 'un secondo, controllo…', 'aspetta un attimo…', 'uhm, vediamo…'],
  rossana: ['mmm fammi pensare', 'aspetta un attimo…', 'ci penso un secondo', 'uhm, vediamo…'],
  carla: ['mmm fammi pensare', 'un attimo, eh…', 'ci penso un secondo', 'vediamo un po\'…'],
  francesca: ['mmm fammi pensare', 'aspetta, metto a fuoco…', 'ci penso un secondo', 'uhm, vediamo…'],
  giada: ['mmm fammi pensare', 'un secondo, eh…', 'ci ragiono un attimo', 'uhm, vediamo…'],
  daniela: ['mmm fammi pensare', 'aspetta un attimo…', 'ci penso un secondo', 'uhm, vediamo…'],
  giulia: ['mmm fammi pensare', 'un attimo, arrivo…', 'ci penso un secondo', 'uhm, vediamo…'],
  carolina: ['mmm fammi pensare', 'aspetta un attimo…', 'ci penso un secondo', 'uhm, vediamo…'],
};
/** the silence before the thinking line: she does not answer off-script questions at once */
export const NPC_THINKING_MS = 3000;
/**
 * Off-script questions, one companion at a time: silence for at least NPC_THINKING_MS,
 * then a thinking line (never the same twice in a row), then the real answer when it
 * arrives from the inbox — held back if it somehow arrives before the thinking line,
 * so the order is always question, thinking, answer. More questions while one is
 * pending do not stack more thinking lines. If no answer ever comes the gate reopens
 * after a few minutes, so the next question gets its thinking line again.
 */
export class NpcThinking {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private expiry: ReturnType<typeof setTimeout> | null = null;
  private held: (() => void)[] = [];
  private last = -1;
  private shown = false;
  pending = false;
  constructor(private npcId: string, private say: (text: string) => void,
    private rand: () => number = Math.random, private delayMs = NPC_THINKING_MS) {}
  /** an off-script question was asked: start the silence, unless one is already pending */
  ask() {
    if (this.pending) return;
    this.pending = true; this.shown = false;
    this.timer = setTimeout(() => {
      this.shown = true;
      this.say(this.pick());
      const held = this.held.splice(0);
      if (held.length) { this.clear(); for (const deliver of held) deliver(); }
      else this.expiry = setTimeout(() => this.clear(), 5 * 60_000);
    }, this.delayMs);
  }
  /** the real answer arrived: after the thinking line, never before it */
  answer(deliver: () => void) {
    if (!this.pending) { deliver(); return; }
    if (!this.shown) { this.held.push(deliver); return; }
    this.clear();
    deliver();
  }
  private pick(): string {
    const lines = NPC_THINKING_LINES[this.npcId] ?? NPC_THINKING_LINES.lisanna;
    let i = Math.floor(this.rand() * lines.length) % lines.length;
    if (i === this.last) i = (i + 1) % lines.length;
    this.last = i;
    return lines[i];
  }
  private clear() {
    this.pending = false; this.shown = false; this.held = [];
    if (this.timer) clearTimeout(this.timer);
    if (this.expiry) clearTimeout(this.expiry);
    this.timer = this.expiry = null;
  }
}
export type MuseMode = 'wander' | 'follow' | 'goto' | 'stop' | 'emote' | 'hunt' | 'trip' | 'passenger' | 'manual' | 'bar' | 'mission';
/** somebody else on foot near her (another companion, or a player): she keeps her
 * personal space from them instead of walking through / on top of them */
export interface NpcPeer { id?: string; x: number; z: number; heading?: number; speed?: number; player?: boolean }
/** personal space on foot: steer away inside this radius, never closer than the floor */
export const NPC_PERSONAL_SPACE = 2.6;
export const NPC_MIN_GAP = 0.8;
/**
 * Separation steering for one step towards (dx, dz) (unit): blend in a push away from
 * every peer inside her personal space, a sidestep round whoever is ahead of her
 * (overtaking a slower walker, yielding to one coming at her), and a speed factor
 * that slows her while she gives way. Pure, so the crowd behaviour is unit-tested.
 * `lane` (-1..1, her own offset lane) breaks ties deterministically when two walkers
 * meet exactly head-on, so they pass on opposite sides instead of mirroring forever.
 */
export function separationSteer(x: number, z: number, dx: number, dz: number,
  peers: readonly NpcPeer[], lane: number, radius = NPC_PERSONAL_SPACE):
  { dx: number; dz: number; speedK: number } {
  let ax = dx, az = dz, speedK = 1;
  const rx = -dz, rz = dx;   // right of her heading
  for (const peer of peers) {
    const px = peer.x - x, pz = peer.z - z, d = Math.hypot(px, pz);
    if (d > radius) continue;
    const ux = d > 0.01 ? px / d : rx * (lane >= 0 ? -1 : 1), uz = d > 0.01 ? pz / d : rz * (lane >= 0 ? -1 : 1);
    const near = 1 - d / radius;                       // 0 at the edge, 1 on top of her
    ax -= ux * near * 1.6; az -= uz * near * 1.6;      // plain personal space
    const ahead = ux * dx + uz * dz;                   // 1 = straight in front of her
    if (ahead > 0.25) {
      // somebody in her path: step round them, on the side away from them (her own
      // lane side when they are dead centre), stronger the closer they are
      const lateral = ux * rx + uz * rz;
      const side = Math.abs(lateral) > 0.2 ? -Math.sign(lateral) : (lane >= 0 ? 1 : -1);
      const k = near * (0.8 + ahead);
      ax += rx * side * k; az += rz * side * k;
      const peerFwd = peer.heading === undefined ? 0
        : -Math.sin(peer.heading) * dx - Math.cos(peer.heading) * dz;   // <0: coming at her
      if (d < 1.6 && peerFwd < -0.3) speedK = Math.min(speedK, 0.35 + d * 0.3);   // yield head-on
      else if (d < 1.2 && (peer.speed ?? 0) < 0.4) speedK = Math.min(speedK, 0.55); // don't shove a stander
    }
  }
  const m = Math.hypot(ax, az) || 1;
  return { dx: ax / m, dz: az / m, speedK };
}
/**
 * Traffic around a companion at the wheel (#324): every other solid thing on the
 * road as an oriented box — another companion's car/scooter, a player's car
 * (local or remote, moving or stopped), somebody on foot — plus a push probe
 * against the world's colliders (parked cars, walls, buildings, street
 * furniture: colliders.ts). The list is built in main.ts from the same poses
 * every client sees (sync poses for the players, the shared brains for the
 * companions, the parked fleet in the colliders), so two clients brake for the
 * same car in the same place instead of one seeing a ghost overlap.
 */
export interface NpcTrafficBody {
  id: string; x: number; z: number; heading: number;
  /** half length (along the nose) and half width, metres */
  halfL: number; halfW: number;
  /** world velocity, m/s (0 when stopped) */
  vx?: number; vz?: number;
  kind: 'car' | 'scooter' | 'person';
}
export interface NpcTrafficWorld {
  bodies?: readonly NpcTrafficBody[];
  /** push a circle of radius r at (x, z) out of the world colliders (parked
   * cars and obstacles), as Colliders.push; null when it touches nothing.
   * The caller excludes the companions' own vehicle circles and the remote
   * cars' boxes: those arrive as bodies above, with their real size. */
  push?: (x: number, z: number, r: number) => [number, number] | null;
}
/** a crash the ride just had: speed into the obstacle (m/s, damage.ts
 * crashDamage decides the dent), where, and what was hit. Drained by npc.ts,
 * which bends her car and the other one, as a player's crash does. */
export interface NpcImpact { speed: number; x: number; z: number; other: string; zone: 'front' | 'rear' | 'left' | 'right' }
/** her own ride's box: the utilitaria (4.02 x 1.72 m) and the scooter
 * (1.88 x 0.74 m) of assets/cars/cars.json, the models npc.ts draws */
export function npcVehicleBody(vehicle: 'car' | 'scooter', x: number, z: number, heading: number,
  vx = 0, vz = 0, id = 'npc'): NpcTrafficBody {
  return vehicle === 'car'
    ? { id, x, z, heading, halfL: 2.01, halfW: 0.86, vx, vz, kind: 'car' }
    : { id, x, z, heading, halfL: 0.94, halfW: 0.37, vx, vz, kind: 'scooter' };
}
/**
 * Her circle in the world's colliders (main.ts sets it every frame), or null when
 * she must not be an obstacle at all. Seated in the player's vehicle — mission 2's
 * passenger seat, the helicopter — she is inside the body the player drives: a
 * circle there is a wall the vehicle physics pushes against every frame, so the
 * scooter set off by itself (her seat is behind the rider) and a car slewed
 * sideways, whatever the driver did. On foot and in her own vehicle she stays solid.
 */
export function npcWorldCollider(
  b: { vehicle: NpcVehicle | null; vehicleX: number; vehicleZ: number;
    rideSeat: unknown; heliSeat: unknown; scooterPassenger: boolean },
  spot: { x: number; y: number; z: number },
): { x: number; z: number; r: number; top: number } | null {
  if (b.rideSeat || b.heliSeat || b.scooterPassenger) return null;
  return { x: b.vehicle ? b.vehicleX : spot.x, z: b.vehicle ? b.vehicleZ : spot.z,
    r: b.vehicle === 'boat' ? 2.2 : b.vehicle === 'car' ? 1.6 : b.vehicle ? 0.8 : 0.35, top: spot.y + 1.8 };
}
/**
 * How far box `a` must move to stop overlapping box `b` (separating axes on the
 * two boxes' own axes), or null when they are apart. The push direction is the
 * shallowest way out, as a rigid body's contact normal: a glancing touch
 * slides along the flank, a head-on one stops the nose.
 */
export function trafficPenetration(a: NpcTrafficBody, b: NpcTrafficBody):
  { depth: number; nx: number; nz: number } | null {
  const axes: [number, number][] = [];
  for (const h of [a.heading, b.heading]) {
    axes.push([-Math.sin(h), -Math.cos(h)]);   // forward
    axes.push([Math.cos(h), -Math.sin(h)]);    // right
  }
  const dx = a.x - b.x, dz = a.z - b.z;
  let best: { depth: number; nx: number; nz: number } | null = null;
  for (const [ax, az] of axes) {
    const radius = (body: NpcTrafficBody) => {
      const fx = -Math.sin(body.heading), fz = -Math.cos(body.heading);
      const rx = Math.cos(body.heading), rz = -Math.sin(body.heading);
      return body.halfL * Math.abs(ax * fx + az * fz) + body.halfW * Math.abs(ax * rx + az * rz);
    };
    const dist = dx * ax + dz * az, overlap = radius(a) + radius(b) - Math.abs(dist);
    if (overlap <= 0) return null;
    if (!best || overlap < best.depth) {
      const s = dist >= 0 ? 1 : -1;
      best = { depth: overlap, nx: ax * s, nz: az * s };
    }
  }
  return best;
}
export class MuseBrain {
  x: number; z: number; heading = 0; speed = 0; fly = false; alt = 0;
  mode: MuseMode = 'wander'; prey = ''; hp = 100; dead = false;
  /** run over (runover.ts): the fall, while it lasts she does nothing else */
  knock = new Knockdown();
  /** retaliation (aggro.ts): shot at, she hunts the shooter with the mitra out, not the
   * pistol of a commanded hunt; pendingAggro is the shooter she will go for as soon as
   * she has stopped and got off the vehicle she was riding when the shot came */
  mitra = false; private pendingAggro = '';
  /** set by the game while the shooter is behind cover: she closes right in on them
   * instead of holding her strafing ring, so a statue or a corner is not safety */
  closeIn = false; private deadT = 0; private sinceHurt = Infinity; emote: 'wave' | 'dance' | 'sit' | 'hammer' | null = null; emoteSeq = 0;
  private wp: number; private pause = 0; private target: { x: number; z: number } | null = null; private emoteT = 0;
  /** the foot path being followed (nav graph points), and what it was planned for */
  private path: { x: number; z: number }[] = [];
  private pathGoal = ''; private repathT = 0; private blockedT = 0; private blocks = 0; private freeT = 0;
  private progD = Infinity; private progT = 0;
  /** transport (NPC_TRIPS): the vehicle out now, where it stands, and the trip phase.
   * 'board' walks to it, 'mount'/'dismount' are the pauses getting on/off, 'ride' drives the loop */
  vehicle: NpcVehicle | null = null; vehicleX = 0; vehicleZ = 0; vehicleHeading = 0; vehicleAlt = 0; rotor = 0;
  /** seated in the player's helicopter (main.ts sets it every frame from the seat's world place):
   * while it is set she is glued to that seat and turns with the helicopter, instead of the
   * passenger follow below chasing the player and her altitude decaying until she falls out */
  heliSeat: { x: number; z: number; heading: number; pitch: number; roll: number; alt: number } | null = null;
  /** mission 2: glued to a seat of the player's vehicle (mission2.ts sets it every frame):
   * the seat's hip point in the world and the vehicle's full attitude, so she leans into
   * turns with the scooter and sits properly in a car instead of staying upright beside it */
  scooterPassenger = false;
  rideSeat: { x: number; y: number; z: number; heading: number; pitch: number; roll: number; clip: string } | null = null;
  /** front-wheel / handlebar angle now (rad, + left), for the model (npc.ts) */
  vehicleSteer = 0;
  /** brake pedal now, 0..1, and the deceleration it is making (m/s²): brake lights and
   * skid marks in npc.ts, as a player's car shows them */
  vehicleBrake = 0; vehicleDecel = 0;
  /** signed speed along the nose (negative reversing): the traffic body other
   * companions brake for, and what a following driver matches */
  vehicleSpeed = 0;
  /** crashes of this ride not yet drawn as damage (npc.ts drains them) */
  readonly impacts: NpcImpact[] = [];
  private impactCool = new Map<string, number>();
  private emergencyStop = false;
  private obstacleHold = false;   // braking/holding for somebody in the road, until they clear it
  /** traffic (#324): how long she has been held stopped by a vehicle/obstacle,
   * which side she is steering round it (+1 right, -1 left, 0 not avoiding),
   * and how many reverse-and-retry manoeuvres this blockage has already cost */
  private trafficHoldT = 0; private avoidSide = 0; private avoidT = 0; private avoidLane = 0; private unstickTries = 0;
  tripPhase: 'board' | 'mount' | 'ride' | 'dismount' | null = null;
  /** a caller-supplied ride instead of NPC_TRIPS (the Carabinieri patrol, #349):
   * its board point is where the car stands now, its loop the anchors still to drive */
  private tripSpec: NpcTrip | null = null;
  /** the vehicle stays parked in the world while she is on foot (patrol officer
   * chasing / retaliating): endTrip keeps it instead of making it vanish */
  keepParked = false;
  private tripWp = 0; private tripT = 0; private trips = 0; private rideSpeed = 0;
  /** latched U-turn direction while the road doubles back on itself (alpha ~ pi,
   * where the steering sign flips every frame and the car circles for minutes) */
  private hairpinSide = 0;
  /** boarding watchdog: total time walking to the vehicle, the stillness
   * anchor/window, and whether the one clear-point detour was already spent */
  private boardT = 0; private boardLimit = 25; private boardRetries = 0;
  private boardAnchor = { x: 0, z: 0, t: 0 };
  /** planned ride points: car-graph points for scooter/car, water loop for the boat */
  private ridePath: { x: number; z: number }[] | null = null;
  /** metres along the ride path at each point (planned once, with the path) */
  private rideCum: number[] = [];
  /** metres along the ride line already covered (the search window for where we are) */
  private rideAlong = 0;
  /** seconds of strolling before the next ride; staggered by start so the eleven do not all leave together */
  private nextTripIn: number;
  /** players she has met (name -> times greeted): she remembers faces and says so */
  readonly met = new Map<string, number>();
  private routineT = 25;
  /** bar outing in a pair (NPC_BARS): walk to the fixed chair, sit, stand, stroll again */
  bar: NpcBar | null = null; barSeat = 0; barPartner = ''; barTable = 0;
  barPhase: 'go' | 'settle' | 'sit' | 'stand' | null = null; barSeq = 0; private barT = 0; private barSitFor = 55;
  /** main.ts/editor: is this venue's fixed table+chairs still there (#310)?
   * A chair removed/moved in the editor must never be sat on in the void. */
  seatAvailable?: (bar: NpcBar) => boolean;
  /** seconds spent in the 'go' phase of this outing (BAR_GO_TIMEOUT_S) */
  private barGoT = 0;
  /** still staging through the venue entry (barEntry) before the last leg to her chair */
  private barViaIdx = -1; private barCorridor = 0; private yieldT = 0; private barRescues = 0;
  /** reserved by a mission (#313): the owning player id ('local' offline), where she is
   * walking to (in front of that player, updated as they move), and whether the walk
   * gave up (unreachable / watchdog) so the mission can fall back to waiting. While
   * reserved she is the same roaming companion everybody sees — never a spawned copy —
   * and nobody else (another mission, a chat command, a bar outing) can take her. */
  missionOwner = ''; missionTarget: { x: number; z: number } | null = null; missionFailed = false;
  /** broken-car recovery (#339): the fleet car she is fetching, the phase
   * (1 walk to it, 2 hammer it back to new, 3 drive it home), how far the
   * minute of hammering has got, and the damage/glass it started with — shared
   * in the snapshot (npcnet.ts) so every client repairs the same car in step */
  recoveryCar = ''; recoveryPhase = 0; recoveryP = 0; recoveryDm = 0; recoveryGlass = 0;
  /** anti-stuck watchdog (coordinates): a window anchor + the goal distance when it was
   * set, and the escalation stage; hop = jump height now. The window only resets on
   * real progress towards the goal, never on mere shuffling movement (that is how a
   * pair oscillated inside a planter for ever, each shuffle resetting the old watchdog) */
  hop = 0; private hopT = 0; stuckStage = 0;
  private anchor = { x: 0, z: 0, t: 0 }; private anchorGoal = Infinity;
  private detour: { x: number; z: number; t: number } | null = null;
  private driveAnchor = { x: 0, z: 0, t: 0 }; private reverseT = 0; private strafeDir = 1; private strafeT = 0;
  /** her own offset lane (-1..1): companions sharing a route walk side by side in
   * different lanes instead of in single file on top of each other */
  readonly lane: number;
  meet(name: string): number { const n = (this.met.get(name) ?? 0) + 1; if (name) this.met.set(name, n); return n; }
  constructor(private route: [number, number][] = MUSE_WANDER, start = 0, seed = start) {
    const at = route[start % route.length];
    this.x = at[0]; this.z = at[1]; this.wp = start + 1;
    this.nextTripIn = 60 + (seed % 11) * 35; this.trips = seed % 4;
    this.lane = ((seed % 4) - 1.5) / 1.5;
  }
  /** walking the last leg off the foot graph straight at the goal (bar chair, goto
   * place): only set when the graph really got her close, never for unreachable goals */
  private finalLeg = false;
  private clearPath() { this.path = []; this.pathGoal = ''; this.progD = Infinity; this.progT = 0; this.finalLeg = false; }
  /** apply a command; `me` is the commanding player's place */
  /** shot by a player (combat.ts damage): health, death, respawn at her stroll start after 5 s */
  /** run over by a car at this relative velocity (runover.ts): thrown, hurt by the speed, dead
   * at 50 km/h like a player. Returns true if she died. Already down: nothing (no grinding). */
  runOver(vx: number, vz: number): boolean {
    if (this.dead || this.seated || this.fly || this.knock.active) return false;
    if (!this.knock.start(this.x, this.z, vx, vz)) return false;
    this.emote = null; this.prey = ''; this.speed = 0;
    return this.hurt(runOverDamage(Math.hypot(vx, vz)));
  }
  hurt(dmg: number): boolean {
    if (this.dead) return false;
    this.hp = Math.max(0, this.hp - dmg); this.sinceHurt = 0;
    if (this.hp <= 0) {
      this.dead = true; this.deadT = 5; this.speed = 0; this.prey = ''; this.emote = null;
      this.mitra = false; this.pendingAggro = '';   // the dead do not retaliate
      this.missionOwner = ''; this.missionTarget = null;   // nor keep a mission reservation (#313)
      this.recoveryCar = ''; this.recoveryPhase = 0; this.recoveryP = 0;
      this.rideSeat = null; this.scooterPassenger = false; this.heliSeat = null;   // nor a seat (#317)
      this.endTrip(true); this.mode = 'stop';
      return true;
    }
    return false;
  }
  command(cmd: MuseCommand, me: { x: number; z: number }) {
    if (this.dead || this.missionOwner) return;   // reserved by a mission (#313): not stealable
    this.recoveryCar = ''; this.recoveryPhase = 0; this.recoveryP = 0;   // told to do something else: the car waits (#339)
    // "fermati" while riding a car/scooter: slam the brakes and stop where she is
    // (skid marks and all), not vanish off the vehicle mid-road
    if (cmd.k === 'stop' && this.tripPhase === 'ride' && (this.vehicle === 'car' || this.vehicle === 'scooter') && this.rideSpeed > 1) {
      this.emergencyStop = true; return;
    }
    this.emote = null; this.clearPath(); this.blocks = 0; this.blockedT = 0;
    this.anchorGoal = Infinity; this.anchor.t = 0; this.stuckStage = 0; this.detour = null;
    this.mitra = false; this.pendingAggro = '';   // told to do something else: the mitra goes away
    if (cmd.k !== 'trip') this.endTrip(true);
    if (cmd.k !== 'bar') { this.bar = null; this.barPhase = null; }
    if (cmd.k !== 'hunt') this.prey = '';
    switch (cmd.k) {
      case 'follow': this.mode = 'follow'; break;
      case 'passenger': this.mode = 'passenger'; break;
      case 'getout': this.mode = 'wander'; break;
      case 'talk': this.mode = 'stop'; this.face(me.x, me.z); break;
      case 'stop': case 'greet': case 'help': case 'refly': case 'unknown': this.mode = 'stop'; this.face(me.x, me.z); break;
      case 'come': this.mode = 'goto'; this.target = { ...me }; break;
      case 'wander': this.mode = 'wander'; break;
      case 'goto': this.mode = 'goto'; this.target = { x: cmd.place.x, z: cmd.place.z };
        if (Math.hypot(this.x - cmd.place.x, this.z - cmd.place.z) > 500) { this.x = cmd.place.x; this.z = cmd.place.z; this.mode = 'stop'; }
        break;
      case 'teleport': { const p = cmd.place ?? me; this.x = p.x + 1.5; this.z = p.z + 1.5; this.mode = 'stop'; this.face(me.x, me.z); break; }
      case 'fly': this.fly = true; break;
      case 'land': this.fly = false; break;
      case 'emote': this.mode = 'emote'; this.emote = cmd.emote; this.emoteSeq++; this.emoteT = cmd.emote === 'wave' ? 2.5 : 8; this.face(me.x, me.z); break;
      case 'place': case 'remove': this.mode = 'stop'; this.face(me.x, me.z); break;
      case 'hunt': this.mode = 'hunt'; this.prey = cmd.target; this.fly = false; break;
      case 'trip': this.startTrip(cmd.vehicle); break;
      case 'bar': this.startBar(cmd.venue ?? NPC_BARS[0], 0, cmd.partner ?? ''); break;
    }
  }
  /** seated on/in the vehicle right now (the body is drawn on it, npc.ts) */
  get seated() { return this.tripPhase === 'mount' || this.tripPhase === 'ride' || this.tripPhase === 'dismount'; }
  private activeTrip(): NpcTrip { return this.tripSpec ?? NPC_TRIPS[this.vehicle!]; }
  /** drive a caller-supplied loop (patrol #349) from where the vehicle stands */
  startCustomTrip(spec: NpcTrip) {
    if (this.dead) return;
    this.keepParked = true;
    this.startTrip(spec.vehicle, spec);
  }
  /** slam the brakes and get off, the car staying parked where it stopped */
  stopRideAndExit() {
    if (this.tripPhase === 'ride' && this.rideSpeed > 0.5) { this.emergencyStop = true; return; }
    if (this.vehicle) { this.x = this.vehicleX + Math.cos(this.vehicleHeading) * 1.7;
      this.z = this.vehicleZ - Math.sin(this.vehicleHeading) * 1.7; this.endTrip(true); this.mode = 'stop'; }
  }
  /** walk/run to a point that keeps moving (patrol chase): goto with a fresh target */
  private gotoPace = 3.9;
  goTo(x: number, z: number, pace = 3.9) {
    this.gotoPace = pace;
    if (this.dead) return;
    if (this.mode !== 'goto' || !this.target || Math.hypot(this.target.x - x, this.target.z - z) > 4) this.clearPath();
    this.mode = 'goto'; this.target = { x, z }; this.pause = 0;
  }
  /** stay dead a while longer (patrol restore waits until nobody is watching) */
  holdDead() { if (this.dead) this.deadT = Math.max(this.deadT, 2); }
  /** back on duty at a place, whole, with the car parked beside her (#349 restore) */
  restoreAt(x: number, z: number, heading: number) {
    this.x = x; this.z = z; this.heading = heading; this.hp = 100; this.dead = false;
    this.deadT = 0; this.sinceHurt = Infinity; this.knock.clear(); this.speed = 0;
    this.mode = 'stop'; this.prey = ''; this.mitra = false; this.pendingAggro = ''; this.emote = null;
    this.vehicle = 'car'; this.tripPhase = null; this.vehicleX = x; this.vehicleZ = z;
    this.vehicleHeading = heading; this.vehicleSpeed = 0; this.rideSpeed = 0; this.ridePath = null;
    this.keepParked = true; this.clearPath(); this.pause = 0;
  }
  /** what the route/activity monitor records of her (npclog.ts): her own state
   * only, never who she is hunting or following */
  monitorFields(): NpcBrainFields {
    return {
      x: this.x, z: this.z, heading: this.heading, speed: this.speed, mode: this.mode,
      emote: this.emote, hp: this.hp, dead: this.dead, knock: this.knock.active,
      fly: this.fly, alt: this.alt, vehicle: this.vehicle, tripPhase: this.tripPhase,
      bar: this.bar?.id ?? null, barPhase: this.barPhase, barSeat: this.barSeat, barTable: this.barTable,
      barPartner: this.barPartner || null,
      target: this.target ? { ...this.target } : null, wp: this.wp,
    };
  }
  get sitting() { return this.barPhase === 'sit' || this.barPhase === 'settle'; }
  /** can a mission take her now (#313)? Alive, on foot, and only in an interruptible
   * activity: strolling, standing, emoting, or a bar outing (she stands and leaves her
   * partner free). Not hunting, following, riding, a passenger, flying, knocked down,
   * or already reserved by another player/mission. */
  get missionEligible(): boolean {
    return !this.dead && !this.vehicle && !this.seated && !this.scooterPassenger && !this.heliSeat
      && !this.fly && this.alt < 2 && !this.knock.active && !this.missionOwner && !this.recoveryCar
      && (this.mode === 'wander' || this.mode === 'stop' || this.mode === 'emote' || this.mode === 'bar');
  }
  /**
   * Reserve her for a mission (#313): interrupt what she is doing and walk (normal
   * pathfinding, from wherever she already is in the world) to the target. Returns the
   * bar partner she left behind (to be freed too), '' when there is none, or null when
   * she is not eligible. Reserving again as the same owner just moves the target.
   */
  reserveMission(owner: string, tx: number, tz: number): string | null {
    if (this.missionOwner === owner && owner) { this.missionTarget = { x: tx, z: tz }; return ''; }
    if (!owner || !this.missionEligible) return null;
    const partner = this.mode === 'bar' ? this.barPartner : '';
    this.missionOwner = owner; this.missionTarget = { x: tx, z: tz }; this.missionFailed = false;
    this.emote = null; this.prey = ''; this.pause = 0; this.detour = null;
    this.blocks = 0; this.blockedT = 0; this.anchorGoal = Infinity; this.anchor.t = 0; this.stuckStage = 0;
    this.clearPath();
    if (this.mode === 'bar' && this.bar && (this.sitting || this.barPhase === 'stand')) {
      // seated at the fixed table: stand up properly first (the stand leg in step()
      // then hands her to the mission), the chair and her partner are freed
      this.barPartner = '';
      if (this.barPhase !== 'stand') { this.barPhase = 'stand'; this.barT = 0.9; }
    } else {
      this.bar = null; this.barPhase = null; this.barPartner = '';
      this.mode = 'mission';
    }
    return partner;
  }
  /** the mission player moved: she updates where she is walking to */
  missionTo(tx: number, tz: number) { if (this.missionOwner) this.missionTarget = { x: tx, z: tz }; }
  /** mission over/deferred/failed: she stays where she is and resumes her routine */
  releaseMission(owner: string): boolean {
    if (!owner || this.missionOwner !== owner) return false;
    this.missionOwner = ''; this.missionTarget = null; this.missionFailed = false;
    this.scooterPassenger = false; this.rideSeat = null;
    if (this.mode === 'mission' || this.mode === 'manual') { this.mode = 'wander'; this.pause = 1; this.clearPath(); }
    // seated at the mission's bar table (mission 2 finale): stand, then stroll
    else if (this.mode === 'bar' && this.bar && this.sitting) { this.barPartner = ''; this.barPhase = 'stand'; this.barT = 0.9; }
    return true;
  }
  /**
   * Take a broken-car job (#339): interrupt an interruptible activity exactly as a
   * mission does (a bar partner is freed), then walk to the car. Returns the bar
   * partner left behind, '' for none, null when she is not eligible.
   */
  startRecovery(carId: string, dm: number, glass: number): string | null {
    if (!carId || !this.missionEligible) return null;
    const partner = this.mode === 'bar' ? this.barPartner : '';
    this.recoveryCar = carId; this.recoveryPhase = 1; this.recoveryP = 0;
    this.recoveryDm = dm; this.recoveryGlass = glass;
    this.emote = null; this.prey = ''; this.pause = 0; this.detour = null;
    this.blocks = 0; this.blockedT = 0; this.anchorGoal = Infinity; this.anchor.t = 0; this.stuckStage = 0;
    this.clearPath();
    if (this.mode === 'bar' && this.bar && (this.sitting || this.barPhase === 'stand')) {
      this.barPartner = '';
      if (this.barPhase !== 'stand') { this.barPhase = 'stand'; this.barT = 0.9; }
    } else {
      this.bar = null; this.barPhase = null; this.barPartner = '';
      this.mode = 'stop';
    }
    return partner;
  }
  /** beside the car, facing it, hammering (the controller times the minute) */
  hammerAt(x: number, z: number) {
    this.recoveryPhase = 2; this.mode = 'stop'; this.speed = 0; this.clearPath();
    this.face(x, z);
    if (this.emote !== 'hammer') { this.emote = 'hammer'; this.emoteSeq++; }
    this.emoteT = 5;   // refreshed by the controller; never expires mid-job
  }
  /** drive the repaired car home: a caller trip from where it stands to its bay.
   *  keepParked stays off — the fleet car itself is what parks there, no generic
   *  copy is left standing in the bay beside it. */
  driveRecovery(spec: NpcTrip, heading: number) {
    this.recoveryPhase = 3; this.emote = null;
    this.startCustomTrip(spec);
    this.keepParked = false;
    this.vehicleHeading = heading;
  }
  /** job over or abandoned: back to her routine where she stands */
  clearRecovery() {
    this.recoveryCar = ''; this.recoveryPhase = 0; this.recoveryP = 0;
    if (this.emote === 'hammer') this.emote = null;
    if (!this.dead && (this.mode === 'goto' || this.mode === 'stop' || this.mode === 'emote')) {
      this.mode = 'wander'; this.pause = 1; this.clearPath();
    }
  }
  /** her bar partner was taken by a mission: the outing is over for her too — stand if
   * seated, otherwise just stroll again; never left sitting alone at the fixed table */
  leaveBarPair() {
    this.barPartner = '';
    if (this.mode !== 'bar') return;
    if (this.bar && this.sitting) { this.barPhase = 'stand'; this.barT = 0.9; }
    else if (this.barPhase !== 'stand') { this.bar = null; this.barPhase = null; this.mode = 'wander'; this.pause = 1; this.clearPath(); }
  }
  /** go and sit at this venue's fixed table, on this fixed chair, with her partner opposite */
  startBar(venue: NpcBar, seat: number, partner = '', sitFor = 55, tableIndex = 0): boolean {
    const bar = barAt(venue, tableIndex);
    if (this.seatAvailable && !this.seatAvailable(bar)) return false;
    this.endTrip(true); this.emote = null; this.fly = false; this.prey = '';
    this.bar = bar; this.barSeat = seat; this.barPartner = partner;
    this.barTable = barTableCount(venue) > 1 ? ((tableIndex % barTableCount(venue)) + barTableCount(venue)) % barTableCount(venue) : 0;
    this.barPhase = 'go'; this.barSitFor = sitFor; this.barSeq++; this.hop = 0; this.hopT = 0; this.mode = 'bar'; this.pause = 0; this.clearPath();
    this.barGoT = 0;
    // stage through the entry unless she is already beside the table (then the entry
    // would drag her back out across the dehors for nothing)
    const ap = barApproach(bar, seat);
    // the nearer corridor (north gap or south gap), unless she is already beside the table
    this.barCorridor = 0;
    let en = barEntry(bar, seat);
    for (let c = 1; c < bar.via.length; c++) {
      const cand = barViaPoint(bar, seat, c, 0);
      if (Math.hypot(this.x - cand.x, this.z - cand.z) < Math.hypot(this.x - en.x, this.z - en.z)) { this.barCorridor = c; en = cand; }
    }
    this.barRescues = 0;
    this.barViaIdx = (bar.via.length && Math.hypot(this.x - en.x, this.z - en.z) > 3
      && !(Math.hypot(this.x - ap.x, this.z - ap.z) < 8 && Math.hypot(this.x - ap.x, this.z - ap.z) < Math.hypot(this.x - en.x, this.z - en.z))) ? 0 : -1;
    this.anchor = { x: this.x, z: this.z, t: 0 }; this.anchorGoal = Infinity; this.stuckStage = 0; this.detour = null;
    return true;
  }
  private startTrip(vehicle: NpcVehicle, spec?: NpcTrip) {
    const trip = spec ?? NPC_TRIPS[vehicle];
    this.tripSpec = spec ?? null;
    this.vehicle = vehicle; this.tripPhase = 'board'; this.mode = 'trip'; this.fly = false;
    this.vehicleX = trip.board[0]; this.vehicleZ = trip.board[1];
    this.vehicleHeading = Math.atan2(-(trip.loop[0][0] - trip.board[0]), -(trip.loop[0][1] - trip.board[1]));
    this.tripWp = 0; this.rideSpeed = 0; this.ridePath = null; this.rideCum = []; this.rideAlong = 0; this.vehicleSteer = 0; this.vehicleBrake = 0; this.vehicleDecel = 0; this.emergencyStop = false; this.obstacleHold = false; this.vehicleSpeed = 0; this.trafficHoldT = 0; this.avoidSide = 0; this.avoidT = 0; this.unstickTries = 0; this.clearPath();
    this.boardT = 0; this.boardRetries = 0;
    this.boardLimit = boardTimeoutS(Math.hypot(this.x - trip.board[0], this.z - trip.board[1]));
    this.boardAnchor = { x: this.x, z: this.z, t: 0 };
  }
  /** trip over (parked/moored, back on foot) or interrupted by a command: never left in the water */
  private endTrip(interrupted = false) {
    if (!this.vehicle) return;
    if (interrupted && this.vehicle === 'boat' && this.seated) { this.x = NPC_TRIPS.boat.board[0]; this.z = NPC_TRIPS.boat.board[1]; }
    const parked = this.keepParked && this.vehicle === 'car'
      ? { x: this.vehicleX, z: this.vehicleZ, h: this.vehicleHeading } : null;
    this.vehicle = null; this.tripPhase = null; this.tripSpec = null; this.rideSpeed = 0; this.ridePath = null; this.rideCum = []; this.rideAlong = 0; this.vehicleSteer = 0; this.vehicleBrake = 0; this.vehicleDecel = 0; this.emergencyStop = false; this.obstacleHold = false; this.vehicleSpeed = 0; this.trafficHoldT = 0; this.avoidSide = 0; this.avoidT = 0; this.unstickTries = 0; this.vehicleAlt = 0; this.alt = 0; this.rotor = 0;
    this.nextTripIn = 150 + (this.trips++ % 4) * 45;   // eleven companions: rides stay occasional, not a fleet
    if (parked) { this.vehicle = 'car'; this.vehicleX = parked.x; this.vehicleZ = parked.z; this.vehicleHeading = parked.h; }
    if (this.mode === 'trip') this.mode = parked ? 'stop' : 'wander';
    // shot at while riding: the vehicle is stopped and she is off it, now the mitra
    if (this.pendingAggro && !this.dead) {
      this.mode = 'hunt'; this.prey = this.pendingAggro; this.mitra = true; this.pendingAggro = '';
      this.pause = 0; this.clearPath();
    }
  }
  /**
   * Shot at by `target` (aggro.ts; 'self:<player id>', as a commanded hunt stores it):
   * whatever she was doing stops — strolling, sitting, following, a routine — and she
   * goes for the shooter with the mitra. Riding a moving car/scooter she first slams
   * the brakes and gets off (never firing from the saddle); on the boat/helicopter she
   * is put back at its mooring/pad, as a command interrupting the trip does. False
   * while dead: she does not retaliate from the ground.
   */
  retaliate(target: string, at?: { x: number; z: number }): boolean {
    if (this.dead || !target) return false;
    this.missionOwner = ''; this.missionTarget = null;   // shot at: the mission lets her go (#313)
    this.recoveryCar = ''; this.recoveryPhase = 0; this.recoveryP = 0;   // and the broken car too (#339)
    this.emote = null; this.fly = false; this.clearPath(); this.blocks = 0; this.blockedT = 0; this.pause = 0;
    if (this.tripPhase === 'ride' && (this.vehicle === 'car' || this.vehicle === 'scooter') && this.rideSpeed > 1) {
      this.pendingAggro = target; this.emergencyStop = true;   // endTrip starts the hunt once she is off
      return true;
    }
    if (this.vehicle) {
      if (this.seated && this.vehicle === 'helicopter') { this.x = NPC_TRIPS.helicopter.board[0]; this.z = NPC_TRIPS.helicopter.board[1]; }
      else if (this.seated && (this.vehicle === 'car' || this.vehicle === 'scooter')) {
        // step off beside it, not standing in the seat
        this.x = this.vehicleX + Math.cos(this.vehicleHeading) * 1.7;
        this.z = this.vehicleZ - Math.sin(this.vehicleHeading) * 1.7;
      }
      this.endTrip(true);   // a boat puts her back at its boarding point (endTrip)
    }
    this.mode = 'hunt'; this.prey = target; this.mitra = true; this.pendingAggro = '';
    if (at) this.face(at.x, at.z);
    return true;
  }
  /** the shooter is dead, peaceful, gone or escaped: mitra away, back to her stroll */
  calm() {
    this.mitra = false; this.pendingAggro = ''; this.prey = ''; this.emote = null;
    if (!this.dead && this.mode === 'hunt') this.mode = 'wander';
    this.clearPath(); this.pause = 1;
  }

  /**
   * Plan the ride once, as soon as the road graph is there (already while she walks to the
   * vehicle, so it stands parked pointing the way it will leave). False while the graph is
   * still loading: wait, never cut across. A leg with no road ends the trip.
   */
  private planRide(routeCar?: (x: number, z: number, tx: number, tz: number) => { x: number; z: number }[] | null | undefined): boolean {
    if (this.ridePath) return true;
    if (!this.vehicle) return false;
    const trip = this.activeTrip();
    if (this.vehicle === 'boat' || this.vehicle === 'helicopter') {
      this.ridePath = trip.loop.map(([x, z]) => ({ x, z }));
      const last = this.ridePath[this.ridePath.length - 1];
      if (Math.hypot(last.x - trip.board[0], last.z - trip.board[1]) > 0.5)
        this.ridePath.push({ x: trip.board[0], z: trip.board[1] });
    } else {
      if (!routeCar) return false;
      const pts: { x: number; z: number }[] = [];
      let [cx, cz] = trip.board;
      for (const [ax, az] of trip.returnToBoard === false ? trip.loop : [...trip.loop, trip.board]) {
        const leg = routeCar(cx, cz, ax, az);
        if (leg === undefined) return false;
        if (!leg || leg.length < 2) { this.endTrip(); this.pause = 3; return false; }
        for (const pt of leg) if (!pts.length || Math.hypot(pt.x - pts[pts.length - 1].x, pt.z - pts[pts.length - 1].z) > 0.5) pts.push(pt);
        cx = ax; cz = az;
      }
      this.ridePath = pts;
      // parked pointing along the first stretch of road, ready to pull away forwards
      if (this.tripPhase === 'board' && pts.length > 1)
        this.vehicleHeading = Math.atan2(-(pts[1].x - pts[0].x), -(pts[1].z - pts[0].z));
    }
    this.rideCum = [0];
    for (let i = 1; i < this.ridePath.length; i++)
      this.rideCum.push(this.rideCum[i - 1] + Math.hypot(this.ridePath[i].x - this.ridePath[i - 1].x, this.ridePath[i].z - this.ridePath[i - 1].z));
    this.tripWp = 0; this.rideAlong = 0;
    return true;
  }
  /**
   * Drive the planned ride like a vehicle, not a point sliding to the next waypoint: the
   * speed is only ever forwards along the nose (forward = (-sin h, -cos h)), the heading
   * is steered towards a look-ahead point on the road line (pure pursuit, as the
   * autopilot in nav.ts) at a turn rate a car/scooter can really do, and the pace drops
   * for bends, for a badly misaligned nose and for the final parking approach. So the
   * vehicle never drifts sideways or backwards while driving forwards, and it stays on
   * the road line it was planned on (corners are taken wide and slow, not cut).
   */
  /** her ride as a traffic box, with its signed velocity along the nose */
  private ownBody(): NpcTrafficBody {
    const fx = -Math.sin(this.vehicleHeading), fz = -Math.cos(this.vehicleHeading);
    return npcVehicleBody(this.vehicle as 'car' | 'scooter', this.vehicleX, this.vehicleZ,
      this.vehicleHeading, fx * this.vehicleSpeed, fz * this.vehicleSpeed, 'self');
  }
  /**
   * She knocked a sign / lamp post / small tree over (#342, breakables.ts):
   * the vehicle slows by the share the object took, slews a little if the hit
   * was off-centre, and the dent is recorded like any other crash. She drives
   * on through where it stood — it is lying there now, not a wall.
   */
  knockBreakable(keep: number, yawKick: number, damageSpeed: number, x: number, z: number) {
    if (this.vehicle !== 'car' && this.vehicle !== 'scooter') return;
    this.rideSpeed *= keep;
    this.vehicleSpeed = this.rideSpeed;
    this.speed = this.rideSpeed;
    this.vehicleHeading += yawKick * 0.35;   // the slew, as a heading nudge she steers out of
    this.vehicleBrake = Math.max(this.vehicleBrake, 0.4);
    const fx = -Math.sin(this.vehicleHeading), fz = -Math.cos(this.vehicleHeading);
    this.recordImpact(damageSpeed, x, z, 'breakable', -fx, -fz);
  }
  private recordImpact(speed: number, x: number, z: number, other: string, nx: number, nz: number) {
    if (!(speed > 1.2) || (this.impactCool.get(other) ?? 0) > 0) return;
    this.impactCool.set(other, 1.2);
    const fx = -Math.sin(this.vehicleHeading), fz = -Math.cos(this.vehicleHeading);
    const rx = Math.cos(this.vehicleHeading), rz = -Math.sin(this.vehicleHeading);
    const fwd = nx * fx + nz * fz, side = nx * rx + nz * rz;
    const zone = fwd < -0.5 ? 'front' : fwd > 0.5 ? 'rear' : side < 0 ? 'right' : 'left';
    this.impacts.push({ speed, x, z, other, zone });
  }
  /**
   * Traffic sense for this frame (#324): a speed cap, an emergency brake, and a
   * lateral offset to steer round whatever is in the way. Vehicles ahead are
   * followed at a braking-profile distance (never driven through), a stopped
   * or slow one is overtaken on the clear side at a creep, one coming the
   * other way is given the right side of the road, somebody on foot is braked
   * for hard and waited for, and the world colliders (parked cars, walls,
   * furniture) are probed ahead of the nose so she slows for them too instead
   * of arriving inside them. `hold` says what she is stopped behind, for the
   * reverse-and-retry unstick in driveRide.
   */
  private assessTraffic(me: { x: number; z: number } | null, traffic: NpcTrafficWorld | undefined,
    remaining: number, laneDev = 0, roadFwd: [number, number] = [0, -1], roadRight: [number, number] = [1, 0],
  ): { cap: number; emergency: boolean; offset: number; steerBias: number; hold: 'person' | 'vehicle' | 'world' | null; behindClear: boolean } {
    const own = this.ownBody();
    const fx = -Math.sin(this.vehicleHeading), fz = -Math.cos(this.vehicleHeading);
    const rx = Math.cos(this.vehicleHeading), rz = -Math.sin(this.vehicleHeading);
    const bodies: NpcTrafficBody[] = [...(traffic?.bodies ?? [])];
    // the player she can see (the old obstacleHold input), unless traffic already carries them
    if (me && !bodies.some((b) => b.kind === 'person' && Math.hypot(b.x - me.x, b.z - me.z) < 0.5))
      bodies.push({ id: 'local-player', x: me.x, z: me.z, heading: 0, halfL: 0.35, halfW: 0.35, kind: 'person' });
    let cap = Infinity, emergency = false, offset = 0, steerBias = 0;
    let hold: 'person' | 'vehicle' | 'world' | null = null;
    let behindClear = true, personTrigger = false, personNear = false;
    const laneClear = (laneOffset: number, aheadOf: number) => {
      // nobody else in the lane she would move into, and no wall/parked car there.
      // laneOffset is measured from the road line; from her seat it is that minus
      // how far off the line she already is
      const shift = laneOffset - laneDev;
      for (const b of bodies) {
        const relx = b.x - this.vehicleX, relz = b.z - this.vehicleZ;
        const a = relx * roadFwd[0] + relz * roadFwd[1], s = relx * roadRight[0] + relz * roadRight[1];
        if (a > -3 && a < aheadOf + 7 && Math.abs(s - shift) < own.halfW + b.halfW + 0.2) return false;
      }
      if (traffic?.push) for (const d of [2, 5, 8]) {
        const px = this.vehicleX + roadFwd[0] * d + roadRight[0] * shift;
        const pz = this.vehicleZ + roadFwd[1] * d + roadRight[1] * shift;
        if (traffic.push(px, pz, own.halfW * 0.92)) return false;
      }
      return true;
    };
    // the lane that puts a body's flank a clear margin from hers, passing on `side`:
    // her shift from here is the body's side plus the separation she needs, on top
    // of however far off the road line she already is
    const passLane = (side: number, bodyLane: number, corridor: number) =>
      Math.max(-3.6, Math.min(3.6, bodyLane + side * (corridor + 0.6)));
    const bodyLaneOf = (b: NpcTrafficBody) =>
      laneDev + (b.x - this.vehicleX) * roadRight[0] + (b.z - this.vehicleZ) * roadRight[1];
    for (const b of bodies) {
      const relx = b.x - this.vehicleX, relz = b.z - this.vehicleZ;
      const ahead = relx * fx + relz * fz, side = relx * rx + relz * rz;
      const bfx = -Math.sin(b.heading), bfz = -Math.cos(b.heading);
      const brx = Math.cos(b.heading), brz = -Math.sin(b.heading);
      const extent = b.halfL * Math.abs(bfx * fx + bfz * fz) + b.halfW * Math.abs(brx * fx + brz * fz);
      const gap = ahead - own.halfL - extent;         // bumper to bumper along her nose
      const corridor = own.halfW + b.halfW;
      const otherFwd = (b.vx ?? 0) * fx + (b.vz ?? 0) * fz;
      const otherSide = (b.vx ?? 0) * rx + (b.vz ?? 0) * rz;
      const otherSpeed = Math.hypot(b.vx ?? 0, b.vz ?? 0);
      if (ahead < -own.halfL - extent) {              // behind her: only matters for reversing out
        if (ahead > -10 && Math.abs(side) < corridor + 0.3) behindClear = false;
        continue;
      }
      if (ahead > 30) continue;
      const closing = this.rideSpeed - otherFwd;
      const ttc = closing > 0.5 ? Math.max(0, Math.min(2, gap / closing)) : 0;
      const sideAt = side + otherSide * ttc;          // where they will be across her path
      const sideRoad = bodyLaneOf(b) - laneDev;
      if (Math.abs(sideAt) > corridor + 0.35 && Math.abs(side) > corridor + 0.35
        && Math.abs(sideRoad) > corridor + 0.35) continue;
      if (b.kind === 'person') {
        // somebody in the road: slam the brakes like a player and hold until clear
        if (ahead > -1 && ahead < 18 && Math.abs(side) < 3) personNear = true;
        const stopIn = this.rideSpeed * this.rideSpeed / (2 * NPC_HARD_DECEL) + 2.5;
        if (this.rideSpeed > 1.5 && ahead > 0.5 && ahead < stopIn + 4 && Math.abs(side) < 1.7) personTrigger = true;
        if (ahead > 0 && Math.abs(side) < 1.7) {
          cap = Math.min(cap, Math.sqrt(4.4 * Math.max(0, gap - 1.2)));
          if (gap < 8) hold = 'person';
        }
        continue;
      }
      // a vehicle in her corridor
      const headOn = otherFwd < -1.5;
      if (headOn) {
        // coming the other way down the same line: keep right, slow right down,
        // and stop if there is no room to pass
        if (gap < 18 && Math.abs(side) < corridor + 0.6) {
          const sideTry = this.avoidSide || 1;
          const lane = passLane(sideTry, bodyLaneOf(b), corridor);
          if (laneClear(lane, ahead)) { this.avoidSide = sideTry; this.avoidLane = lane; offset = lane; steerBias = -sideTry * 0.3; }
          cap = Math.min(cap, Math.max(1.4, gap * 0.3));
          if (gap < 5 && Math.abs(side) < corridor) { cap = Math.min(cap, Math.max(0, gap - 1.5)); hold = 'vehicle'; }
        }
      } else if (otherSpeed < 2.5 && gap > 3.2 && gap < 17) {
        // stopped or crawling ahead: steer round it on the clear side at a creep,
        // braking on the profile until the offset has her clear of its flank
        const preferred = this.avoidSide || (side > 0.3 ? -1 : 1);
        const chosen = laneClear(passLane(preferred, bodyLaneOf(b), corridor), ahead) ? preferred
          : laneClear(passLane(-preferred, bodyLaneOf(b), corridor), ahead) ? -preferred : 0;
        if (chosen) {
          this.avoidSide = chosen; this.avoidT = 4;
          offset = passLane(chosen, bodyLaneOf(b), corridor); this.avoidLane = offset;
          // commit to the lane change (pure pursuit alone is too lazy), easing
          // off as she reaches the lane so she does not overshoot across the road
          steerBias = -chosen * 0.3 * Math.max(0, Math.min(1, (offset - laneDev) * chosen));
          cap = Math.min(cap, Math.max(2.2, Math.min(4.2, Math.sqrt(4.4 * Math.max(0, gap - 2.4)))));
        } else {
          cap = Math.min(cap, Math.sqrt(4.4 * Math.max(0, gap - 2.4)));
          if (gap < 7) hold = 'vehicle';
        }
      } else {
        // same direction: follow at a braking-profile gap, matching their speed.
        // Already half past a stopped car's flank: creep on past instead of
        // stopping wedged beside its rear quarter
        if (closing > -0.5 || gap < 2.4)
          cap = Math.min(cap, Math.max(0, otherFwd) + Math.sqrt(4.4 * Math.max(0, gap - 2.4)));
        if (otherSpeed < 2.5 && this.avoidSide && Math.abs(side) > corridor * 0.75)
          cap = Math.max(cap, 1.8);
        if (gap < 7 && otherSpeed < 0.6) hold = 'vehicle';
      }
      // cut in on her, or closing far too fast for the gap: emergency brake
      if (gap > -0.5 && closing > 3 && gap < closing * closing / (2 * NPC_HARD_DECEL) + 0.8
        && Math.abs(side) < corridor) emergency = true;
    }
    // latched: once she has slammed to a halt for somebody, she stays halted
    // while they are still in the road in front of her, however slow she is
    this.obstacleHold = personTrigger || (this.obstacleHold && personNear);
    if (this.obstacleHold) { emergency = true; hold = 'person'; }
    if (!offset && this.avoidT > 0) offset = this.avoidLane;   // finishing the manoeuvre in the lane she took
    // the world ahead of the nose: parked cars, walls, buildings, furniture.
    // Probed in the lane she means to take (the avoidance offset included), so
    // steering round a stopped car does not aim her at a parked one.
    if (traffic?.push && remaining > 4) {
      for (const d of [own.halfL + 0.7, own.halfL + 1.9, own.halfL + 3.4, own.halfL + 5.2, own.halfL + 7.6, own.halfL + 10.2]) {
        const px = this.vehicleX + roadFwd[0] * d + roadRight[0] * (offset - laneDev), pz = this.vehicleZ + roadFwd[1] * d + roadRight[1] * (offset - laneDev);
        const corr = traffic.push(px, pz, own.halfW * 0.92);
        if (!corr || Math.hypot(corr[0], corr[1]) < 0.03) continue;
        const gap = d - own.halfL;
        cap = Math.min(cap, Math.sqrt(4.4 * Math.max(0, gap - 0.9)));
        if (gap < 6) hold = hold ?? 'world';
        if (gap < 1.4 && this.rideSpeed > 3) emergency = true;
        // room to go round it? Scan how wide it is at this distance (a parked
        // car's flank, a planter, a wall with no end in reach) and take a lane
        // beyond its edge, on the side the correction pushes her to if free
        if (!offset && gap > 3.2) {
          const corrSide = corr[0] * rx + corr[1] * rz;
          const preferred = this.avoidSide || (corrSide > 0.05 ? 1 : corrSide < -0.05 ? -1 : 1);
          const pushFn = traffic.push;
          const blockedAt = (lane: number) => !!pushFn(
            this.vehicleX + roadFwd[0] * d + roadRight[0] * (lane - laneDev),
            this.vehicleZ + roadFwd[1] * d + roadRight[1] * (lane - laneDev), own.halfW * 0.92);
          const laneOf = (sd: number): number | null => {
            let edge = laneDev;
            for (let lane = laneDev; Math.abs(lane) <= 3.8; lane += sd * 0.45) {
              if (!blockedAt(lane)) { edge = lane; break; }
              if (Math.abs(lane) > 3.4) return null;   // no end to it: a wall, not a parked car
            }
            const lane = Math.max(-3.8, Math.min(3.8, edge + sd * 0.95));
            return laneClear(lane, d) ? lane : null;
          };
          const lane = laneOf(preferred) ?? laneOf(-preferred);
          if (lane !== null) {
            const chosen = lane >= laneDev ? 1 : -1;
            this.avoidSide = chosen; this.avoidT = 4; offset = lane; this.avoidLane = lane;
            steerBias = -chosen * 0.3 * Math.max(0, Math.min(1, (offset - laneDev) * chosen));
            cap = Math.max(Math.min(cap, 4.2), 2.0);   // creep round it, not stop dead
            if (hold === 'world') hold = null;
          }
        }
        break;   // the nearest thing ahead is the one that matters
      }
    }
    if (traffic?.push && behindClear) {
      const bx = this.vehicleX - fx * (own.halfL + 2.2), bz = this.vehicleZ - fz * (own.halfL + 2.2);
      if (traffic.push(bx, bz, own.halfW * 0.92)) behindClear = false;
    }
    return { cap, emergency, offset, steerBias, hold, behindClear };
  }
  /**
   * Solid contact, resolved after the move (#324): her box is pushed out of
   * every other vehicle/person box and out of the world colliders (three
   * circles along the body, as the player's car physics does), the speed into
   * the obstacle is killed, and a hard hit is recorded for the damage. Two
   * companions meeting resolve the same overlap from both sides, so neither
   * is left inside the other; a player's car is solid to her even though its
   * own physics answers to her vehicle circle in the colliders.
   */
  private resolveRideContacts(traffic: NpcTrafficWorld | undefined) {
    if (this.vehicle !== 'car' && this.vehicle !== 'scooter') return;
    const fx = -Math.sin(this.vehicleHeading), fz = -Math.cos(this.vehicleHeading);
    const vx = fx * this.vehicleSpeed, vz = fz * this.vehicleSpeed;
    for (const b of traffic?.bodies ?? []) {
      if (Math.hypot(b.x - this.vehicleX, b.z - this.vehicleZ) > 8) continue;
      const pen = trafficPenetration(this.ownBody(), b);
      if (!pen) continue;
      this.vehicleX += pen.nx * (pen.depth + 0.01);
      this.vehicleZ += pen.nz * (pen.depth + 0.01);
      const into = -((vx - (b.vx ?? 0)) * pen.nx + (vz - (b.vz ?? 0)) * pen.nz);
      this.recordImpact(into, this.vehicleX - fx * this.ownBody().halfL, this.vehicleZ - fz * this.ownBody().halfL,
        b.id, pen.nx, pen.nz);
      const otherFwd = (b.vx ?? 0) * fx + (b.vz ?? 0) * fz;
      if (pen.nx * fx + pen.nz * fz < -0.4) this.rideSpeed = Math.min(this.rideSpeed, Math.max(0, otherFwd));
      else this.rideSpeed *= 0.85;   // a glancing scrape along the flank
    }
    if (traffic?.push) {
      const own = this.ownBody();
      const circles = this.vehicle === 'car' ? [-1.45, -0.72, 0, 0.72, 1.45] : [-0.5, 0, 0.5];
      for (let pass = 0; pass < 2; pass++) for (const along of circles) {
        const cx = this.vehicleX + fx * along, cz = this.vehicleZ + fz * along;
        const corr = traffic.push(cx, cz, own.halfW * 0.98);
        if (!corr || Math.hypot(corr[0], corr[1]) < 0.005) continue;
        const m = Math.hypot(corr[0], corr[1]), nx = corr[0] / m, nz = corr[1] / m;
        this.vehicleX += corr[0]; this.vehicleZ += corr[1];
        this.recordImpact(-(vx * nx + vz * nz), cx, cz, 'world', nx, nz);
        if (nx * fx + nz * fz < -0.4) this.rideSpeed = Math.min(this.rideSpeed, 0.4);
        else this.rideSpeed *= 0.9;
      }
    }
    this.x = this.vehicleX; this.z = this.vehicleZ; this.heading = this.vehicleHeading;
  }
  private driveRide(dt: number, me: { x: number; z: number } | null = null, traffic?: NpcTrafficWorld) {
    const trip = this.activeTrip(), path = this.ridePath!, cum = this.rideCum;
    const total = cum[cum.length - 1] ?? 0;
    // where we are along the line: the nearest stretch from the one we are on, onwards
    // (monotonic, so one-ways and the way back along the same road cannot confuse it)
    let seg = Math.min(this.tripWp, path.length - 2), bestD2 = Infinity, along = cum[seg] ?? 0;
    // only stretches near where we already are: the line comes back to its start at the
    // end, and that last stretch must not be mistaken for the first one
    for (let i = seg; i < path.length - 1 && cum[i] < this.rideAlong + 25; i++) {
      const a = path[i], b = path[i + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
      const t = l2 ? Math.max(0, Math.min(1, ((this.vehicleX - a.x) * dx + (this.vehicleZ - a.z) * dz) / l2)) : 0;
      const d2 = (this.vehicleX - (a.x + dx * t)) ** 2 + (this.vehicleZ - (a.z + dz * t)) ** 2;
      if (d2 < bestD2) { bestD2 = d2; seg = i; along = cum[i] + Math.sqrt(l2) * t; }
    }
    this.tripWp = seg; this.rideAlong = Math.max(this.rideAlong, along);
    const remaining = Math.max(0, total - along);
    // arrived: by metres left along the line, not by distance to the end point (the ride
    // starts parked on that very point, so distance alone would end it at once)
    if (remaining < 0.45) {
      this.tripPhase = 'dismount'; this.tripT = 1.2; this.rideSpeed = 0; this.speed = 0; this.vehicleSteer = 0;
      this.vehicleSpeed = 0; this.vehicleAlt = 0; this.alt = 0;
      this.x = this.vehicleX; this.z = this.vehicleZ; this.heading = this.vehicleHeading;
      return;
    }
    const pointAt = (s: number) => {
      const want = Math.max(0, Math.min(total, s));
      let i = seg;
      while (i < path.length - 2 && cum[i + 1] < want) i++;
      const a = path[i], b = path[i + 1] ?? a, len = (cum[i + 1] ?? cum[i]) - cum[i];
      const t = len > 0 ? Math.max(0, Math.min(1, (want - cum[i]) / len)) : 0;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    };
    const boat = this.vehicle === 'boat', scooter = this.vehicle === 'scooter', heli = this.vehicle === 'helicopter';
    // driving stuck (coordinates not changing though she means to drive): reverse a
    // little, straighten up, then drive on — no jumping cars
    if (this.reverseT > 0 && !boat && !heli) {
      this.reverseT -= dt; this.rideSpeed = 0; this.speed = 1.2; this.vehicleSpeed = -1.2;
      this.vehicleBrake = 0; this.vehicleDecel = 0;
      // backing out with the wheel turned, so the nose swings towards the side
      // she means to pass on, as a driver manoeuvring out of a blockage does
      this.vehicleHeading = Math.atan2(Math.sin(this.vehicleHeading - (this.avoidSide || 1) * 0.3 * dt),
        Math.cos(this.vehicleHeading - (this.avoidSide || 1) * 0.3 * dt));
      this.vehicleX += Math.sin(this.vehicleHeading) * 1.2 * dt;
      this.vehicleZ += Math.cos(this.vehicleHeading) * 1.2 * dt;
      this.vehicleSteer = 0.3;
      this.x = this.vehicleX; this.z = this.vehicleZ; this.heading = this.vehicleHeading;
      this.resolveRideContacts(traffic);   // never reverse through a car or a wall either
      this.driveAnchor = { x: this.vehicleX, z: this.vehicleZ, t: 0 };
      return;
    }
    let hairpinAhead = false;
    let look = heli ? 28 : boat ? 11 : scooter ? Math.max(2, Math.min(3.8, 1.5 + this.rideSpeed * 0.35))
      : Math.max(2.3, Math.min(4.6, 1.8 + this.rideSpeed * 0.42));
    if (!boat && !heli && remaining > 20) {
      // the road doubles back on itself just ahead (a U-turn at a piazzale): aim
      // well past the vertex, or pure pursuit orbits the near point for minutes
      // while the projection along the line stays stuck at the turn
      const a0 = pointAt(along), a1 = pointAt(along + 3), b1 = pointAt(along + 15);
      const d1x = a1.x - a0.x, d1z = a1.z - a0.z, d2x = b1.x - a1.x, d2z = b1.z - a1.z;
      const l1 = Math.hypot(d1x, d1z), l2 = Math.hypot(d2x, d2z);
      if (l1 > 0.5 && l2 > 3 && (d1x * d2x + d1z * d2z) / (l1 * l2) < -0.45) { look = Math.max(look, 11); hairpinAhead = true; }
    }
    // traffic (#324): brake, follow, steer round, or hold — assessed before the
    // steering target, so the offset lane is what pure pursuit aims at
    for (const [k, v] of this.impactCool) { if (v - dt <= 0) this.impactCool.delete(k); else this.impactCool.set(k, v - dt); }
    this.avoidT = Math.max(0, this.avoidT - dt);
    if (!this.avoidT) this.avoidSide = 0;
    const herePt = pointAt(along), aheadPt = pointAt(along + 4);
    const rdx = aheadPt.x - herePt.x, rdz = aheadPt.z - herePt.z, rdl = Math.hypot(rdx, rdz) || 1;
    const laneDev = (this.vehicleX - herePt.x) * (-rdz / rdl) + (this.vehicleZ - herePt.z) * (rdx / rdl);
    const trafficNow: ReturnType<MuseBrain['assessTraffic']> = !boat && !heli
      ? this.assessTraffic(me, traffic, remaining, laneDev, [rdx / rdl, rdz / rdl], [-rdz / rdl, rdx / rdl])
      : { cap: Infinity, emergency: false, offset: 0, steerBias: 0, hold: null, behindClear: true };
    const tgt = pointAt(along + look + (trafficNow.offset ? Math.abs(trafficNow.offset - laneDev) * 2.2 : 0));
    if (trafficNow.offset) {
      // offset across the road's own direction, not her nose, so the lane she
      // moves into stays parallel to the road while she straightens up
      const here = pointAt(along), tx2 = tgt.x - here.x, tz2 = tgt.z - here.z, tl = Math.hypot(tx2, tz2) || 1;
      tgt.x += (-tz2 / tl) * trafficNow.offset;   // right of the road direction
      tgt.z += (tx2 / tl) * trafficNow.offset;
    }
    let alpha = Math.atan2(-(tgt.x - this.vehicleX), -(tgt.z - this.vehicleZ)) - this.vehicleHeading
      + trafficNow.steerBias;
    alpha = Math.atan2(Math.sin(alpha), Math.cos(alpha));
    // bends ahead (heading change over the next stretches), braking in good time for
    // each so a junction is taken slow and wide, not cut across the pavement
    const hAt = (s0: number, s1: number) => { const a = pointAt(s0), b = pointAt(s1); return Math.atan2(-(b.x - a.x), -(b.z - a.z)); };
    let want = trip.pace;
    if (!boat && !heli && remaining > 16) {
      const here = hAt(along, along + 5);
      for (const d of [8, 14, 20, 28]) {
        let bend = hAt(along + d, along + d + 7) - here;
        bend = Math.abs(Math.atan2(Math.sin(bend), Math.cos(bend)));
        const cap = bend > 0.9 ? 2 : bend > 0.5 ? 3 : bend > 0.3 ? 4.4 : trip.pace;
        want = Math.min(want, Math.sqrt(cap * cap + 4.4 * Math.max(0, d - 8)));
      }
    }
    want *= Math.max(hairpinAhead ? 0.38 : 0.18, 1 - Math.max(0, Math.abs(alpha) - 0.2) * 0.9);
    if (remaining < 14) want = Math.min(want, Math.max(0.85, remaining * 0.5));   // parking approach, forwards
    want = Math.max(want, Math.min(hairpinAhead && remaining > 16 ? 2.4 : 1.1, trip.pace * 0.35));   // manoeuvre pace at a U-turn, a creep elsewhere
    // traffic cap last, after the creep: stopped behind a car means stopped,
    // however much the steering would like a creep. A person in the road (or a
    // cut-in, or a sudden "fermati") is an emergency: slam the brakes like a
    // player, hard enough to leave skid marks, and hold until the way is clear
    let emergency = this.emergencyStop || trafficNow.emergency || this.obstacleHold;
    if (boat || heli) this.obstacleHold = false;
    want = Math.min(want, trafficNow.cap);
    if (emergency) want = 0;
    // held stopped by a vehicle or an obstacle (never a person: she waits for
    // people): reverse out and try the other side, and if the road stays
    // blocked, park where she is and get off instead of pushing for ever
    if (trafficNow.hold && trafficNow.hold !== 'person' && this.rideSpeed < 0.45
      && remaining > 4 && !this.emergencyStop) {
      this.trafficHoldT += dt;
      if (this.trafficHoldT > 5) {
        if (this.unstickTries >= 2) {
          this.tripPhase = 'dismount'; this.tripT = 1.2; this.rideSpeed = 0; this.speed = 0;
          this.vehicleSpeed = 0; this.vehicleSteer = 0; this.trafficHoldT = 0;
          this.x = this.vehicleX; this.z = this.vehicleZ; this.heading = this.vehicleHeading;
          return;
        }
        if (trafficNow.behindClear) {
          this.reverseT = 1.5; this.unstickTries++; this.trafficHoldT = 0;
          this.avoidSide = -(this.avoidSide || 1); this.avoidT = 8;   // try passing the other side
        } else this.trafficHoldT = 3;   // somebody behind: wait, then look again
      }
    } else this.trafficHoldT = Math.max(0, this.trafficHoldT - dt * 2);
    const prevSpeed = this.rideSpeed;
    this.rideSpeed += Math.max(-(emergency ? NPC_HARD_DECEL : NPC_GENTLE_DECEL) * dt, Math.min(2 * dt, want - this.rideSpeed));
    this.rideSpeed = Math.max(0, this.rideSpeed);
    this.vehicleDecel = dt > 0 ? Math.max(0, (prevSpeed - this.rideSpeed) / dt) : 0;
    this.vehicleBrake = this.vehicleDecel > 0.4 ? Math.min(1, this.vehicleDecel / NPC_HARD_DECEL + 0.15) : 0;
    const maxRate = heli ? 0.45 : boat ? 0.32 : scooter ? Math.min(1.05, Math.max(0.55, this.rideSpeed / 5.5))
      : hairpinAhead ? Math.min(0.85, Math.max(0.6, this.rideSpeed / 5)) : Math.min(0.75, Math.max(0.42, this.rideSpeed / 6));
    let rate = 2 * this.rideSpeed * Math.sin(alpha) / look;                       // pure-pursuit yaw rate
    if (!boat && !heli && Math.abs(alpha) > 1.9) {                                // road doubles back: a real U-turn,
      if (!this.hairpinSide) this.hairpinSide = Math.sign(alpha) || 1;            // one latched direction, full lock,
      rate = this.hairpinSide * maxRate;                                          // until the nose comes round
    } else {
      if (Math.abs(alpha) < 1.0) this.hairpinSide = 0;
      if (Math.abs(alpha) > 0.5)                                                  // badly misaligned: full lock
        rate = Math.sign(alpha) * Math.max(Math.abs(rate), Math.min(maxRate, Math.abs(alpha) * 0.9));
    }
    rate = Math.max(-maxRate, Math.min(maxRate, rate));
    if (Math.abs(alpha) < 0.2 && Math.abs(rate * dt) > Math.abs(alpha)) rate = alpha / dt;
    const mid = this.vehicleHeading + rate * dt / 2;                              // the arc actually travelled
    this.vehicleHeading = Math.atan2(Math.sin(this.vehicleHeading + rate * dt), Math.cos(this.vehicleHeading + rate * dt));
    this.vehicleX += -Math.sin(mid) * this.rideSpeed * dt;                        // forwards along the nose, only
    this.vehicleZ += -Math.cos(mid) * this.rideSpeed * dt;
    this.vehicleSteer = boat || heli ? 0
      : Math.max(-0.55, Math.min(0.55, Math.atan((scooter ? 1.35 : 2.5) * rate / Math.max(0.8, this.rideSpeed))));
    this.speed = this.rideSpeed; this.vehicleSpeed = this.rideSpeed;
    this.x = this.vehicleX; this.z = this.vehicleZ; this.heading = this.vehicleHeading;
    this.resolveRideContacts(traffic);   // solid bodies: no driving through anybody (#324)
    this.speed = this.rideSpeed; this.vehicleSpeed = this.rideSpeed;
    if (this.emergencyStop && this.rideSpeed < 0.25) {   // slammed to a halt: get off here
      this.emergencyStop = false; this.tripPhase = 'dismount'; this.tripT = 1.2;
      this.rideSpeed = 0; this.speed = 0; this.vehicleSpeed = 0; this.vehicleSteer = 0; this.vehicleBrake = 0; this.vehicleDecel = 0;
      return;
    }
    if (!boat && !heli && !emergency && remaining > 3) {
      if (Math.hypot(this.vehicleX - this.driveAnchor.x, this.vehicleZ - this.driveAnchor.z) > 1.5)
        this.driveAnchor = { x: this.vehicleX, z: this.vehicleZ, t: 0 };
      else { this.driveAnchor.t += dt;
        if (this.driveAnchor.t > 4 && trafficNow.behindClear && trafficNow.hold !== 'person' && !this.obstacleHold) {
          this.reverseT = 1.4; this.driveAnchor.t = 0;
          if (trafficNow.hold) this.unstickTries++;
        } }
    } else this.driveAnchor = { x: this.vehicleX, z: this.vehicleZ, t: 0 };
    if (heli) {
      const frac = total > 0 ? Math.min(1, along / total) : 1;
      this.vehicleAlt = Math.sin(Math.min(1, frac * 1.15) * Math.PI) * 42;   // climb, cruise, descend to the pad
      this.alt = this.vehicleAlt; this.rotor = Math.min(1, this.rotor + dt * 0.4);
    }
  }
  face(x: number, z: number) { this.heading = Math.atan2(-(x - this.x), -(z - this.z)); }
  /** is the straight line to (tx, tz) free of walls? sampled with the collider resolver */
  private lineClear(tx: number, tz: number, collide: (x: number, z: number, px: number, pz: number) => [number, number]): boolean {
    const d = Math.hypot(tx - this.x, tz - this.z), n = Math.max(1, Math.ceil(d / 0.5));
    let px = this.x, pz = this.z;
    for (let i = 1; i <= n; i++) {
      const x = this.x + (tx - this.x) * i / n, z = this.z + (tz - this.z) * i / n;
      const [cx, cz] = collide(x, z, px, pz);
      if (Math.hypot(cx - x, cz - z) > 0.2) return false;
      px = x; pz = z;
    }
    return true;
  }
  /** standing inside a wall/building (spawn, teleport, a push): step out to the nearest free spot */
  private unstuck(collide: (x: number, z: number, px: number, pz: number) => [number, number]): boolean {
    const free = (x: number, z: number) => {
      const [cx, cz] = collide(x, z, x, z);
      return Math.hypot(cx - x, cz - z) < 0.05;
    };
    if (free(this.x, this.z)) return false;
    for (let r = 0.6; r <= 12; r += 0.6)
      for (let k = 0; k < 16; k++) {
        const x = this.x + Math.cos(k / 16 * Math.PI * 2) * r, z = this.z + Math.sin(k / 16 * Math.PI * 2) * r;
        if (free(x, z)) { this.x = x; this.z = z; this.clearPath(); return true; }
      }
    return false;
  }
  /**
   * Advance; `me` is the followed/nearest player (null: nobody online). `routeTo` plans a
   * foot path on the road graph (nav.ts): points to follow, null when unreachable, undefined
   * while the graph is still loading (wait rather than walk through buildings). Without a
   * router (tests) it walks straight, still respecting the colliders.
   */
  step(dt: number, me: { x: number; z: number } | null, prey: { x: number; z: number } | null = null,
    collide?: (x: number, z: number, px: number, pz: number) => [number, number],
    routeTo?: (x: number, z: number, tx: number, tz: number) => { x: number; z: number }[] | null | undefined,
    routeCar?: (x: number, z: number, tx: number, tz: number) => { x: number; z: number }[] | null | undefined,
    peers: readonly NpcPeer[] = [], traffic?: NpcTrafficWorld) {
    if (this.dead) {
      this.speed = 0; this.deadT -= dt;
      if (this.knock.active) { this.knock.step(dt); this.x = this.knock.x; this.z = this.knock.z; }
      if (this.deadT <= 0 && this.keepParked) { this.deadT = 2; return; }   // patrol: restoreAt brings her back
      if (this.deadT <= 0) {
        // born again at a random spawn point, like the players (combat.ts SPAWNS), with
        // whatever she was doing before (hunt, trip, follow, emote) forgotten: she strolls
        const at = SPAWNS[pickSpawn([])];
        this.x = at.x; this.z = at.z; this.heading = at.yaw;
        this.hp = 100; this.dead = false; this.sinceHurt = Infinity; this.knock.clear();
        this.mode = 'wander'; this.prey = ''; this.emote = null; this.fly = false; this.alt = 0;
        this.mitra = false; this.pendingAggro = ''; this.missionOwner = ''; this.missionTarget = null;
        this.vehicle = null; this.tripPhase = null; this.rideSpeed = 0; this.vehicleSteer = 0; this.nextTripIn = 60;
        this.rideSeat = null; this.scooterPassenger = false; this.heliSeat = null;   // no stale seat (#317)
        this.clearPath(); this.pause = 2;
      }
      return;
    }
    if (this.knock.active) {
      // on the ground: the fall moves her, nothing else does, until she is up again
      this.knock.step(dt);
      this.x = this.knock.x; this.z = this.knock.z; this.speed = 0;
      this.sinceHurt += dt;
      return;
    }
    this.sinceHurt += dt;
    if (this.mode === 'passenger' && this.heliSeat) {
      // in the player's helicopter: the seat owns her place and heading (main.ts, helicopter.ts)
      const s = this.heliSeat;
      this.x = s.x; this.z = s.z; this.heading = s.heading; this.alt = s.alt;
      this.speed = 0; this.emote = null; this.hop = 0; this.hopT = 0;
      return;
    }
    if (this.hopT > 0 && this.mode === 'bar' && this.barPhase !== 'go') { this.hopT = 0; this.hop = 0; }
    if (this.hp < 100 && this.sinceHurt > 5) this.hp = Math.min(100, this.hp + 4 * dt);   // regen, as players (combat.ts)
    this.alt += ((this.fly ? 12 : 0) - this.alt) * Math.min(1, dt * 1.5);
    if (this.emote) { this.emoteT -= dt; if (this.emoteT <= 0) { this.emote = null; if (!this.missionOwner && !this.recoveryCar) { this.mode = 'wander'; this.clearPath(); } } }
    // never stay inside a building: checked a few times a second, and after teleports
    if (collide && this.alt < 2 && !this.seated) { this.freeT -= dt; if (this.freeT <= 0) { this.freeT = 0.4; this.unstuck(collide); } }
    // transport: now and then a stroll turns into a ride (scooter/car round the lungomare,
    // boat round the harbour), then parked/moored and back on foot where they started
    if (this.mode === 'wander' && !this.fly && !this.keepParked && !this.recoveryCar) {
      this.nextTripIn -= dt;
      if (this.nextTripIn <= 0) {
        const vehicle = (['scooter', 'car', 'boat', 'helicopter'] as NpcVehicle[])[this.trips % 4];
        const board = NPC_TRIPS[vehicle].board;
        // a ride she chose herself starts near its vehicle: the online tracks
        // had 52 s boarding walks from the far end of the stroll. Too far:
        // keep strolling and try again in a bit, when she is on that side of
        // town. The helicopter pad is always far, so its tour is exempt; a
        // commanded trip (startTrip via command) always goes.
        if (vehicle !== 'helicopter' && Math.hypot(this.x - board[0], this.z - board[1]) > 65)
          this.nextTripIn = 20;
        else this.startTrip(vehicle);
      }
    }
    // the chair/table was removed or moved under her (#310): stand/leave
    if (this.mode === 'bar' && this.bar && this.barPhase !== 'stand'
      && this.seatAvailable && !this.seatAvailable(this.bar)) this.leaveBarPair();
    // a bar outing that never arrives must not block the rota for ever
    if (this.mode === 'bar' && this.barPhase === 'go') {
      this.barGoT += dt;
      if (this.barGoT > BAR_GO_TIMEOUT_S) {
        this.bar = null; this.barPhase = null; this.mode = 'wander'; this.pause = 2; this.clearPath();
      }
    }
    // boarding watchdog: a wedged walk to the vehicle (the Cipollina dehors
    // exit, 14-16 s standing still in the online tracks) first detours to
    // the nearest clear stroll point and tries again, then gives the trip
    // up cleanly instead of standing there; the total cap catches a walk
    // that is merely endless. Mounting itself is guarded below: she only
    // gets on within reach of the vehicle, never teleported to it.
    if (this.mode === 'trip' && this.tripPhase === 'board' && this.vehicle) {
      this.boardT += dt;
      if (Math.hypot(this.x - this.boardAnchor.x, this.z - this.boardAnchor.z) > 2)
        this.boardAnchor = { x: this.x, z: this.z, t: 0 };
      else this.boardAnchor.t += dt;
      if (this.boardT > this.boardLimit) { this.endTrip(); this.pause = 4; }
      else if (this.boardAnchor.t > BOARD_STILL_TIMEOUT_S && !this.detour) {
        if (this.boardRetries >= 1) { this.endTrip(); this.pause = 4; }
        else {
          this.boardRetries++;
          this.boardAnchor = { x: this.x, z: this.z, t: 0 };
          let clear: [number, number] | null = null, clearD = Infinity;
          for (const pt of this.route) {
            const d = Math.hypot(pt[0] - this.x, pt[1] - this.z);
            if (d > 8 && d < clearD) { clearD = d; clear = pt; }
          }
          if (clear) { this.detour = { x: clear[0], z: clear[1], t: 10 }; this.clearPath(); this.repathT = 0.3; }
          else { this.endTrip(); this.pause = 4; }
        }
      }
    }
    // routine: while strolling she sometimes stops, looks around, waves or sits a moment
    if (this.mode === 'wander' && !this.emote && !this.fly && !this.keepParked && !this.recoveryCar) {
      this.routineT -= dt;
      if (this.routineT <= 0) {
        this.routineT = 35 + (this.wp % 5) * 12;
        const acts = ['wave', 'sit', 'wave', 'dance'] as const;
        this.emote = acts[this.wp % acts.length]; this.emoteSeq++; this.emoteT = this.emote === 'wave' ? 2.5 : 6;
      }
    }
    if (this.mode === 'trip' && this.vehicle) {
      const trip = this.activeTrip();
      if (this.tripPhase === 'board') this.planRide(routeCar);   // parked aligned with the road it will leave on
      if (this.tripPhase === 'mount' || this.tripPhase === 'dismount') {
        this.speed = 0; this.vehicleSteer = 0;
        // step onto/off the vehicle from beside it, never snap across a gap
        const vd = Math.hypot(this.vehicleX - this.x, this.vehicleZ - this.z);
        if (vd > 0.05) { const k = Math.min(1, 2.5 * dt / vd); this.x += (this.vehicleX - this.x) * k; this.z += (this.vehicleZ - this.z) * k; }
        if (this.tripPhase === 'mount' && this.planRide(routeCar) && this.ridePath && this.ridePath.length > 1) {
          // turn the parked vehicle onto its first stretch of road while she gets on,
          // so it pulls away forwards instead of sliding towards the first waypoint
          const p = this.ridePath;
          let turn = Math.atan2(-(p[1].x - p[0].x), -(p[1].z - p[0].z)) - this.vehicleHeading;
          turn = Math.atan2(Math.sin(turn), Math.cos(turn));
          this.vehicleHeading += Math.max(-0.9 * dt, Math.min(0.9 * dt, turn));
        }
        this.heading = this.vehicleHeading;
        this.tripT -= dt;
        if (this.tripT <= 0) {
          if (this.tripPhase === 'mount') { if (this.vehicle === 'helicopter') this.rotor = Math.min(1, this.rotor + dt * 0.35); this.tripPhase = 'ride'; this.tripWp = 0; }
          else {   // parked at the board point, or halted mid-road by an emergency stop: step off beside it either way
            if (this.recoveryCar) {   // out of the driver's door, beside the parked car (#339)
              this.x = this.vehicleX - Math.cos(this.vehicleHeading) * 1.7;
              this.z = this.vehicleZ + Math.sin(this.vehicleHeading) * 1.7;
            }
            else if (Math.hypot(this.vehicleX - trip.board[0], this.vehicleZ - trip.board[1]) < 3) { this.x = trip.board[0] - 2; this.z = trip.board[1]; }
            else { this.x = this.vehicleX - 2; this.z = this.vehicleZ; }
            this.endTrip(); this.pause = 3;
          }
        }
        return;
      }
      if (this.tripPhase === 'ride') {
        if (!this.planRide(routeCar)) { this.speed = 0; return; }   // road graph loading: wait parked, never cut across
        this.driveRide(dt, me, traffic);
        return;
      }
    }
    if (this.mode === 'manual') return;   // pos/heading/speed owned by the caller (flymission approach)
    // bar outing: settle onto the fixed chair, sit facing her partner across the table,
    // then stand back up to the approach point and stroll again
    if (this.mode === 'bar' && this.bar && this.barPhase && this.barPhase !== 'go') {
      const [cx, cz] = this.bar.chairs[this.barSeat], ap = barApproach(this.bar, this.barSeat);
      this.speed = 0; this.emote = null;
      this.face(this.bar.table[0], this.bar.table[1]);
      if (this.barPhase === 'settle' || this.barPhase === 'stand') {
        this.barT -= dt;
        const u = Math.max(0, Math.min(1, 1 - this.barT / 0.9)), e = u * u * (3 - 2 * u);
        const [fx, fz] = this.barPhase === 'settle' ? [ap.x, ap.z] : [cx, cz];
        const [gx, gz] = this.barPhase === 'settle' ? [cx, cz] : [ap.x, ap.z];
        this.x = fx + (gx - fx) * e; this.z = fz + (gz - fz) * e;
        if (this.barT <= 0) {
          if (this.barPhase === 'settle') { this.barPhase = 'sit'; this.barT = this.barSitFor ?? 55; }
          else { this.bar = null; this.barPhase = null; this.mode = this.missionOwner ? 'mission' : 'wander'; this.pause = 2; this.clearPath(); }
        }
      } else {   // sit: stay put, look across the table, a wave now and then
        this.x = cx; this.z = cz; this.barT -= dt;
        if (this.barT <= 0) { this.barPhase = 'stand'; this.barT = 0.9; }
      }
      return;
    }
    let tx: number | null = null, tz = 0, pace = 2.2, keep = 0.6;
    let aimAt: { x: number; z: number } | null = null;   // retaliating in range: body and mitra on the shooter, even strafing
    if (this.mode === 'wander') {
      if (this.pause > 0) { this.pause -= dt; this.speed = 0; return; }
      [tx, tz] = this.route[this.wp % this.route.length];
    } else if (this.mode === 'follow' && me) { tx = me.x; tz = me.z; pace = 3.9; keep = 2.2; }
    else if (this.mode === 'passenger' && me) { tx = me.x; tz = me.z; keep = 1.1; pace = Math.min(14, 3.9 + Math.hypot(me.x - this.x, me.z - this.z)); }
    else if (this.mode === 'goto' && this.target) { tx = this.target.x; tz = this.target.z; pace = this.gotoPace; }
    else if (this.mode === 'mission' && this.missionTarget) { tx = this.missionTarget.x; tz = this.missionTarget.z;
      pace = Math.min(8, 3.6 + Math.hypot(tx - this.x, tz - this.z) * 0.12); keep = 0.5; }   // hurries from afar, walks in close
    else if (this.mode === 'hunt' && prey) {
      // smarter fight: hold 9-14 m, strafe sideways changing direction, never stand still in the open
      this.strafeT -= dt; if (this.strafeT <= 0) { this.strafeT = 1.6; this.strafeDir *= -1; }
      const dx = this.x - prey.x, dz = this.z - prey.z, d = Math.hypot(dx, dz) || 1;
      const want = this.mitra && this.closeIn ? 3.5 : 11, rx = dx / d, rz = dz / d;
      const side = this.mitra && this.closeIn ? 0 : this.strafeDir * 4;
      tx = prey.x + rx * want + (-rz) * side; tz = prey.z + rz * want + rx * side;
      pace = this.mitra ? 7.6 : 5.5; keep = 0.8;   // retaliating, she runs the shooter down
      if (this.mitra && d < 46) aimAt = prey;
      else if (d < 26) this.face(prey.x, prey.z);
    }
    else if (this.mode === 'trip' && this.vehicle) { tx = this.vehicleX; tz = this.vehicleZ; pace = 3.9; keep = 1.4; }
    else if (this.mode === 'bar' && this.bar) {
      const ap = this.barViaIdx >= 0 ? barViaPoint(this.bar, this.barSeat, this.barCorridor, this.barViaIdx) : barApproach(this.bar, this.barSeat);
      tx = ap.x; tz = ap.z; pace = 3.4; keep = this.barViaIdx >= 0 ? 1.3 : 0.6;   // corridor points guide, they are not exact spots to stand on
    }
    if (this.detour) { this.detour.t -= dt; tx = this.detour.x; tz = this.detour.z; keep = 0.5; if (this.detour.t <= 0) { this.detour = null; this.anchorGoal = Infinity; this.anchor.t = 0; } }
    if (tx === null) { this.speed = 0; return; }
    const dGoal = Math.hypot(tx - this.x, tz - this.z);
    if (dGoal <= keep) {
      this.speed = 0; this.clearPath(); this.blocks = 0;
      if (this.detour) { this.detour = null; this.anchorGoal = Infinity; this.anchor.t = 0; this.clearPath(); return; }
      if (this.mode === 'wander') { this.wp++; this.pause = 4; }
      if (this.mode === 'bar' && this.bar && this.barViaIdx >= 0) {
        this.barViaIdx = this.barViaIdx + 1 < this.bar.via[this.barCorridor].length ? this.barViaIdx + 1 : -1;
        this.anchorGoal = Infinity; this.anchor.t = 0; this.clearPath(); return;
      }
      if (this.mode === 'bar') { this.barPhase = 'settle'; this.barT = 0.9; }
      if (this.mode === 'goto') this.mode = 'stop';
      if (this.mode === 'trip') { this.tripPhase = 'mount'; this.tripT = 1.5; this.heading = this.vehicleHeading; }
      if (this.mode === 'hunt') this.face(aimAt?.x ?? tx, aimAt?.z ?? tz);
      return;
    }
    // where to head this frame: the next path point, or straight at the goal when it is in
    // clear sight (open piazza) or there is no router
    let hx = tx, hz = tz;
    // a long straight line is only for chasing/following: destinations (bar, goto,
    // stroll, boarding) follow the foot graph until the last few metres, because a
    // "clear" straight line across a piazza still cuts through raised planter beds
    // and hedge rows that have no collider tall enough to fail lineClear
    const directRange = this.mode === 'hunt' || this.mode === 'follow' || this.mode === 'passenger' ? 30 : this.mode === 'bar' || this.mode === 'mission' ? 25 : 10;
    // a bar leg within reach is walked directly, sliding round the furniture: the
    // foot graph's idea of the last 20 m in a piazza is a tour round the block, and
    // the corridor points above already keep her out of the planter beds
    const direct = !collide || this.alt >= 2 || dGoal < directRange && (this.mode === 'bar' || this.lineClear(tx, tz, collide));
    if (routeTo && !direct) {
      const goalKey = `${this.mode}:${Math.round(tx / 6)},${Math.round(tz / 6)}`;
      this.repathT -= dt;
      if ((goalKey !== this.pathGoal || !this.path.length) && this.repathT <= 0) {
        this.repathT = 1;
        const planned = routeTo(this.x, this.z, tx, tz);
        if (planned === undefined) { this.speed = 0; this.repathT = 0.2; return; }   // graph loading: wait, retry soon
        this.pathGoal = goalKey;
        this.path = planned ? planned.filter((p) => Math.hypot(p.x - this.x, p.z - this.z) > 1) : [];
        if (!this.path.length && planned && planned.length) {
          // the graph got her as close as it can (every point within a metre): walk
          // the last leg straight instead of cancelling the outing on the spot
          this.path = [{ x: tx, z: tz }]; this.repathT = 3; this.finalLeg = true;
        } else if (!this.path.length && this.finalLeg) {
          this.path = [{ x: tx, z: tz }]; this.repathT = 3;   // already on the last leg: keep going
        }
        if (!this.path.length) {
          // unreachable: wander picks the next reachable waypoint, goto gives up here,
          // follow/hunt wait and replan instead of bumping into the wall between us
          this.speed = 0;
          if (this.mode === 'wander') { this.wp++; this.pause = 0.5; this.clearPath(); }
          else if (this.mode === 'goto') this.mode = 'stop';
          else if (this.mode === 'trip') this.endTrip();
          else if (this.mode === 'bar') { this.bar = null; this.barPhase = null; this.mode = 'wander'; this.pause = 2; }
          else if (this.mode === 'mission') this.missionFailed = true;
          return;
        }
      }
      // drop points reached, and skip ahead where the line is clear (no zig-zag on the graph)
      while (this.path.length > 1 && Math.hypot(this.path[0].x - this.x, this.path[0].z - this.z) < 1.4) this.path.shift();
      if (collide) for (let i = Math.min(this.path.length - 1, 6); i > 0; i--)
        if (Math.hypot(this.path[i].x - this.x, this.path[i].z - this.z) < 12 && this.lineClear(this.path[i].x, this.path[i].z, collide)) { this.path.splice(0, i); break; }
      if (this.path.length) { hx = this.path[0].x; hz = this.path[0].z; }
      else if (!this.finalLeg) { this.speed = 0; return; }   // unreachable / waiting to replan: stand, don't push
      // else between replans on the last leg: hx/hz stay on the goal, keep walking at it
      // last point is the road nearest the goal: stroll/goto/trip arrive here, but a
      // bar chair is a few metres off the graph — walk that last leg straight (the
      // watchdog below still frees her if furniture blocks it) instead of freezing
      // at the last graph point and replanning the same route for ever
      if (this.path.length === 1 && Math.hypot(hx - this.x, hz - this.z) < 1.4 && Math.hypot(tx - hx, tz - hz) > 0.5) {
        if (this.mode === 'bar' || this.mode === 'goto' || this.mode === 'mission') { hx = tx; hz = tz; this.clearPath(); this.finalLeg = true; this.repathT = 3; }
        else if (this.mode === 'trip' && Math.hypot(tx - this.x, tz - this.z) > 3) {
          // the graph ran out far from the vehicle (the 117 m board->mount
          // jump in the online tracks): walk the last leg to it on foot,
          // she only ever gets on within reach of it
          hx = tx; hz = tz; this.clearPath(); this.finalLeg = true; this.repathT = 3;
        } else {
          this.speed = 0; this.clearPath();
          if (this.mode === 'wander') { this.wp++; this.pause = 4; }
          else if (this.mode === 'trip') { this.tripPhase = 'mount'; this.tripT = 1.5; this.heading = this.vehicleHeading; }
          return;
        }
      }
    }
    let mx = hx - this.x, mz = hz - this.z;
    // her own lane on a shared route: aim a little to her side of the path point
    // (fading out near the goal, so arrivals and fixed places stay exact), so the
    // four do not walk the same line in single file on top of each other
    if ((this.mode === 'wander' || this.mode === 'goto' || this.mode === 'bar' || this.mode === 'mission') && !this.detour && this.alt < 2) {
      const d0 = Math.hypot(mx, mz) || 1, off = this.lane * 0.85 * Math.min(1, dGoal / 10);
      const ux = mx / d0, uz = mz / d0;
      mx += -uz * off; mz += ux * off;   // right of her heading, by her lane
    }
    const md = Math.hypot(mx, mz) || 1;
    // separation: never walk through / on top of another companion or a player.
    // Combat keeps its ring (hunt), a follower keeps her distance from the followed
    // player herself, and a bar pair only avoids a true overlap on the way to the
    // fixed chairs (the sitting itself is exact and untouched, above).
    // mid-hop she is committed to the jump out: separation must not steer the hop
    // sideways back into the planter she is escaping
    const near = (this.alt >= 2 || this.mode === 'hunt' || !peers.length || this.hopT > 0) ? []
      : peers.filter((peer) => !(peer.player && peer.id === 'local-player'
          && (this.mode === 'follow' || this.mode === 'passenger')));
    const steer = near.length
      ? separationSteer(this.x, this.z, mx / md, mz / md, near, this.lane,
          this.mode === 'bar' ? 1.1 : NPC_PERSONAL_SPACE)
      : { dx: mx / md, dz: mz / md, speedK: 1 };
    // a bar pair in a narrow gap: if her partner is right ahead and barely moving,
    // wait behind her instead of shoving sideways into the planters (the deadlock
    // in Andrea's photo, both jumping in the same bed)
    let yielding = false;
    if (this.mode === 'bar' && this.barPartner && this.barSeat === 1 && this.yieldT < 3) for (const peer of near) {
      if (peer.id !== this.barPartner) continue;
      const px2 = peer.x - this.x, pz2 = peer.z - this.z, pd = Math.hypot(px2, pz2);
      if (pd < 1.9 && pd > 0.01 && (px2 * mx + pz2 * mz) / (pd * md) > 0.55 && (peer.speed ?? 0) < 0.7) {
        steer.speedK = Math.min(steer.speedK, 0.12); yielding = true;
      }
    }
    this.yieldT = yielding ? this.yieldT + dt : 0;
    this.face(aimAt?.x ?? this.x + steer.dx, aimAt?.z ?? this.z + steer.dz);
    // dry beach sand slows her like a real player (sand.ts); the brain has no
    // terrain height, so a beach capsule at beach height is the test
    const sandK = this.alt < 2 && !this.vehicle ? sandSpeedFactor(this.x, this.z, 0.8, pace > 5) : 1;
    this.speed = (this.fly ? 6 : Math.min(pace, Math.max(dGoal, md))) * steer.speedK * sandK;
    if (this.hopT > 0) this.speed = Math.max(this.speed, 2.6);   // the hop travels, out of the bed
    const step = Math.min(md, this.speed * dt);
    const px = this.x, pz = this.z;
    let nx = this.x + steer.dx * step, nz = this.z + steer.dz * step;
    if (this.hopT > 0) { this.hopT -= dt; this.hop = Math.sin(Math.max(0, Math.min(1, 1 - this.hopT / 0.55)) * Math.PI) * 0.55; if (this.hopT <= 0) this.hop = 0; }
    else if (collide && this.alt < 2) [nx, nz] = collide(nx, nz, px, pz);
    // hard floor under the personal space: however she arrived (spawn, teleport, a
    // shove), she steps out to a body's width instead of standing inside somebody
    if (near.length && this.alt < 2) for (const peer of near) {
      const gx = nx - peer.x, gz = nz - peer.z, gd = Math.hypot(gx, gz);
      if (gd >= NPC_MIN_GAP) continue;
      const ux = gd > 0.01 ? gx / gd : (this.lane >= 0 ? 1 : -1), uz = gd > 0.01 ? gz / gd : 0;
      let ox = peer.x + ux * NPC_MIN_GAP, oz = peer.z + uz * NPC_MIN_GAP;
      if (collide) [ox, oz] = collide(ox, oz, px, pz);
      // a wall may refuse the full step-out: take what it allows, never through it
      if (Math.hypot(ox - peer.x, oz - peer.z) > gd) { nx = ox; nz = oz; }
    }
    const moved = Math.hypot(nx - px, nz - pz);
    this.x = nx; this.z = nz;
    // coordinate watchdog, windowed: over each 2.5 s window she must either make
    // real progress towards the goal or at least displace herself (walking round
    // a corner). Shuffling/oscillating inside a planter does neither — net
    // displacement and goal progress both stay small — so it escalates: first
    // jump out over the obstacle, then detour around (a validated free point,
    // not blindly into the next bed), then give that goal up. Never stuck for
    // good, and mere movement no longer resets the escalation.
    if (this.alt < 2 && !yielding && this.mode !== 'hunt') {
      if (!isFinite(this.anchorGoal)) { this.anchor = { x: this.x, z: this.z, t: 0 }; this.anchorGoal = dGoal; }
      this.anchor.t += dt;
      const goalGain = this.anchorGoal - dGoal;
      if (goalGain > 1.2) {   // real progress: fresh window, escalation forgotten
        this.anchor = { x: this.x, z: this.z, t: 0 }; this.anchorGoal = dGoal; this.stuckStage = 0;
      } else if (this.anchor.t >= 2.5) {
        const net = Math.hypot(this.x - this.anchor.x, this.z - this.anchor.z);
        const stuck = net < 1.0 && goalGain < 1.0;
        this.anchor = { x: this.x, z: this.z, t: 0 }; this.anchorGoal = dGoal;
        if (!stuck) { if (goalGain >= 1.0) this.stuckStage = 0; }
        else if (this.stuckStage === 0) {
          this.stuckStage = 1; this.hopT = 0.55;                    // jump out over it
        } else if (this.stuckStage === 1) {
          this.stuckStage = 2;
          // change direction and go around: try both sides, further first, and
          // only accept a point that is free and reachable in a clear line
          const fx = -Math.sin(this.heading), fz = -Math.cos(this.heading);
          const rx = Math.cos(this.heading), rz = -Math.sin(this.heading);
          const first = this.wp % 2 ? 1 : -1;
          let chosen: { x: number; z: number } | null = null;
          for (const side of [first, -first]) for (const dist of [4.5, 3.2]) {
            const cx2 = this.x + rx * dist * side - fx * 1.2, cz2 = this.z + rz * dist * side - fz * 1.2;
            if (collide) {
              const [gx, gz] = collide(cx2, cz2, cx2, cz2);
              if (Math.hypot(gx - cx2, gz - cz2) > 0.05) continue;   // inside something
              if (!this.lineClear(cx2, cz2, collide)) continue;
            }
            chosen = { x: cx2, z: cz2 }; break;
          }
          if (!chosen) chosen = { x: this.x - fx * 4, z: this.z - fz * 4 };   // straight back out the way she came
          this.detour = { ...chosen, t: 6 };
          this.anchorGoal = Math.hypot(chosen.x - this.x, chosen.z - this.z);
          this.clearPath(); this.repathT = 0.3;
        } else if (this.mode === 'bar' && this.bar && this.barRescues < 3) {
          // a commanded bar trip is not given up at the first planter: skip the
          // corridor point she cannot reach (or, on the last leg, hop and try the
          // chair again from where she stands) and keep going
          this.barRescues++; this.stuckStage = 0; this.detour = null; this.hopT = 0.55;
          if (this.barViaIdx >= 0)
            this.barViaIdx = this.barViaIdx + 1 < this.bar.via[this.barCorridor].length ? this.barViaIdx + 1 : -1;
          this.anchorGoal = Infinity; this.clearPath();
        } else {
          this.stuckStage = 0; this.blocks = 3; this.detour = null;
          if (this.mode === 'wander') { this.wp++; this.pause = 1; this.clearPath(); }
          else if (this.mode === 'goto' || this.mode === 'bar') { this.bar = null; this.barPhase = null; this.mode = 'wander'; this.pause = 1; this.clearPath(); }
          else if (this.mode === 'mission') { this.missionFailed = true; this.clearPath(); }
          else if (this.mode === 'trip') this.endTrip();
        }
      }
    } else { this.anchor.t = 0; this.anchorGoal = Infinity; }
    // no progress towards the heading point (sliding along a wall, point inside an obstacle):
    // drop that point / replan instead of grinding against it
    if (md < this.progD - 0.3) { this.progD = md; this.progT = 0; }
    else if (this.speed > 0) {
      this.progT += dt;
      if (this.progT > 3) {
        this.progT = 0; this.progD = Infinity; this.blocks++;
        if (this.path.length > 1) this.path.shift();
        else { this.clearPath(); this.repathT = 0.5; }
        if (this.blocks >= 3 && this.stuckStage >= 2) {
          this.blocks = 0;
          if (this.mode === 'wander') { this.wp++; this.pause = 2; this.clearPath(); }
          else if (this.mode === 'goto') this.mode = 'stop';
          else if (this.mode === 'trip') this.endTrip();
          else if (this.mode === 'hunt') { this.strafeDir *= -1; this.clearPath(); this.repathT = 0; }
          else if (this.mode === 'bar') { this.bar = null; this.barPhase = null; this.mode = 'wander'; this.pause = 2; }
          else if (this.mode === 'mission') this.missionFailed = true;
        }
      }
    }
    // bumping: stop pushing at once, pause, replan around; repeated blocks abandon the goal
    if (collide && this.alt < 2 && step > 0.01 && moved < step * 0.4) {
      this.blockedT += dt;
      if (this.blockedT > 0.5) {
        this.blockedT = 0; this.blocks++; this.speed = 0; this.clearPath(); this.repathT = 0.8;
        this.unstuck(collide);
        if (this.blocks >= 3 && this.stuckStage >= 2) {
          this.blocks = 0;
          if (this.mode === 'wander') { this.wp++; this.pause = 2; }
          else if (this.mode === 'goto') this.mode = 'stop';
          else if (this.mode === 'trip') this.endTrip();
          else if (this.mode === 'hunt') { this.strafeDir *= -1; this.clearPath(); this.repathT = 0; }
        }
      }
    } else this.blockedT = Math.max(0, this.blockedT - dt * 2);
  }
}
