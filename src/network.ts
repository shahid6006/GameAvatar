import Peer, { DataConnection } from 'peerjs';
import { ArenaTheme, ElementId, GameMode, NetPacket, RoomPlayerInfo } from './types';

export interface NetworkCallbacks {
  onStatusChange: (status: 'idle' | 'connecting' | 'connected' | 'error', message?: string) => void;
  onLobbyUpdate: (mode: GameMode, arena: ArenaTheme, players: RoomPlayerInfo[]) => void;
  onMatchStart: (mode: GameMode, arena: ArenaTheme, players: RoomPlayerInfo[]) => void;
  onPacket: (fromPeerId: string, packet: NetPacket) => void;
}

const PEER_PREFIX = 'ea-arena-v1-';

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export class ArenaNetworkManager {
  private peer: Peer | null = null;
  private connections = new Map<string, DataConnection>();
  private callbacks: NetworkCallbacks;
  public isHost = false;
  public roomCode = '';
  public localPeerId = '';
  public players: RoomPlayerInfo[] = [];
  public mode: GameMode = '1v1';
  public arena: ArenaTheme = 'ruins';

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
  }

  public hostRoom(
    playerName: string,
    element: ElementId,
    mode: GameMode,
    arena: ArenaTheme,
  ): string {
    this.disconnect();
    this.isHost = true;
    this.mode = mode;
    this.arena = arena;
    this.roomCode = generateRoomCode();
    const peerId = `${PEER_PREFIX}${this.roomCode}`;
    this.callbacks.onStatusChange('connecting', 'Opening WebRTC room...');

    const peer = new Peer(peerId);
    this.peer = peer;

    peer.on('open', (id) => {
      this.localPeerId = id;
      this.players = [
        {
          peerId: id,
          name: playerName || 'HOST',
          element,
          team: 0,
          isHost: true,
        },
      ];
      this.callbacks.onStatusChange('connected', `Room ${this.roomCode} ready`);
      this.callbacks.onLobbyUpdate(this.mode, this.arena, [...this.players]);
    });

    peer.on('connection', (conn) => {
      const maxHumans = this.mode === '1v1' ? 2 : 4;
      if (this.players.length >= maxHumans) {
        conn.close();
        return;
      }

      conn.on('open', () => {
        this.connections.set(conn.peer, conn);
      });

      conn.on('data', (raw) => {
        const packet = raw as NetPacket;
        if (packet.type === 'join_info') {
          const team0Count = this.players.filter((p) => p.team === 0).length;
          const team1Count = this.players.filter((p) => p.team === 1).length;
          const maxPerTeam = this.mode === '1v1' ? 1 : 2;
          const assignedTeam: 0 | 1 =
            team1Count < maxPerTeam && (team1Count <= team0Count || team0Count >= maxPerTeam)
              ? 1
              : 0;

          const existingIdx = this.players.findIndex((p) => p.peerId === conn.peer);
          const info: RoomPlayerInfo = {
            peerId: conn.peer,
            name: packet.name || 'CHALLENGER',
            element: packet.element,
            team: existingIdx >= 0 ? this.players[existingIdx].team : assignedTeam,
            isHost: false,
          };
          if (existingIdx >= 0) {
            this.players[existingIdx] = info;
          } else {
            this.players.push(info);
          }
          this.broadcastLobby();
        } else {
          this.callbacks.onPacket(conn.peer, packet);
        }
      });

      conn.on('close', () => {
        this.connections.delete(conn.peer);
        this.players = this.players.filter((p) => p.peerId !== conn.peer);
        this.broadcastLobby();
      });
    });

    peer.on('error', (err) => {
      this.callbacks.onStatusChange('error', err.message || 'Room connection failed');
    });

    return this.roomCode;
  }

  public joinRoom(code: string, playerName: string, element: ElementId) {
    this.disconnect();
    this.isHost = false;
    const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleanCode) {
      this.callbacks.onStatusChange('error', 'Enter a valid room code');
      return;
    }
    this.roomCode = cleanCode;
    this.callbacks.onStatusChange('connecting', `Joining room ${cleanCode}...`);

    const peer = new Peer();
    this.peer = peer;

    peer.on('open', (id) => {
      this.localPeerId = id;
      const hostId = `${PEER_PREFIX}${cleanCode}`;
      const conn = peer.connect(hostId, { reliable: true });
      this.connections.set(hostId, conn);

      const timeout = window.setTimeout(() => {
        if (!conn.open) {
          this.callbacks.onStatusChange('error', 'Room not found or timed out (play AI Practice anytime)');
        }
      }, 7500);

      conn.on('open', () => {
        window.clearTimeout(timeout);
        this.callbacks.onStatusChange('connected', `Connected to ${cleanCode}`);
        conn.send({
          type: 'join_info',
          name: playerName || 'CHALLENGER',
          element,
        } satisfies NetPacket);
      });

      conn.on('data', (raw) => {
        const packet = raw as NetPacket;
        if (packet.type === 'lobby_state') {
          this.mode = packet.mode;
          this.arena = packet.arena;
          this.players = packet.players;
          this.callbacks.onLobbyUpdate(packet.mode, packet.arena, packet.players);
        } else if (packet.type === 'start_match') {
          this.mode = packet.mode;
          this.arena = packet.arena;
          this.players = packet.players;
          this.callbacks.onMatchStart(packet.mode, packet.arena, packet.players);
        } else {
          this.callbacks.onPacket(hostId, packet);
        }
      });

      conn.on('close', () => {
        window.clearTimeout(timeout);
        this.callbacks.onStatusChange('error', 'Disconnected from host');
      });

      conn.on('error', () => {
        window.clearTimeout(timeout);
        this.callbacks.onStatusChange('error', 'Connection error');
      });
    });

    peer.on('error', (err) => {
      this.callbacks.onStatusChange('error', err.message || 'Failed to connect');
    });
  }

  public updateHostLobbyConfig(element: ElementId, mode: GameMode, arena: ArenaTheme, name: string) {
    if (!this.isHost) return;
    this.mode = mode;
    this.arena = arena;
    const hostPlayer = this.players.find((p) => p.isHost);
    if (hostPlayer) {
      hostPlayer.element = element;
      hostPlayer.name = name || 'HOST';
    }
    this.broadcastLobby();
  }

  public updateGuestSelection(element: ElementId, name: string) {
    if (this.isHost) return;
    this.sendToHost({
      type: 'join_info',
      name: name || 'CHALLENGER',
      element,
    });
  }

  public broadcastLobby() {
    if (!this.isHost) return;
    const msg: NetPacket = {
      type: 'lobby_state',
      mode: this.mode,
      arena: this.arena,
      players: this.players,
    };
    this.broadcast(msg);
    this.callbacks.onLobbyUpdate(this.mode, this.arena, [...this.players]);
  }

  public broadcastStartMatch() {
    if (!this.isHost) return;
    const msg: NetPacket = {
      type: 'start_match',
      mode: this.mode,
      arena: this.arena,
      players: this.players,
    };
    this.broadcast(msg);
    this.callbacks.onMatchStart(this.mode, this.arena, [...this.players]);
  }

  public broadcast(packet: NetPacket) {
    for (const conn of this.connections.values()) {
      if (conn.open) {
        conn.send(packet);
      }
    }
  }

  public sendToHost(packet: NetPacket) {
    for (const conn of this.connections.values()) {
      if (conn.open) {
        conn.send(packet);
      }
    }
  }

  public disconnect() {
    for (const conn of this.connections.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.connections.clear();
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.players = [];
    this.roomCode = '';
    this.isHost = false;
    this.localPeerId = '';
  }
}
