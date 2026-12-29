import QRCode from 'qrcode';
import {
  BattleEvent,
  checkPromotion,
  COLS,
  countPieces,
  createInitialBoard,
  GameMode,
  getAllMoves,
  getBattleBreakdown,
  isLegalMove,
  Move,
  PieceId,
  PIECES,
  pickSmartBotMove,
  PlayerIdx,
  PublicGameState,
  ROWS,
  THRONE,
  TimeControlSec
} from '@crown-and-clash/engine';
import { ARENA_STAGES, ArenaController, FIGHT_CHOREOS } from './arena.js';
import { SFX } from './sound.js';

const arena = new ArenaController(
  document.getElementById('arenaOverlay')!,
  document.getElementById('arenaCanvas') as HTMLCanvasElement,
  document.getElementById('arenaPlayAgainBtn') as HTMLButtonElement
);

let state: PublicGameState = createLobbyState('bot', 0);
let ws: WebSocket | null = null;
let battleSeq = 0;
let botTimer: number | null = null;
let clockTimer: number | null = null;
let lastTickAt = performance.now();
let lastBeepSec = -1;

function createLobbyState(mode: GameMode, timeLimitSec: TimeControlSec): PublicGameState {
  return {
    phase: 'lobby',
    mode,
    timeLimitSec,
    players: [
      { idx: 0, name: 'Red Player', clientId: null, isBot: false, connected: false },
      {
        idx: 1,
        name: mode === 'bot' ? '🤖 Smart Bot' : 'Blue Player',
        clientId: null,
        isBot: mode === 'bot',
        connected: mode === 'bot'
      }
    ],
    board: createInitialBoard(),
    turn: 0,
    turnNum: 1,
    clocks: [timeLimitSec, timeLimitSec],
    thoughtSec: [0, 0],
    lastMove: null,
    animating: false,
    winner: null,
    winReason: '',
    winHeroId: 'K',
    winByTimeout: false,
    log: []
  };
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function broadcastState(): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'state', state }));
  }
}

function setMode(mode: GameMode): void {
  if (state.phase !== 'lobby') return;
  state.mode = mode;
  if (mode === 'bot') {
    state.players[1] = { idx: 1, name: '🤖 Smart Bot', clientId: null, isBot: true, connected: true };
  } else if (state.players[1].isBot) {
    state.players[1] = { idx: 1, name: 'Blue Player', clientId: null, isBot: false, connected: false };
  }
  renderTV();
  broadcastState();
}

function setTimeControl(sec: TimeControlSec): void {
  if (state.phase !== 'lobby') return;
  state.timeLimitSec = sec;
  state.clocks = [sec, sec];
  renderTV();
  broadcastState();
}

function canStartGame(): boolean {
  if (state.mode === 'bot') {
    return Boolean(state.players[0].clientId);
  }
  return Boolean(state.players[0].clientId && state.players[1].clientId);
}

function startGame(): void {
  if (!canStartGame()) {
    SFX.tap();
    return;
  }
  if (botTimer) { window.clearTimeout(botTimer); botTimer = null; }
  if (clockTimer) { window.clearInterval(clockTimer); clockTimer = null; }
  arena.stop();

  state.phase = 'playing';
  state.board = createInitialBoard();
  state.turn = 0;
  state.turnNum = 1;
  state.clocks = [state.timeLimitSec, state.timeLimitSec];
  state.thoughtSec = [0, 0];
  state.lastMove = null;
  state.animating = false;
  state.winner = null;
  state.winReason = '';
  state.winHeroId = 'K';
  state.winByTimeout = false;
  state.log = [
    state.timeLimitSec > 0
      ? `⚔️ Battle begins! (${state.timeLimitSec / 60} min clock per player)`
      : '⚔️ Battle begins! Slay the enemy King to win.'
  ];
  lastTickAt = performance.now();
  lastBeepSec = -1;

  SFX.gong();
  startClockLoop();
  renderTV();
  broadcastState();
  maybeScheduleBot();
}

function returnToLobby(): void {
  if (botTimer) { window.clearTimeout(botTimer); botTimer = null; }
  if (clockTimer) { window.clearInterval(clockTimer); clockTimer = null; }
  arena.stop();
  state.phase = 'lobby';
  state.animating = false;
  state.winner = null;
  renderTV();
  broadcastState();
}

