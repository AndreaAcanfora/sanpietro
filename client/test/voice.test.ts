import { describe, expect, it } from 'vitest';
import { isIOS, voiceVolume } from '../src/voice';

describe('isIOS', () => {
  it('iPhone and iPad user agents', () => {
    expect(isIOS('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15', 'iPhone', 5)).toBe(true);
    expect(isIOS('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15', 'iPad', 5)).toBe(true);
  });

  it('an iPad reporting as a Mac is still iOS, a real Mac is not', () => {
    expect(isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 'MacIntel', 5)).toBe(true);
    expect(isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 'MacIntel', 0)).toBe(false);
  });

  it('Android is not iOS', () => {
    expect(isIOS('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36', 'Linux armv8l', 5)).toBe(false);
  });
});

describe('voiceVolume', () => {
  it('full volume at any distance: no 12 m limit, everybody online hears', () => {
    expect(voiceVolume(0)).toBe(1);
    expect(voiceVolume(12)).toBe(1);
    expect(voiceVolume(100)).toBe(1);
    expect(voiceVolume(5000)).toBe(1);
  });
});

// ---- negotiation directionality (the one-way audio bug) ----
// A fake RTCPeerConnection that models the one thing that matters here: the negotiated
// direction of the audio transceiver, from the offer and answer directions. A sender whose
// transceiver negotiated recvonly cannot send, whatever replaceTrack does.
import { Voice } from '../src/voice';

type Dir = 'sendrecv' | 'sendonly' | 'recvonly' | 'inactive';
const sends = (d: Dir) => d === 'sendrecv' || d === 'sendonly';
const receives = (d: Dir) => d === 'sendrecv' || d === 'recvonly';

class FakeSender {
  track: unknown = null;
  async replaceTrack(t: unknown) { this.track = t; }
}
class FakeTransceiver {
  direction: Dir = 'sendrecv';
  currentDirection: Dir | null = null;
  sender = new FakeSender();
  receiver = { track: { kind: 'audio' } };
}
class FakePC {
  transceivers: FakeTransceiver[] = [];
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  signalingState = 'stable';
  connectionState = 'new';
  iceConnectionState = 'new';
  onicecandidate: unknown; ontrack: unknown; ondatachannel: unknown; onconnectionstatechange: (() => void) | null = null;
  addTrack(track: unknown) {
    const tr = new FakeTransceiver(); tr.direction = 'sendrecv'; tr.sender.track = track;
    this.transceivers.push(tr); return tr.sender;
  }
  addTransceiver(_kind: string, init: { direction: Dir }) {
    const tr = new FakeTransceiver(); tr.direction = init.direction;
    this.transceivers.push(tr); return tr;
  }
  createDataChannel() { return { label: 'pose', readyState: 'open', bufferedAmount: 0, binaryType: '', onmessage: null, send() {} }; }
  private desc(type: string) {
    const sdp = JSON.stringify({ dir: this.transceivers[0]?.direction ?? 'inactive' });
    return { type, sdp, toJSON: () => ({ type, sdp }) };
  }
  async createOffer() { return this.desc('offer'); }
  async createAnswer() { return this.desc('answer'); }
  private negotiate(offerDir: Dir, answerDir: Dir, role: 'offerer' | 'answerer') {
    const tr = this.transceivers[0]; if (!tr) return;
    const canSend = role === 'offerer' ? sends(offerDir) && receives(answerDir) : sends(answerDir) && receives(offerDir);
    const canRecv = role === 'offerer' ? receives(offerDir) && sends(answerDir) : receives(answerDir) && sends(offerDir);
    tr.currentDirection = canSend && canRecv ? 'sendrecv' : canSend ? 'sendonly' : canRecv ? 'recvonly' : 'inactive';
    this.connectionState = 'connected';
    this.onconnectionstatechange?.();
  }
  async setLocalDescription(d: { type: string; sdp: string }) {
    this.localDescription = d;
    if (d.type === 'offer') this.signalingState = 'have-local-offer';
    else {
      this.signalingState = 'stable';
      this.negotiate(JSON.parse(this.remoteDescription!.sdp).dir, JSON.parse(d.sdp).dir, 'answerer');
    }
  }
  async setRemoteDescription(d: { type: string; sdp: string }) {
    this.remoteDescription = d;
    if (d.type === 'offer') {
      if (!this.transceivers.length) this.transceivers.push(new FakeTransceiver());
      this.signalingState = 'have-remote-offer';
    } else {
      this.signalingState = 'stable';
      this.negotiate(JSON.parse(this.localDescription!.sdp).dir, JSON.parse(d.sdp).dir, 'offerer');
    }
  }
  async addIceCandidate() {}
  restartIce() {}
  setConfiguration() {}
  getTransceivers() { return this.transceivers; }
  close() { this.connectionState = 'closed'; }
}

class FakeSync {
  players = new Map<string, { id: string; name: string; v?: boolean }>();
  connected = true;
  onRtc?: (from: string, data: unknown) => void;
  peer?: FakeSync;
  iceList: unknown = [{ urls: 'stun:stun.example:3478' }];
  constructor(public id: string) {}
  rtc(_to: string, data: unknown) { const p = this.peer; queueMicrotask(() => p?.onRtc?.(this.id, data)); }
  async iceServers() { return this.iceList; }
}

let gumCalls = 0;
let lastTrack: { onended: (() => void) | null } | undefined;
function fakeStream() {
  gumCalls++;
  const track = { kind: 'audio', readyState: 'live', enabled: true, muted: false,
    onended: null as (() => void) | null, onmute: null as unknown, onunmute: null as unknown,
    stop() { this.readyState = 'ended'; } };
  lastTrack = track;
  return { getAudioTracks: () => [track], getTracks: () => [track] };
}

