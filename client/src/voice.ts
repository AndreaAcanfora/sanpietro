import type { PoseMsg, Sync } from './sync';
import { decodePose, encodePose } from './posewire';
import { STUN as ICE_STUN, hasRelay } from './ice';
import { audioSettings } from './audiosettings';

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
  /** who this is, for the per-player volume/mute of issue #361 */
  id: string;
  pc: RTCPeerConnection; gain?: GainNode; audio?: HTMLAudioElement; src?: MediaStreamAudioSourceNode; sender?: RTCRtpSender;
  dc?: RTCDataChannel;
  /** ICE candidates that arrived before the remote description was set (they used to be dropped) */
  pendingIce: RTCIceCandidateInit[];
  /** signalling for this peer runs one message at a time, in arrival order */
  queue: Promise<void>;
  retries: number; told: boolean;
  /** 'disconnected' is often a passing hiccup: wait before restarting ICE */
  discTimer?: ReturnType<typeof setTimeout>;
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
  /** a toggle already waiting for the microphone prompt: a second press must not open a second stream */
  private toggling?: Promise<void>;
  /** our own microphone level, for the 🎤 bar and the "nobody can hear you" warning */
  private analyser?: AnalyserNode;
  private micSrc?: MediaStreamAudioSourceNode;
  private level = 0;
  private levelBuf?: Float32Array<ArrayBuffer>;
  private levelBuf8?: Uint8Array<ArrayBuffer>;
  private levelPeak = 0;
  private enabledAt = 0;
  private silenceWarned = false;
  /** links that gave up: do not redial (and re-warn) in a loop */
  private retryAfter = new Map<string, number>();
  private iceTriedAt = 0;

  constructor(private sync: Sync) {
    sync.onRtc = (from, data) => { this.signal(from, data as Record<string, unknown>); };
    // listening is on by default: the AudioContext can only start inside a user gesture,
    // so create/resume it on the first tap or key (entering the game is one), and retry any
    // remote voice element the browser refused to autoplay (iOS)
    const wake = () => {
      this.ctx ??= new AudioContext();
      void this.ctx.resume().catch(() => { /* retried in update */ });
      for (const p of this.peers.values()) if (p.audio && !p.audio.muted) void p.audio.play().catch(() => { /* next tap */ });
    };
    addEventListener('pointerdown', wake);
    addEventListener('keydown', wake);
    // the Audio panel (issue #361): voices volume and per-player mute apply at once,
    // also to a voice already speaking; listening only, the microphone is untouched
    audioSettings.onChange(() => this.applyVolumes());
    // STUN, plus the TURN relay when the server has one configured (sync.iceServers)
    void this.refreshIce();
  }

  /**
   * Ask the server for the ICE list again. A rate-limited answer is plain STUN (the server hands
   * the relay out at most every 10 s per connection): never let that overwrite a relay list we
   * already hold, or toggling the microphone right after joining would throw TURN away.
   */
  private async refreshIce() {
    this.iceTriedAt = Date.now();
    const ice = await this.sync.iceServers().catch(() => STUN);
    if (!hasRelay(ice) && hasRelay(this.ice)) return;
    this.ice = ice;
    // links opened before the relay list arrived get it too (it applies to the next ICE restart)
    for (const p of this.peers.values()) { try { p.pc.setConfiguration({ iceServers: ice }); } catch { /* closing */ } }
  }

  toggle(): Promise<void> {
    // a second press while the permission prompt is up used to open a second stream and leak
    // the first one (microphone left live after switching off)
    this.toggling ??= this.toggleOnce().finally(() => { this.toggling = undefined; });
    return this.toggling;
  }

  private async toggleOnce() {
    if (this.enabled) { this.stop(); this.onMessage?.('Microfono spento'); return; }
    if (!navigator.mediaDevices?.getUserMedia) { this.onMessage?.('Il microfono funziona solo sulla pagina https del gioco'); return; }
    // create and resume the AudioContext inside the tap itself, before any await: on iOS a
    // context created or resumed after the getUserMedia prompt can stay suspended, and then
    // the link connects but nobody is heard
    this.ctx ??= new AudioContext();
    void this.ctx.resume().catch(() => { /* retried below and on every track */ });
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      const name = (e as { name?: string })?.name;
      this.onMessage?.(name === 'NotFoundError' || name === 'OverconstrainedError'
        ? '🎤 Nessun microfono trovato su questo dispositivo'
        : '🎤 Microfono non consentito: abilitalo nelle impostazioni del browser');
      return;
    }
    await this.ctx.resume().catch(() => { /* update() keeps trying while enabled */ });
    // STUN, plus the TURN relay when the server has one configured (sync.iceServers)
    await this.refreshIce();
    this.enabled = true;
    this.enabledAt = Date.now();
    this.levelPeak = 0;
    this.silenceWarned = false;
    this.retryAfter.clear();   // speaking again is a fresh start for links that had given up
    const track = this.stream.getAudioTracks()[0];
    if (track) {
      // a device unplugged or blocked by the system must not leave us "speaking" to nobody
      track.onended = () => {
        if (!this.enabled) return;
        this.stop();
        this.onMessage?.('🎤 Microfono scollegato o bloccato: premi T per riprovare');
      };
      track.onmute = () => { if (this.enabled) this.onMessage?.('🎤 Il microfono risulta silenziato dal sistema o dal dispositivo'); };
    }
    // our own level, so the player can see the microphone hears them (the 🎤 bar in main.ts)
    try {
      this.micSrc = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.micSrc.connect(this.analyser);
    } catch { this.analyser = undefined; }
    // links already open for listening start carrying our voice too, no renegotiation:
    // every transceiver is negotiated sendrecv from the start (see peer()), so this works
    // even for whoever enabled the microphone second -- the one-way-audio bug was a sender
    // stuck on a recvonly transceiver, where replaceTrack silently sends nothing
    for (const peer of this.peers.values()) void peer.sender?.replaceTrack(track).catch(() => { /* closing */ });
    this.onMessage?.('Microfono acceso: ti sentono tutti i giocatori online');
    // the audio goes player to player when it can (the other player's browser sees our network
    // address), through the relay when the two networks block the direct link
    this.onMessage?.('La voce passa direttamente tra i giocatori quando la rete lo permette: chi ti sente può vedere il tuo indirizzo IP');
  }

  /** how loud our microphone is right now (0..1), for the 🎤 bar; 0 when off */
  micLevel(): number {
    if (!this.enabled || !this.analyser) { this.level = 0; return 0; }
    const a = this.analyser;
    let sum = 0;
    if (typeof a.getFloatTimeDomainData === 'function') {
      const buf = this.levelBuf ??= new Float32Array(a.fftSize);
      a.getFloatTimeDomainData(buf);
      for (const v of buf) sum += v * v;
      this.level = Math.sqrt(sum / buf.length);
    } else {
      const buf = this.levelBuf8 ??= new Uint8Array(a.fftSize);
      a.getByteTimeDomainData(buf);
      for (const v of buf) { const x = (v - 128) / 128; sum += x * x; }
      this.level = Math.sqrt(sum / buf.length);
    }
    this.levelPeak = Math.max(this.levelPeak, this.level);
    return this.level;
  }

  /** links and their state (debugging, tests) */
  stats() {
    return [...this.peers].map(([id, p]) => {
      const tr = p.pc.getTransceivers().find((t) => t.receiver.track.kind === 'audio');
      return {
        id, state: p.pc.connectionState, ice: p.pc.iceConnectionState,
        audio: !!p.src || !!p.audio, poses: p.dc?.readyState ?? 'none', ctx: this.ctx?.state,
        direction: tr?.direction, currentDirection: tr?.currentDirection,
        senderTrack: !!p.sender?.track, mic: this.enabled, micLevel: +this.level.toFixed(3),
        relay: hasRelay(this.ice),
      };
    });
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
    this.level = 0;
    this.micSrc?.disconnect(); this.analyser?.disconnect();
    this.micSrc = undefined; this.analyser = undefined;
    for (const peer of this.peers.values()) void peer.sender?.replaceTrack(null).catch(() => { /* closing */ });
    this.stream?.getTracks().forEach((t) => { t.onended = null; t.onmute = null; t.stop(); });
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
    // the relay list may not have arrived yet (the first ask can precede the connection):
    // ask again now and then while we only hold STUN, well inside the server's rate limits
    if (!hasRelay(this.ice) && this.sync.connected && Date.now() - this.iceTriedAt > 20000) void this.refreshIce();
    // speaking into a dead microphone (wrong device, hardware mute) looks exactly like the
    // other side not hearing: say so once, with the bar as the thing to watch
    if (this.enabled && !this.silenceWarned) {
      this.micLevel();
      if (Date.now() - this.enabledAt > 8000 && this.levelPeak < 0.008) {
        this.silenceWarned = true;
        this.onMessage?.('🎤 Non sento il tuo microfono: se stai parlando e la barra 🎤 non si muove, controlla il microfono selezionato e il tasto mute del dispositivo');
      }
    }
    if (!this.sync.id) return;
    for (const p of this.sync.players.values()) {
      const peer = this.peers.get(p.id);
      const want = !!p.v || this.enabled;
      if (want && !peer && this.sync.id < p.id && Date.now() > (this.retryAfter.get(p.id) ?? 0)) void this.call(p.id);
      else if (peer && !want) this.close(p.id, true);
    }
    for (const id of [...this.peers.keys()]) if (!this.sync.players.has(id)) this.close(id, false);
  }

  private name(id: string) { return this.sync.players.get(id)?.name ?? 'un giocatore'; }

  private peer(id: string, answering = false): Peer {
    const pc = new RTCPeerConnection({ iceServers: this.ice });
    const peer: Peer = { id, pc, pendingIce: [], queue: Promise.resolve(), retries: 0, told: false };
    this.peers.set(id, peer);
    // One audio transceiver, negotiated sendrecv from the start even while just listening.
    // It used to be recvonly until the microphone went on, and replaceTrack on a recvonly
    // transceiver sends nothing: whoever enabled the microphone second was never heard
    // (Andrea heard his friend, his friend did not hear him). With sendrecv negotiated up
    // front, toggling the microphone is a plain replaceTrack in both orders.
    const track = this.stream?.getAudioTracks()[0];
    // answering an offer: the transceiver comes from the offer itself (set in signal()),
    // adding one here first would leave an extra m-line in the answer
    if (!answering) peer.sender = track ? pc.addTrack(track, this.stream!)
      : pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
    pc.onicecandidate = (e) => { if (e.candidate) this.sync.rtc(id, { ice: e.candidate.toJSON() }); };
    pc.ontrack = (e) => this.listen(peer, e.streams[0] ?? new MediaStream([e.track]));
    pc.ondatachannel = (e) => { if (e.channel.label === 'pose') this.poses(id, peer, e.channel); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        peer.retries = 0;
        if (peer.discTimer) { clearTimeout(peer.discTimer); peer.discTimer = undefined; }
        if (!peer.told) { peer.told = true; this.onMessage?.(`🎤 Voce collegata con ${this.name(id)}`); }
      } else if (pc.connectionState === 'failed') {
        this.retry(id, peer);
      } else if (pc.connectionState === 'disconnected' && !peer.discTimer) {
        // a passing hiccup (Wi-Fi roam, tab busy) usually heals itself: restarting ICE at
        // once turned a one-second gap into a dropped link
        peer.discTimer = setTimeout(() => {
          peer.discTimer = undefined;
          if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') this.retry(id, peer);
        }, 5000);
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
      this.retryAfter.set(id, Date.now() + 30000);   // update() would redial at once, in a loop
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
    try {
      this.poses(id, peer, pc.createDataChannel('pose', { ordered: false, maxRetransmits: 0 }));
      await pc.setLocalDescription(await pc.createOffer());
      this.sync.rtc(id, { sdp: pc.localDescription!.toJSON() });
    } catch (e) {
      console.warn('voice', e);
      this.close(id, false);
    }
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
          // Always answer sendrecv, microphone on or off: answering recvonly while listening
          // negotiated a one-way link, and enabling the microphone later could not send on it
          // (replaceTrack does not renegotiate). The sender carries the track only while we speak.
          const tr = peer.pc.getTransceivers().find((t) => t.receiver.track.kind === 'audio');
          if (tr) {
            peer.sender = tr.sender;
            tr.direction = 'sendrecv';
            await tr.sender.replaceTrack(this.stream?.getAudioTracks()[0] ?? null).catch(() => { /* closing */ });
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
    if (p.src || p.audio) {
      // a renegotiated link can hand us a fresh stream: point the element at it (iOS path)
      if (p.audio && !p.src && p.audio.srcObject !== stream) {
        p.audio.srcObject = stream;
        void p.audio.play().catch(() => { /* next tap retries, see wake */ });
      }
      return;
    }
    this.ctx ??= new AudioContext();
    void this.ctx.resume().catch(() => { /* update() keeps trying */ });
    p.audio = new Audio();
    p.audio.srcObject = stream;
    p.audio.setAttribute('playsinline', '');
    if (isIOS(navigator.userAgent, navigator.platform, navigator.maxTouchPoints)) {
      // iPhone/iPad: through the element, unmuted at full volume (WebAudio there is
      // silenced by the ring switch and a remote stream into WebAudio is unreliable)
      p.audio.muted = false;
      p.audio.volume = audioSettings.voiceFactor(this.name(p.id));
      p.audio.play().catch(() => this.onMessage?.('🎤 Tocca lo schermo per sentire le voci'));
      return;
    }
    p.audio.muted = true;                        // Chrome only feeds WebRTC audio to WebAudio if an element plays it
    p.audio.play().catch(() => { /* muted autoplay */ });
    p.src = this.ctx.createMediaStreamSource(stream);
    p.gain = new GainNode(this.ctx, { gain: audioSettings.voiceFactor(this.name(p.id)) });
    p.src.connect(p.gain).connect(this.ctx.destination);
  }

  /** every remote voice at the volume the Audio panel says (issue #361), right now */
  private applyVolumes() {
    for (const p of this.peers.values()) {
      const v = audioSettings.voiceFactor(this.name(p.id));
      if (p.gain && this.ctx) p.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
      // the iOS element path: volume only, never muted, so unmuting is instant
      if (p.audio && !p.src) p.audio.volume = v;
    }
  }

  private close(id: string, tell: boolean) {
    const p = this.peers.get(id);
    if (!p) return;
    if (tell) this.sync.rtc(id, { bye: 1 });
    if (p.discTimer) clearTimeout(p.discTimer);
    p.src?.disconnect(); p.gain?.disconnect();
    if (p.audio) { p.audio.pause(); p.audio.srcObject = null; }
    if (p.dc) p.dc.onmessage = null;
    p.pc.onconnectionstatechange = null;
    p.pc.close();
    this.peers.delete(id);
  }
}