function startClockLoop(): void {
  if (clockTimer) window.clearInterval(clockTimer);
  let lastBroadcast = performance.now();
  clockTimer = window.setInterval(() => {
    if (state.phase !== 'playing' || state.winner !== null) return;
    const now = performance.now();
    const dt = (now - lastTickAt) / 1000;
    lastTickAt = now;
    if (state.animating) return;

    const p = state.turn;
    state.thoughtSec[p] += dt;
    if (state.timeLimitSec > 0) {
      state.clocks[p] = Math.max(0, state.clocks[p] - dt);
      const secLeft = Math.ceil(state.clocks[p]);
      if (secLeft <= 10 && secLeft > 0 && secLeft !== lastBeepSec) {
        lastBeepSec = secLeft;
        SFX.tick();
      }
      updateClockDOM();
      if (state.clocks[p] <= 0) {
        if (clockTimer) { window.clearInterval(clockTimer); clockTimer = null; }
        triggerTimeoutLoss(p);
        return;
      }
    } else {
      updateClockDOM();
    }

    if (now - lastBroadcast >= 1000) {
      lastBroadcast = now;
      broadcastState();
    }
  }, 200);
}

function triggerTimeoutLoss(loser: PlayerIdx): void {
  if (state.winner !== null) return;
  state.animating = true;
  const loserName = state.players[loser].name;
  broadcastState();

  arena.playClockStrikeKing(loser, loserName, () => {
    state.animating = false;
    const winner: PlayerIdx = loser === 0 ? 1 : 0;
    const reason = `${loserName} ran out of time — the clock struck their King!`;
    state.log.unshift(`⏰ ${reason}`);
    finishMatch(winner, reason, 'K', true);
  });
}

function playBoardChargeAnimation(
  r: number,
  c: number,
  nr: number,
  nc: number,
  atk: { owner: PlayerIdx; id: PieceId },
  def: { owner: PlayerIdx; id: PieceId },
  onDone: () => void
): void {
  const grid = document.getElementById('boardGrid')!;
  const wrap = document.getElementById('boardWrap')!;
  const oldFx = document.getElementById('chargeFxLayer');
  if (oldFx) oldFx.remove();

  renderTV();
  const rect = grid.getBoundingClientRect();
  const wrapRect = wrap.getBoundingClientRect();
  const offX = rect.left - wrapRect.left;
  const offY = rect.top - wrapRect.top;
  const sqW = rect.width / COLS;
  const sqH = rect.height / ROWS;
  const x1 = offX + (c + 0.5) * sqW;
  const y1 = offY + (r + 0.5) * sqH;
  const x2 = offX + (nc + 0.5) * sqW;
  const y2 = offY + (nr + 0.5) * sqH;
  const col = atk.owner === 0 ? '#EF4444' : '#3B82F6';

  const layer = document.createElement('div');
  layer.id = 'chargeFxLayer';
  layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:25;overflow:hidden;border-radius:20px;';

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.style.cssText = 'position:absolute;inset:0;';
  svg.innerHTML = `
    <defs>
      <marker id="tvAtkArrow" markerWidth="10" markerHeight="10" refX="7" refY="3.5" orient="auto">
        <polygon points="0 0, 10 3.5, 0 7" fill="#FACC15" />
      </marker>
    </defs>
    <circle cx="${x1}" cy="${y1}" r="${sqW * 0.42}" fill="none" stroke="#FACC15" stroke-width="5" stroke-dasharray="8 5" />
    <circle cx="${x2}" cy="${y2}" r="${sqW * 0.46}" fill="rgba(244,63,94,0.3)" stroke="#F43F5E" stroke-width="6" />
    <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="11" stroke-linecap="round" opacity="0.55" />
    <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#FACC15" stroke-width="5" stroke-linecap="round" stroke-dasharray="12 7" marker-end="url(#tvAtkArrow)" />
  `;
  layer.appendChild(svg);

  const mover = document.createElement('div');
  const sz = sqW * 0.86;
  mover.className = `piece-token ${atk.owner === 0 ? 'piece-p0' : 'piece-p1'}`;
  mover.textContent = PIECES[atk.id].icon;
  mover.style.cssText = `
    position:absolute;
    width:${sz}px;height:${sz}px;
    left:${x1 - sz / 2}px;top:${y1 - sz / 2}px;
    box-shadow:0 0 26px #FACC15, 0 6px 18px rgba(0,0,0,0.65);
    transform:scale(1.12);
    transition:left 0.58s cubic-bezier(0.22, 1, 0.36, 1), top 0.58s cubic-bezier(0.22, 1, 0.36, 1), transform 0.58s ease;
  `;
  layer.appendChild(mover);

  const tag = document.createElement('div');
  tag.style.cssText = 'position:absolute;top:14px;left:50%;transform:translateX(-50%);background:rgba(15,23,42,0.94);border:2px solid #FACC15;color:#FEF08A;padding:6px 16px;border-radius:999px;font-size:15px;font-weight:900;white-space:nowrap;box-shadow:0 6px 18px rgba(0,0,0,0.6);';
  tag.textContent = `⚔️ ${state.players[atk.owner].name}'s ${PIECES[atk.id].icon} ${PIECES[atk.id].name} attacks ${PIECES[def.id].icon} ${PIECES[def.id].name}!`;
  layer.appendChild(tag);

  wrap.appendChild(layer);
  SFX.charge();

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      mover.style.left = `${x2 - sz / 2}px`;
      mover.style.top = `${y2 - sz / 2}px`;
      mover.style.transform = 'scale(1.28)';
    });
  });

  window.setTimeout(() => {
    layer.remove();
    onDone();
  }, 880);
}

