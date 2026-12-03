// Powder Rush server: serves the game, runs quick-play matchmaking and private rooms, and relays WebRTC
// signalling (SDP + ICE). Game traffic goes peer to peer; if a DataChannel cannot open, peers fall back to
// relaying game messages through here. The server never simulates the race.
//   node server.js [port]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomInt } from 'node:crypto';
import { WebSocketServer } from 'ws';

const root = dirname(fileURLToPath(import.meta.url));
const port = +(process.env.PORT || process.argv[2] || 8100);
const MAX_PLAYERS = 8, QUICK_WAIT = 20000, MAX_ROOMS = 500;
const TRACKS = ['glacier', 'larch', 'spine', 'aurora', 'station'];
const TRACK_TOD = { glacier: 'bluebird', larch: 'golden', spine: 'alpenglow', aurora: 'night', station: 'dawn' };
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.md': 'text/markdown' };

const server = http.createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const ok = p === '/index.html' || p === '/styles.css' || p.startsWith('/src/');
  const file = normalize(join(root, p));
  if (!ok || !file.startsWith(root + sep)) { res.writeHead(404).end('Not found'); return; }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch { res.writeHead(404).end('Not found'); }
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
const rooms = new Map();   // code -> room
const clients = new Map(); // id -> client
let nextId = 1;

const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const send = (c, o) => { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(o)); };
const code6 = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 6; i++) s += A[randomInt(A.length)]; return s; };
const randomSettings = () => { const track = TRACKS[randomInt(TRACKS.length)]; const r = Math.random(); return { track, tod: TRACK_TOD[track], weather: r < 0.65 ? 'clear' : r < 0.88 ? 'light' : 'heavy', bots: true }; };

function roomView(r) {
  return { t: 'room', code: r.code, public: r.public, hostId: r.hostId, state: r.state, settings: r.settings, timerEnd: r.timerEnd, race: r.race,
    players: [...r.players.values()].map((c) => ({ id: c.id, name: c.name, rider: c.rider, board: c.board, ready: c.ready })) };
}
function broadcast(r, o, except) { for (const c of r.players.values()) if (c !== except) send(c, o); }
function syncRoom(r) { broadcast(r, roomView(r)); }

function makeRoom(pub, settings) {
  let code; do code = code6(); while (rooms.has(code));
  const r = { code, public: pub, players: new Map(), hostId: 0, state: 'lobby', settings: settings || randomSettings(), timerEnd: 0, race: 0, timer: null };
  rooms.set(code, r);
  return r;
}

function armQuickTimer(r, ms = QUICK_WAIT) {
  if (!r.public || r.state !== 'lobby') return;
  clearTimeout(r.timer);
  r.timerEnd = Date.now() + ms;
  r.timer = setTimeout(() => startRace(r), ms);
}

function startRace(r) {
  clearTimeout(r.timer);
  if (r.state !== 'lobby' || r.players.size === 0) return;
  r.state = 'race'; r.race++; r.timerEnd = 0;
  if (r.public) { r.settings = randomSettings(); }
  const grid = [...r.players.keys()].sort(() => Math.random() - 0.5);
  syncRoom(r);
  broadcast(r, { t: 'start', settings: r.settings, startAt: Date.now() + 7000, grid, race: r.race, seed: randomInt(1e9) });
}

function joinRoom(c, r) {
  leaveRoom(c);
  if (r.players.size >= MAX_PLAYERS) return send(c, { t: 'err', msg: 'That room is full.' });
  c.room = r; c.ready = false; r.players.set(c.id, c);
  if (!r.hostId || !r.players.has(r.hostId)) r.hostId = c.id;
  syncRoom(r);
  if (r.public && r.state === 'lobby') {
    if (r.players.size >= MAX_PLAYERS) armQuickTimer(r, 3000);
    else if (!r.timerEnd) armQuickTimer(r);
    syncRoom(r);
  }
}

