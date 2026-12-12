import type { PoseMsg, Sync } from './sync';
import { decodePose, encodePose } from './posewire';
import { STUN as ICE_STUN } from './ice';

const VOLUME = 1;        // full volume by default, at any distance: the voice is global
const STUN = ICE_STUN as RTCIceServer[];   // the public STUN pair (ice.ts), until the server's list arrives

/** iPhone/iPad (also iPads reporting as Macs): their Safari silences WebAudio with the ring
 *  switch and is unreliable feeding a remote WebRTC stream into WebAudio, so there the voice
 *  plays through a plain audio element instead of WebAudio (see listen()). */
export function isIOS(ua: string, platform: string, touchPoints: number): boolean {
  return /iPad|iPhone|iPod/.test(ua) || (platform === 'MacIntel' && touchPoints > 1);
}

/** volume at any distance: full, always (no 12 m limit: every online player hears) */
export function voiceVolume(_d: number): number {
  return VOLUME;
}

interface Peer {
  pc: RTCPeerConnection; gain?: GainNode; audio?: HTMLAudioElement; src?: MediaStreamAudioSourceNode; sender?: RTCRtpSender;
  dc?: RTCDataChannel;
  /** ICE candidates that arrived before the remote description was set (they used to be dropped) */
  pendingIce: RTCIceCandidateInit[];
  /** signalling for this peer runs one message at a time, in arrival order */
  queue: Promise<void>;
  retries: number; told: boolean;
}