function executeMove(owner: PlayerIdx, move: Move): void {
  if (state.phase !== 'playing' || state.animating || state.winner !== null) return;
  if (state.turn !== owner) return;
  if (!isLegalMove(state.board, owner, move)) return;

  const { r, c, nr, nc } = move;
  const atk = state.board[r][c]!;
  const def = state.board[nr][nc];
  state.lastMove = { r, c, nr, nc };

  if (!def) {
    SFX.move();
    state.board[nr][nc] = atk;
    state.board[r][c] = null;
    if (checkPromotion(state.board, nr, nc)) {
      SFX.upset();
      state.log.unshift(`🌟 ${owner === 0 ? '🔴' : '🔵'} Footman promoted to 🐴 Knight!`);
    }
    advanceTurn();
    return;
  }

  // Battle! First animate the attacking piece charging across the board!
  state.animating = true;
  const bd = getBattleBreakdown(atk.id, def.id, { r, c }, { r: nr, c: nc });
  const atkWins = Math.random() < bd.prob;
  const isUpset = (atkWins && bd.prob < 0.5) || (!atkWins && bd.prob > 0.5);
  const isRoyal = def.id === 'K' || atk.id === 'K';

  const ev: BattleEvent = {
    id: ++battleSeq,
    r, c, nr, nc, atk, def, bd, atkWins, isUpset, isRoyal,
    stage: ARENA_STAGES[Math.floor(Math.random() * ARENA_STAGES.length)],
    choreo: FIGHT_CHOREOS[Math.floor(Math.random() * FIGHT_CHOREOS.length)]
  };
  broadcastState();

  playBoardChargeAnimation(r, c, nr, nc, atk, def, () => {
    if (state.phase !== 'playing' || state.winner !== null) return;
    arena.playBattle(ev, () => {
    state.animating = false;
    const whoAtk = atk.owner === 0 ? '🔴' : '🔵';
    const whoDef = def.owner === 0 ? '🔴' : '🔵';
    if (atkWins) {
      state.board[nr][nc] = atk;
      state.board[r][c] = null;
      state.log.unshift(
        `${whoAtk} ${PIECES[atk.id].icon}${PIECES[atk.id].name} (${Math.round(bd.prob * 100)}%) defeated ${whoDef} ${PIECES[def.id].icon}${PIECES[def.id].name}!${isUpset ? ' 🔥' : ''}`
      );
      if (def.id === 'K') {
        finishMatch(atk.owner, `${PIECES[atk.id].name} slew the enemy King!`, atk.id, false);
        return;
      }
      if (checkPromotion(state.board, nr, nc)) {
        SFX.upset();
        state.log.unshift(`🌟 ${whoAtk} Footman promoted to 🐴 Knight!`);
      }
    } else {
      state.board[r][c] = null;
      state.log.unshift(
        `${whoDef} ${PIECES[def.id].icon}${PIECES[def.id].name} (${Math.round((1 - bd.prob) * 100)}%) held off ${whoAtk} ${PIECES[atk.id].icon}${PIECES[atk.id].name}!${isUpset ? ' 🔥' : ''}`
      );
      if (atk.id === 'K') {
        finishMatch(def.owner, `${PIECES[def.id].name} slew the charging King!`, def.id, false);
        return;
      }
    }
    if (state.log.length > 20) state.log.pop();
    advanceTurn();
    });
  });
}

