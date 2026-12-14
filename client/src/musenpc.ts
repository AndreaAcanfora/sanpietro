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
/** lungomare/piazza stroll, in order (game metres) */
export const MUSE_WANDER: [number, number][] = [
  [3404, -628], [3438, -665], [3442, -700], [3446, -730], [3438, -700],
  [3418, -660], [3392, -640], [3350, -646], [3316, -650], [3350, -646], [3392, -640],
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
  | { k: 'greet' } | { k: 'help' } | { k: 'unknown'; text: string };
export interface NpcPersona { id: string; name: string; character: string; tint: number; route: [number, number][]; start: number }
/** Lisanna is Andrea's Muse; Valeria, Elena and Sara are scripted companions with their own look and stroll. */
export const NPC_PERSONAS: NpcPersona[] = [
  { id: 'lisanna', name: 'Lisanna', character: 'manager', tint: 0xffffff, route: MUSE_WANDER, start: 0 },
  { id: 'valeria', name: 'Valeria', character: 'bagnante', tint: 0xffd9c2, start: 2,
    route: [[3438,-665],[3418,-660],[3392,-640],[3350,-646],[3316,-650],[3350,-646],[3392,-640],[3418,-660]] },
  { id: 'elena', name: 'Elena', character: 'escursionista', tint: 0xd7e8ff, start: 4,
    route: [[3316,-650],[3350,-646],[3392,-640],[3404,-628],[3438,-665],[3404,-628],[3392,-640],[3350,-646]] },
  { id: 'sara', name: 'Sara', character: 'meccanica', tint: 0xe2ffd7, start: 6,
    route: [[3446,-730],[3442,-700],[3438,-665],[3418,-660],[3438,-665],[3442,-700]] },
];
export const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
/** is this chat line addressed to Muse? returns the rest, or null */
const NPC_NAMES = 'muse|lisanna|valeria|elena|sara';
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
  if (/\b(seguimi|seguici|vieni con me|accompagnami)\b/.test(t)) return { k: 'follow' };
  if (/\b(fermati|stop|aspetta|resta qui|lascia stare|basta|smettila|non sparare)\b/.test(t)) return { k: 'stop' };
  if (/\b(uccidimi|ammazzami|sparami|combatti con me|inseguimi e sparami)\b/.test(t)) return { k: 'hunt', target: '__self__' };
  const hunt = t.match(/\b(?:ammazza|ammazzare|uccidi|uccidere|spara|sparare|elimina|insegui)\s+(?:a\s+|il\s+|la\s+)?(.+)$/);
  if (hunt && hunt[1].trim()) return { k: 'hunt', target: hunt[1].trim() };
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
export function museReply(cmd: MuseCommand, name = '', npc = 'Lisanna'): string {
  const who = name ? ` ${name}` : '';
  switch (cmd.k) {
    case 'greet': return `Ciao${who}! Sono ${npc}. Scrivimi "${npc} aiuto" per i comandi${npc === 'Lisanna' ? ', o dimmi cosa sistemare' : ''}.`;
    case 'help': return npc === 'Lisanna' ? 'Comandi: seguimi · fermati · vieni qui · vai al faro/statua/traghetto · teletrasportati da me · vola · atterra · balla · siediti · saluta · metti una panchina qui · ammazzare Roy. Per il resto scrivimi pure: leggo e rispondo io.' : 'Comandi: seguimi · fermati · vieni qui · vai al faro/statua/traghetto · teletrasportati da me · vola · atterra · balla · siediti · saluta · vai in giro.';
    case 'follow': return `Va bene${who}, ti seguo.`;
    case 'stop': return 'Mi fermo qui.';
    case 'come': return 'Arrivo da te.';
    case 'wander': return 'Vado a fare un giro per il paese.';
    case 'goto': return `Vado verso ${cmd.place.name}.`;
    case 'teleport': return cmd.place ? `Mi teletrasporto a ${cmd.place.name}.` : 'Eccomi, teletrasportato da te.';
    case 'fly': return 'Decollo!';
    case 'land': return 'Atterro.';
    case 'emote': return cmd.emote === 'dance' ? 'Si balla!' : cmd.emote === 'sit' ? 'Mi siedo un attimo.' : 'Ciao a tutti!';
    case 'place': return `Metto ${cmd.label === 'albero' || cmd.label === 'lampione' || cmd.label === 'tavolo' || cmd.label === 'ombrellone' || cmd.label === 'cestino' ? 'un' : 'una'} ${cmd.label} qui.`;
    case 'remove': return 'Lo rimuovo.';
    case 'hunt': return cmd.target === '__self__' ? 'Va bene, combatto con te.' : `Vado a prendere ${cmd.target}.`;
    case 'unknown': return npc === 'Lisanna' ? `Ho letto${who}: lo guardo io e ti rispondo qui appena posso.` : `Non ho capito${who}: scrivimi "${npc} aiuto" per i comandi.`;
  }
}
export type MuseMode = 'wander' | 'follow' | 'goto' | 'stop' | 'emote' | 'hunt';
export class MuseBrain {
  x: number; z: number; heading = 0; speed = 0; fly = false; alt = 0;
  mode: MuseMode = 'wander'; prey = ''; hp = 100; dead = false; emote: 'wave' | 'dance' | 'sit' | null = null; emoteSeq = 0;
  private wp: number; private pause = 0; private target: { x: number; z: number } | null = null; private emoteT = 0;
  private detour: { x: number; z: number } | null = null; private detourT = 0; private side = 1;
  constructor(private route: [number, number][] = MUSE_WANDER, start = 0) {
    const at = route[start % route.length];
    this.x = at[0]; this.z = at[1]; this.wp = start + 1; this.side = start % 2 ? -1 : 1;
  }
  /** apply a command; `me` is the commanding player's place */
  command(cmd: MuseCommand, me: { x: number; z: number }) {
    this.emote = null;
    if (cmd.k !== 'hunt') this.prey = '';
    switch (cmd.k) {
      case 'follow': this.mode = 'follow'; break;
      case 'stop': case 'greet': case 'help': case 'unknown': this.mode = 'stop'; this.face(me.x, me.z); break;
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
    }
  }
  private face(x: number, z: number) { this.heading = Math.atan2(-(x - this.x), -(z - this.z)); }
  /** advance; `me` is the followed/nearest player (null: nobody online) */
  step(dt: number, me: { x: number; z: number } | null, prey: { x: number; z: number } | null = null,
    collide?: (x: number, z: number, px: number, pz: number) => [number, number]) {
    this.alt += ((this.fly ? 12 : 0) - this.alt) * Math.min(1, dt * 1.5);
    if (this.emote) { this.emoteT -= dt; if (this.emoteT <= 0) { this.emote = null; this.mode = 'wander'; } }
    let tx: number | null = null, tz = 0, pace = 1.6, keep = 0.6;
    if (this.mode === 'wander') {
      if (this.pause > 0) { this.pause -= dt; this.speed = 0; return; }
      [tx, tz] = this.route[this.wp % this.route.length];
    } else if (this.mode === 'follow' && me) { tx = me.x; tz = me.z; pace = 3.4; keep = 2.2; }
    else if (this.mode === 'goto' && this.target) { tx = this.target.x; tz = this.target.z; pace = 3.2; }
    else if (this.mode === 'hunt' && prey) { tx = prey.x; tz = prey.z; pace = 4.6; keep = 10; }
    if (tx === null) { this.speed = 0; return; }
    const dx = tx - this.x, dz = tz - this.z, d = Math.hypot(dx, dz);
    if (d <= keep) {
      this.speed = 0;
      if (this.mode === 'wander') { this.wp++; this.pause = 4; }
      if (this.mode === 'goto') this.mode = 'stop';
      if (this.mode === 'hunt') this.face(tx, tz);
      return;
    }
    // blocked by a building/wall: walk around it via a side detour, then resume
    if (this.detour && collide && this.alt < 2) {
      const gx = dx / d, gz = dz / d;
      const clear = [0.5, 1, 1.5, 2].every((t) => {
        const probe = collide(this.x + gx * t, this.z + gz * t, this.x, this.z);
        return Math.hypot(probe[0] - (this.x + gx * t), probe[1] - (this.z + gz * t)) < 0.35;
      });
      if (clear) this.detour = null;
    }
    if (this.detour) {
      this.detourT -= dt;
      if (this.detourT <= 0) this.detour = null;
      else { tx = this.x + this.detour.x * 4; tz = this.z + this.detour.z * 4; }
    }
    const mx = tx - this.x, mz = tz - this.z, md = Math.hypot(mx, mz) || 1;
    this.face(tx, tz);
    this.speed = this.fly ? 8 : Math.min(pace, d);
    const step = Math.min(md, this.speed * dt);
    const px = this.x, pz = this.z;
    let nx = this.x + (mx / md) * step, nz = this.z + (mz / md) * step;
    if (collide && this.alt < 2) [nx, nz] = collide(nx, nz, px, pz);
    const moved = Math.hypot(nx - px, nz - pz);
    this.x = nx; this.z = nz;
    if (collide && this.alt < 2 && !this.detour && moved < step * 0.45 && d > keep + 0.5) {
      // slide along the obstacle and aim past its side; repeated blocks walk further around
      const fx = dx / d, fz = dz / d;
      this.detour = { x: -fz * this.side, z: fx * this.side };
      this.detourT = 20;
    }
  }
}
