import * as THREE from 'three';
import type { Sync } from './sync';

const HEAR = 5;          // metres: beyond this you hear nothing; louder the closer you are
const LINK = 9;          // open a connection a little before (no delay when walking up), close beyond CLOSE
const CLOSE = 13;
const ICE: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }];

interface Peer { pc: RTCPeerConnection; panner?: PannerNode; audio?: HTMLAudioElement; src?: MediaStreamAudioSourceNode }

/**
 * Proximity voice chat: microphone on (T, or 🎤 on phones) → a direct WebRTC audio link with every other player
 * who also has it on and is within LINK m (signalling through the game server); their voice is placed in 3D at
 * their head with a linear fall-off to silence at HEAR m, so it is louder the closer you are and comes from
 * where they stand.
 */
export class Voice {
  enabled = false;
  onMessage?: (text: string) => void;
  private stream?: MediaStream;
  private ctx?: AudioContext;
  private peers = new Map<string, Peer>();
  private t = 0;

  constructor(private sync: Sync, private head: (id: string) => THREE.Vector3 | undefined, private camera: THREE.Camera) {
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
  }

  /** links and their state (debugging, tests) */
  stats() { return [...this.peers].map(([id, p]) => ({ id, state: p.pc.connectionState, audio: !!p.src })); }

  private stop() {
    this.enabled = false;
    for (const id of [...this.peers.keys()]) this.close(id, true);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = undefined;
  }

  /** every frame */
  update(dt: number) {
    if (!this.enabled || !this.ctx) return;
    // listener = the camera
    const c = this.camera, l = this.ctx.listener, f = new THREE.Vector3(), u = new THREE.Vector3(0, 1, 0);
    c.getWorldDirection(f); u.applyQuaternion(c.quaternion);
    if (l.positionX) {
      l.positionX.value = c.position.x; l.positionY.value = c.position.y; l.positionZ.value = c.position.z;
      l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z;
    } else { l.setPosition(c.position.x, c.position.y, c.position.z); l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
    for (const [id, p] of this.peers) {
      const h = this.head(id);
      if (h && p.panner) { p.panner.positionX.value = h.x; p.panner.positionY.value = h.y; p.panner.positionZ.value = h.z; }
    }
    // open / close links by distance, twice a second
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.5;
    const me = c.position;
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
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') this.close(id, false); };
    return peer;
  }
  private async call(id: string) {
    const { pc } = this.peer(id);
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
  /** play a remote voice in 3D: linear fall-off from 0.5 m to silence at HEAR m */
  private listen(p: Peer, stream: MediaStream) {
    if (!this.ctx || p.src) return;
    p.audio = new Audio();                       // Chrome only feeds WebRTC audio to WebAudio if an element plays it
    p.audio.srcObject = stream; p.audio.muted = true; p.audio.play().catch(() => { /* muted autoplay */ });
    p.src = this.ctx.createMediaStreamSource(stream);
    p.panner = new PannerNode(this.ctx, { panningModel: 'HRTF', distanceModel: 'linear', refDistance: 0.5, maxDistance: HEAR, rolloffFactor: 1 });
    p.src.connect(p.panner).connect(this.ctx.destination);
  }
  private close(id: string, tell: boolean) {
    const p = this.peers.get(id);
    if (!p) return;
    if (tell) this.sync.rtc(id, { bye: 1 });
    p.src?.disconnect(); p.panner?.disconnect();
    if (p.audio) { p.audio.srcObject = null; }
    p.pc.close();
    this.peers.delete(id);
  }
}