function advanceTurn(): void {
  if (state.turn === 1) state.turnNum++;
  state.turn = state.turn === 0 ? 1 : 0;
  lastTickAt = performance.now();
  lastBeepSec = -1;
  renderTV();
  broadcastState();
  maybeScheduleBot();
}

function maybeScheduleBot(): void {
  if (state.phase !== 'playing' || state.winner !== null || state.animating) return;
  const activePlayer = state.players[state.turn];
  if (!activePlayer.isBot) return;

  if (botTimer) window.clearTimeout(botTimer);
  botTimer = window.setTimeout(() => {
    botTimer = null;
    if (state.phase !== 'playing' || state.winner !== null || state.animating) return;
    if (!state.players[state.turn].isBot) return;
    try {
      const m = pickSmartBotMove(state.board, state.turn);
      if (m) executeMove(state.turn, m);
      else finishMatch(state.turn === 0 ? 1 : 0, 'Opponent has no legal moves!', 'K', false);
    } catch {
      const fallback = getAllMoves(state.board, state.turn)[0];
      if (fallback) executeMove(state.turn, fallback);
      else finishMatch(state.turn === 0 ? 1 : 0, 'Opponent has no legal moves!', 'K', false);
    }
  }, 560);
}

function finishMatch(winner: PlayerIdx, reason: string, heroId: PieceId, byTimeout: boolean): void {
  if (clockTimer) { window.clearInterval(clockTimer); clockTimer = null; }
  if (botTimer) { window.clearTimeout(botTimer); botTimer = null; }
  state.phase = 'finished';
  state.winner = winner;
  state.winReason = reason;
  state.winHeroId = heroId;
  state.winByTimeout = byTimeout;
  renderTV();
  broadcastState();
  arena.playPostFightVictory(winner, state.players[winner].name, reason, heroId, state.turnNum);
}

function handlePhoneMessage(raw: string): void {
  let msg: Record<string, unknown>;
  try { msg = JSON.parse(raw); } catch { return; }

  const type = msg.type as string;
  const clientId = String(msg.clientId || '');

  if (clientId && type !== 'clientDisconnected') {
    const existing = state.players.find(p => p.clientId === clientId);
    if (existing && !existing.connected) {
      existing.connected = true;
      renderTV();
      broadcastState();
    }
  }

  if (type === 'ping' || type === 'reconnect') {
    return;
  } else if (type === 'join') {
    const name = String(msg.name || '').trim().slice(0, 18) || 'Player';
    const pref = msg.preferSlot as number | undefined;
    // Reconnect existing slot?
    let slot = state.players.find(p => p.clientId === clientId);
    if (!slot) {
      if (pref === 0 || pref === 1) {
        if (!state.players[pref].clientId || !state.players[pref].connected) {
          slot = state.players[pref];
        }
      }
      if (!slot) slot = state.players.find(p => !p.clientId && !p.isBot);
      if (!slot && state.phase === 'lobby' && state.players[1].isBot) {
        // 2nd phone joined -> switch to 2-player automatically!
        state.mode = '2p';
        state.players[1] = { idx: 1, name, clientId, isBot: false, connected: true };
        slot = state.players[1];
      }
    }
    if (slot) {
      slot.clientId = clientId;
      slot.name = name;
      slot.isBot = false;
      slot.connected = true;
      SFX.tap();
      renderTV();
      broadcastState();
    }
  } else if (type === 'clientDisconnected') {
    const slot = state.players.find(p => p.clientId === clientId);
    if (slot) {
      slot.connected = false;
      renderTV();
      broadcastState();
    }
  } else if (type === 'setConfig' && state.phase === 'lobby') {
    if (msg.mode === 'bot' || msg.mode === '2p') setMode(msg.mode);
    if (msg.timeLimitSec === 0 || msg.timeLimitSec === 300 || msg.timeLimitSec === 1200) {
      setTimeControl(msg.timeLimitSec);
    }
  } else if (type === 'startGame' && state.phase === 'lobby') {
    startGame();
  } else if (type === 'newGame') {
    startGame();
  } else if (type === 'move') {
    const slot = state.players.find(p => p.clientId === clientId);
    if (!slot) return;
    const m = msg.move as Move | undefined;
    if (m) executeMove(slot.idx, m);
  }
}

