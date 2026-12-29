export type PieceId = 'K' | 'D' | 'N' | 'A' | 'P' | 'F';
export type PlayerIdx = 0 | 1; // 0 = Red, 1 = Blue
export type TimeControlSec = 0 | 300 | 1200; // 0 = No Limit, 300 = 5 min, 1200 = 20 min
export type GameMode = '2p' | 'bot';
export type GamePhase = 'lobby' | 'playing' | 'finished';

export interface PieceSpec {
  id: PieceId;
  name: string;
  icon: string;
  move: 'step' | 'queen' | 'knight' | 'diag' | 'ortho';
  range: number;
  value: number;
  moveDesc: string;
}

export interface CellPiece {
  owner: PlayerIdx;
  id: PieceId;
}

export type Board = (CellPiece | null)[][];

export interface Coord {
  r: number;
  c: number;
}

export interface Move {
  r: number;
  c: number;
  nr: number;
  nc: number;
}

export interface BattleBreakdown {
  base: number;
  atkBonus: number;
  atkThrone: number;
  defThrone: number;
  prob: number;
}

export interface PlayerSlot {
  idx: PlayerIdx;
  name: string;
  clientId: string | null; // null if AI or unassigned
  isBot: boolean;
  connected: boolean;
}

export interface BattleEvent {
  id: number;
  r: number;
  c: number;
  nr: number;
  nc: number;
  atk: CellPiece;
  def: CellPiece;
  bd: BattleBreakdown;
  atkWins: boolean;
  isUpset: boolean;
  isRoyal: boolean;
  stage: 'courtyard' | 'volcano' | 'forest';
  choreo: 'clash_counter' | 'blitz_rush' | 'duel_destiny';
}

export interface PublicGameState {
  phase: GamePhase;
  mode: GameMode;
  timeLimitSec: TimeControlSec;
  players: [PlayerSlot, PlayerSlot];
  board: Board;
  turn: PlayerIdx;
  turnNum: number;
  clocks: [number, number];     // Remaining seconds in timed games
  thoughtSec: [number, number]; // Total thinking seconds elapsed
  lastMove: Move | null;
  animating: boolean;
  winner: PlayerIdx | null;
  winReason: string;
  winHeroId: PieceId;
  winByTimeout: boolean;
  log: string[];
}
