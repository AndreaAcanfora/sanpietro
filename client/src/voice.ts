import * as THREE from 'three';
import type { PoseMsg, Sync } from './sync';
import { decodePose, encodePose } from './posewire';
import { STUN as ICE_STUN } from './ice';

const FULL = 2.5;        // metres: full volume within this
const HEAR = 12;         // fades out gradually to silence here (a normal voice in a square)
const LINK = 16;         // open a connection a little before (no delay when walking up), close beyond CLOSE
const CLOSE = 20;
const STUN = ICE_STUN as RTCIceServer[];   // the public STUN pair (ice.ts), until the server's list arrives

/** iPhone/iPad (also iPads reporting as Macs): their Safari silences WebAudio with the ring
 *  switch and is unreliable feeding a remote WebRTC stream into WebAudio, so there the voice
 *  plays through a plain audio element instead of the 3D panner (see listen()). */
export function isIOS(ua: string, platform: string, touchPoints: number): boolean {
  return /iPad|iPhone|iPod/.test(ua) || (platform === 'MacIntel' && touchPoints > 1);
}

/** volume by distance: full within FULL m, linear to silence at HEAR m */
export function voiceVolume(d: number): number {
  return d <= FULL ? 1 : d >= HEAR ? 0 : 1 - (d - FULL) / (HEAR - FULL);
}

interface Peer {
  pc: RTCPeerConnection; panner?: PannerNode; audio?: HTMLAudioElement; src?: MediaStreamAudioSourceNode;
  dc?: RTCDataChannel;
  /** ICE candidates that arrived before the remote description was set (they used to be dropped) */
  pendingIce: RTCIceCandidateInit[];
  /** signalling for this peer runs one message at a time, in arrival order */
  queue: Promise<void>;
  retries: number; told: boolean; dist: number;
}

/**
 * Proximity voice chat: microphone on (T, or 🎤 on phones) → a WebRTC audio link with every other player
 * who also has it on and is within LINK m (signalling through the game server); their voice is placed in 3D at
 * their head: full volume within FULL m, fading to silence at HEAR m, measured from our character (not from the
 * third-person camera), turned with the camera so it comes from where they stand on screen.
 *
 * The link is direct when the two networks allow it; when they do not (mobile carriers and other
 * symmetric NATs, where STUN alone cannot punch through) it falls back to a TURN relay, whose
 * short-lived credentials the game server mints (GET /ice, server/src/index.ts) when TURN is
 * configured there. Without a relay those pairs simply never connect, which is what two phones
 * on mobile data ran into.
 *
 * The same link carries our poses (a data channel, unordered and never resent: a lost pose is replaced by the next
 * one): the players we talk with see us move a little sooner than through the server, which still gets every
 * pose and stays the reference (the copies are matched by the sender's clock, interp.ts). Only on these links,
 * so no address is shown to anybody beyond what the voice chat already shows.
 */
export class Voice {
  enabled = false;
  onMessage?: (text: string) => void;
  /** a pose straight from a player we talk with (bytes, posewire.ts) */
  onPose?: (from: string, p: Record<string, unknown>) => void;
  private stream?: MediaStream;
  private ctx?: AudioContext;
  private peers = new Map<string, Peer>();
  private ice: RTCIceServer[] = STUN;
  private t = 0;

  constructor(private sync: Sync, private head: (id: string) => THREE.Vector3 | undefined, private camera: THREE.Camera,
    private ears: () => THREE.Vector3) {
    sync.onRtc = (from, data) => { this.signal(from, data as Record<string, unknown>); };
  }