function updateClockDOM(): void {
  const isTimed = state.timeLimitSec > 0;
  ([0, 1] as PlayerIdx[]).forEach(p => {
    const el = document.getElementById(p === 0 ? 'hudP0Clock' : 'hudP1Clock')!;
    const val = isTimed ? state.clocks[p] : state.thoughtSec[p];
    el.textContent = `⏱ ${formatClock(val)}`;
    el.className = 'hud-clock';
    if (isTimed && state.winner === null) {
      if (val <= 15) el.classList.add('danger');
      else if (val <= 60) el.classList.add('warn');
    }
  });
}

function renderTV(): void {
  const lobbyView = document.getElementById('lobbyView')!;
  const gameView = document.getElementById('gameView')!;

  if (state.phase === 'lobby') {
    lobbyView.classList.remove('hidden');
    gameView.classList.add('hidden');

    document.getElementById('lobbyP0Name')!.textContent = state.players[0].clientId
      ? state.players[0].name
      : 'Waiting for Phone...';
    document.getElementById('lobbyP0Status')!.textContent = state.players[0].connected
      ? '✅ Connected'
      : state.players[0].clientId
        ? '🔄 Reconnecting...'
        : 'Scan QR code to join';

    document.getElementById('lobbyP1Name')!.textContent = state.players[1].isBot
      ? '🤖 Smart Bot'
      : state.players[1].clientId
        ? state.players[1].name
        : 'Waiting for 2nd Phone...';
    document.getElementById('lobbyP1Status')!.textContent = state.players[1].isBot
      ? 'Ready to battle (or scan 2nd phone)'
      : state.players[1].connected
        ? '✅ Connected'
        : state.players[1].clientId
          ? '🔄 Reconnecting...'
          : 'Scan QR code to join as Blue';

    document.getElementById('modeBotBtn')!.classList.toggle('active', state.mode === 'bot');
    document.getElementById('mode2pBtn')!.classList.toggle('active', state.mode === '2p');
    document.getElementById('time0Btn')!.classList.toggle('active', state.timeLimitSec === 0);
    document.getElementById('time300Btn')!.classList.toggle('active', state.timeLimitSec === 300);
    document.getElementById('time1200Btn')!.classList.toggle('active', state.timeLimitSec === 1200);

    const startBtn = document.getElementById('startGameBtn') as HTMLButtonElement;
    const ready = canStartGame();
    startBtn.disabled = !ready;
    if (ready) {
      startBtn.textContent = '⚔️ Start Battle';
    } else if (state.mode === 'bot') {
      startBtn.textContent = '📱 Scan QR Code with 1 Phone to Start';
    } else {
      const count =
        (state.players[0].clientId ? 1 : 0) +
        (state.players[1].clientId ? 1 : 0);
      startBtn.textContent = count === 0
        ? '📱 Scan QR Code with 2 Phones to Start'
        : '📱 Waiting for 2nd Phone (1/2 Joined)...';
    }
    return;
  }

  lobbyView.classList.add('hidden');
  gameView.classList.remove('hidden');

  const [c0, c1] = countPieces(state.board);
  document.getElementById('hudP0Name')!.textContent = `🔴 ${state.players[0].name}`;
  document.getElementById('hudP0Pieces')!.textContent = `${c0} pieces`;
  document.getElementById('hudP1Name')!.textContent = `🔵 ${state.players[1].name}`;
  document.getElementById('hudP1Pieces')!.textContent = `${c1} pieces`;

  const hudP0 = document.getElementById('hudP0')!;
  const hudP1 = document.getElementById('hudP1')!;
  hudP0.classList.toggle('active-red', state.turn === 0 && state.winner === null);
  hudP1.classList.toggle('active-blue', state.turn === 1 && state.winner === null);

  document.getElementById('turnLabel')!.textContent = `Turn ${state.turnNum}`;
  document.getElementById('clockModeLabel')!.textContent =
    state.timeLimitSec > 0 ? `${state.timeLimitSec / 60}m Clock` : 'No Limit';
  updateClockDOM();

  const grid = document.getElementById('boardGrid')!;
  grid.innerHTML = '';
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const sq = document.createElement('div');
      const isThrone = r === THRONE.r && c === THRONE.c;
      const isLast =
        state.lastMove &&
        ((state.lastMove.r === r && state.lastMove.c === c) ||
          (state.lastMove.nr === r && state.lastMove.nc === c));
      sq.className = `sq ${isThrone ? 'sq-throne' : (r + c) % 2 === 0 ? 'sq-light' : 'sq-dark'}${isLast ? ' sq-last' : ''}`;

      const cell = state.board[r][c];
      if (isThrone && !cell) {
        const star = document.createElement('span');
        star.textContent = '⭐';
        star.style.fontSize = '2.8vh';
        star.style.opacity = '0.55';
        sq.appendChild(star);
      }
      if (cell) {
        const tok = document.createElement('div');
        tok.className = `piece-token ${cell.owner === 0 ? 'piece-p0' : 'piece-p1'}`;
        tok.textContent = PIECES[cell.id].icon;
        sq.appendChild(tok);
      }
      grid.appendChild(sq);
    }
  }

  const throneCell = state.board[THRONE.r][THRONE.c];
  const throneEl = document.getElementById('tvThroneStatus');
  if (throneEl) {
    if (throneCell) {
      const who = throneCell.owner === 0 ? '🔴' : '🔵';
      throneEl.textContent = `⭐ Throne: ${who} ${PIECES[throneCell.id].icon} ${PIECES[throneCell.id].name} (+10% Atk & Def!)`;
    } else {
      throneEl.textContent = '⭐ Center Throne: Empty (+10% Atk & Def)';
    }
  }

  const logEl = document.getElementById('battleLog')!;
  logEl.innerHTML = state.log
    .slice(0, 8)
    .map(line => `<div class="log-item">${line}</div>`)
    .join('');
}

