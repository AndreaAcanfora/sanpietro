import * as THREE from 'three';
import { barApproach, NPC_BARS, NPC_PERSONAS, type NpcPersona } from './musenpc';
import { arrowDeg, frontSpot, missionArrived, missionCandidates, type LocalNpc, type MissionNpc } from './flymission';

/**
 * The second mission, "Il pacco di Piazza Pegli" (design: docs/missione-2-pacco-pegli.md).
 * After the first flight, the nearest companion asks for help: a sealed package found
 * under a bench in Piazza Pegli, possibly the marked money from a port robbery, has to
 * reach the Carabinieri (Via Salvo D'Acquisto 54, real coords 39.149422, 8.306373 ->
 * game 3313.9, -1087.4). The officer swaps it for a lighter copy and orders it thrown
 * into the sea by the helipad; it ends seated at Bar Napoleone. Personal like the
 * flight mission, but the companion is the real roaming one (#313): reserved through
 * main.ts only if already within 50 m, she walks over from where she is, stays for
 * the whole mission (the other players see her come and ride along), and is released
 * at the end where she sits, resuming her routine — never a spawned copy, never
 * vanishing. The package/officer stay local; completion is kept per profile in
 * localStorage. No hard failure: falls, crashes, wrong turns and death resume from
 * the current stage; driving quality only colours the ending.
 */

export const M2 = {
  scooter: { x: 3433.9, z: -685.5, name: 'lo scooter davanti al Napoleone' },
  pegli: { x: 3244.5, z: -340.5, name: 'Piazza Pegli' },
  carabinieri: { x: 3313.9, z: -1087.4, name: 'i Carabinieri (Via Salvo D’Acquisto 54)' },
  sea: { x: 3798, z: -828, name: 'la diga, vicino all’eliporto' },
  seaDrop: { x: 3819, z: -814 },
  bar: { x: 3426, z: -699, name: 'il Bar Napoleone' },
  /** the fence line west of the station and its gate: the generated fence quad at
   *  x≈3318, z -1088.5..-1085.5 is opened in details.ts (CARABINIERI_FENCE_OPENING) */
  gate: { x: 3318.0, z: -1087.0 },
  officerInside: { x: 3323, z: -1087.0 },
} as const;
export const M2_LATER_MS = 10 * 60_000;

const DONE_KEY = 'sanpietro-mission2-done';
const NEXT_KEY = 'sanpietro-mission2-next';
const who = (n: string) => n.trim().toLowerCase() || 'ospite';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
export function mission2Done(name: string, s: Store = localStorage): boolean {
  try { return !!s.getItem(`${DONE_KEY}:${who(name)}`); } catch { return false; }
}
export function saveMission2Done(name: string, rating: string, s: Store = localStorage) {
  try { s.setItem(`${DONE_KEY}:${who(name)}`, JSON.stringify({ at: Date.now(), rating })); } catch { /* private mode */ }
}
export function mission2NextAsk(name: string, s: Store = localStorage): number {
  try { return Number(s.getItem(`${NEXT_KEY}:${who(name)}`)) || 0; } catch { return 0; }
}
export function saveMission2NextAsk(name: string, at: number, s: Store = localStorage) {
  try { s.setItem(`${NEXT_KEY}:${who(name)}`, String(Math.round(at))); } catch { /* private mode */ }
}

/**
 * For the whole mission the big navigator card (with its "Cammina per me" box) steps
 * aside, on foot and driving alike (Andrea): minimap, route, ground pin and the
 * objective pill stay. Outside the mission it is unchanged.
 */
export function mission2HidesNavPanel(active: boolean, _driving?: boolean): boolean {
  return active;
}

/** driving quality over the whole mission: only the ending (and her memory) changes */
export interface DriveScore { fast: number; crashes: number; falls: number; wrong: number; opened: number }
export function driveRating(s: DriveScore): 'prudente' | 'spericolata' | 'incubo' {
  const bad = s.crashes * 3 + s.falls * 2 + s.fast + s.wrong;
  return bad >= 7 ? 'incubo' : bad >= 3 ? 'spericolata' : 'prudente';
}