  async toggle() {
    if (this.enabled) { this.stop(); this.onMessage?.('Microfono spento'); return; }
    if (!navigator.mediaDevices?.getUserMedia) { this.onMessage?.('Il microfono funziona solo sulla pagina https del gioco'); return; }
    // create and resume the AudioContext inside the tap itself, before any await: on iOS a
    // context created or resumed after the getUserMedia prompt can stay suspended, and then
    // the link connects but nobody is heard
    this.ctx ??= new AudioContext();
    void this.ctx.resume().catch(() => { /* retried below and on every track */ });
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      this.onMessage?.('Microfono non consentito: abilitalo nelle impostazioni del browser'); return;
    }
    await this.ctx.resume().catch(() => { /* update() keeps trying while enabled */ });
    // STUN, plus the TURN relay when the server has one configured (sync.iceServers)
    this.ice = await this.sync.iceServers().catch(() => STUN);
    this.enabled = true;
    this.onMessage?.(`Microfono acceso: senti e ti sentono i giocatori entro ${HEAR} m`);
    // the audio goes player to player when it can (the other player's browser sees our network
    // address), through the relay when the two networks block the direct link
    this.onMessage?.('La voce passa direttamente tra i giocatori quando la rete lo permette: chi ti sente può vedere il tuo indirizzo IP');
  }

  /** links and their state (debugging, tests) */
  stats() {
    return [...this.peers].map(([id, p]) => ({
      id, state: p.pc.connectionState, ice: p.pc.iceConnectionState,
      audio: !!p.src || !!p.audio, poses: p.dc?.readyState ?? 'none', ctx: this.ctx?.state,
    }));
  }

  /** our pose to the players we talk with, straight (also sent to the server as usual) */
  sendPose(p: PoseMsg) {
    let b: ArrayBuffer | undefined;
    for (const peer of this.peers.values()) {
      if (peer.dc?.readyState !== 'open' || peer.dc.bufferedAmount > 4096) continue;   // congested: the server's copy will do
      try { peer.dc.send(b ??= encodePose(p)); } catch { /* closing */ }
    }
  }
  private poses(id: string, peer: Peer, dc: RTCDataChannel) {
    peer.dc = dc;
    dc.binaryType = 'arraybuffer';
    dc.onmessage = (e) => {
      if (!(e.data instanceof ArrayBuffer) || e.data.byteLength > 1024) return;
      const p = decodePose(e.data, false);
      if (p) this.onPose?.(id, p);
    };
  }

  private stop() {
    this.enabled = false;
    for (const id of [...this.peers.keys()]) this.close(id, true);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = undefined;
  }

  /** every frame */
  update(dt: number) {
    if (!this.enabled || !this.ctx) return;
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => { /* needs a tap: the next toggle */ });
    // listener: our character's head, facing where the camera looks
    const c = this.camera, l = this.ctx.listener, f = new THREE.Vector3(), u = new THREE.Vector3(0, 1, 0);
    c.getWorldDirection(f); u.applyQuaternion(c.quaternion);
    const e = this.ears();
    if (l.positionX) {
      l.positionX.value = e.x; l.positionY.value = e.y; l.positionZ.value = e.z;
      l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z;
    } else { l.setPosition(e.x, e.y, e.z); l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
    for (const [id, p] of this.peers) {
      const h = this.head(id);
      if (h && p.panner) { p.panner.positionX.value = h.x; p.panner.positionY.value = h.y; p.panner.positionZ.value = h.z; }
      // the iOS audio element has no panner: distance is its volume (and mute beyond earshot,
      // iOS treats the volume itself as read-only)
      if (p.audio && !p.src) { p.audio.volume = voiceVolume(p.dist); p.audio.muted = p.dist > HEAR; }
    }
    // open / close links by distance, twice a second
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.5;
    const me = e;
    for (const p of this.sync.players.values()) {
      const h = this.head(p.id);
      // the pose the server relayed is enough to decide the link, even before their character
      // is drawn (head() needs a drawn pose): without it two still players never linked
      const d = h ? Math.hypot(h.x - me.x, h.z - me.z)
        : p.x !== undefined && p.z !== undefined ? Math.hypot(p.x - me.x, p.z - me.z) : Infinity;
      const peer = this.peers.get(p.id);
      if (peer) peer.dist = d;
      if (p.v && d < LINK && !peer && this.sync.id < p.id) void this.call(p.id);
      else if (peer && (!p.v || d > CLOSE)) this.close(p.id, true);
    }
    for (const id of [...this.peers.keys()]) if (!this.sync.players.has(id)) this.close(id, false);
  }

  private name(id: string) { return this.sync.players.get(id)?.name ?? 'un giocatore'; }

  private peer(id: string): Peer {
    const pc = new RTCPeerConnection({ iceServers: this.ice });
    const peer: Peer = { pc, pendingIce: [], queue: Promise.resolve(), retries: 0, told: false, dist: Infinity };
    this.peers.set(id, peer);
    this.stream?.getTracks().forEach((t) => pc.addTrack(t, this.stream!));
    pc.onicecandidate = (e) => { if (e.candidate) this.sync.rtc(id, { ice: e.candidate.toJSON() }); };
    pc.ontrack = (e) => this.listen(peer, e.streams[0] ?? new MediaStream([e.track]));
    pc.ondatachannel = (e) => { if (e.channel.label === 'pose') this.poses(id, peer, e.channel); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        peer.retries = 0;
        if (!peer.told) { peer.told = true; this.onMessage?.(`🎤 Voce collegata con ${this.name(id)}`); }
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        this.retry(id, peer);
      }
    };
    return peer;
  }

  /** a link that could not be made (or dropped): the caller restarts ICE a couple of times
   *  before giving up, and says so instead of leaving the player talking to nobody */
  private retry(id: string, peer: Peer) {
    if (this.peers.get(id) !== peer || !this.enabled) return;
    if (this.sync.id > id) return;                    // the other side is the caller: it retries
    if (peer.retries >= 2) {
      this.onMessage?.(`🎤 Collegamento voce con ${this.name(id)} non riuscito: le due reti bloccano il collegamento diretto`);
      this.close(id, true);
      return;
    }
    peer.retries++;
    setTimeout(() => {
      if (this.peers.get(id) !== peer || !this.enabled || peer.pc.connectionState === 'connected') return;
      peer.queue = peer.queue.then(async () => {
        peer.pc.restartIce();
        await peer.pc.setLocalDescription(await peer.pc.createOffer());
        this.sync.rtc(id, { sdp: peer.pc.localDescription!.toJSON() });
      }).catch((e) => console.warn('voice', e));
    }, 1000 * peer.retries);
  }

  private async call(id: string) {
    const peer = this.peer(id), pc = peer.pc;
    this.poses(id, peer, pc.createDataChannel('pose', { ordered: false, maxRetransmits: 0 }));
    await pc.setLocalDescription(await pc.createOffer());
    this.sync.rtc(id, { sdp: pc.localDescription!.toJSON() });
  }

  private signal(from: string, d: Record<string, unknown>) {
    if (d.bye) { this.close(from, false); return; }
    if (!this.enabled) return;
    // one message at a time per peer: an ICE candidate handled while the offer is still being
    // applied used to be thrown away, and on a phone that was often the candidate that worked
    let p = this.peers.get(from);
    const sdp = d.sdp as RTCSessionDescriptionInit | undefined;
    if (sdp?.type === 'offer' && (!p || p.pc.signalingState === 'stable' && p.pc.connectionState !== 'connected')) {
      const kept = p?.pendingIce ?? [];
      if (p) this.close(from, false);
      p = this.peer(from);
      p.pendingIce.push(...kept);
    }
    if (!p) {
      // a candidate before any offer (the offer was lost, or we had just hung up): keep it for
      // the peer the offer is about to create, instead of dropping it
      if (d.ice) { const peer = this.peer(from); peer.pendingIce.push(d.ice as RTCIceCandidateInit); }
      return;
    }
    const peer = p;
    peer.queue = peer.queue.then(async () => {
      if (this.peers.get(from) !== peer) return;
      if (sdp) {
        await peer.pc.setRemoteDescription(sdp);
        for (const ice of peer.pendingIce.splice(0)) await peer.pc.addIceCandidate(ice).catch(() => { /* stale */ });
        if (sdp.type === 'offer') {
          await peer.pc.setLocalDescription(await peer.pc.createAnswer());
          this.sync.rtc(from, { sdp: peer.pc.localDescription!.toJSON() });
        }
      } else if (d.ice) {
        if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(d.ice as RTCIceCandidateInit).catch(() => { /* late candidate */ });
        else peer.pendingIce.push(d.ice as RTCIceCandidateInit);
      }
    }).catch((e) => console.warn('voice', e));
  }

  /** play a remote voice in 3D: full volume within FULL m, then linear down to silence at HEAR m */
  private listen(p: Peer, stream: MediaStream) {
    if (!this.ctx || p.src || p.audio) return;
    void this.ctx.resume().catch(() => { /* update() keeps trying */ });
    p.audio = new Audio();
    p.audio.srcObject = stream;
    p.audio.setAttribute('playsinline', '');
    if (isIOS(navigator.userAgent, navigator.platform, navigator.maxTouchPoints)) {
      // iPhone/iPad: through the element, unmuted (WebAudio there is silenced by the ring
      // switch and a remote stream into WebAudio is unreliable); distance is set in update()
      p.audio.muted = p.dist > HEAR;
      p.audio.volume = voiceVolume(p.dist);
      p.audio.play().catch(() => this.onMessage?.('🎤 Tocca di nuovo il microfono per sentire le voci'));
      return;
    }
    p.audio.muted = true;                        // Chrome only feeds WebRTC audio to WebAudio if an element plays it
    p.audio.play().catch(() => { /* muted autoplay */ });
    p.src = this.ctx.createMediaStreamSource(stream);
    p.panner = new PannerNode(this.ctx, { panningModel: 'HRTF', distanceModel: 'linear', refDistance: FULL, maxDistance: HEAR, rolloffFactor: 1 });
    p.src.connect(p.panner).connect(this.ctx.destination);
  }

  private close(id: string, tell: boolean) {
    const p = this.peers.get(id);
    if (!p) return;
    if (tell) this.sync.rtc(id, { bye: 1 });
    p.src?.disconnect(); p.panner?.disconnect();
    if (p.audio) { p.audio.pause(); p.audio.srcObject = null; }
    if (p.dc) p.dc.onmessage = null;
    p.pc.onconnectionstatechange = null;
    p.pc.close();
    this.peers.delete(id);
  }
}
