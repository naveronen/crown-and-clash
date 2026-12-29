import { describe, it, expect } from 'vitest';
import {
  createInitialBoard,
  countPieces,
  baseOdds,
  getBattleBreakdown,
  getMovesForPiece,
  checkPromotion,
  pickSmartBotMove,
  findKing,
  THRONE
} from '../src/index.js';

describe('Crown & Clash Engine', () => {
  it('initializes 12 pieces per player with both Kings', () => {
    const board = createInitialBoard();
    expect(countPieces(board)).toEqual([12, 12]);
    expect(findKing(board, 0)).toEqual({ r: 6, c: 3 });
    expect(findKing(board, 1)).toEqual({ r: 0, c: 3 });
  });

  it('enforces symmetric RPS cycle and Ranger vs Dragon counter', () => {
    expect(baseOdds('N', 'A')).toBe(0.75);
    expect(baseOdds('A', 'N')).toBe(0.25);
    expect(baseOdds('A', 'P')).toBe(0.75);
    expect(baseOdds('P', 'N')).toBe(0.75);
    expect(baseOdds('A', 'D')).toBe(0.65);
    expect(baseOdds('D', 'A')).toBe(0.35);
  });

  it('applies +10% attacker bonus and +10% Center Throne morale', () => {
    const normal = getBattleBreakdown('N', 'A', { r: 4, c: 4 }, { r: 2, c: 3 });
    expect(normal.prob).toBeCloseTo(0.85, 4);

    const onThrone = getBattleBreakdown('N', 'A', THRONE, { r: 2, c: 1 });
    expect(onThrone.prob).toBeCloseTo(0.95, 4);

    const defOnThrone = getBattleBreakdown('N', 'A', { r: 5, c: 4 }, THRONE);
    expect(defOnThrone.prob).toBeCloseTo(0.75, 4);
  });

  it('promotes Footman to Knight on enemy back row', () => {
    const board = createInitialBoard();
    board[0][0] = { owner: 0, id: 'F' };
    expect(checkPromotion(board, 0, 0)).toBe(true);
    expect(board[0][0]?.id).toBe('N');
  });

  it('runs 20 full Smart Bot vs Smart Bot games without crashing', () => {
    for (let g = 0; g < 20; g++) {
      const board = createInitialBoard();
      let turn: 0 | 1 = 0;
      let winner: 0 | 1 | null = null;
      for (let ply = 0; ply < 140 && winner === null; ply++) {
        const move = pickSmartBotMove(board, turn);
        if (!move) {
          winner = turn === 0 ? 1 : 0;
          break;
        }
        const atk = board[move.r][move.c]!;
        const def = board[move.nr][move.nc];
        if (!def) {
          board[move.nr][move.nc] = atk;
          board[move.r][move.c] = null;
          checkPromotion(board, move.nr, move.nc);
        } else {
          const bd = getBattleBreakdown(atk.id, def.id, { r: move.r, c: move.c }, { r: move.nr, c: move.nc });
          if (Math.random() < bd.prob) {
            board[move.nr][move.nc] = atk;
            board[move.r][move.c] = null;
            if (def.id === 'K') winner = atk.owner;
            else checkPromotion(board, move.nr, move.nc);
          } else {
            board[move.r][move.c] = null;
            if (atk.id === 'K') winner = def.owner;
          }
        }
        turn = turn === 0 ? 1 : 0;
      }
      expect(getMovesForPiece(board, 0, 0)).toBeDefined();
    }
  });
});
