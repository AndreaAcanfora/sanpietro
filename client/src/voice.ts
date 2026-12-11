import * as THREE from 'three';
import type { PoseMsg, Sync } from './sync';
import { decodePose, encodePose } from './posewire';

const FULL = 2.5;        // metres: full volume within this
const HEAR = 12;         // fades out gradually to silence here (a normal voice in a square)
const LINK = 16;         // open a connection a little before (no delay when walking up), close beyond CLOSE
const CLOSE = 20;
const ICE: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }];

interface Peer { pc: RTCPeerConnection; panner?: PannerNode; audio?: HTMLAudioElement; src?: MediaStreamAudioSourceNode; dc?: RTCDataChannel }

/**
 * Proximity voice chat: microphone on (T, or 🎤 on phones) → a direct WebRTC audio link with every other player
 * who also has it on and is within LINK m (signalling through the game server); their voice is placed in 3D at
 * their head: full volume within FULL m, fading to silence at HEAR m, measured from our character (not from the
 * third-person camera), turned with the camera so it comes from where they stand on screen.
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
  private t = 0;

  constructor(private sync: Sync, private head: (id: string) => THREE.Vector3 | undefined, private camera: THREE.Camera,
    private ears: () => THREE.Vector3) {
    sync.onRtc = (from, data) => { this.signal(from, data as Record<string, unknown>).catch((e) => console.warn('voice', e)); };
  }

  async toggle() {
    if (this.enabled) { this.stop(); this.onMessage?.('Microfono spento'); return; }
    if (!navigator.mediaDevices?.getUserMedia) { this.onMessage?.('Il microfono funziona solo sulla pagina https del gioco'); return; }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      this.onMessage?.('Microfono non consentito: abilitalo nelle impostazioni del browser'); return;
    }
    this.ctx ??= new AudioContext();
    await this.ctx.resume();
    this.enabled = true;
    this.onMessage?.(`Microfono acceso: senti e ti sentono i giocatori entro ${HEAR} m`);
    // the audio goes player to player (WebRTC, no relay): the other player's browser sees our network address
    this.onMessage?.('La voce passa direttamente tra i giocatori: chi ti sente può vedere il tuo indirizzo IP');
  }

  /** links and their state (debugging, tests) */
  stats() { return [...this.peers].map(([id, p]) => ({ id, state: p.pc.connectionState, audio: !!p.src, poses: p.dc?.readyState ?? 'none' })); }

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
    }
    // open / close links by distance, twice a second
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.5;
    const me = e;
    for (const p of this.sync.players.values()) {
      const h = this.head(p.id);
      const d = h ? Math.hypot(h.x - me.x, h.z - me.z) : Infinity;
      if (p.v && d < LINK && !this.peers.has(p.id) && this.sync.id < p.id) this.call(p.id);
      else if (this.peers.has(p.id) && (!p.v || d > CLOSE)) this.close(p.id, true);
    }
    for (const id of [...this.peers.keys()]) if (!this.sync.players.has(id)) this.close(id, false);
  }

  private peer(id: string): Peer {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const peer: Peer = { pc };
    this.peers.set(id, peer);
    this.stream?.getTracks().forEach((t) => pc.addTrack(t, this.stream!));
    pc.onicecandidate = (e) => { if (e.candidate) this.sync.rtc(id, { ice: e.candidate.toJSON() }); };
    pc.ontrack = (e) => this.listen(peer, e.streams[0] ?? new MediaStream([e.track]));
    pc.ondatachannel = (e) => { if (e.channel.label === 'pose') this.poses(id, peer, e.channel); };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') this.close(id, false); };
    return peer;
  }
  private async call(id: string) {
    const peer = this.peer(id), pc = peer.pc;
    this.poses(id, peer, pc.createDataChannel('pose', { ordered: false, maxRetransmits: 0 }));
    await pc.setLocalDescription(await pc.createOffer());
    this.sync.rtc(id, { sdp: pc.localDescription!.toJSON() });
  }
  private async signal(from: string, d: Record<string, unknown>) {
    if (d.bye) { this.close(from, false); return; }
    if (!this.enabled) return;
    let p = this.peers.get(from);
    const sdp = d.sdp as RTCSessionDescriptionInit | undefined;
    if (sdp) {
      if (sdp.type === 'offer') { if (p) this.close(from, false); p = this.peer(from); }
      if (!p) return;
      await p.pc.setRemoteDescription(sdp);
      if (sdp.type === 'offer') {
        await p.pc.setLocalDescription(await p.pc.createAnswer());
        this.sync.rtc(from, { sdp: p.pc.localDescription!.toJSON() });
      }
    } else if (d.ice && p) {
      await p.pc.addIceCandidate(d.ice as RTCIceCandidateInit).catch(() => { /* late candidate */ });
    }
  }
  /** play a remote voice in 3D: full volume within FULL m, then linear down to silence at HEAR m */
  private listen(p: Peer, stream: MediaStream) {
    if (!this.ctx || p.src) return;
    p.audio = new Audio();                       // Chrome only feeds WebRTC audio to WebAudio if an element plays it
    p.audio.srcObject = stream; p.audio.muted = true; p.audio.play().catch(() => { /* muted autoplay */ });
    p.src = this.ctx.createMediaStreamSource(stream);
    p.panner = new PannerNode(this.ctx, { panningModel: 'HRTF', distanceModel: 'linear', refDistance: FULL, maxDistance: HEAR, rolloffFactor: 1 });
    p.src.connect(p.panner).connect(this.ctx.destination);
  }
  private close(id: string, tell: boolean) {
    const p = this.peers.get(id);
    if (!p) return;
    if (tell) this.sync.rtc(id, { bye: 1 });
    p.src?.disconnect(); p.panner?.disconnect();
    if (p.audio) { p.audio.srcObject = null; }
    if (p.dc) p.dc.onmessage = null;
    p.pc.close();
    this.peers.delete(id);
  }
}