/** each companion's voice; Lisanna is the default, the others keep the same plot */
export interface Voice {
  intro: string[]; toScooter: string; mounted: string; toPegli: string; atPegli: string;
  picked: string; messages: string[]; atCarabinieri: string; swap: string;
  toSea: string; thrown: string; toBar: string; bar: string[];
  fast: string; fastBefore: string; crash: string; fall: string; wrong: string; slow: string; open: string[];
  endPrudente: string; endSpericolata: string; endIncubo: string;
}
export const VOICES: Record<string, Voice> = {
  lisanna: {
    intro: ['Aspetta, non scappare: ho bisogno di te. E no, non è una cosa normale.',
      'Mio cugino lavora sulle barche. Stamattina ha trovato un pacco sigillato sotto una panchina a Piazza Pegli. Nastro nero, un sigillo con una stella, nessun nome.',
      'In paese si parla dei soldi segnati spariti dal furgone al porto. Se è quella roba, va portata ai Carabinieri. Senza aprirlo. E io da sola, in scooter, mi perdo pure sul lungomare.'],
    toScooter: 'Lo scooter è sul lungomare, vicino al Napoleone. Guidi tu, io salgo dietro e faccio la navigatrice. E la parte nervosa.',
    mounted: 'Ok. Tieniti forte tu, che io mi tengo a te. Prima tappa: Piazza Pegli.',
    toPegli: 'Piazza Pegli, la panchina vicino ai giochi. Se qualcuno ci guarda troppo, fai finta di niente. Anzi, guarda tu: io sono pessima a fingere.',
    atPegli: 'Eccolo. Sotto la panchina, vedi? Prendilo piano, come se fosse… boh, una torta. Una torta illegale.',
    picked: 'Preso. Ora Carabinieri, Via Salvo D’Acquisto. Navigatore attivo. E per favore: niente impennate con le prove di un reato in grembo.',
    messages: ['Aspetta, mi scrive mio cugino: «Non fermarti». Bello, rassicurante.',
      'Un altro: «Non dire chi te l’ha dato». Ma io non lo so neanche, chi me l’ha dato!',
      '«Se ti segue una macchina grigia, gira al porto». …Tu vedi macchine grigie? Io vedo solo macchine. Tutte grigie.'],
    atCarabinieri: 'Eccoci. Tu resta vicino a me e lascia parlare me. No, aspetta: parla tu. No, io. Ok: parliamo a turno, come le persone normali.',
    swap: 'Hai sentito? «Non è quello che stavamo aspettando». E adesso dobbiamo buttare quest’altro in mare. Io non ho capito niente, e la cosa mi preoccupa più del pacco.',
    toSea: 'Diga, vicino all’eliporto. Lì l’acqua è profonda e non passa nessuno. Almeno, così ha detto lui. Con quella faccia.',
    thrown: 'Ecco. Affondato. Non so se abbiamo aiutato i Carabinieri o i ladri, e non so nemmeno se voglio saperlo.',
    toBar: 'Bar Napoleone. Subito. Ho bisogno di un caffè e di una sedia che non si muova.',
    bar: ['Siediti di fronte a me. Ordino io: due caffè e un bicchiere d’acqua per il trauma.',
      'Ricapitoliamo: pacco misterioso, messaggi strani, scambio dai Carabinieri, tuffo in mare. Se lo racconto in paese, mi ridono dietro per un mese.'],
    fast: 'Ehi! Piano! Se ci fermano per eccesso di velocità con QUESTO in grembo, la spiegazione la dai tu.',
    fastBefore: 'Ehi! Piano! Il pacco non l’abbiamo ancora preso e già vuoi farci fermare per eccesso di velocità?',
    crash: 'Ahi! Tutto intero? Tu, io, il pacco? In quest’ordine di importanza… scherzo. Quasi.',
    fall: 'Ok, siamo caduti. Respira. Rialziamoci e ripartiamo, il pacco non è scappato. Io quasi.',
    wrong: 'Questa non è la strada. Lo so io che mi perdo in paese, figurati. Segui la freccia.',
    slow: 'Con calma, eh. Tanto è solo un pacco forse pieno di soldi segnati. Nessuna fretta.',
    open: ['No! Non si apre. Sigillato vuol dire sigillato. Se dentro c’è una torta, la mangeranno i Carabinieri.',
      'Di nuovo? Se lo apri, le impronte sono le tue. E io dirò che non ti conosco.'],
    endPrudente: 'Però hai guidato benissimo. Prudente, preciso… se un giorno dovessi trasportare un altro pacco misterioso, chiamo te. Scherzo. Forse.',
    endSpericolata: 'Hai guidato come se ci inseguissero. Che poi, magari ci inseguivano davvero. La prossima volta però avvisami prima delle curve.',
    endIncubo: 'La prossima volta guido io. Sì, io che mi perdo sul lungomare. Almeno arrivo intera, e senza abbracciare i muri.',
  },
  valeria: {
    intro: ['Fermati un secondo. Ho una storia assurda e mi serve uno che guidi.',
      'Mio cugino, quello delle barche, ha trovato un pacco sigillato sotto una panchina a Piazza Pegli. Nastro nero, sigillo con la stella. Come nei film, ma a Carloforte.',
      'Girano voci sui soldi segnati del furgone al porto. Va portato ai Carabinieri senza aprirlo. Io in scooter in paese faccio solo danni.'],
    toScooter: 'Scooter sul lungomare, vicino al Napoleone. Guidi tu, io dietro a fare la vedetta.',
    mounted: 'Via! Piazza Pegli. E se vedi una macchina grigia che ci segue, dimmelo: mi sento già in un film.',
    toPegli: 'La panchina vicino ai giochi. Io controllo il mare, tu il pacco. Ognuno il suo elemento.',
    atPegli: 'Lì sotto. Prendilo tu: io ho le mani che tremano, mi cade sicuro.',
    picked: 'Ce l’hai. Carabinieri, Via Salvo D’Acquisto. Piano nelle curve, che il pacco non sa nuotare. Io sì, ma non voglio.',
    messages: ['Mio cugino: «Non fermarti». Ma dai.',
      '«Non dire chi te l’ha dato». Tranquillo, non lo dico nemmeno a me stessa.',
      '«Se vi segue una macchina grigia, girate al porto». Al porto ci sono le barche: lì comando io.'],
    atCarabinieri: 'Ok, faccia seria. Tu tieni il pacco, io faccio la testimone credibile. Più o meno.',
    swap: 'Scambio fatto. Questo è più leggero, l’ho sentito subito. E va buttato in mare. In mare! La mia specialità, purtroppo.',
    toSea: 'Diga, vicino all’eliporto. Acqua profonda, niente bagnanti. Perfetto per un segreto.',
    thrown: 'Affondato. Il mare si tiene tutto, anche le cose che non dovrebbe. Questa frase me la segno.',
    toBar: 'Napoleone, caffè. Dopo un tuffo così, anche se l’ha fatto il pacco, ci vuole.',
    bar: ['Siediti qui di fronte. Due caffè, e niente domande dal barista, spero.',
      'Sai cosa mi resta in testa? La faccia del carabiniere. Come se ci aspettasse. Come se sapesse già tutto.'],
    fast: 'Piano! Con questo vento in faccia sembro già una fuggitiva, non serve correre davvero!',
    fastBefore: 'Piano! Il pacco è ancora sotto la panchina: se ci fermano adesso, lo ritira qualcun altro!',
    crash: 'Ahi! Stai bene? Il pacco? Io ho battuto il ginocchio, ma sopravvivo: sono una bagnante, siamo dure.',
    fall: 'Caduti. Bene. Rialzati piano, controlla il pacco, e ripartiamo come se niente fosse.',
    wrong: 'Di qua non si va ai Carabinieri, si va a fare il bagno. Gira, segui la freccia.',
    slow: 'A quest’ora il pacco lo portavo a nuoto. Scherzo. Quasi. Dai, un filo più svelti.',
    open: ['Non aprirlo! Se sono soldi segnati, appena li tocchi sei segnato anche tu.',
      'Ancora? Sei peggio di me con le buste delle patatine. Lascia stare il sigillo.'],
    endPrudente: 'Guida da manuale, complimenti. Se un giorno devo scappare da qualcuno, guidi tu. Era un complimento, giuro.',
    endSpericolata: 'Hai guidato come in una fuga vera. Emozionante, ma il mio cuore ha dato le dimissioni due volte.',
    endIncubo: 'La prossima volta andiamo a nuoto. Almeno in acqua i muri non ci sono.',
  },
  elena: {
    intro: ['Posso chiederti un favore serio? Riguarda un pacco, e preferisco non farlo da sola.',
      'Mio cugino lavora sulle barche: ha trovato un pacco sigillato sotto una panchina a Piazza Pegli. Nastro nero, sigillo con una stella, nessun nome.',
      'Potrebbero essere i soldi segnati di cui si parla al porto. Va consegnato ai Carabinieri, senza aprirlo. Conosco le strade, ma guidare in paese con questa cosa in mano non me la sento.'],
    toScooter: 'Lo scooter è sul lungomare, vicino al Napoleone. Guidi tu, io ti indico la strada: le scorciatoie le conosco tutte.',
    mounted: 'Bene. Piazza Pegli, con calma e senza dare nell’occhio.',
    toPegli: 'La panchina è vicino ai giochi. Arriviamo, scendiamo, lo prendiamo. Semplice, se restiamo tranquilli.',
    atPegli: 'È lì sotto. Prendilo con entrambe le mani, per favore.',
    picked: 'Perfetto. Ora Via Salvo D’Acquisto, dai Carabinieri. Ti guido io: segui il navigatore e respira.',
    messages: ['Mio cugino scrive: «Non fermarti». Non mi piace, ma andiamo avanti.',
      '«Non dire chi te l’ha dato». Non lo diremo. Anche perché non lo sappiamo davvero.',
      '«Se vi segue una macchina grigia, girate al porto». Controlla gli specchietti, io controllo la strada.'],
    atCarabinieri: 'Eccoci. Parlo io, tu resta accanto a me con il pacco. Faccia tranquilla.',
    swap: 'Uno scambio. Il secondo pacco è più leggero e va buttato in mare. Non è la procedura che mi aspettavo, e questo dice molto.',
    toSea: 'Diga, vicino all’eliporto: acqua profonda e poca gente. La scelta è sensata, il motivo resta oscuro.',
    thrown: 'Fatto. Affonda in fretta, come le cose che qualcuno vuole dimenticare.',
    toBar: 'Torniamo al Napoleone. Un caffè seduti, e poi ognuno a casa sua a pensarci su.',
    bar: ['Siediti di fronte, ordino io. Due caffè.',
      'Ho ripercorso tutto mentalmente: panchina, messaggi, scambio, mare. Qualcuno ha preparato questa storia prima di noi.'],
    fast: 'Troppo veloce. In paese si va piano, soprattutto con un pacco sigillato in grembo.',
    fastBefore: 'Troppo veloce. Il pacco non l’abbiamo ancora preso: arriviamoci interi, per favore.',
    crash: 'Fermati un attimo. Stai bene? Controlliamo il pacco e poi ripartiamo piano.',
    fall: 'Siamo a terra. Niente panico: rialziamoci, il pacco è qui, la strada è sempre quella.',
    wrong: 'Direzione sbagliata. La freccia indica di là: fidati, conosco Carloforte palmo a palmo.',
    slow: 'Va bene andare piano, ma così arriviamo domani. Un’andatura normale, ecco.',
    open: ['No. Il sigillo non si tocca: è la prima cosa che guarderebbero.',
      'Insisti? Se lo apri, la storia cambia e non in meglio. Lascialo chiuso.'],
    endPrudente: 'Hai guidato con prudenza dall’inizio alla fine. Grazie: con te mi sono sentita al sicuro, pacco a parte.',
    endSpericolata: 'Qualche curva di troppo, ma siamo arrivati. La prossima volta, un po’ più di calma.',
    endIncubo: 'Diciamolo: la guida è stata la parte più pericolosa della missione. E c’era un pacco misterioso.',
  },
  sara: {
    intro: ['Ehi, tu che sai guidare: mi serve un passaggio. E discrezione. Tanta discrezione.',
      'Mio cugino delle barche ha trovato un pacco sigillato sotto una panchina a Piazza Pegli. Nastro nero, sigillo con la stella. Roba da film, ma vera.',
      'Forse sono i soldi segnati del furgone al porto. Va ai Carabinieri senza aprirlo. Io gli scooter li aggiusto, in paese li guido da schifo.'],
    toScooter: 'Scooter sul lungomare, vicino al Napoleone. L’ho controllato io: freni a posto, benzina c’è. Guidi tu.',
    mounted: 'Si parte. Piazza Pegli. E ascolta il motore: se fa un rumore strano, dimmelo subito.',
    toPegli: 'Panchina vicino ai giochi. Tu prendi il pacco, io tengo d’occhio lo scooter e la strada.',
    atPegli: 'Lì sotto, vedi il nastro nero? Prendilo piano: se dentro c’è qualcosa di fragile, non voglio saperlo.',
    picked: 'Preso. Carabinieri, Via Salvo D’Acquisto. Il pacco in grembo, le mani sul manubrio, la testa sulle spalle.',
    messages: ['Mio cugino: «Non fermarti». Tipico suo, frasi da film e zero spiegazioni.',
      '«Non dire chi te l’ha dato». Ma se non lo so! L’ha trovato lui, mica l’ha ricevuto da qualcuno. O no?',
      '«Se vi segue una macchina grigia, girate al porto». Io le macchine le riconosco dal rumore: se ci seguono, lo sento.'],
    atCarabinieri: 'Eccoci. Tu il pacco, io la faccia innocente. Mi riesce benissimo, di solito.',
    swap: 'Scambiato. Questo pesa la metà, te lo dico da meccanica: dentro non c’è la stessa roba. E va in mare. Mah.',
    toSea: 'Diga, vicino all’eliporto. Lì sotto l’acqua è profonda: affonda e non torna su.',
    thrown: 'Andato. Spero che il mare non ce lo restituisca con la prossima mareggiata.',
    toBar: 'Napoleone. Caffè. E poi controllo lo scooter: dopo una giornata così, se lo merita.',
    bar: ['Siediti di fronte. Due caffè, offro io: hai guidato tu, rischio tuo.',
      'La cosa strana è il peso. Il primo pacco era pieno, il secondo vuoto. Qualcuno ha voluto che sparisse la copia, non l’originale.'],
    fast: 'Ehi, piano! Lo scooter regge, il pacco regge, io un po’ meno!',
    fastBefore: 'Ehi, piano! Lo scooter regge, io un po’ meno. E il pacco dobbiamo ancora prenderlo!',
    crash: 'Ahi! Fermo, controllo tutto: tu, io, pacco, scooter. In ordine di costo di riparazione.',
    fall: 'Caduti. Succede. Rialziamoci, raddrizzo lo specchietto e ripartiamo.',
    wrong: 'Di là non ci sono i Carabinieri, c’è il giro panoramico. Segui la freccia, dai.',
    slow: 'Lo scooter ha anche la seconda, sai? Usala, che il pacco non si offende.',
    open: ['Non si apre. Se dentro c’è un congegno, lo voglio sapere da lontano. Dai Carabinieri, per esempio.',
      'Ancora col sigillo? Le mani sul manubrio, meccanico onorario.'],
    endPrudente: 'Guida pulita, frenate dolci: lo scooter ti ringrazia, io pure. Se vuoi, ti insegno a cambiare la candela.',
    endSpericolata: 'Hai guidato allegro, eh. Lo scooter è sopravvissuto, io quasi. La prossima volta curve più larghe.',
    endIncubo: 'Domani passo in officina a controllare tutto: freni, specchietti e la mia fiducia in te alla guida.',
  },
};
export const voiceOf = (id: string): Voice => VOICES[id] ?? VOICES.lisanna;
/** the speeding line only mentions the package in her lap once it has been picked up */
export const fastLine = (v: Voice, carrying: string): string => carrying === 'none' ? v.fastBefore : v.fast;
/**
 * A seat's hip point in the world, from the vehicle's centre and full attitude
 * (euler pitch/yaw/roll as car/model.ts place(): rotation.set(pitch, yaw, -roll)).
 * Gluing her by heading alone left her upright and offset in turns (Andrea's photo).
 */