function leaveRoom(c) {
  const r = c.room; if (!r) return;
  r.players.delete(c.id); c.room = null;
  if (r.players.size === 0) { clearTimeout(r.timer); rooms.delete(r.code); return; }
  if (r.hostId === c.id) r.hostId = r.players.keys().next().value; // oldest remaining player hosts
  broadcast(r, { t: 'left', id: c.id });
  syncRoom(r);
}

wss.on('connection', (ws, req) => {
  const c = { id: nextId++, ws, name: 'Rider', rider: 'kaia', board: 'allmtn', room: null, ready: false, alive: true };
  clients.set(c.id, c);
  ws.on('pong', () => (c.alive = true));
  let tokens = 400, last = Date.now();
  ws.on('message', (raw) => {
    const now = Date.now(); tokens = Math.min(400, tokens + ((now - last) / 1000) * 300); last = now;
    if (--tokens < 0) return;
    let m; try { m = JSON.parse(raw.toString()); } catch { return; }
    const r = c.room;
    switch (m.t) {
      case 'hello':
        c.name = clean(m.name, 16) || 'Rider'; c.rider = clean(m.rider, 12); c.board = clean(m.board, 12);
        send(c, { t: 'welcome', id: c.id, now }); break;
      case 'ping': send(c, { t: 'pong', c: m.c, now }); break;
      case 'profile':
        c.name = clean(m.name, 16) || c.name; c.rider = clean(m.rider, 12) || c.rider; c.board = clean(m.board, 12) || c.board;
        if (r) syncRoom(r); break;
      case 'quick': {
        let room = null;
        for (const x of rooms.values()) if (x.public && x.state === 'lobby' && x.players.size < MAX_PLAYERS && x !== r) { if (!room || x.players.size > room.players.size) room = x; }
        if (!room) { if (rooms.size >= MAX_ROOMS) return send(c, { t: 'err', msg: 'Server is full, try again soon.' }); room = makeRoom(true); }
        joinRoom(c, room); break;
      }
      case 'create': {
        if (rooms.size >= MAX_ROOMS) return send(c, { t: 'err', msg: 'Server is full, try again soon.' });
        const s = m.settings || {};
        const room = makeRoom(false, { track: TRACKS.includes(s.track) ? s.track : 'glacier', tod: clean(s.tod, 12) || 'bluebird', weather: clean(s.weather, 12) || 'clear', bots: s.bots !== false });
        joinRoom(c, room); break;
      }
      case 'join': {
        const room = rooms.get(clean(m.code, 6).toUpperCase());
        if (!room) return send(c, { t: 'err', msg: 'No room with that code.' });
        if (room.state !== 'lobby') return send(c, { t: 'err', msg: 'That race has already started. Try again in a minute.' });
        joinRoom(c, room); break;
      }
      case 'leave': leaveRoom(c); send(c, { t: 'room', code: null }); break;
      case 'settings':
        if (r && !r.public && r.hostId === c.id && r.state === 'lobby') {
          const s = m.settings || {};
          r.settings = { track: TRACKS.includes(s.track) ? s.track : r.settings.track, tod: clean(s.tod, 12) || r.settings.tod, weather: clean(s.weather, 12) || r.settings.weather, bots: s.bots !== false };
          syncRoom(r);
        } break;
      case 'ready': if (r) { c.ready = !!m.v; syncRoom(r); } break;
      case 'begin': if (r && r.hostId === c.id && !r.public) startRace(r); break;
      case 'raceover':
        if (r && r.hostId === c.id && r.state === 'race') {
          r.state = 'lobby'; for (const p of r.players.values()) p.ready = false;
          if (r.public) armQuickTimer(r, 25000);
          syncRoom(r);
        } break;
      case 'signal': case 'relay': {
        if (!r) return;
        const payload = { t: m.t, from: c.id, d: m.d };
        if (m.to === '*') broadcast(r, payload, c);
        else { const to = r.players.get(+m.to); if (to) send(to, payload); }
        break;
      }
    }
  });
  ws.on('close', () => { leaveRoom(c); clients.delete(c.id); });
});

setInterval(() => { for (const c of clients.values()) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; c.ws.ping(); } }, 15000);

server.listen(port, () => console.log(`Powder Rush at http://localhost:${port}`));
