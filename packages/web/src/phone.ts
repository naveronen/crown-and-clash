import {
  COLS,
  Coord,
  getBattleBreakdown,
  getMovesForPiece,
  Move,
  PIECES,
  PlayerIdx,
  PublicGameState,
  ROWS,
  THRONE
} from '@crown-and-clash/engine';

const clientId =
  localStorage.getItem('cc_client_id') ||
  (() => {
    const id = 'p_' + Math.random().toString(36).slice(2, 10);
    localStorage.setItem('cc_client_id', id);
    return id;
  })();

let ws: WebSocket | null = null;
let state: PublicGameState | null = null;
let mySlot: PlayerIdx | null = null;
let preferSlot: PlayerIdx = 0;
let joined = false;
let selected: Coord | null = null;
let pendingAttack: Move | null = null;

function sendMsg(payload: Record<string, unknown>): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ ...payload, clientId }));
  }
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

let pingTimer: number | null = null;

function connectWs(): void {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/ws?role=phone&clientId=${encodeURIComponent(clientId)}`);
  ws.onopen = () => {
    if (joined) {
      const name = (document.getElementById('nameInput') as HTMLInputElement).value.trim() || 'Player';
      sendMsg({ type: 'join', name, preferSlot });
    }
    if (pingTimer) window.clearInterval(pingTimer);
    pingTimer = window.setInterval(() => {
      if (joined) sendMsg({ type: 'ping' });
    }, 10000);
  };
  ws.onmessage = ev => {
    try {
      const msg = JSON.parse(String(ev.data)) as { type: string; state?: PublicGameState };
      if (msg.type === 'state' && msg.state) {
        state = msg.state;
        const found = state.players.find(p => p.clientId === clientId);
        mySlot = found ? found.idx : null;
        if (mySlot !== null) {
          joined = true;
          if (!found!.connected) {
            sendMsg({ type: 'reconnect' });
          }
        }
        if (state.turn !== mySlot || state.animating) {
          selected = null;
          pendingAttack = null;
        }
        renderPhone();
      }
    } catch {
      // ignore malformed
    }
  };
  ws.onclose = () => {
    if (pingTimer) { window.clearInterval(pingTimer); pingTimer = null; }
    window.setTimeout(connectWs, 1500);
  };
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && joined) {
    if (!ws || ws.readyState !== WebSocket.OPEN) connectWs();
    else sendMsg({ type: 'reconnect' });
  }
});

function renderPhone(): void {
  const joinView = document.getElementById('joinView')!;
  const lobbyView = document.getElementById('lobbyView')!;
  const gameView = document.getElementById('gameView')!;

  if (!joined || mySlot === null || !state) {
    joinView.classList.remove('hidden');
    lobbyView.classList.add('hidden');
    gameView.classList.add('hidden');
    return;
  }

  if (state.phase === 'lobby') {
    joinView.classList.add('hidden');
    lobbyView.classList.remove('hidden');
    gameView.classList.add('hidden');

    const me = state.players[mySlot];
    document.getElementById('lobbySlotInfo')!.textContent =
      `Joined as ${mySlot === 0 ? '🔴 Red' : '🔵 Blue'} Kingdom (${me.name})`;
    document.getElementById('pModeBot')!.classList.toggle('active', state.mode === 'bot');
    document.getElementById('pMode2p')!.classList.toggle('active', state.mode === '2p');
    document.getElementById('pTime0')!.classList.toggle('active', state.timeLimitSec === 0);
    document.getElementById('pTime300')!.classList.toggle('active', state.timeLimitSec === 300);
    document.getElementById('pTime1200')!.classList.toggle('active', state.timeLimitSec === 1200);

    const pStartBtn = document.getElementById('pStartBtn') as HTMLButtonElement;
    const ready = state.mode === 'bot'
      ? Boolean(state.players[0].clientId)
      : Boolean(state.players[0].clientId && state.players[1].clientId);
    pStartBtn.disabled = !ready;
    pStartBtn.textContent = ready
      ? '⚔️ Start Battle on TV'
      : state.mode === '2p'
        ? '📱 Waiting for 2nd Phone to Join...'
        : '📱 Waiting for Red Player Phone...';
    return;
  }

  joinView.classList.add('hidden');
  lobbyView.classList.add('hidden');
  gameView.classList.remove('hidden');

  const isMyTurn = state.phase === 'playing' && state.turn === mySlot && !state.animating && state.winner === null;
  const topStrip = document.getElementById('topStrip')!;
  topStrip.classList.toggle('my-turn', isMyTurn);

  const banner = document.getElementById('turnBanner')!;
  if (state.winner !== null) {
    banner.textContent = state.winner === mySlot ? '👑 VICTORY!' : '💀 DEFEAT';
  } else if (state.animating) {
    banner.textContent = '⚔️ WATCH THE TV!';
  } else if (isMyTurn) {
    banner.textContent = `${mySlot === 0 ? '🔴' : '🔵'} YOUR TURN!`;
  } else {
    banner.textContent = `⏳ ${state.players[state.turn].name}'s turn`;
  }

  const isTimed = state.timeLimitSec > 0;
  const c0Val = isTimed ? state.clocks[0] : state.thoughtSec[0];
  const c1Val = isTimed ? state.clocks[1] : state.thoughtSec[1];
  const p0Clk = document.getElementById('p0Clk')!;
  const p1Clk = document.getElementById('p1Clk')!;
  p0Clk.textContent = `🔴 ${formatClock(c0Val)}`;
  p1Clk.textContent = `🔵 ${formatClock(c1Val)}`;
  p0Clk.classList.toggle('danger', isTimed && c0Val <= 15 && state.winner === null);
  p1Clk.classList.toggle('danger', isTimed && c1Val <= 15 && state.winner === null);

  // Build move map for selected piece
  const moveMap = new Map<string, Move>();
  if (selected && isMyTurn) {
    for (const m of getMovesForPiece(state.board, selected.r, selected.c)) {
      moveMap.set(`${m.nr},${m.nc}`, m);
    }
  }

  // Render 7x7 board oriented so YOUR pieces are at the bottom!
  const flip = mySlot === 1;
  const grid = document.getElementById('boardGrid')!;
  grid.innerHTML = '';

  for (let vr = 0; vr < ROWS; vr++) {
    for (let vc = 0; vc < COLS; vc++) {
      const r = flip ? ROWS - 1 - vr : vr;
      const c = flip ? COLS - 1 - vc : vc;

      const sq = document.createElement('div');
      const isThrone = r === THRONE.r && c === THRONE.c;
      const isSel = Boolean(selected && selected.r === r && selected.c === c);
      const move = moveMap.get(`${r},${c}`);
      const cell = state.board[r][c];
      const isAttack = Boolean(move && cell);

      sq.className = `sq ${isThrone ? 'sq-throne' : (r + c) % 2 === 0 ? 'sq-light' : 'sq-dark'}`;
      if (isSel) sq.classList.add('sq-selected');
      if (move && !cell) sq.classList.add('sq-move');
      if (isAttack) sq.classList.add('sq-attack');

      if (isThrone && !cell) {
        const star = document.createElement('span');
        star.textContent = '⭐';
        star.style.fontSize = '12px';
        star.style.opacity = '0.5';
        sq.appendChild(star);
      }

      if (cell) {
        const tok = document.createElement('div');
        tok.className = `piece-token ${cell.owner === 0 ? 'piece-p0' : 'piece-p1'}`;
        tok.textContent = PIECES[cell.id].icon;
        sq.appendChild(tok);
      }

      // Live Win % badge on every attackable square!
      if (isAttack && selected && cell) {
        const atk = state.board[selected.r][selected.c]!;
        const bd = getBattleBreakdown(atk.id, cell.id, selected, { r, c });
        const pct = Math.round(bd.prob * 100);
        const badge = document.createElement('span');
        badge.className = 'odds-badge';
        badge.style.background = pct >= 65 ? '#16a34a' : pct >= 45 ? '#d97706' : '#dc2626';
        badge.textContent = `${pct}%`;
        sq.appendChild(badge);
      }

      sq.onclick = () => onSquareTap(r, c, move);
      grid.appendChild(sq);
    }
  }

  // Side Panel: Selected piece & Attack Percentage Breakdown
  const atkInfo = document.getElementById('attackInfo')!;
  const atkPct = document.getElementById('attackPct')!;
  const atkDetail = document.getElementById('attackDetail')!;
  const confirmBtn = document.getElementById('confirmAtkBtn')!;
  const cancelBtn = document.getElementById('cancelAtkBtn')!;

  if (pendingAttack && isMyTurn) {
    const atk = state.board[pendingAttack.r][pendingAttack.c];
    const def = state.board[pendingAttack.nr][pendingAttack.nc];
    if (atk && def) {
      const bd = getBattleBreakdown(atk.id, def.id, { r: pendingAttack.r, c: pendingAttack.c }, { r: pendingAttack.nr, c: pendingAttack.nc });
      const pct = Math.round(bd.prob * 100);
      atkInfo.innerHTML = `<strong>${PIECES[atk.id].icon} ${PIECES[atk.id].name}</strong> vs <strong>${PIECES[def.id].icon} ${PIECES[def.id].name}</strong>`;
      atkPct.textContent = `${pct}% WIN`;
      atkPct.style.color = pct >= 60 ? '#22c55e' : pct >= 45 ? '#facc15' : '#f87171';
      atkPct.classList.remove('hidden');

      const parts = [`Base ${Math.round(bd.base * 100)}%`, '+10% Atk'];
      if (bd.atkThrone) parts.push('+10% Throne');
      if (bd.defThrone) parts.push('-10% Enemy Throne');
      atkDetail.textContent = parts.join(' • ');
      atkDetail.classList.remove('hidden');

      confirmBtn.textContent = `⚔️ Attack (${pct}%)`;
      confirmBtn.classList.remove('hidden');
      cancelBtn.classList.remove('hidden');
    }
  } else {
    atkPct.classList.add('hidden');
    atkDetail.classList.add('hidden');
    confirmBtn.classList.add('hidden');
    cancelBtn.classList.add('hidden');
    if (selected && isMyTurn) {
      const p = state.board[selected.r][selected.c];
      if (p) {
        atkInfo.innerHTML = `<strong>${PIECES[p.id].icon} ${PIECES[p.id].name}</strong><br/>${PIECES[p.id].moveDesc}.<br/>Tap a blue dot or red % target!`;
      }
    } else if (state.winner !== null) {
      atkInfo.textContent = state.winReason;
    } else if (!isMyTurn) {
      atkInfo.textContent = state.animating ? 'Watch the battle on the TV!' : 'Wait for your turn...';
    } else {
      atkInfo.textContent = 'Tap one of your pieces to see possible moves & live win %.';
    }
  }

  // Dynamic Legend: exact Attack Win % and Defend Survive % (with Throne Morale!)
  const legendTitle = document.getElementById('legendTitle')!;
  const legendMorale = document.getElementById('legendMoraleBadge')!;
  const legendRows = document.getElementById('legendRows')!;
  const offSq = { r: 0, c: 0 };
  const oppOffSq = { r: 6, c: 6 };

  const selPiece = selected ? state.board[selected.r][selected.c] : null;
  if (selPiece && selPiece.owner === mySlot) {
    const onThrone = selected!.r === THRONE.r && selected!.c === THRONE.c;
    const mySq = onThrone ? THRONE : offSq;
    legendTitle.textContent = `${PIECES[selPiece.id].icon} ${PIECES[selPiece.id].name} (⚔️ Atk / 🛡️ Def)`;
    legendMorale.textContent = '⭐ +10% THRONE MORALE ACTIVE';
    legendMorale.classList.toggle('hidden', !onThrone);
    const enemyTypes = ['K', 'D', 'N', 'A', 'P', 'F'] as const;
    legendRows.innerHTML = enemyTypes.map(eid => {
      const atkPctVal = Math.round(getBattleBreakdown(selPiece.id, eid, mySq, oppOffSq).prob * 100);
      const defSurviveVal = Math.round((1 - getBattleBreakdown(eid, selPiece.id, oppOffSq, mySq).prob) * 100);
      return `<div class="chart-row">
        <span>vs ${PIECES[eid].icon} ${PIECES[eid].name.slice(0, 6)}</span>
        <span><span style="color:#4ade80;">⚔️${atkPctVal}%</span> <span style="color:#38bdf8;">🛡️${defSurviveVal}%</span></span>
      </div>`;
    }).join('');
  } else {
    const throneCell = state.board[THRONE.r][THRONE.c];
    const iHoldThrone = Boolean(throneCell && throneCell.owner === mySlot);
    legendTitle.textContent = 'Matchups (⚔️ Atk / 🛡️ Def)';
    legendMorale.classList.toggle('hidden', !iHoldThrone);
    if (iHoldThrone && throneCell) {
      legendMorale.textContent = `⭐ ${PIECES[throneCell.id].icon} ON THRONE (+10% MORALE)`;
    }
    const corePairs: Array<[keyof typeof PIECES, keyof typeof PIECES]> = [
      ['N', 'A'], ['A', 'P'], ['P', 'N'], ['A', 'D'], ['D', 'F'], ['D', 'N']
    ];
    legendRows.innerHTML = corePairs.map(([a, b]) => {
      const atkPctVal = Math.round(getBattleBreakdown(a, b, offSq, oppOffSq).prob * 100);
      const defSurviveVal = Math.round((1 - getBattleBreakdown(b, a, oppOffSq, offSq).prob) * 100);
      return `<div class="chart-row">
        <span>${PIECES[a].icon} vs ${PIECES[b].icon}</span>
        <span><span style="color:#4ade80;">⚔️${atkPctVal}%</span> <span style="color:#38bdf8;">🛡️${defSurviveVal}%</span></span>
      </div>`;
    }).join('');
  }

  document.getElementById('phoneRematchBtn')!.classList.toggle('hidden', state.winner === null);
}

