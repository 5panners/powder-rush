// Matchmaking + signalling over WebSocket; game traffic over WebRTC DataChannels in a star around the host.
// Two channels per peer: 'u' (unordered, no retransmits) for state, 'r' (reliable, ordered) for events.
// If a DataChannel is not open, messages fall back to the server relay so a race never stalls.
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }];

export class Net {
  constructor() {
    this.ws = null; this.id = 0; this.room = null; this.offset = 0; this.bestRtt = Infinity;
    this.peers = new Map();
    this.handlers = {};
    this.stats = { sent: 0, recv: 0, relayed: 0 };
  }
  on(t, fn) { this.handlers[t] = fn; }
  emit(t, ...a) { this.handlers[t]?.(...a); }

  get isHost() { return !!this.room && this.room.hostId === this.id; }
  get hostId() { return this.room?.hostId; }
  serverNow() { return Date.now() + this.offset; }

  connect(profile) {
    if (this.ws && this.ws.readyState <= 1) return this.ready;
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    this.ready = new Promise((resolve, reject) => {
      const ws = (this.ws = new WebSocket(url));
      const to = setTimeout(() => reject(new Error('Could not reach the matchmaking server.')), 6000);
      ws.onopen = () => { this.send({ t: 'hello', ...profile }); };
      ws.onerror = () => { clearTimeout(to); reject(new Error('Could not reach the matchmaking server.')); };
      ws.onclose = () => { this.room = null; this.closePeers(); this.emit('disconnected'); };
      ws.onmessage = (e) => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === 'welcome') { this.id = m.id; clearTimeout(to); this.syncClock(); resolve(this); }
        else this.onServer(m);
      };
    });
    return this.ready;
  }

  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }

  syncClock() {
    let n = 0;
    const ping = () => { if (!this.ws || this.ws.readyState !== 1) return; this.send({ t: 'ping', c: Date.now() }); if (++n < 6) setTimeout(ping, 150); };
    ping();
    clearInterval(this.clockTimer);
    this.clockTimer = setInterval(() => this.send({ t: 'ping', c: Date.now() }), 2000);
  }

  onServer(m) {
    switch (m.t) {
      case 'pong': {
        const now = Date.now(), rtt = now - m.c;
        if (rtt <= this.bestRtt * 1.5 || rtt < 40) { this.bestRtt = Math.min(this.bestRtt, rtt); this.offset = m.now + rtt / 2 - now; }
        this.rtt = rtt; break;
      }
      case 'room': {
        const prevHost = this.room?.hostId;
        this.room = m.code ? m : null;
        if (!this.room) { this.closePeers(); this.emit('room', null); break; }
        this.updatePeers(prevHost);
        this.emit('room', this.room);
        if (prevHost && prevHost !== m.hostId) this.emit('hostChanged', m.hostId);
        break;
      }
      case 'left': { const p = this.peers.get(m.id); if (p) { p.pc.close(); this.peers.delete(m.id); } this.emit('left', m.id); break; }
      case 'start': this.emit('start', m); break;
      case 'err': this.emit('error', m.msg); break;
      case 'signal': this.onSignal(m.from, m.d); break;
      case 'relay': this.stats.recv++; this.emit('msg', m.from, m.d.ch, m.d.m); break;
    }
  }

  // clients keep one connection to the host; the host accepts offers from everyone
  updatePeers() {
    const r = this.room; if (!r) return;
    const ids = new Set(r.players.map((p) => p.id));
    for (const [id, p] of this.peers) if (!ids.has(id) || (!this.isHost && id !== r.hostId)) { p.pc.close(); this.peers.delete(id); }
    if (!this.isHost && r.hostId && !this.peers.has(r.hostId)) this.createPeer(r.hostId, true);
  }

  createPeer(id, initiator) {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const p = { id, pc, u: null, r: null, pending: [], open: false };
    this.peers.set(id, p);
    pc.onicecandidate = (e) => { if (e.candidate) this.send({ t: 'signal', to: id, d: { ice: e.candidate } }); };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') { p.open = false; this.emit('peerState', id, 'failed'); } };
    const setup = (dc) => {
      dc.onopen = () => { p.open = !!(p.u && p.r && p.u.readyState === 'open' && p.r.readyState === 'open'); if (p.open) this.emit('peerState', id, 'open'); };
      dc.onclose = () => { p.open = false; };
      dc.onmessage = (e) => { this.stats.recv++; let m; try { m = JSON.parse(e.data); } catch { return; } this.emit('msg', id, dc.label, m); };
      if (dc.label === 'u') p.u = dc; else p.r = dc;
    };
    if (initiator) {
      setup(pc.createDataChannel('u', { ordered: false, maxRetransmits: 0 }));
      setup(pc.createDataChannel('r', { ordered: true }));
      pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => this.send({ t: 'signal', to: id, d: { sdp: pc.localDescription } })).catch(() => {});
    } else pc.ondatachannel = (e) => setup(e.channel);
    return p;
  }

  async onSignal(from, d) {
    let p = this.peers.get(from);
    if (d.sdp) {
      if (d.sdp.type === 'offer') { if (p) { p.pc.close(); this.peers.delete(from); } p = this.createPeer(from, false); }
      if (!p) return;
      try {
        await p.pc.setRemoteDescription(d.sdp);
        for (const c of p.pending) await p.pc.addIceCandidate(c).catch(() => {});
        p.pending = [];
        if (d.sdp.type === 'offer') { const a = await p.pc.createAnswer(); await p.pc.setLocalDescription(a); this.send({ t: 'signal', to: from, d: { sdp: p.pc.localDescription } }); }
      } catch (e) { console.warn('signal', e); }
    } else if (d.ice && p) {
      if (p.pc.remoteDescription) p.pc.addIceCandidate(d.ice).catch(() => {}); else p.pending.push(d.ice);
    }
  }

  sendTo(id, ch, m) {
    const p = this.peers.get(id); this.stats.sent++;
    const dc = p && (ch === 'u' ? p.u : p.r);
    if (dc && dc.readyState === 'open') { try { dc.send(JSON.stringify(m)); return; } catch { /* fall through */ } }
    this.stats.relayed++;
    this.send({ t: 'relay', to: id, d: { ch, m } });
  }
  toHost(ch, m) { if (this.room && !this.isHost) this.sendTo(this.room.hostId, ch, m); }
  toAll(ch, m) { if (!this.room) return; for (const pl of this.room.players) if (pl.id !== this.id) this.sendTo(pl.id, ch, m); }
  peerOpen(id) { return !!this.peers.get(id)?.open; }

  closePeers() { for (const p of this.peers.values()) p.pc.close(); this.peers.clear(); }

  quick() { this.send({ t: 'quick' }); }
  create(settings) { this.send({ t: 'create', settings }); }
  join(code) { this.send({ t: 'join', code }); }
  leave() { this.send({ t: 'leave' }); this.closePeers(); }
  profile(p) { this.send({ t: 'profile', ...p }); }
  settings(s) { this.send({ t: 'settings', settings: s }); }
  ready(v) { this.send({ t: 'ready', v }); }
  begin() { this.send({ t: 'begin' }); }
  raceOver() { this.send({ t: 'raceover' }); }
}
