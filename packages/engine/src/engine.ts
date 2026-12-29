import {
  BattleBreakdown,
  Board,
  CellPiece,
  Coord,
  Move,
  PieceId,
  PieceSpec,
  PlayerIdx
} from './types.js';

export const ROWS = 7;
export const COLS = 7;
export const THRONE: Coord = { r: 3, c: 3 };
export const ATTACKER_BONUS = 0.10;
export const THRONE_BONUS = 0.10;

export const PIECES: Record<PieceId, PieceSpec> = {
  K: { id: 'K', name: 'King', icon: '👑', move: 'step', range: 1, value: 10.0, moveDesc: '1 any dir' },
  D: { id: 'D', name: 'Dragon', icon: '🐉', move: 'queen', range: 3, value: 5.0, moveDesc: '1–3 any dir' },
  N: { id: 'N', name: 'Knight', icon: '🐴', move: 'knight', range: 2, value: 3.2, moveDesc: 'Chess L-jump' },
  A: { id: 'A', name: 'Ranger', icon: '🏹', move: 'diag', range: 4, value: 3.3, moveDesc: '1–4 diagonal' },
  P: { id: 'P', name: 'Halberdier', icon: '🛡️', move: 'ortho', range: 4, value: 3.3, moveDesc: '1–4 straight' },
  F: { id: 'F', name: 'Footman', icon: '⚔️', move: 'step', range: 1, value: 1.5, moveDesc: '1 any dir' }
};

export const OVERRIDES: Record<string, number> = {
  'N:A': 0.75, 'A:P': 0.75, 'P:N': 0.75,
  'N:F': 0.72, 'A:F': 0.72, 'P:F': 0.72,
  'N:K': 0.72, 'A:K': 0.72, 'P:K': 0.72, 'F:K': 0.55,
  'D:F': 0.82, 'D:N': 0.68, 'D:P': 0.68, 'D:A': 0.35, 'D:K': 0.78
};

const P1_SETUP: Array<[number, number, PieceId]> = [
  [0, 0, 'P'], [0, 1, 'N'], [0, 2, 'D'], [0, 3, 'K'], [0, 4, 'A'], [0, 5, 'N'], [0, 6, 'P'],
  [1, 0, 'F'], [1, 2, 'F'], [1, 3, 'F'], [1, 4, 'F'], [1, 6, 'F']
];

const ORTHO: Array<[number, number]> = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const DIAG: Array<[number, number]> = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ALL: Array<[number, number]> = [...ORTHO, ...DIAG];
const KNIGHT: Array<[number, number]> = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]
];

export function createInitialBoard(): Board {
  const board: Board = Array.from({ length: ROWS }, () => Array<CellPiece | null>(COLS).fill(null));
  for (const [rb, c, pid] of P1_SETUP) {
    board[ROWS - 1 - rb][c] = { owner: 0, id: pid };
    board[rb][c] = { owner: 1, id: pid };
  }
  return board;
}

export function baseOdds(a: PieceId, b: PieceId): number {
  if (a === b) return 0.50;
  const fwd = OVERRIDES[`${a}:${b}`];
  if (fwd !== undefined) return fwd;
  const rev = OVERRIDES[`${b}:${a}`];
  if (rev !== undefined) return +(1 - rev).toFixed(4);
  return 0.50;
}

export function getBattleBreakdown(
  atkId: PieceId,
  defId: PieceId,
  atkSq: Coord,
  defSq: Coord
): BattleBreakdown {
  const base = baseOdds(atkId, defId);
  const atkThrone = atkSq.r === THRONE.r && atkSq.c === THRONE.c ? THRONE_BONUS : 0;
  const defThrone = defSq.r === THRONE.r && defSq.c === THRONE.c ? THRONE_BONUS : 0;
  const raw = base + ATTACKER_BONUS + atkThrone - defThrone;
  const prob = Math.max(0.05, Math.min(0.95, raw));
  return { base, atkBonus: ATTACKER_BONUS, atkThrone, defThrone, prob };
}

export function getMovesForPiece(board: Board, r: number, c: number): Move[] {
  const cell = board[r]?.[c];
  if (!cell) return [];
  const spec = PIECES[cell.id];
  const out: Move[] = [];
  if (spec.move === 'knight') {
    for (const [dr, dc] of KNIGHT) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
        const t = board[nr][nc];
        if (!t || t.owner !== cell.owner) out.push({ r, c, nr, nc });
      }
    }
  } else {
    const dirs = spec.move === 'ortho' ? ORTHO : spec.move === 'diag' ? DIAG : ALL;
    for (const [dr, dc] of dirs) {
      for (let s = 1; s <= spec.range; s++) {
        const nr = r + dr * s;
        const nc = c + dc * s;
        if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) break;
        const t = board[nr][nc];
        if (!t) {
          out.push({ r, c, nr, nc });
        } else {
          if (t.owner !== cell.owner) out.push({ r, c, nr, nc });
          break;
        }
      }
    }
  }
  return out;
}