/**
 * Global voice chat: everybody online hears whoever speaks, at full volume, at any distance,
 * and listening is on by default -- the microphone toggle (T, or 🎤 on phones) only decides
 * whether *we* speak, never whether we hear. A WebRTC audio link is opened with every player
 * who has their microphone on, and with every player at all while ours is on (so they hear us
 * with their microphone off); signalling goes through the game server.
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

  constructor(private sync: Sync) {
    sync.onRtc = (from, data) => { this.signal(from, data as Record<string, unknown>); };
    // listening is on by default: the AudioContext can only start inside a user gesture,
    // so create/resume it on the first tap or key (entering the game is one)
    const wake = () => { this.ctx ??= new AudioContext(); void this.ctx.resume().catch(() => { /* retried in update */ }); };
    addEventListener('pointerdown', wake);
    addEventListener('keydown', wake);
    // STUN, plus the TURN relay when the server has one configured (sync.iceServers)
    void this.sync.iceServers().then((ice) => { this.ice = ice; }).catch(() => { /* STUN only */ });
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
    // links already open for listening start carrying our voice too, no renegotiation
    const track = this.stream.getAudioTracks()[0];
    for (const peer of this.peers.values()) void peer.sender?.replaceTrack(track).catch(() => { /* closing */ });
    this.onMessage?.('Microfono acceso: ti sentono tutti i giocatori online');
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
    // microphone off: we stop speaking, but keep listening to everybody
    this.enabled = false;
    for (const peer of this.peers.values()) void peer.sender?.replaceTrack(null).catch(() => { /* closing */ });
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = undefined;
  }

  /** every frame */
  update(dt: number) {
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume().catch(() => { /* needs a tap: the next one */ });
    // open / close links twice a second: with every player who speaks, and with everybody
    // while we speak, so they hear us even with their microphone off. No distance limit.
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.5;
    for (const p of this.sync.players.values()) {
      const peer = this.peers.get(p.id);
      const want = !!p.v || this.enabled;
      if (want && !peer && this.sync.id < p.id) void this.call(p.id);
      else if (peer && !want) this.close(p.id, true);
    }
    for (const id of [...this.peers.keys()]) if (!this.sync.players.has(id)) this.close(id, false);
  }

  private name(id: string) { return this.sync.players.get(id)?.name ?? 'un giocatore'; }

  private peer(id: string, answering = false): Peer {
    const pc = new RTCPeerConnection({ iceServers: this.ice });
    const peer: Peer = { pc, pendingIce: [], queue: Promise.resolve(), retries: 0, told: false };
    this.peers.set(id, peer);
    // one audio transceiver either way: our microphone track when speaking, receive-only
    // when just listening (the sender is kept, so toggling the mic is a replaceTrack)
    const track = this.stream?.getAudioTracks()[0];
    // answering an offer: the transceiver comes from the offer itself (set in signal()),
    // adding one here first would leave an extra m-line in the answer
    if (!answering) peer.sender = track ? pc.addTrack(track, this.stream!)
      : pc.addTransceiver('audio', { direction: 'recvonly' }).sender;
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
    if (this.peers.get(id) !== peer) return;
    if (this.sync.id > id) return;                    // the other side is the caller: it retries
    if (peer.retries >= 2) {
      this.onMessage?.(`🎤 Collegamento voce con ${this.name(id)} non riuscito: le due reti bloccano il collegamento diretto`);
      this.close(id, true);
      return;
    }
    peer.retries++;
    setTimeout(() => {
      if (this.peers.get(id) !== peer || peer.pc.connectionState === 'connected') return;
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
    // listening is always on: answer whoever speaks, microphone on or off
    // one message at a time per peer: an ICE candidate handled while the offer is still being
    // applied used to be thrown away, and on a phone that was often the candidate that worked
    let p = this.peers.get(from);
    const sdp = d.sdp as RTCSessionDescriptionInit | undefined;
    if (sdp?.type === 'offer' && (!p || p.pc.signalingState === 'stable' && p.pc.connectionState !== 'connected')) {
      const kept = p?.pendingIce ?? [];
      if (p) this.close(from, false);
      p = this.peer(from, true);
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
        if (sdp.type === 'offer') {
          // speak on the offered transceiver when our microphone is on, listen-only when off
          const tr = peer.pc.getTransceivers().find((t) => t.receiver.track.kind === 'audio');
          if (tr) {
            peer.sender = tr.sender;
            const track = this.stream?.getAudioTracks()[0];
            tr.direction = track ? 'sendrecv' : 'recvonly';
            if (track) await tr.sender.replaceTrack(track).catch(() => { /* closing */ });
          }
        }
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

  /** play a remote voice at full volume, wherever they are on the island */
  private listen(p: Peer, stream: MediaStream) {
    if (p.src || p.audio) return;
    this.ctx ??= new AudioContext();
    void this.ctx.resume().catch(() => { /* update() keeps trying */ });
    p.audio = new Audio();
    p.audio.srcObject = stream;
    p.audio.setAttribute('playsinline', '');
    if (isIOS(navigator.userAgent, navigator.platform, navigator.maxTouchPoints)) {
      // iPhone/iPad: through the element, unmuted at full volume (WebAudio there is
      // silenced by the ring switch and a remote stream into WebAudio is unreliable)
      p.audio.muted = false;
      p.audio.volume = VOLUME;
      p.audio.play().catch(() => this.onMessage?.('🎤 Tocca lo schermo per sentire le voci'));
      return;
    }
    p.audio.muted = true;                        // Chrome only feeds WebRTC audio to WebAudio if an element plays it
    p.audio.play().catch(() => { /* muted autoplay */ });
    p.src = this.ctx.createMediaStreamSource(stream);
    p.gain = new GainNode(this.ctx, { gain: VOLUME });
    p.src.connect(p.gain).connect(this.ctx.destination);
  }

  private close(id: string, tell: boolean) {
    const p = this.peers.get(id);
    if (!p) return;
    if (tell) this.sync.rtc(id, { bye: 1 });
    p.src?.disconnect(); p.gain?.disconnect();
    if (p.audio) { p.audio.pause(); p.audio.srcObject = null; }
    if (p.dc) p.dc.onmessage = null;
    p.pc.onconnectionstatechange = null;
    p.pc.close();
    this.peers.delete(id);
  }
}