export function seatWorld(centre: { x: number; y: number; z: number }, yaw: number, pitch: number, roll: number,
  seat: readonly [number, number, number]): { x: number; y: number; z: number } {
  const v = new THREE.Vector3(seat[0], seat[1], seat[2])
    .applyEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
  return { x: centre.x + v.x, y: centre.y + v.y, z: centre.z + v.z };
}

export type M2Phase = 'idle' | 'approach' | 'dialog' | 'toScooter' | 'toPegli' | 'toCarabinieri'
  | 'swap' | 'toSea' | 'throw' | 'toBar' | 'barSit' | 'done';
const OBJECTIVES: Partial<Record<M2Phase, { x: number; z: number; label: string }>> = {
  toScooter: { ...M2.scooter, label: 'Vai a prendere lo scooter con lei' },
  toPegli: { ...M2.pegli, label: 'Vai a Piazza Pegli e prendi il pacco (E)' },
  toCarabinieri: { ...M2.carabinieri, label: 'Porta il pacco ai Carabinieri' },
  toSea: { ...M2.sea, label: 'Vai alla diga, vicino all’eliporto' },
  throw: { ...M2.sea, label: 'Butta il pacco in mare (E)' },
  toBar: { ...M2.bar, label: 'Vai al Bar Napoleone' },
  barSit: { ...M2.bar, label: 'Siediti al tavolo con lei (E)' },
};
/** phones have no E key: the objective pill itself is tapped to interact */
export function objectiveLabel(label: string, touch: boolean): string {
  return touch ? label.replace(' (E)', ' — tocca qui') : label;
}

export interface M2Deps {
  scene: THREE.Scene;
  heightAt: (x: number, z: number) => number;
  safeSpot: (x: number, z: number) => { x: number; z: number } | null;
  collide?: (x: number, z: number, px: number, pz: number) => [number, number];
  player: () => { x: number; y: number; z: number; yaw: number; fly: boolean; dead: boolean;
    driving: boolean; seated?: boolean; kind: string; speed: number; carX: number; carY: number; carZ: number; carYaw: number;
    carPitch: number; carRoll: number; carSeat: [number, number, number] | null };
  free: () => boolean;
  firstDone: () => boolean;
  /** the eleven real companions, as they are in the world right now */
  companions: () => MissionNpc[];
  /** reserve her for this player (main.ts: server-arbitrated); false = somebody else has her */
  reserve: (npc: MissionNpc, spot: { x: number; z: number }) => Promise<boolean>;
  /** mission over/deferred: she stays where she is and resumes her routine */
  release: (npc: MissionNpc) => void;
  /** local copy, only for the Carabiniere officer (not a companion) */
  makeNpc: (persona: NpcPersona) => LocalNpc;
  profileName: () => string;
  say: (msg: string, npcName: string) => void;
  navigate: (x: number, z: number, name: string) => void;
  clearNav?: () => void;
  /** open a gap in the fence colliders at the station gate */
  carveGate?: (x: number, z: number, r: number) => void;
  sitAt: (x: number, z: number, heading: number) => void;
  touch: boolean;
  force?: boolean;
  onDialogChange?: (open: boolean, backToGame?: boolean) => void;
}

