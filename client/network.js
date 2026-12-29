// WebSocket Multiplayer Client for XENOBREAK: Neon Carnage
// Handles room discovery, creation/joining, 20Hz state sync, ping measurement,
// and cleanly decouples networking so Solo Offline Arcade works with zero server required.

import { MSG } from '../shared/protocol.js';

export class NetworkClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.playerId = null;
    this.room = null;
    this.pingMs = 0;
    this.handlers = new Map();
    this._pingTimer = null;
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, []);
    this.handlers.get(type).push(fn);
  }

  _emit(type, data) {
    const list = this.handlers.get(type);
    if (list) {
      for (const fn of list) fn(data);
    }
  }

  getDefaultUrl() {
    if (typeof window === 'undefined' || !window.location || !window.location.host) {
      return 'ws://localhost:8080';
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}`;
  }

  connect(url = this.getDefaultUrl()) {
    return new Promise((resolve, reject) => {
      this.disconnect();
      let settled = false;
      try {
        this.ws = new WebSocket(url);
      } catch (err) {
        reject(err);
        return;
      }

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.disconnect();
          reject(new Error('Connection timed out'));
        }
      }, 4500);

      this.ws.onopen = () => {
        this.connected = true;
        this._startPing();
      };

      this.ws.onmessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.type === MSG.WELCOME) {
          this.playerId = msg.playerId;
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            resolve(msg);
          }
        } else if (msg.type === MSG.PONG) {
          this.pingMs = Math.max(1, Date.now() - msg.t);
        } else if (msg.type === MSG.ROOM_JOINED) {
          this.room = msg.room;
        }
        this._emit(msg.type, msg);
      };

      this.ws.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error('Could not reach multiplayer server'));
        }
      };

      this.ws.onclose = () => {
        this.connected = false;
        this.room = null;
        this._stopPing();
        this._emit('disconnect', {});
      };
    });
  }

  disconnect() {
    this._stopPing();
    if (this.ws) {
      try { this.ws.close(); } catch {}
      this.ws = null;
    }
    this.connected = false;
    this.room = null;
  }

  _startPing() {
    this._stopPing();
    this._pingTimer = setInterval(() => {
      this.send(MSG.PING, { t: Date.now() });
    }, 2500);
  }

  _stopPing() {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }

  send(type, payload = {}) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type, ...payload }));
    }
  }

  requestRoomList() {
    this.send(MSG.ROOM_LIST);
  }

  createRoom(name, mode, team = 'human', code = '') {
    this.send(MSG.CREATE_ROOM, { name, mode, team, code });
  }

  joinRoom(code, name, team = 'human') {
    this.send(MSG.JOIN_ROOM, { code, name, team });
  }

  leaveRoom() {
    this.send(MSG.LEAVE_ROOM);
    this.room = null;
  }

  sendState(state) {
    this.send(MSG.PLAYER_STATE, state);
  }

  sendShoot(weaponId, hits) {
    this.send(MSG.PLAYER_SHOOT, { weaponId, hits });
  }

  sendBuyUpgrade(kind, id, weaponId) {
    this.send(MSG.BUY_UPGRADE, { kind, id, weaponId });
  }

  sendActivateStreak(streakId) {
    this.send(MSG.ACTIVATE_STREAK, { streakId });
  }

  sendGrenade(kind, x, y, z) {
    this.send(MSG.PLAYER_GRENADE, { kind, x, y, z });
  }
}