function onSquareTap(r: number, c: number, move: Move | undefined): void {
  if (!state || mySlot === null) return;
  if (state.phase !== 'playing' || state.turn !== mySlot || state.animating || state.winner !== null) return;

  const cell = state.board[r][c];
  if (move) {
    if (!cell) {
      selected = null;
      pendingAttack = null;
      sendMsg({ type: 'move', move });
      renderPhone();
      return;
    }
    if (pendingAttack && pendingAttack.nr === r && pendingAttack.nc === c) {
      const m = pendingAttack;
      selected = null;
      pendingAttack = null;
      sendMsg({ type: 'move', move: m });
      renderPhone();
    } else {
      pendingAttack = move;
      renderPhone();
    }
    return;
  }

  if (cell && cell.owner === mySlot) {
    selected = { r, c };
    pendingAttack = null;
    renderPhone();
  } else {
    selected = null;
    pendingAttack = null;
    renderPhone();
  }
}

// Button Bindings
document.getElementById('sideRedBtn')!.onclick = () => {
  preferSlot = 0;
  document.getElementById('sideRedBtn')!.classList.add('active');
  document.getElementById('sideBlueBtn')!.classList.remove('active');
};
document.getElementById('sideBlueBtn')!.onclick = () => {
  preferSlot = 1;
  document.getElementById('sideBlueBtn')!.classList.add('active');
  document.getElementById('sideRedBtn')!.classList.remove('active');
};
document.getElementById('joinBtn')!.onclick = () => {
  const name = (document.getElementById('nameInput') as HTMLInputElement).value.trim() || (preferSlot === 0 ? 'Red Commander' : 'Blue Commander');
  joined = true;
  sendMsg({ type: 'join', name, preferSlot });
};

document.getElementById('pModeBot')!.onclick = () => sendMsg({ type: 'setConfig', mode: 'bot' });
document.getElementById('pMode2p')!.onclick = () => sendMsg({ type: 'setConfig', mode: '2p' });
document.getElementById('pTime0')!.onclick = () => sendMsg({ type: 'setConfig', timeLimitSec: 0 });
document.getElementById('pTime300')!.onclick = () => sendMsg({ type: 'setConfig', timeLimitSec: 300 });
document.getElementById('pTime1200')!.onclick = () => sendMsg({ type: 'setConfig', timeLimitSec: 1200 });
document.getElementById('pStartBtn')!.onclick = () => sendMsg({ type: 'startGame' });

document.getElementById('confirmAtkBtn')!.onclick = () => {
  if (!pendingAttack) return;
  const m = pendingAttack;
  selected = null;
  pendingAttack = null;
  sendMsg({ type: 'move', move: m });
  renderPhone();
};
document.getElementById('cancelAtkBtn')!.onclick = () => {
  pendingAttack = null;
  renderPhone();
};
document.getElementById('phoneRematchBtn')!.onclick = () => sendMsg({ type: 'newGame' });

connectWs();