function canvasTex(draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, w = 256, h = 256) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/** the sealed evidence package (dark tape, red star seal) and the lighter copy (pale tape, no seal) */
export function makePackage(copy: boolean): THREE.Group {
  const g = new THREE.Group(); g.name = copy ? 'm2-package-copy' : 'm2-package';
  const paper = new THREE.MeshStandardMaterial({ color: copy ? 0xe6d3a8 : 0xd09a55, roughness: 0.9 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.38, 0.42), paper);
  box.castShadow = true; g.add(box);
  const tapeMat = new THREE.MeshStandardMaterial({ color: copy ? 0xe8e2d2 : 0x1c1c22, roughness: 0.6 });
  for (const [w, d, x, z] of [[0.59, 0.11, 0, 0], [0.11, 0.43, 0, 0]] as const) {
    const tape = new THREE.Mesh(new THREE.BoxGeometry(w, 0.392, d), tapeMat);
    tape.position.set(x, 0, z); g.add(tape);
  }
  if (!copy) {
    const sealTex = canvasTex((c) => {
      c.fillStyle = '#8e1f1f'; c.beginPath(); c.arc(128, 128, 110, 0, 7); c.fill();
      c.fillStyle = '#f3d27a'; c.font = 'bold 130px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('★', 128, 138);
    });
    const seal = new THREE.Mesh(new THREE.CircleGeometry(0.11, 24),
      new THREE.MeshStandardMaterial({ map: sealTex, transparent: true, roughness: 0.5 }));
    seal.rotation.x = -Math.PI / 2; seal.position.y = 0.197; g.add(seal);
  }
  return g;
}
/** procedural Carabinieri sign: pole, blue board, white lettering and star */
export function makeCarabinieriSign(): THREE.Group {
  const g = new THREE.Group(); g.name = 'm2-carabinieri-sign';
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.6, 10),
    new THREE.MeshStandardMaterial({ color: 0x5a6068, roughness: 0.5, metalness: 0.6 }));
  pole.position.y = 1.3; g.add(pole);
  const tex = canvasTex((c, w, h) => {
    c.fillStyle = '#123a6d'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#fff'; c.lineWidth = 8; c.strokeRect(10, 10, w - 20, h - 20);
    c.fillStyle = '#fff'; c.textAlign = 'center';
    c.font = 'bold 64px system-ui'; c.fillText('★', w / 2, 78);
    c.font = 'bold 52px system-ui'; c.fillText('CARABINIERI', w / 2, 150);
    c.font = '28px system-ui'; c.fillText('Stazione di Carloforte', w / 2, 196);
  }, 512, 256);
  const board = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.15, 0.06),
    [0, 0, 0, 0, 1, 1].map((f) => f
      ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 })
      : new THREE.MeshStandardMaterial({ color: 0x123a6d, roughness: 0.6 })));
  board.position.y = 2.55; board.castShadow = true; g.add(board);
  return g;
}
/** officer's peaked cap with red band, worn over the character model */
export function makeCap(): THREE.Group {
  const g = new THREE.Group(); g.name = 'm2-officer-cap';
  const dark = new THREE.MeshStandardMaterial({ color: 0x16283f, roughness: 0.8 });
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.16, 0.11, 20), dark);
  top.position.y = 0.05; g.add(top);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.163, 0.163, 0.035, 20),
    new THREE.MeshStandardMaterial({ color: 0xa51f2d, roughness: 0.7 }));
  band.position.y = 0.005; g.add(band);
  const peak = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.015, 20, 1, false, -0.9, 1.8),
    new THREE.MeshStandardMaterial({ color: 0x0c0c10, roughness: 0.35 }));
  peak.position.set(0, -0.01, -0.1); peak.rotation.y = Math.PI; g.add(peak);
  return g;
}
/** the station fence gate: two posts and a mesh panel, swung open */
export function makeGate(): THREE.Group {
  const g = new THREE.Group(); g.name = 'm2-gate';
  const iron = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.45, metalness: 0.6 });
  for (const dz of [-1.1, 1.1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.9, 10), iron);
    post.position.set(0, 0.95, dz); post.castShadow = true; g.add(post);
  }
  const panel = new THREE.Group(); panel.position.set(0, 0, -1.1); panel.rotation.y = -1.9;   // swung open, inside
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 2.2), iron);
  frame.position.set(0, 1.75, 1.1); panel.add(frame);
  const frame2 = frame.clone(); frame2.position.y = 0.25; panel.add(frame2);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.5),
    new THREE.MeshStandardMaterial({ color: 0x9aa4ae, transparent: true, opacity: 0.35, side: THREE.DoubleSide, roughness: 0.4, metalness: 0.5 }));
  mesh.rotation.y = Math.PI / 2; mesh.position.set(0, 1.0, 1.1); panel.add(mesh);
  g.add(panel);
  return g;
}
/** the finale café set, matching the Napoleone dehors furniture */
export function makeCafeSet(table: [number, number], chairs: [number, number][], y: number): THREE.Group {
  const g = new THREE.Group(); g.name = 'm2-cafe-set';
  const wood = new THREE.MeshStandardMaterial({ color: 0xb98a56, roughness: 0.7 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x3c4148, roughness: 0.45, metalness: 0.6 });
  const meshGrey = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.6, metalness: 0.3 });
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.035, 26), wood);
  top.position.set(table[0], y + 0.75, table[1]); top.castShadow = true; g.add(top);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.72, 10), iron);
  leg.position.set(table[0], y + 0.37, table[1]); g.add(leg);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.29, 0.03, 20), iron);
  base.position.set(table[0], y + 0.015, table[1]); g.add(base);
  for (const [cx, cz] of chairs) {
    const chair = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.03, 0.44), meshGrey);
    seat.position.y = 0.45; seat.castShadow = true; chair.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.44, 0.025), meshGrey);
    back.position.set(0, 0.72, 0.21); chair.add(back);
    for (const [lx, lz] of [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]] as const) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.45, 8), iron);
      l.position.set(lx, 0.225, lz); chair.add(l);
    }
    chair.position.set(cx, y, cz);
    chair.rotation.y = Math.atan2(-(table[0] - cx), -(table[1] - cz));   // back away from the table
    g.add(chair);
  }
  return g;
}
function makeCup(): THREE.Group {
  const g = new THREE.Group();
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.06, 18),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 }));
  cup.position.y = 0.03; g.add(cup);
  const coffee = new THREE.Mesh(new THREE.CircleGeometry(0.04, 18),
    new THREE.MeshStandardMaterial({ color: 0x3a2113, roughness: 0.25 }));
  coffee.rotation.x = -Math.PI / 2; coffee.position.y = 0.062; g.add(coffee);
  const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.05, 0.012, 18),
    new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.35 }));
  saucer.position.y = 0.006; g.add(saucer);
  return g;
}

export class Mission2 {
  private phase: M2Phase = 'idle';
  private waitT = 0;
  private cooldownUntil = 0;
  private npc: MissionNpc | null = null;
  private granted = false;
  private candidates: NpcPersona[] = [];
  private spotAnchor = { x: 0, z: 0 };
  private renewT = 0;
  private officer: LocalNpc | null = null;
  private spot: { x: number; z: number } | null = null;
  private approachT = 0;
  private readonly panel: HTMLDivElement;
  private readonly hud: HTMLDivElement;
  private readonly hudTextEl: HTMLSpanElement;
  private readonly hudArrow: HTMLSpanElement;
  private readonly hudDist: HTMLSpanElement;
  private readonly hudOpen: HTMLButtonElement;
  private readonly pkg = makePackage(false);
  private readonly pkgCopy = makePackage(true);
  private readonly sign = makeCarabinieriSign();
  private readonly cupA = makeCup();
  private readonly cupB = makeCup();
  private cafeSet: THREE.Group | null = null;
  private carrying: 'none' | 'evidence' | 'copy' = 'none';
  private mounted = false;
  private score: DriveScore = { fast: 0, crashes: 0, falls: 0, wrong: 0, opened: 0 };
  private prevSpeed = 0;
  private reactCool = 0;
  private msgIdx = 0;
  private bestDist = Infinity;
  private wrongT = 0;
  private slowT = 0;
  private stageT = 0;
  private seq: { at: number; fn: () => void }[] = [];
  private throwAnim: { t: number; from: THREE.Vector3 } | null = null;
  private splash: THREE.Group | null = null;
  private splashT = 0;
  private startedAt = 0;
  private replayArmed = false;
  private playerSeatedAtBar = false;
  /** dev/screenshot time scale: substeps keep brain dt caps honest on slow headless frames */
  timeScale = 1;
  private pegliSaid = false;
  private officerWalk: { x: number; z: number; then?: () => void }[] = [];
  private officerCarrying: 'none' | 'evidence' | 'copy' = 'none';
  private gateOpened = false;

  constructor(private d: M2Deps) {
    this.pkg.visible = this.pkgCopy.visible = false;
    this.cupA.visible = this.cupB.visible = false;
    d.scene.add(this.pkg, this.pkgCopy, this.cupA, this.cupB);
    const sy = d.heightAt(M2.carabinieri.x + 2.4, M2.carabinieri.z + 2.4);
    this.sign.position.set(M2.carabinieri.x + 2.4, Math.max(sy, 0.5), M2.carabinieri.z + 2.4);   // north of the officer, clear of the name labels
    this.sign.rotation.y = -Math.PI / 2;   // board faces the road to the west
    d.scene.add(this.sign);
    this.panel = document.createElement('div');
    this.panel.id = 'm2-panel'; this.panel.className = 'fly-panel'; this.panel.hidden = true;
    document.body.appendChild(this.panel);
    this.hud = document.createElement('div');
    this.hud.id = 'm2-hud'; this.hud.className = 'fly-hud'; this.hud.hidden = true;
    // Built once, updated in place, like the flight HUD: rewriting innerHTML as the
    // distance/arrow changed destroyed the open button between touchstart and
    // touchend, so taps on it never landed.
    this.hudTextEl = document.createElement('span');
    this.hudArrow = document.createElement('span');
    this.hudArrow.className = 'fly-arrow'; this.hudArrow.textContent = '➤';
    this.hudDist = document.createElement('span');
    this.hudOpen = document.createElement('button');
    this.hudOpen.id = 'm2-open'; this.hudOpen.type = 'button'; this.hudOpen.hidden = true;
    this.hudOpen.addEventListener('click', (e) => { e.stopPropagation(); this.tryOpen(); });
    this.hud.append(this.hudTextEl, this.hudArrow, this.hudDist, this.hudOpen);
    document.body.appendChild(this.hud);
    this.hud.addEventListener('click', () => this.interact());   // touch: tap the objective pill
    addEventListener('keydown', (e) => {
      if (this.phase === 'idle' || this.phase === 'done') return;
      if (e.code === 'KeyE') this.interact();
      if (e.code === 'KeyO') this.tryOpen();
    });
  }