async function initNetwork(): Promise<void> {
  try {
    const res = await fetch('/api/info');
    const data = (await res.json()) as { joinUrl: string };
    document.getElementById('joinUrlText')!.textContent = data.joinUrl;
    const qrCanvas = document.getElementById('qrCanvas') as HTMLCanvasElement;
    await QRCode.toCanvas(qrCanvas, data.joinUrl, { width: 280, margin: 1 });
  } catch {
    document.getElementById('joinUrlText')!.textContent = `${location.origin}/phone.html`;
  }

  const connectWs = () => {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws?role=tv`);
    ws.onopen = () => broadcastState();
    ws.onmessage = ev => handlePhoneMessage(String(ev.data));
    ws.onclose = () => window.setTimeout(connectWs, 1500);
  };
  connectWs();
}

// TV Remote / Click Controls
document.getElementById('modeBotBtn')!.onclick = () => { SFX.tap(); setMode('bot'); };
document.getElementById('mode2pBtn')!.onclick = () => { SFX.tap(); setMode('2p'); };
document.getElementById('time0Btn')!.onclick = () => { SFX.tap(); setTimeControl(0); };
document.getElementById('time300Btn')!.onclick = () => { SFX.tap(); setTimeControl(300); };
document.getElementById('time1200Btn')!.onclick = () => { SFX.tap(); setTimeControl(1200); };
document.getElementById('startGameBtn')!.onclick = () => startGame();
document.getElementById('backToLobbyBtn')!.onclick = () => { SFX.tap(); returnToLobby(); };
document.getElementById('arenaPlayAgainBtn')!.onclick = () => { SFX.tap(); startGame(); };

renderTV();
initNetwork();