function stubGlobals() {
  const g = globalThis as Record<string, unknown>;
  g.addEventListener = () => {};
  g.RTCPeerConnection = FakePC;
  g.MediaStream = class { constructor(private tracks: unknown[] = []) {} getAudioTracks() { return this.tracks; } };
  g.Audio = class { muted = false; volume = 1; srcObject: unknown; setAttribute() {} play() { return Promise.resolve(); } pause() {} };
  g.GainNode = class { connect() { return this; } disconnect() {} };
  g.AudioContext = class {
    state = 'running';
    destination = {};
    async resume() {}
    createMediaStreamSource() { return { connect() { return this; }, disconnect() {} }; }
    createAnalyser() {
      return { fftSize: 2048, connect() {}, disconnect() {},
        getFloatTimeDomainData(a: Float32Array) { a.fill(0.1); } };
    }
  };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    userAgent: '', platform: '', maxTouchPoints: 0,
    mediaDevices: { getUserMedia: async () => fakeStream() } } });
}

async function settle(...voices: Voice[]) {
  for (let i = 0; i < 12; i++) {
    for (const v of voices) v.update(1);
    await new Promise((r) => setTimeout(r, 0));
  }
}

function pair() {
  stubGlobals();
  const sa = new FakeSync('aaaa'), sb = new FakeSync('bbbb');
  sa.peer = sb; sb.peer = sa;
  sa.players.set('bbbb', { id: 'bbbb', name: 'B', v: false });
  sb.players.set('aaaa', { id: 'aaaa', name: 'A', v: false });
  const a = new Voice(sa as never), b = new Voice(sb as never);
  const setV = () => {
    sa.players.get('bbbb')!.v = b.enabled;
    sb.players.get('aaaa')!.v = a.enabled;
  };
  return { a, b, sa, sb, setV };
}

const canSend = (v: Voice) => {
  const peer = [...(v as unknown as { peers: Map<string, { pc: FakePC }> }).peers.values()][0];
  const tr = peer?.pc.transceivers[0];
  return !!tr && sends(tr.currentDirection ?? 'inactive') && !!tr.sender.track;
};

describe('voice negotiation directionality', () => {
  it('the listener who enables the mic later can actually send (one-way bug)', async () => {
    const { a, b, setV } = pair();
    await a.toggle(); setV(); await settle(a, b);
    expect(canSend(a)).toBe(true);
    await b.toggle(); setV(); await settle(a, b);
    expect(canSend(b)).toBe(true);   // was recvonly: replaceTrack on a recvonly transceiver sends nothing
    expect(canSend(a)).toBe(true);
  });

  it('same in the other order (the other side speaks first)', async () => {
    const { a, b, setV } = pair();
    await b.toggle(); setV(); await settle(a, b);
    expect(canSend(b)).toBe(true);
    await a.toggle(); setV(); await settle(a, b);
    expect(canSend(a)).toBe(true);
    expect(canSend(b)).toBe(true);
  });

  it('toggling the mic off and on again keeps sending both ways', async () => {
    const { a, b, setV } = pair();
    await a.toggle(); await b.toggle(); setV(); await settle(a, b);
    await a.toggle(); setV(); await settle(a, b);
    expect(canSend(a)).toBe(false);
    expect(canSend(b)).toBe(true);
    await a.toggle(); setV(); await settle(a, b);
    expect(canSend(a)).toBe(true);
    expect(canSend(b)).toBe(true);
  });

  it('a late joiner who enables the mic after joining can send', async () => {
    stubGlobals();
    const sa = new FakeSync('aaaa');
    const a = new Voice(sa as never);
    await a.toggle();
    const sb = new FakeSync('bbbb');
    sa.peer = sb; sb.peer = sa;
    sa.players.set('bbbb', { id: 'bbbb', name: 'B', v: false });
    sb.players.set('aaaa', { id: 'aaaa', name: 'A', v: true });
    const b = new Voice(sb as never);
    await settle(a, b);
    expect(canSend(a)).toBe(true);
    await b.toggle();
    sa.players.get('bbbb')!.v = true;
    await settle(a, b);
    expect(canSend(b)).toBe(true);
  });

  it('a rate-limited STUN-only answer does not throw the TURN relay away', async () => {
    const { a, sa } = pair();
    const relay = [{ urls: 'turn:turn.example:3478?transport=udp', username: 'u', credential: 'c' }];
    sa.iceList = relay;
    await (a as unknown as { refreshIce(): Promise<void> }).refreshIce();
    sa.iceList = [{ urls: 'stun:stun.example:3478' }];   // server rate limit: STUN only
    await a.toggle();                      // toggling asks again...
    const ice = (a as unknown as { ice: unknown }).ice;
    expect(ice).toEqual(relay);            // ...and must keep the relay it already had
  });

  it('a double press while the prompt is up opens one stream only', async () => {
    const { a } = pair();
    gumCalls = 0;
    await Promise.all([a.toggle(), a.toggle()]);
    expect(gumCalls).toBe(1);
    expect(a.enabled).toBe(true);
  });

  it('a microphone that ends under us switches off and says so', async () => {
    const { a } = pair();
    const said: string[] = [];
    a.onMessage = (m) => said.push(m);
    await a.toggle();
    expect(a.enabled).toBe(true);
    lastTrack!.onended!();
    expect(a.enabled).toBe(false);
    expect(said.some((m) => m.includes('scollegato'))).toBe(true);
  });
});