  get active() { return this.phase !== 'idle' && this.phase !== 'done'; }
  get dialogOpen() { return !this.panel.hidden; }
  get state() {
    return { phase: this.phase, npc: this.npc?.persona.name ?? null, carrying: this.carrying,
      mounted: this.mounted, score: { ...this.score }, rating: driveRating(this.score),
      done: mission2Done(this.d.profileName()), objective: OBJECTIVES[this.phase]?.label ?? null,
      pkgVisible: this.pkg.visible, copyVisible: this.pkgCopy.visible,
      npcPos: this.npc ? { x: this.npc.brain.x, z: this.npc.brain.z } : null,
      npcSitting: !!this.npc?.brain.sitting, npcBarPhase: this.npc?.brain.barPhase ?? null, granted: this.granted,
      npcDist: this.npc ? Math.round(Math.hypot(this.npc.brain.x - this.d.player().x, this.npc.brain.z - this.d.player().z)) : null,
      officerPos: this.officer ? { x: this.officer.brain.x, z: this.officer.brain.z } : null,
      officerCarrying: this.officerCarrying, officerWalk: this.officerWalk.map((w) => ({ x: w.x, z: w.z })), gateOpened: this.gateOpened,
      playerSeatedAtBar: this.playerSeatedAtBar, rideSeat: this.npc?.brain.rideSeat ?? null };
  }
  /** admin replay, like the flight mission */
  replay() { this.replayArmed = true; this.waitT = 0; return true; }
  cancel() {
    if (!this.active) return;
    this.closePanel(false); this.hud.hidden = true;
    saveMission2NextAsk(this.d.profileName(), Date.now() + M2_LATER_MS);
    this.resetProps(); this.phase = 'idle'; this.leave();
  }
  /** dev/screenshot hook: jump to a stage with everything in place */
  gotoStage(phase: M2Phase) {
    // dev/screenshot hook only: reserve the nearest real companion and stage her here
    const p = this.d.player();
    const persona = missionCandidates(this.companionStates(), p)[0] ?? NPC_PERSONAS[0];
    this.npc = this.d.companions().find((c) => c.persona.id === persona.id) ?? null;
    if (this.npc) void this.d.reserve(this.npc, { x: p.x + 2, z: p.z + 1 }).then((ok) => { this.granted = ok; });
    this.startedAt = performance.now() / 1000;
    if (phase === 'dialog') { this.propose(); }
    else this.setPhase(phase);
    if (this.npc) { this.npc.brain.x = p.x + 2; this.npc.brain.z = p.z + 1; }
  }
  private companionStates() {
    return this.d.companions().map((c) => ({ id: c.persona.id, x: c.brain.x, z: c.brain.z,
      dead: c.brain.dead, mode: c.brain.mode, vehicle: c.brain.vehicle, eligible: c.brain.missionEligible }));
  }
  private releaseNpc() {
    if (this.npc && this.granted) this.d.release(this.npc);
    this.granted = false;
  }
  private ensureOfficer() {
    if (this.officer) return this.officer;
    // a light blue-grey tint: the old dark one multiplied the suit to a silhouette
    const persona: NpcPersona = { ...NPC_PERSONAS[3], id: 'carabiniere', name: 'Carabiniere', character: 'manager', tint: 0xa9bedd };
    this.officer = this.d.makeNpc(persona);
    const cap = makeCap(); cap.position.y = 1.78; this.officer.root.add(cap);
    // red trouser stripe + chest badge + white belt, so he reads as uniform at a glance
    const red = new THREE.MeshStandardMaterial({ color: 0xc22430, roughness: 0.6, emissive: 0x40060a });
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.85, 0.035), red);
    stripe.position.set(0.17, 0.48, 0); this.officer.root.add(stripe);
    const stripe2 = stripe.clone(); stripe2.position.x = -0.17; this.officer.root.add(stripe2);
    const badge = new THREE.Mesh(new THREE.CircleGeometry(0.055, 16),
      new THREE.MeshStandardMaterial({ color: 0xf3d27a, roughness: 0.3, metalness: 0.7, emissive: 0x332200 }));
    badge.position.set(0.13, 1.38, -0.21); badge.rotation.y = Math.PI; this.officer.root.add(badge);
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.22, 0.07, 16),
      new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 }));
    belt.position.y = 1.02; this.officer.root.add(belt);
    // he waits inside the fence; the gate in it stands open (visual + collider gap)
    this.officer.brain.x = M2.officerInside.x; this.officer.brain.z = M2.officerInside.z;
    this.officer.brain.mode = 'stop'; this.officer.brain.heading = Math.PI / 2;   // facing the road
    if (!this.gateOpened) {
      this.gateOpened = true;
      const gate = makeGate();
      gate.position.set(M2.gate.x, Math.max(this.d.heightAt(M2.gate.x, M2.gate.z), 0.5), M2.gate.z);
      this.d.scene.add(gate);
      this.d.carveGate?.(M2.gate.x, M2.gate.z, 1.5);
    }
    this.officer.root.visible = true;
    return this.officer;
  }
  private voice() { return voiceOf(this.npc?.persona.id ?? 'lisanna'); }
  private say(msg: string) { this.d.say(msg, this.npc?.persona.name ?? 'Lisanna'); this.npc?.say(msg); }
  private officerSay(msg: string) { this.d.say(msg, 'Carabiniere'); this.officer?.say(msg); }
  private openPanel(html: string) {
    this.panel.innerHTML = html;
    if (this.panel.hidden) this.d.onDialogChange?.(true);
    this.panel.hidden = false;
    this.panel.querySelector('[data-m2="start"]')?.addEventListener('click', () => this.accept());
    this.panel.querySelector('[data-m2="later"]')?.addEventListener('click', () => this.later());
    this.panel.querySelector('[data-m2="close"]')?.addEventListener('click', () => this.closePanel());
  }
  private closePanel(backToGame = true) {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    this.d.onDialogChange?.(false, backToGame);
  }
  private resetProps() {
    this.pkg.visible = this.pkgCopy.visible = false;
    this.cupA.visible = this.cupB.visible = false;
    if (this.cafeSet) this.cafeSet.visible = false;
    this.carrying = 'none'; this.mounted = false; this.seq = []; this.throwAnim = null;
    this.officerWalk = []; this.officerCarrying = 'none';
    if (this.npc) { this.npc.brain.scooterPassenger = false; this.npc.brain.rideSeat = null; }
  }
  /** deferred/cancelled: she stays where she is and resumes her routine (#313) */
  private leave() { this.releaseNpc(); }
  private later() {
    this.closePanel();
    saveMission2NextAsk(this.d.profileName(), Date.now() + M2_LATER_MS);
    this.phase = 'idle'; this.waitT = 0; this.leave();
  }
  private accept() {
    this.closePanel();
    this.startedAt = performance.now() / 1000;
    this.score = { fast: 0, crashes: 0, falls: 0, wrong: 0, opened: 0 };
    this.say(this.voice().toScooter);
    this.setPhase('toScooter');
  }
  private setPhase(phase: M2Phase) {
    this.phase = phase; this.stageT = 0; this.pegliSaid = false; this.bestDist = Infinity; this.wrongT = 0; this.slowT = 0;
    const obj = OBJECTIVES[phase];
    if (obj && phase !== 'barSit' && phase !== 'throw') this.d.navigate(obj.x, obj.z, obj.label);
    // arrived: the navigator card and its pin step aside for the scene itself
    if (phase === 'swap' || phase === 'throw' || phase === 'barSit') this.d.clearNav?.();
    if (phase === 'toPegli') {
      this.pkg.position.set(M2.pegli.x, this.d.heightAt(M2.pegli.x, M2.pegli.z) + 0.18, M2.pegli.z);
      this.pkg.rotation.y = 0.6; this.pkg.visible = true;
    }
    if (phase === 'toCarabinieri') { this.msgIdx = 0; this.carrying = 'evidence'; this.ensureOfficer(); }
    if (phase === 'toSea' || phase === 'throw') this.carrying = 'copy';
    if (phase === 'swap') this.swapSequence();
    if (phase === 'barSit') this.barSequence();
    this.hud.hidden = !obj;
  }
  private after(sec: number, fn: () => void) { this.seq.push({ at: this.stageT + sec, fn }); }

  private propose() {
    const v = this.voice(), name = this.npc!.persona.name;
    this.phase = 'dialog';
    this.openPanel(`<h3>${name} — seconda missione</h3>` +
      v.intro.map((l) => `<p>«${l}»</p>`).join('') +
      `<p>«Mi accompagni? Guidi tu lo scooter, io salgo dietro. Prima a Piazza Pegli a prendere il pacco, poi dai Carabinieri in Via Salvo D’Acquisto.»</p>` +
      `<div class="row"><button data-m2="start">🛵 Andiamo</button><button data-m2="later" class="later">Più tardi</button></div>`);
    this.say(v.intro[0]);
  }

  private swapSequence() {
    const v = this.voice();
    this.ensureOfficer();
    const p = this.d.player();
    // he comes out through the gate to the player, always west of the fence and
    // near the gate, wherever exactly the player stopped
    const front = { x: Math.min(p.x - 1.7, M2.gate.x - 2.4),
      z: Math.max(M2.gate.z - 3, Math.min(M2.gate.z + 3, p.z)) };
    this.officerSay('Un momento, vengo io.');
    this.officerWalk = [
      { x: M2.gate.x, z: M2.gate.z },
      { x: front.x, z: front.z, then: () => {
        this.officerSay('Buongiorno. Cosa avete lì?');
        this.after(2.5, () => this.say('Un pacco trovato sotto una panchina a Piazza Pegli. Sigillato, non l’abbiamo aperto. Pensavamo… ai soldi del porto.'));
        this.after(6, () => {
          this.officerSay('Datelo a me.');
          this.after(1.4, () => {
          this.carrying = 'none'; this.officerCarrying = 'evidence';   // he takes it, visibly
          this.officerSay('Aspetta un attimo.');
          this.officerWalk = [
            { x: M2.gate.x, z: M2.gate.z },
            { x: M2.officerInside.x, z: M2.officerInside.z, then: () => {
              this.officerCarrying = 'none'; this.pkg.visible = false;   // left inside
              this.after(4, () => {
                this.officerCarrying = 'copy'; this.pkgCopy.visible = true;   // back with the other one
                const p2 = this.d.player();
                const front2 = { x: Math.min(p2.x - 1.7, M2.gate.x - 2.4),
                  z: Math.max(M2.gate.z - 3, Math.min(M2.gate.z + 3, p2.z)) };
                this.officerWalk = [
                  { x: M2.gate.x, z: M2.gate.z },
                  { x: front2.x, z: front2.z, then: () => {
                    this.officerSay('Questo non è quello che stavamo aspettando.');
                    this.after(2.5, () => {
                      this.officerCarrying = 'none'; this.carrying = 'copy';   // handed over
                      this.officerSay('Prendete questo. Buttatelo in mare vicino all’eliporto. Nessuno deve vederlo galleggiare.');
                    });
                    this.after(6, () => {
                      this.officerWalk = [{ x: M2.gate.x, z: M2.gate.z }, { x: M2.officerInside.x, z: M2.officerInside.z }];
                      this.say(v.swap); this.say(v.toSea); this.setPhase('toSea');
                    });
                  } },
                ];
              });
            } },
          ];
          });
        });
      } },
    ];
  }
  private barSequence() {
    const bar = NPC_BARS.find((b) => b.id === 'napoleone')!;
    if (this.npc) this.npc.brain.startBar(bar, 0, '', 600);
    const y = this.d.heightAt(bar.table[0], bar.table[1]);
    // on the round table top (0.74 m over the pavement), a touch oversized so the coffee reads
    this.cupA.scale.setScalar(1.6); this.cupB.scale.setScalar(1.6);
    this.cupA.position.set(bar.table[0] - 0.2, y + 0.76, bar.table[1] - 0.05);
    this.cupB.position.set(bar.table[0] + 0.2, y + 0.76, bar.table[1] + 0.12);
    this.cupA.visible = this.cupB.visible = true;
    // their own table and chairs, matching the dehors set: the finale is seated at
    // something even where the Napoleone model has not streamed in
    if (!this.cafeSet) {
      this.cafeSet = makeCafeSet(bar.table, bar.chairs, y);
      this.d.scene.add(this.cafeSet);
    }
    this.cafeSet.visible = true;
    this.say(this.voice().bar[0]);
  }
  private complete() {
    const rating = driveRating(this.score);
    saveMission2Done(this.d.profileName(), rating);
    this.phase = 'done'; this.hud.hidden = true;
    const v = this.voice(), name = this.npc?.persona.name ?? 'Lisanna';
    const mins = Math.max(1, Math.round((performance.now() / 1000 - this.startedAt) / 60));
    const end = rating === 'prudente' ? v.endPrudente : rating === 'spericolata' ? v.endSpericolata : v.endIncubo;
    this.openPanel(`<h3>${name}</h3><p>«${v.bar[1]}»</p><p>«${end}»</p>` +
      `<p><b>Seconda missione completata</b> in circa ${mins} min · guida ${rating}. La prossima volta, magari, un fenicottero alle saline.</p>` +
      `<div class="row"><button data-m2="close">☕ Grazie!</button></div>`);
    this.say(`Seconda missione completata. ${end}`);
    this.panel.querySelector('[data-m2="close"]')?.addEventListener('click', () => this.releaseNpc());
  }

  /** E near an objective: pick the package, throw it, sit at the bar */
  interact(): boolean {
    const p = this.d.player();
    if (this.phase === 'toPegli' && !p.driving && Math.hypot(p.x - M2.pegli.x, p.z - M2.pegli.z) < 4) {
      this.carrying = 'evidence';
      this.say(this.voice().picked);
      this.setPhase('toCarabinieri');
      return true;
    } else if (this.phase === 'throw' && !p.driving && Math.hypot(p.x - M2.sea.x, p.z - M2.sea.z) < 14) {
      this.throwPackage();
      return true;
    } else if (this.phase === 'barSit' && !p.driving) {
      const bar = NPC_BARS.find((b) => b.id === 'napoleone')!;
      const [cx, cz] = bar.chairs[1];
      if (Math.hypot(p.x - cx, p.z - cz) < 5) {
        const heading = Math.atan2(-(bar.table[0] - cx), -(bar.table[1] - cz));
        this.d.sitAt(cx, cz, heading);
        this.playerSeatedAtBar = true;   // completion waits for her to be seated too (stageLogic)
        this.hud.hidden = true;
        return true;
      }
    }
    return false;
  }
  tryOpen() {
    if (this.carrying === 'none') return;
    const lines = this.voice().open;
    this.say(lines[Math.min(this.score.opened, lines.length - 1)]);
    this.score.opened++;
  }
  private throwPackage() {
    const p = this.d.player();
    this.throwAnim = { t: 0, from: new THREE.Vector3(p.x, p.y - 0.4, p.z) };
    this.carrying = 'none';
    this.pkgCopy.visible = true;
  }
  private makeSplash(x: number, z: number) {
    const g = new THREE.Group(); g.name = 'm2-splash';
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.45 + i * 0.55, 0.68 + i * 0.55, 32),
        new THREE.MeshBasicMaterial({ color: 0xdff4ff, transparent: true, opacity: 0.85 - i * 0.16, side: THREE.DoubleSide, depthWrite: false, depthTest: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06 + i * 0.01; g.add(ring);
    }
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.55, 1.5, 14, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xeaf7ff, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false, depthTest: false }));
    column.position.y = 0.75; g.add(column);
    const drops = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(
        Array.from({ length: 160 }, () => [(Math.random() - 0.5) * 1.7, Math.random() * 1.9, (Math.random() - 0.5) * 1.7]).flat(), 3)),
      new THREE.PointsMaterial({ color: 0xeaf7ff, size: 0.13, transparent: true, opacity: 0.95, depthTest: false }));
    g.add(drops);
    g.position.set(x, 0.22, z);
    g.renderOrder = 10;
    this.d.scene.add(g);
    this.splash = g; this.splashT = 0;
  }

  private walkTo(target: { x: number; z: number }, dt: number, pace = 3.6): boolean {
    const b = this.npc!.brain;
    const dx = target.x - b.x, dz = target.z - b.z, d = Math.hypot(dx, dz);
    if (d < 0.4) { b.speed = 0; return true; }
    b.mode = 'manual'; b.heading = Math.atan2(-dx, -dz); b.speed = pace;
    const step = Math.min(d, pace * dt), px = b.x, pz = b.z;
    let nx = b.x + dx / d * step, nz = b.z + dz / d * step;
    if (this.d.collide) [nx, nz] = this.d.collide(nx, nz, px, pz);
    b.x = nx; b.z = nz;
    return Math.hypot(target.x - b.x, target.z - b.z) < 0.4;
  }
  /** #313: nearest eligible companion already within 50 m, reserved, walks over from
   *  wherever she is. Nobody in range: nobody appears, the mission keeps waiting. */
  private approach(): boolean {
    const p = this.d.player();
    this.candidates = missionCandidates(this.companionStates(), p);
    if (!this.candidates.length) return false;   // nobody within 50 m: keep waiting, retry in a couple of seconds
    const spot = frontSpot(p, this.d.safeSpot);
    if (!spot) { this.cooldownUntil = Date.now() + 15_000; return false; }
    this.spot = spot; this.spotAnchor = { x: p.x, z: p.z };
    this.phase = 'approach'; this.approachT = 0; this.renewT = 0;
    this.tryCandidate();
    return true;
  }
  private tryCandidate() {
    const persona = this.candidates.shift();
    const npc = persona ? this.d.companions().find((c) => c.persona.id === persona.id) : undefined;
    if (!persona || !npc || !this.spot) { this.failWaiting(20_000); return; }
    this.npc = npc; this.granted = false;
    void this.d.reserve(npc, this.spot).then((ok) => {
      if (this.phase !== 'approach' || this.npc !== npc) { if (ok) this.d.release(npc); return; }
      if (ok) { this.granted = true; this.approachT = 0; }
      else this.tryCandidate();
    });
  }
  private failWaiting(cooldownMs: number) {
    this.releaseNpc();
    this.phase = 'idle'; this.waitT = 0;
    this.cooldownUntil = Date.now() + cooldownMs;
  }

  private reactions(dt: number) {
    const p = this.d.player();
    this.reactCool -= dt;
    if (p.driving && this.mounted) {
      const kmh = Math.abs(p.speed) * 3.6;
      if (kmh > 55 && this.reactCool <= 0) { this.score.fast++; this.say(fastLine(this.voice(), this.carrying)); this.reactCool = 14; }
      if (this.prevSpeed - Math.abs(p.speed) > 6 && Math.abs(this.prevSpeed) > 7 && this.reactCool <= 0) {
        this.score.crashes++; this.say(this.voice().crash); this.reactCool = 10;
      }
      if (kmh < 6 && this.stageT > 20) { this.slowT += dt; if (this.slowT > 35 && this.reactCool <= 0) { this.say(this.voice().slow); this.reactCool = 30; this.slowT = 0; } }
      else this.slowT = 0;
    }
    this.prevSpeed = p.speed;
    const obj = OBJECTIVES[this.phase];
    if (obj && p.driving) {
      const dist = Math.hypot(p.x - obj.x, p.z - obj.z);
      if (dist < this.bestDist) { this.bestDist = dist; this.wrongT = 0; }
      else if (dist > this.bestDist + 90 && dist > 140) {
        this.wrongT += dt;
        if (this.wrongT > 6 && this.reactCool <= 0) { this.score.wrong++; this.say(this.voice().wrong); this.reactCool = 20; this.bestDist = dist; this.wrongT = 0; }
      }
    }
  }

  update(dt: number) {
    const total = dt * Math.max(1, Math.min(20, this.timeScale));
    const steps = Math.max(1, Math.ceil(total / 0.05));
    for (let i = 0; i < steps; i++) this.step(total / steps);
  }
  private step(dt: number) {
    const p = this.d.player();
    this.stageT += dt;
    for (const s of this.seq.filter((x) => this.stageT >= x.at)) { this.seq.splice(this.seq.indexOf(s), 1); s.fn(); }
    // step him whether drawn or not: MuseNpc.update hides the root beyond 220 m,
    // and gating on root.visible froze him forever once hidden on the way here —
    // he said "Un momento, vengo io" and never came (Andrea, 19 Dec 2026)
    if (this.officer) {
      const b = this.officer.brain, target = this.officerWalk[0];
      if (target) {
        const dx = target.x - b.x, dz = target.z - b.z, d = Math.hypot(dx, dz);
        b.mode = 'manual'; b.heading = Math.atan2(-dx, -dz); b.speed = 1.7;
        if (d < 0.35) { this.officerWalk.shift(); b.speed = 0; target.then?.(); }
        else { const step = Math.min(d, 1.7 * dt); b.x += dx / d * step; b.z += dz / d * step; }
      } else b.speed = 0;
      this.officer.update(dt, p.x, p.z, true);
      // the package in his hands, in front of him
      const held = this.officerCarrying === 'evidence' ? this.pkg : this.officerCarrying === 'copy' ? this.pkgCopy : null;
      if (held) {
        held.visible = true;
        const fx = -Math.sin(b.heading), fz = -Math.cos(b.heading);
        held.position.set(b.x + fx * 0.45, this.d.heightAt(b.x, b.z) + 1.05, b.z + fz * 0.45);
        held.rotation.set(0, b.heading, 0);
      }
    }
    if (this.granted && this.npc && this.phase !== 'idle' && this.phase !== 'done') {
      this.renewT += dt;
      if (this.renewT > 25) { this.renewT = 0; void this.d.reserve(this.npc, this.spot ?? p); }
      // she was taken from us mid-mission (shot at, died): back to waiting, no hard fail
      if (!this.npc.brain.missionOwner || this.npc.brain.dead) {
        this.closePanel(false); this.hud.hidden = true; this.resetProps();
        this.granted = false; this.phase = 'idle'; this.waitT = 0;
        this.cooldownUntil = Date.now() + 60_000;
        return;
      }
    }

    // thrown package: parabola to the water, splash, sink
    if (this.throwAnim) {
      const a = this.throwAnim; a.t += dt / 1.15;
      const t = Math.min(1, a.t);
      this.pkgCopy.position.set(
        a.from.x + (M2.seaDrop.x - a.from.x) * t,
        a.from.y + (0.1 - a.from.y) * t + Math.sin(t * Math.PI) * 2.2,
        a.from.z + (M2.seaDrop.z - a.from.z) * t);
      this.pkgCopy.rotation.x += dt * 5; this.pkgCopy.rotation.z += dt * 3;
      if (a.t >= 1) {
        this.throwAnim = null;
        this.makeSplash(M2.seaDrop.x, M2.seaDrop.z);
        this.say(this.voice().thrown);
        this.after(3.5, () => { this.say(this.voice().toBar); this.setPhase('toBar'); });
        this.phase = 'throw'; this.hud.hidden = true;
      }
    }
    if (this.splash) {
      this.splashT += dt;
      const s = 1 + this.splashT * 1.9;
      this.splash.scale.set(s, Math.max(0.25, 1 - this.splashT * 0.35), s);
      this.pkgCopy.position.y = 0.1 - this.splashT * 0.35;
      if (this.splashT > 3.2) { this.d.scene.remove(this.splash); this.splash = null; this.pkgCopy.visible = false; }
    }
    // carried package rides in front of the player (lap on the scooter)
    const carried = this.carrying === 'evidence' ? this.pkg : this.carrying === 'copy' ? this.pkgCopy : null;
    if (carried && !this.throwAnim) {
      carried.visible = true;
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      carried.position.set(p.x + fx * 0.5, p.y - 0.68, p.z + fz * 0.5);
      carried.rotation.set(0, p.yaw, 0);
    }

    if (this.phase === 'idle') {
      const armed = this.replayArmed;
      if (!this.d.force && !armed && (mission2Done(this.d.profileName()) || !this.d.firstDone())) return;
      const now = Date.now();
      if (!this.d.force && !armed && (now < this.cooldownUntil || now < mission2NextAsk(this.d.profileName()))) return;
      if (!this.d.free()) { this.waitT = 0; return; }
      this.waitT += dt;
      if (this.waitT >= (this.d.force || armed ? 1.5 : 14)) { this.waitT = 0; if (this.approach()) this.replayArmed = false; else this.waitT = 11.5; }
      this.updateNpc(dt);
      return;
    }
    if (this.phase === 'approach') {
      if (!this.granted || !this.npc) {
        this.approachT += dt;
        if (this.approachT > 8) this.failWaiting(15_000);
        return;
      }
      this.approachT += dt;
      const b = this.npc.brain;
      const far = Math.hypot(p.x - b.x, p.z - b.z);
      if (b.missionFailed || p.dead || p.driving || p.fly || far > 70 || this.approachT > 60) {
        this.failWaiting(15_000);
      } else {
        if (this.spot && Math.hypot(p.x - this.spotAnchor.x, p.z - this.spotAnchor.z) > 2.5) {
          const spot = frontSpot(p, this.d.safeSpot);
          if (spot) { this.spot = spot; this.spotAnchor = { x: p.x, z: p.z }; b.missionTo(spot.x, spot.z); }
        }
        // dialogue only once she has actually arrived in front of the player
        if (this.spot && missionArrived(b, this.spot, p) && this.d.free()) {
          b.emote = 'wave'; b.emoteSeq++;
          this.propose();
        }
      }
      return;
    }
    if (this.phase === 'dialog' || this.phase === 'done') {
      if (this.npc && this.phase === 'dialog')
        this.npc.brain.heading = Math.atan2(-(p.x - this.npc.brain.x), -(p.z - this.npc.brain.z));
      this.updateNpc(dt);
      return;
    }

    this.reactions(dt);
    this.companionRide(dt);
    this.stageLogic(dt);
    this.hudText();
    this.updateNpc(dt);
  }

  private updateNpc(dt: number) {
    // the real companion is stepped by the main loop (pathfinding, animation); here
    // only the breakwater lift below, applied after her place() for this frame
    void dt;
    const p = this.d.player();
    if (!this.npc || !this.granted) return;
    // on the breakwater deck her ground height is the seabed: lift her to the player's deck
    const b = this.npc.brain;
    if (!this.mounted && this.phase !== 'barSit' && Math.hypot(p.x - b.x, p.z - b.z) < 8) {
      const lift = Math.min(2.5, Math.max(0, (p.y - 1.7) - this.d.heightAt(b.x, b.z)));
      if (lift > 0.05) this.npc.root.position.y += lift;
    }
  }

  /**
   * She rides with the player on whatever they drive: behind them on the scooter,
   * in the front passenger seat of a car, glued to the seat with the vehicle's
   * full attitude so she leans into turns. On foot she walks beside them.
   */
  private companionRide(dt: number) {
    if (!this.npc) return;
    const p = this.d.player(), b = this.npc.brain;
    if (this.phase === 'barSit') { b.rideSeat = null; b.scooterPassenger = false; return; }   // her bar brain seats her
    if (p.driving) {
      const bike = p.kind === 'scooter' || p.kind === 'moto';
      const d = Math.hypot(p.carX - b.x, p.carZ - b.z);
      if (!this.mounted) {
        if (d > 45 && Math.abs(p.speed) < 8) { const sp = this.d.safeSpot(p.carX + 3, p.carZ + 2); if (sp) { b.x = sp.x; b.z = sp.z; } }
        else if (d > 3.2 && Math.abs(p.speed) < 8) this.walkTo({ x: p.carX, z: p.carZ }, dt, 6.5);   // come and get in
        if (Math.hypot(p.carX - b.x, p.carZ - b.z) < 3.2 && Math.abs(p.speed) < 8) {
          this.mounted = true;
          if (this.phase === 'toScooter') { this.say(this.voice().mounted); this.setPhase('toPegli'); }
        }
      }
      if (this.mounted) {
        const drv = p.carSeat ?? (bike ? [0, 0.92, 0.2] : [-0.375, 0.57, -0.05]) as [number, number, number];
        // scooter: the saddle behind the rider; car: the front passenger seat (mirrored)
        const seat: [number, number, number] = bike ? [0, drv[1], drv[2] + 0.58] : [-drv[0], drv[1], drv[2]];
        const at = seatWorld({ x: p.carX, y: p.carY, z: p.carZ }, p.carYaw, p.carPitch, p.carRoll, seat);
        b.x = at.x; b.z = at.z; b.heading = p.carYaw; b.speed = Math.abs(p.speed); b.mode = 'manual'; b.scooterPassenger = bike;
        b.rideSeat = { ...at, heading: p.carYaw, pitch: p.carPitch, roll: p.carRoll,
          clip: bike ? 'scooter_passenger' : 'car_sit_r' };
        return;
      }
      b.rideSeat = null;
      return;   // still getting in: walkTo above is bringing her to the vehicle
    }
    if (this.mounted) {
      this.mounted = false; b.rideSeat = null; b.scooterPassenger = false;
      if (Math.abs(this.prevSpeed) > 6) { this.score.falls++; this.say(this.voice().fall); }
      b.x = p.x + 1.2; b.z = p.z + 0.6;
    }
    b.rideSeat = null; b.scooterPassenger = false;
    if (p.dead) return;
    // on foot: follow at her side, rescue-teleport if left far behind (never a hard fail)
    const d = Math.hypot(p.x - b.x, p.z - b.z);
    if (d > 45) { const s = this.d.safeSpot(p.x + 2.5, p.z + 1.5); if (s) { b.x = s.x; b.z = s.z; } }
    else if (d > 2.6) this.walkTo(this.d.safeSpot(p.x + 1.4, p.z + 0.8) ?? { x: p.x + 1.4, z: p.z + 0.8 }, dt, d > 12 ? 6.5 : 3.8);
    else { b.speed = 0; b.mode = 'stop'; b.heading = Math.atan2(-(p.x - b.x), -(p.z - b.z)); }
  }

  private stageLogic(dt: number) {
    const p = this.d.player();
    void dt;
    if (this.phase === 'toPegli' && !p.driving && Math.hypot(p.x - M2.pegli.x, p.z - M2.pegli.z) < 7 && !this.pegliSaid) {
      this.pegliSaid = true; this.say(this.voice().atPegli);
    }
    if (this.phase === 'toCarabinieri') {
      const dist = Math.hypot(p.x - M2.carabinieri.x, p.z - M2.carabinieri.z);
      const thresholds = [520, 330, 170];
      if (this.msgIdx < 3 && dist < thresholds[this.msgIdx]) {
        this.say(this.voice().messages[this.msgIdx]); this.msgIdx++;
      }
      if (dist < 9 && !p.driving) { this.say(this.voice().atCarabinieri); this.setPhase('swap'); }
    }
    if (this.phase === 'toSea' && Math.hypot(p.x - M2.sea.x, p.z - M2.sea.z) < 16 && !p.driving) {
      this.setPhase('throw');
    }
    if (this.phase === 'toBar' && Math.hypot(p.x - M2.bar.x, p.z - M2.bar.z) < 12 && !p.driving) {
      this.setPhase('barSit');
    }
    // bar watchdog: if her corridor walk stalls, restart her from behind her chair
    if (this.phase === 'barSit' && this.stageT > 25 && this.npc && !this.npc.brain.sitting) {
      const bar = NPC_BARS.find((b) => b.id === 'napoleone')!;
      const ap = barApproach(bar, 0);
      this.npc.brain.x = ap.x; this.npc.brain.z = ap.z;
      this.npc.brain.startBar(bar, 0, '', 600);
      this.stageT = 0;
    }
    if (this.phase === 'barSit' && this.playerSeatedAtBar && this.npc?.brain.sitting) {
      this.playerSeatedAtBar = false;
      this.after(5, () => this.complete());   // seated first, bubble readable, then the panel
    }
  }
  private hudText() {
    const obj = OBJECTIVES[this.phase];
    const p = this.d.player();
    // already seated at the table: the "sit down" pill has done its job
    if (!obj || (this.phase === 'barSit' && p.seated)) { this.hud.hidden = true; return; }
    const dist = Math.round(Math.hypot(obj.x - p.x, obj.z - p.z));
    const deg = Math.round(arrowDeg(p.yaw, p, obj));
    // the navigator card is gone for the whole mission, so the pill sits in its place
    this.hud.classList.add('driving');
    this.hud.hidden = false;
    this.hudTextEl.textContent = `🛵 ${objectiveLabel(obj.label, this.d.touch)} · `;
    this.hudArrow.style.transform = `rotate(${deg - 90}deg)`;
    this.hudDist.textContent = ` ${dist} m`;
    // desktop is pointer-locked (no clicking): the O key is the way, and says so;
    // on touch the button itself is tapped
    this.hudOpen.hidden = this.carrying === 'none';
    this.hudOpen.textContent = `📦 Apri il pacco${this.d.touch ? '' : ' (O)'}`;
  }
}