export function getAllMoves(board: Board, owner: PlayerIdx): Move[] {
  const res: Move[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (board[r][c]?.owner === owner) res.push(...getMovesForPiece(board, r, c));
    }
  }
  return res;
}

export function isLegalMove(board: Board, owner: PlayerIdx, move: Move): boolean {
  const cell = board[move.r]?.[move.c];
  if (!cell || cell.owner !== owner) return false;
  return getMovesForPiece(board, move.r, move.c).some(
    m => m.nr === move.nr && m.nc === move.nc
  );
}

export function findKing(board: Board, owner: PlayerIdx): Coord | null {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = board[r][c];
      if (cell && cell.owner === owner && cell.id === 'K') return { r, c };
    }
  }
  return null;
}

export function countPieces(board: Board): [number, number] {
  let c0 = 0;
  let c1 = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = board[r][c];
      if (cell?.owner === 0) c0++;
      else if (cell?.owner === 1) c1++;
    }
  }
  return [c0, c1];
}

export function checkPromotion(board: Board, r: number, c: number): boolean {
  const cell = board[r]?.[c];
  if (!cell || cell.id !== 'F') return false;
  const promoRow = cell.owner === 0 ? 0 : ROWS - 1;
  if (r === promoRow) {
    cell.id = 'N';
    return true;
  }
  return false;
}

export function pickSmartBotMove(board: Board, player: PlayerIdx): Move | null {
  const opp: PlayerIdx = player === 0 ? 1 : 0;
  const oppKing = findKing(board, opp);
  const promoRow = player === 0 ? 0 : ROWS - 1;
  const oppMoves = getAllMoves(board, opp);
  const threats = new Map<string, Array<{ id: PieceId; sq: Coord }>>();
  for (const m of oppMoves) {
    const key = `${m.nr},${m.nc}`;
    const list = threats.get(key) ?? [];
    const piece = board[m.r][m.c];
    if (piece) list.push({ id: piece.id, sq: { r: m.r, c: m.c } });
    threats.set(key, list);
  }

  const moves = getAllMoves(board, player);
  if (moves.length === 0) return null;

  let bestScore = -1e9;
  let best: Move[] = [];

  for (const m of moves) {
    const atkPiece = board[m.r][m.c]!;
    const atkId = atkPiece.id;
    const atkSpec = PIECES[atkId];
    const target = board[m.nr][m.nc];
    let score = 0;

    if (target) {
      const defSpec = PIECES[target.id];
      const pWin = getBattleBreakdown(atkId, target.id, { r: m.r, c: m.c }, { r: m.nr, c: m.nc }).prob;
      if (target.id === 'K') {
        score += pWin * 250 - (1 - pWin) * atkSpec.value * 3.5;
      } else {
        const ev = pWin * defSpec.value - (1 - pWin) * atkSpec.value;
        score += ev * 12.5 + (pWin >= 0.65 ? 3.0 : 0);
        if (atkId === 'K') score -= (1 - pWin) * 140;
      }
    }

    if (atkId === 'F') {
      score += (Math.abs(m.r - promoRow) - Math.abs(m.nr - promoRow)) * 3.2;
      if (m.nr === promoRow) score += 18;
    }

    if (atkId !== 'K') {
      if (oppKing) {
        const oldD = Math.abs(m.r - oppKing.r) + Math.abs(m.c - oppKing.c);
        const newD = Math.abs(m.nr - oppKing.r) + Math.abs(m.nc - oppKing.c);
        score += (oldD - newD) * 1.6;
      }
      if (m.nr === THRONE.r && m.nc === THRONE.c) score += 4.0;
    } else {
      const backRow = player === 0 ? ROWS - 1 : 0;
      score -= Math.abs(m.nr - backRow) * 1.6;
    }

    const destThreats = threats.get(`${m.nr},${m.nc}`);
    if (destThreats) {
      let worst = 0;
      for (const th of destThreats) {
        const pOpp = getBattleBreakdown(th.id, atkId, th.sq, { r: m.nr, c: m.nc }).prob;
        const loss = pOpp * (atkId === 'K' ? 115 : atkSpec.value * 5.8);
        if (loss > worst) worst = loss;
      }
      score -= worst * (target ? 0.40 : 0.78);
    }

    if (atkId === 'K' && threats.has(`${m.r},${m.c}`) && !destThreats) score += 42;
    score += (Math.random() - 0.5) * 0.25;

    if (score > bestScore + 1e-6) {
      bestScore = score;
      best = [m];
    } else if (Math.abs(score - bestScore) <= 1e-6) {
      best.push(m);
    }
  }
  return best[Math.floor(Math.random() * best.length)];
}
