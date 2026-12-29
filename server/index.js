// Launchable STOLEN WORLD Multiplayer HTTP + WebSocket Server
// Serves the browser FPS client AND hosts real-time multiplayer rooms over WebSocket.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MODES, MSG, PROTOCOL_VERSION, TEAMS } from '../shared/protocol.js';
import { GameRoom } from './room.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function createMultiplayerServer(port = Number(process.env.PORT) || 8080) {
  const rooms = new Map(); // code -> GameRoom
  const clients = new Map(); // ws -> { id, name, roomCode }
  let nextClientId = 1;

  const httpServer = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    // Health & Room Discovery REST endpoint for future matchmaking/deployment
    if (urlPath === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        game: 'STOLEN WORLD',
        protocol: PROTOCOL_VERSION,
        rooms: rooms.size,
        players: clients.size,
      }));
      return;
    }
    if (urlPath === '/api/rooms') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([...rooms.values()].map((r) => r.getSummary())));
      return;
    }

    // Serve client/ and shared/ static files safely
    let relPath = urlPath === '/' ? 'client/index.html' : urlPath.replace(/^\/+/, '');
    if (!relPath.startsWith('client/') && !relPath.startsWith('shared/')) {
      relPath = path.join('client', relPath);
    }
    const fullPath = path.resolve(ROOT_DIR, relPath);
    if (!fullPath.startsWith(ROOT_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.readFile(fullPath, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(fullPath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(data);
    });
  });

  const wss = new WebSocketServer({ server: httpServer });

  function send(ws, type, payload = {}) {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify({ type, ...payload }));
    }
  }

  function leaveCurrentRoom(client) {
    if (!client.roomCode) return;
    const room = rooms.get(client.roomCode);
    if (room) {
      room.removePlayer(client.id);
      if (room.players.size === 0) {
        room.destroy();
        rooms.delete(room.code);
      }
    }
    client.roomCode = null;
  }

  wss.on('connection', (ws) => {
    const id = 'p_' + nextClientId++;
    const client = { id, name: `MARINE-${id.slice(2)}`, roomCode: null };
    clients.set(ws, client);

    send(ws, MSG.WELCOME, {
      playerId: id,
      protocol: PROTOCOL_VERSION,
      rooms: [...rooms.values()].map((r) => r.getSummary()),
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (msg.type === MSG.PING) {
        send(ws, MSG.PONG, { t: msg.t });
        return;
      }

      if (msg.type === MSG.ROOM_LIST) {
        send(ws, MSG.ROOM_LIST, { rooms: [...rooms.values()].map((r) => r.getSummary()) });
        return;
      }

      if (msg.type === MSG.CREATE_ROOM) {
        leaveCurrentRoom(client);
        let code = (msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
        if (!code || rooms.has(code)) {
          do { code = generateRoomCode(); } while (rooms.has(code));
        }
        client.name = String(msg.name || client.name).slice(0, 18);
        const room = new GameRoom(code, id, {
          name: msg.roomName || `${client.name}'s LOBBY`,
          mode: msg.mode || MODES.COOP,
          maxPlayers: msg.maxPlayers || 8,
        });
        rooms.set(code, room);
        room.start();
        const res = room.addPlayer(ws, id, client.name, msg.team || TEAMS.HUMAN);
        client.roomCode = code;
        send(ws, MSG.ROOM_JOINED, {
          room: room.getSummary(),
          playerId: id,
          team: res.player.team,
        });
        return;
      }

      if (msg.type === MSG.JOIN_ROOM) {
        const code = String(msg.code || '').toUpperCase().trim();
        const room = rooms.get(code);
        if (!room) {
          send(ws, MSG.ROOM_ERROR, { error: `Room "${code}" not found` });
          return;
        }
        leaveCurrentRoom(client);
        client.name = String(msg.name || client.name).slice(0, 18);
        const res = room.addPlayer(ws, id, client.name, msg.team || TEAMS.HUMAN);
        if (!res.ok) {
          send(ws, MSG.ROOM_ERROR, { error: res.error });
          return;
        }
        client.roomCode = code;
        send(ws, MSG.ROOM_JOINED, {
          room: room.getSummary(),
          playerId: id,
          team: res.player.team,
        });
        return;
      }

      if (msg.type === MSG.LEAVE_ROOM) {
        leaveCurrentRoom(client);
        send(ws, MSG.ROOM_LIST, { rooms: [...rooms.values()].map((r) => r.getSummary()) });
        return;
      }

      if (client.roomCode) {
        const room = rooms.get(client.roomCode);
        if (room) room.handleMessage(id, msg);
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(client);
      clients.delete(ws);
    });
  });

  return {
    httpServer,
    wss,
    rooms,
    listen: () => new Promise((resolve) => {
      httpServer.listen(port, () => resolve(httpServer.address()));
    }),
    close: () => new Promise((resolve) => {
      for (const r of rooms.values()) r.destroy();
      rooms.clear();
      wss.close(() => httpServer.close(resolve));
    }),
  };
}

// Run directly when launched via `npm start` or `node server/index.js`
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const port = Number(process.env.PORT) || 8080;
  const server = createMultiplayerServer(port);
  server.listen().then((addr) => {
    const p = typeof addr === 'object' && addr ? addr.port : port;
    console.log(`[STOLEN WORLD] Multiplayer FPS server running on http://localhost:${p}`);
    console.log(`[STOLEN WORLD] WebSocket endpoint ready at ws://localhost:${p}`);
  });
}
