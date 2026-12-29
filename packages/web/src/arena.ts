import { BattleEvent, PieceId, PIECES, PlayerIdx } from '@crown-and-clash/engine';
import { SFX } from './sound.js';

export type ArenaStage = 'courtyard' | 'volcano' | 'forest';
export type FightChoreo = 'clash_counter' | 'blitz_rush' | 'duel_destiny';

export const ARENA_STAGES: ArenaStage[] = ['courtyard', 'volcano', 'forest'];
export const FIGHT_CHOREOS: FightChoreo[] = ['clash_counter', 'blitz_rush', 'duel_destiny'];

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

export class ArenaController {
  private overlay: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private playAgainBtn: HTMLButtonElement;
  private activeToken = 0;

  constructor(
    overlay: HTMLElement,
    canvas: HTMLCanvasElement,
    playAgainBtn: HTMLButtonElement
  ) {
    this.overlay = overlay;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.playAgainBtn = playAgainBtn;
  }

  public stop(): void {
    this.activeToken++;
    this.overlay.classList.add('hidden');
    this.playAgainBtn.classList.add('hidden');
    this.overlay.onclick = null;
  }

  public playBattle(ev: BattleEvent, onDone: () => void): void {
    const token = ++this.activeToken;
    this.overlay.classList.remove('hidden');
    this.playAgainBtn.classList.add('hidden');
    SFX.gong();

    const atkSpec = PIECES[ev.atk.id];
    const defSpec = PIECES[ev.def.id];
    const atkColor = ev.atk.owner === 0 ? '#EF4444' : '#3B82F6';
    const defColor = ev.def.owner === 0 ? '#EF4444' : '#3B82F6';
    const parts = [`Base ${Math.round(ev.bd.base * 100)}%`, '+10% Attack'];
    if (ev.bd.atkThrone) parts.push('+10% Throne');
    if (ev.bd.defThrone) parts.push('-10% Enemy Throne');
    const breakdownText = parts.join(' • ');

    let elapsed = 0;
    const duration = 2.6;
    let hpLeft = 1;
    let hpRight = 1;
    let soundPhase = 0;
    const sparks: Spark[] = [];
    let finished = false;

    const spawnSparks = (x: number, y: number, col: string, count = 22) => {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 90 + Math.random() * 260;
        sparks.push({
          x, y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 60,
          life: 1,
          color: i % 2 === 0 ? '#FEF08A' : col
        });
      }
    };

    const fallbackTimer = window.setTimeout(() => finish(), 3400);

    const finish = () => {
      if (finished || token !== this.activeToken) return;
      finished = true;
      window.clearTimeout(fallbackTimer);
      this.overlay.onclick = null;
      if (!ev.isRoyal || (ev.atkWins && ev.def.id !== 'K') || (!ev.atkWins && ev.atk.id !== 'K')) {
        this.overlay.classList.add('hidden');
      }
      onDone();
    };

    this.overlay.onclick = () => {
      if (elapsed > 0.75) finish();
    };

    let prev = performance.now();
    const frame = (now: number) => {
      if (finished || token !== this.activeToken) return;
      try {
        const dt = Math.min(0.05, (now - prev) / 1000);
        prev = now;
        elapsed += dt;
        const t = elapsed;

        const { w, h, dpr } = this.resizeCanvas();
        const groundY = h * 0.74;
        const scale = Math.min(1.4, Math.max(0.8, w / 920));

        const baseL = w * 0.27;
        const baseR = w * 0.73;
        let lx = baseL;
        let rx = baseR;
        let lTilt = 0;
        let rTilt = 0;
        let lFlash = false;
        let rFlash = false;
        let shake = 0;

        if (t < 0.95) {
          const p = t / 0.95;
          if (ev.choreo === 'blitz_rush') {
            lx = baseL + Math.sin(p * Math.PI) * (w * 0.28);
            if (p > 0.45 && soundPhase === 0) {
              soundPhase = 1;
              SFX.block();
              spawnSparks(w * 0.62, groundY - 68, atkColor, 18);
            }
            if (p > 0.45) {
              hpRight = Math.max(0.62, 1 - (p - 0.45) * 0.7);
              rFlash = p < 0.62;
            }
          } else {
            const dash = Math.sin(p * Math.PI) * (w * 0.16);
            lx = baseL + dash;
            rx = baseR - dash;
            if (p > 0.48 && soundPhase === 0) {
              soundPhase = 1;
              SFX.block();
              spawnSparks(w * 0.5, groundY - 72, '#FEF08A', 24);
            }
            if (p > 0.48) {
              hpLeft = Math.max(0.72, 1 - (p - 0.48) * 0.55);
              hpRight = Math.max(0.72, 1 - (p - 0.48) * 0.55);
              shake = p < 0.62 ? 6 : 0;
            }
          }
        }

        let sigProg = -1;
        const winnerIsLeft = ev.atkWins;
        const winnerId = winnerIsLeft ? ev.atk.id : ev.def.id;
        if (t >= 0.95 && t < 1.75) {
          sigProg = (t - 0.95) / 0.80;
          if (soundPhase < 2) {
            soundPhase = 2;
            SFX.attackFor(winnerId);
          }
          const isMelee = winnerId === 'N' || winnerId === 'P' || winnerId === 'F';
          const lungeAmt = isMelee
            ? Math.sin(Math.min(1, sigProg * 1.3) * Math.PI) * (w * 0.34)
            : -Math.sin(sigProg * Math.PI) * 24;
          if (winnerIsLeft) lx = baseL + lungeAmt;
          else rx = baseR - lungeAmt;

          if (sigProg > 0.48) {
            if (soundPhase < 3) {
              soundPhase = 3;
              spawnSparks(winnerIsLeft ? baseR : baseL, groundY - 68, winnerIsLeft ? atkColor : defColor, 34);
            }
            const hitP = (sigProg - 0.48) / 0.52;
            shake = (1 - hitP) * 14;
            if (winnerIsLeft) {
              hpRight = Math.max(0, 0.72 * (1 - hitP));
              rFlash = hitP < 0.5;
              rx = baseR + hitP * 68;
              rTilt = hitP * 0.85;
            } else {
              hpLeft = Math.max(0, 0.72 * (1 - hitP));
              lFlash = hitP < 0.5;
              lx = baseL - hitP * 68;
              lTilt = -hitP * 0.85;
            }
          }
        }

        if (t >= 1.75) {
          if (soundPhase < 4) {
            soundPhase = 4;
            if (ev.isUpset) SFX.upset();
            else SFX.win();
          }
          if (winnerIsLeft) { hpRight = 0; rx = baseR + 95; rTilt = 1.45; }
          else { hpLeft = 0; lx = baseL - 95; lTilt = -1.45; }
        }

        const c = this.ctx;
        c.save();
        c.scale(dpr, dpr);
        if (shake > 0) c.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

        drawArenaStage(c, w, h, ev.stage, t);
        drawArenaHUD(
          c, w, atkSpec.name, atkSpec.icon, Math.round(ev.bd.prob * 100), hpLeft, atkColor,
          defSpec.name, defSpec.icon, Math.round((1 - ev.bd.prob) * 100), hpRight, defColor,
          breakdownText
        );

        drawFighter(c, ev.atk.id, ev.atk.owner, lx, groundY, 1, scale, { bob: Math.sin(t * 9) * 4, tilt: lTilt, flash: lFlash }, t);
        drawFighter(c, ev.def.id, ev.def.owner, rx, groundY, -1, scale, { bob: Math.sin(t * 9 + 1.5) * 4, tilt: rTilt, flash: rFlash }, t);

        if (sigProg >= 0) {
          drawSignatureAttack(
            c, winnerId,
            winnerIsLeft ? lx : rx,
            winnerIsLeft ? rx : lx,
            groundY, sigProg,
            winnerIsLeft ? atkColor : defColor
          );
        }

        updateAndDrawSparks(c, sparks, dt);

        if (t < 0.45) {
          c.font = `900 ${Math.round(62 * scale)}px sans-serif`;
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.strokeStyle = '#7C2D12';
          c.lineWidth = 8;
          c.strokeText('FIGHT!', w / 2, h * 0.44);
          c.fillStyle = '#FACC15';
          c.fillText('FIGHT!', w / 2, h * 0.44);
        } else if (t >= 1.72) {
          const winSpec = ev.atkWins ? atkSpec : defSpec;
          const winCol = ev.atkWins ? atkColor : defColor;
          const banner = ev.isRoyal
            ? `👑 ROYAL FINISH! ${winSpec.name.toUpperCase()} WINS!`
            : ev.isUpset
              ? `🔥 UPSET! ${winSpec.name.toUpperCase()} WINS!`
              : `⚔️ ${winSpec.name.toUpperCase()} WINS!`;
          c.font = `900 ${Math.round(40 * scale)}px sans-serif`;
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.strokeStyle = '#0F172A';
          c.lineWidth = 8;
          c.strokeText(banner, w / 2, h * 0.42);
          c.fillStyle = ev.isUpset || ev.isRoyal ? '#FACC15' : winCol;
          c.fillText(banner, w / 2, h * 0.42);
        }

        c.restore();

        if (t >= duration) finish();
        else requestAnimationFrame(frame);
      } catch {
        finish();
      }
    };
    requestAnimationFrame(frame);
  }

  public playClockStrikeKing(loserOwner: PlayerIdx, loserLabel: string, onDone: () => void): void {
    const token = ++this.activeToken;
    this.overlay.classList.remove('hidden');
    this.playAgainBtn.classList.add('hidden');
    this.overlay.onclick = null;
    SFX.clockStrike();

    const sparks: Spark[] = [];
    let ct = 0;
    let impacted = false;
    let prev = performance.now();

    const frame = (now: number) => {
      if (token !== this.activeToken) return;
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      ct += dt;

      const { w, h, dpr } = this.resizeCanvas();
      const groundY = h * 0.76;
      const scale = Math.min(1.3, Math.max(0.8, w / 920));

      const dropP = Math.min(1, ct / 1.05);
      const easedDrop = dropP < 0.72
        ? (dropP / 0.72) * 0.35
        : 0.35 + Math.pow((dropP - 0.72) / 0.28, 3) * 0.65;
      const clockY = -90 + easedDrop * (groundY - 55 + 90);
      const hit = ct >= 1.05;
      if (hit && !impacted) {
        impacted = true;
        for (let i = 0; i < 45; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 120 + Math.random() * 340;
          sparks.push({
            x: w / 2, y: groundY - 60,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 120,
            life: 1,
            color: i % 2 === 0 ? '#FACC15' : '#EF4444'
          });
        }
      }
      const shake = hit && ct < 1.55 ? (1.55 - ct) * 28 : 0;

      const c = this.ctx;
      c.save();
      c.scale(dpr, dpr);
      if (shake > 0) c.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

      const sky = c.createLinearGradient(0, 0, 0, groundY);
      sky.addColorStop(0, '#09090B');
      sky.addColorStop(1, '#3B0764');
      c.fillStyle = sky;
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#1E1B4B';
      c.fillRect(0, groundY, w, h - groundY);
      c.fillStyle = '#F59E0B';
      c.fillRect(0, groundY, w, 5);

      const kingTilt = hit ? Math.min(1.5, (ct - 1.05) * 4.5) : Math.sin(ct * 16) * 0.08;
      const kingX = w / 2 + (hit ? (ct - 1.05) * 65 : 0);
      drawFighter(c, 'K', loserOwner, kingX, groundY, 1, scale * 1.15, { bob: 0, tilt: kingTilt, flash: hit && ct < 1.35 }, ct);

      const r = 72 * scale;
      c.save();
      c.translate(w / 2, clockY);
      c.fillStyle = '#FEF3C7';
      c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#D97706'; c.lineWidth = 10 * scale; c.stroke();
      c.strokeStyle = '#78350F'; c.lineWidth = 3 * scale; c.stroke();
      for (let i = 0; i < 12; i++) {
        const ang = (i * Math.PI) / 6;
        c.strokeStyle = '#1E293B';
        c.lineWidth = i % 3 === 0 ? 4 : 2;
        c.beginPath();
        c.moveTo(Math.cos(ang) * r * 0.72, Math.sin(ang) * r * 0.72);
        c.lineTo(Math.cos(ang) * r * 0.88, Math.sin(ang) * r * 0.88);
        c.stroke();
      }
      const handAng = hit ? -Math.PI / 2 : -Math.PI / 2 - (1 - dropP) * Math.PI * 8;
      c.strokeStyle = '#DC2626'; c.lineWidth = 6 * scale; c.lineCap = 'round';
      c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(handAng) * r * 0.68, Math.sin(handAng) * r * 0.68); c.stroke();
      c.strokeStyle = '#0F172A'; c.lineWidth = 8 * scale;
      c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(handAng * 0.25) * r * 0.45, Math.sin(handAng * 0.25) * r * 0.45); c.stroke();
      c.restore();

      updateAndDrawSparks(c, sparks, dt);

      c.font = `900 ${Math.round(Math.min(44, w * 0.048))}px sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.strokeStyle = '#0F172A';
      c.lineWidth = 8;
      const msg = hit
        ? `⏰ TIME'S UP! THE CLOCK STRUCK ${loserLabel.toUpperCase()}'S KING!`
        : `⏰ ${loserLabel.toUpperCase()} RAN OUT OF TIME!`;
      c.strokeText(msg, w / 2, h * 0.16);
      c.fillStyle = '#FACC15';
      c.fillText(msg, w / 2, h * 0.16);

      c.restore();

      if (ct >= 2.5) onDone();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  public playPostFightVictory(
    owner: PlayerIdx,
    winnerLabel: string,
    reason: string,
    heroId: PieceId,
    turnNum: number
  ): void {
    const token = ++this.activeToken;
    this.overlay.classList.remove('hidden');
    this.playAgainBtn.classList.remove('hidden');
    this.overlay.onclick = null;
    SFX.victory();

    const palette = ['#FACC15', '#F97316', '#F43F5E', '#38BDF8', '#34D399', '#A78BFA', '#FFFDF9'];
    const confetti = Array.from({ length: 90 }, (_, i) => ({
      x: Math.random(),
      y: -Math.random(),
      vx: (Math.random() - 0.5) * 0.12,
      vy: 0.18 + Math.random() * 0.30,
      size: 7 + Math.random() * 7,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 6,
      color: palette[i % palette.length]
    }));

    const army: PieceId[] = (['P', 'A', heroId || 'N', 'D'] as PieceId[]).filter(
      (v, i, a) => v !== 'K' && a.indexOf(v) === i
    );

    let vt = 0;
    let prev = performance.now();
    const frame = (now: number) => {
      if (token !== this.activeToken) return;
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      vt += dt;

      const { w, h, dpr } = this.resizeCanvas();
      const groundY = h * 0.77;
      const scale = Math.min(1.3, Math.max(0.75, w / 920));

      const c = this.ctx;
      c.save();
      c.scale(dpr, dpr);

      const sky = c.createLinearGradient(0, 0, 0, groundY);
      sky.addColorStop(0, owner === 0 ? '#2A0A14' : '#091633');
      sky.addColorStop(0.65, owner === 0 ? '#6B1D2F' : '#1D3A75');
      sky.addColorStop(1, '#B45309');
      c.fillStyle = sky;
      c.fillRect(0, 0, w, h);

      const sun = c.createRadialGradient(w / 2, groundY - 80 * scale, 15, w / 2, groundY - 80 * scale, Math.min(w, h) * 0.55);
      sun.addColorStop(0, 'rgba(254, 240, 138, 0.44)');
      sun.addColorStop(1, 'rgba(254, 240, 138, 0)');
      c.fillStyle = sun;
      c.fillRect(0, 0, w, h);

      c.fillStyle = '#1E293B';
      c.fillRect(0, groundY, w, h - groundY);
      c.fillStyle = '#FACC15';
      c.fillRect(0, groundY, w, 6);

      // Fallen enemy crown
      c.save();
      c.translate(w * 0.16, groundY - 4);
      c.rotate(-0.42);
      c.fillStyle = '#94A3B8';
      c.strokeStyle = '#334155';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(-18, 0); c.lineTo(-22, -18); c.lineTo(-7, -8); c.lineTo(0, -22);
      c.lineTo(7, -8); c.lineTo(22, -18); c.lineTo(18, 0); c.closePath();
      c.fill(); c.stroke();
      c.restore();

      const slots = [-240, -145, 145, 240];
      army.forEach((pid, idx) => {
        const sx = w / 2 + slots[idx % slots.length] * scale;
        const jump = -Math.abs(Math.sin(vt * 5.2 + idx * 1.1)) * 18;
        drawFighter(c, pid, owner, sx, groundY, idx < 2 ? 1 : -1, scale * 0.88, { bob: jump, tilt: 0, flash: false }, vt);
      });

      const heroJump = -Math.abs(Math.sin(vt * 6.0)) * 24;
      if (heroId && heroId !== 'K') {
        drawFighter(c, 'K', owner, w / 2 - 58 * scale, groundY, 1, scale * 1.12, { bob: heroJump * 0.65, tilt: 0, flash: false }, vt);
        drawFighter(c, heroId, owner, w / 2 + 64 * scale, groundY, -1, scale * 1.08, { bob: heroJump, tilt: 0, flash: false }, vt);
      } else {
        drawFighter(c, 'K', owner, w / 2, groundY, 1, scale * 1.22, { bob: heroJump, tilt: 0, flash: false }, vt);
      }

      for (const cf of confetti) {
        cf.x += cf.vx * dt; cf.y += cf.vy * dt; cf.rot += cf.vrot * dt;
        if (cf.y > 1.05) { cf.y = -0.05; cf.x = Math.random(); }
        c.save();
        c.translate(cf.x * w, cf.y * h);
        c.rotate(cf.rot);
        c.fillStyle = cf.color;
        c.fillRect(-cf.size * 0.5, -cf.size * 0.28, cf.size, cf.size * 0.56);
        c.restore();
      }

      const titleText = `👑 ${winnerLabel.toUpperCase()} WINS!`;
      const subText = `${reason}  •  Turn ${turnNum}`;
      const titleFontSize = Math.round(Math.min(38, w * 0.048));
      const subFontSize = Math.round(Math.min(18, w * 0.026));
      c.font = `900 ${titleFontSize}px sans-serif`;
      const titleW = c.measureText(titleText).width;
      c.font = `600 ${subFontSize}px sans-serif`;
      const subW = c.measureText(subText).width;
      const bw = Math.min(w - 40, Math.max(460, Math.max(titleW, subW) + 72));
      const maxTextW = bw - 44;

      c.fillStyle = 'rgba(15, 23, 42, 0.88)';
      c.beginPath(); c.roundRect(w / 2 - bw / 2, 28, bw, 102, 24); c.fill();
      c.strokeStyle = '#FACC15'; c.lineWidth = 4; c.stroke();

      c.fillStyle = '#FACC15';
      c.font = `900 ${titleFontSize}px sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(titleText, w / 2, 62, maxTextW);

      c.fillStyle = '#F8FAFC';
      c.font = `600 ${subFontSize}px sans-serif`;
      c.fillText(subText, w / 2, 104, maxTextW);

      c.restore();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private resizeCanvas(): { w: number; h: number; dpr: number } {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    const tw = Math.max(1, Math.round(rect.width * dpr));
    const th = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== tw || this.canvas.height !== th) {
      this.canvas.width = tw;
      this.canvas.height = th;
    }
    return { w: rect.width, h: rect.height, dpr };
  }
}

function updateAndDrawSparks(c: CanvasRenderingContext2D, sparks: Spark[], dt: number): void {
  for (let i = sparks.length - 1; i >= 0; i--) {
    const sp = sparks[i];
    sp.x += sp.vx * dt;
    sp.y += sp.vy * dt;
    sp.vy += 430 * dt;
    sp.life -= dt * 1.75;
    if (sp.life <= 0) {
      sparks.splice(i, 1);
      continue;
    }
    c.globalAlpha = sp.life;
    c.fillStyle = sp.color;
    c.beginPath();
    c.arc(sp.x, sp.y, 4.8, 0, Math.PI * 2);
    c.fill();
  }
  c.globalAlpha = 1;
}

function drawArenaStage(c: CanvasRenderingContext2D, w: number, h: number, stage: ArenaStage, t: number): void {
  if (stage === 'volcano') {
    const sky = c.createLinearGradient(0, 0, 0, h * 0.72);
    sky.addColorStop(0, '#1B070C'); sky.addColorStop(1, '#58151C');
    c.fillStyle = sky; c.fillRect(0, 0, w, h);
    const lava = c.createLinearGradient(0, h * 0.65, 0, h);
    lava.addColorStop(0, '#F97316'); lava.addColorStop(1, '#7C2D12');
    c.fillStyle = lava; c.fillRect(0, h * 0.68, w, h * 0.32);
    c.fillStyle = '#261C1E'; c.fillRect(0, h * 0.71, w, h * 0.29);
    c.fillStyle = '#443235'; c.fillRect(0, h * 0.71, w, 10);
    for (let i = 0; i < 24; i++) {
      const ex = ((i * 97 + t * (28 + (i % 5) * 10)) % (w + 40)) - 20;
      const ey = h * 0.72 - ((i * 53 + t * (45 + (i % 4) * 18)) % (h * 0.65));
      c.fillStyle = i % 2 === 0 ? '#FDBA74' : '#FACC15';
      c.beginPath(); c.arc(ex, ey, 2 + (i % 3), 0, Math.PI * 2); c.fill();
    }
  } else if (stage === 'forest') {
    const sky = c.createLinearGradient(0, 0, 0, h * 0.74);
    sky.addColorStop(0, '#071422'); sky.addColorStop(1, '#123338');
    c.fillStyle = sky; c.fillRect(0, 0, w, h);
    c.fillStyle = '#E0F2FE'; c.beginPath(); c.arc(w * 0.5, h * 0.24, Math.min(w, h) * 0.09, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#0A2226';
    for (let i = 0; i < 12; i++) {
      const tx = (w / 11) * i;
      const th = h * (0.28 + (i % 3) * 0.07);
      c.beginPath(); c.moveTo(tx - 45, h * 0.73); c.lineTo(tx, h * 0.73 - th); c.lineTo(tx + 45, h * 0.73); c.closePath(); c.fill();
    }
    c.fillStyle = '#132A24'; c.fillRect(0, h * 0.72, w, h * 0.28);
    c.fillStyle = '#1E463A'; c.fillRect(0, h * 0.72, w, 10);
    for (let i = 0; i < 18; i++) {
      const fx = (w * ((i * 37) % 100)) / 100 + Math.sin(t * 2 + i) * 18;
      const fy = h * 0.35 + ((i * 29) % 34) * (h * 0.01) + Math.cos(t * 2.5 + i) * 10;
      c.fillStyle = 'rgba(163, 230, 53, 0.75)';
      c.beginPath(); c.arc(fx, fy, 2.5, 0, Math.PI * 2); c.fill();
    }
  } else {
    const sky = c.createLinearGradient(0, 0, 0, h * 0.74);
    sky.addColorStop(0, '#1A1336'); sky.addColorStop(1, '#3B2559');
    c.fillStyle = sky; c.fillRect(0, 0, w, h);
    c.fillStyle = '#201836';
    c.fillRect(0, h * 0.44, w, h * 0.30);
    for (let x = 0; x < w; x += 56) c.fillRect(x, h * 0.39, 34, 34);
    [w * 0.14, w * 0.86].forEach((tx, idx) => {
      c.fillStyle = '#78350F'; c.fillRect(tx - 6, h * 0.50, 12, 46);
      const flick = Math.sin(t * 16 + idx * 3) * 6;
      const glow = c.createRadialGradient(tx, h * 0.48, 4, tx, h * 0.48, 65 + flick);
      glow.addColorStop(0, 'rgba(251, 191, 36, 0.95)');
      glow.addColorStop(0.4, 'rgba(249, 115, 22, 0.45)');
      glow.addColorStop(1, 'rgba(249, 115, 22, 0)');
      c.fillStyle = glow; c.beginPath(); c.arc(tx, h * 0.48, 68, 0, Math.PI * 2); c.fill();
    });
    c.fillStyle = '#2B2738'; c.fillRect(0, h * 0.72, w, h * 0.28);
    c.fillStyle = '#47405C'; c.fillRect(0, h * 0.72, w, 10);
  }
}

function drawFighter(
  c: CanvasRenderingContext2D,
  pid: PieceId,
  owner: PlayerIdx,
  x: number,
  groundY: number,
  facing: number,
  scale: number,
  opts: { bob?: number; tilt?: number; flash?: boolean },
  t: number
): void {
  const main = owner === 0 ? '#EF4444' : '#3B82F6';
  const dark = owner === 0 ? '#991B1B' : '#1E3A8A';
  const trim = '#FACC15';
  c.save();
  c.translate(x, groundY + (opts.bob || 0));
  c.scale(facing * scale, scale);
  if (opts.tilt) c.rotate(opts.tilt);

  c.fillStyle = 'rgba(0,0,0,0.42)';
  c.beginPath(); c.ellipse(0, 6, 46, 11, 0, 0, Math.PI * 2); c.fill();

  const bodyCol = opts.flash ? '#FFFFFF' : main;
  const darkCol = opts.flash ? '#E2E8F0' : dark;

  if (pid === 'D') {
    const flap = Math.sin(t * 14) * 14;
    c.fillStyle = darkCol;
    c.beginPath(); c.moveTo(-12, -74); c.lineTo(-78, -135 + flap); c.lineTo(-56, -70); c.lineTo(-82, -46 + flap * 0.5); c.lineTo(-10, -50); c.closePath(); c.fill();
    c.fillStyle = bodyCol;
    c.beginPath(); c.ellipse(-6, -64, 34, 44, -0.2, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.moveTo(8, -94); c.lineTo(44, -124); c.lineTo(54, -108); c.lineTo(24, -76); c.closePath(); c.fill();
    c.fillStyle = '#FACC15';
    c.beginPath(); c.moveTo(30, -120); c.lineTo(20, -144); c.lineTo(38, -126); c.fill();
    c.fillStyle = '#FEF08A'; c.beginPath(); c.arc(42, -116, 4.5, 0, Math.PI * 2); c.fill();
  } else if (pid === 'N') {
    c.fillStyle = '#475569';
    c.beginPath(); c.roundRect(-42, -62, 76, 36, 14); c.fill();
    c.fillStyle = '#334155';
    c.fillRect(-34, -30, 10, 32); c.fillRect(16, -30, 10, 32);
    c.beginPath(); c.moveTo(22, -56); c.lineTo(44, -92); c.lineTo(58, -76); c.lineTo(36, -42); c.closePath(); c.fill();
    c.fillStyle = bodyCol;
    c.beginPath(); c.roundRect(-18, -106, 34, 48, 8); c.fill();
    c.fillStyle = '#CBD5E1'; c.beginPath(); c.arc(0, -118, 16, 0, Math.PI * 2); c.fill();
    c.fillStyle = bodyCol; c.fillRect(-10, -138, 14, 10);
    c.strokeStyle = '#E2E8F0'; c.lineWidth = 6;
    c.beginPath(); c.moveTo(-8, -86); c.lineTo(92, -96); c.stroke();
    c.fillStyle = trim; c.beginPath(); c.moveTo(92, -96); c.lineTo(74, -104); c.lineTo(74, -88); c.closePath(); c.fill();
  } else if (pid === 'A') {
    c.fillStyle = darkCol;
    c.beginPath(); c.moveTo(-14, -104); c.lineTo(-42, -14); c.lineTo(-4, -14); c.closePath(); c.fill();
    c.fillStyle = bodyCol;
    c.beginPath(); c.roundRect(-16, -98, 32, 62, 10); c.fill();
    c.fillStyle = '#1E293B'; c.fillRect(-12, -36, 9, 36); c.fillRect(4, -36, 9, 36);
    c.fillStyle = bodyCol; c.beginPath(); c.arc(0, -114, 17, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#FDE68A'; c.beginPath(); c.arc(4, -112, 10, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#D97706'; c.lineWidth = 5;
    c.beginPath(); c.arc(24, -76, 32, -1.2, 1.2); c.stroke();
    c.strokeStyle = '#F8FAFC'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(36, -105); c.lineTo(14, -76); c.lineTo(36, -47); c.stroke();
  } else if (pid === 'P') {
    c.fillStyle = darkCol;
    c.beginPath(); c.roundRect(-24, -106, 48, 70, 12); c.fill();
    c.fillStyle = '#64748B'; c.fillRect(-18, -36, 13, 36); c.fillRect(5, -36, 13, 36);
    c.fillStyle = '#94A3B8'; c.beginPath(); c.arc(0, -120, 18, 0, Math.PI * 2); c.fill();
    c.fillStyle = bodyCol; c.fillRect(-14, -123, 28, 6);
    c.fillStyle = bodyCol; c.strokeStyle = trim; c.lineWidth = 4;
    c.beginPath(); c.roundRect(10, -96, 26, 56, 8); c.fill(); c.stroke();
    c.strokeStyle = '#92400E'; c.lineWidth = 6;
    c.beginPath(); c.moveTo(-6, -10); c.lineTo(44, -148); c.stroke();
    c.fillStyle = '#E2E8F0';
    c.beginPath(); c.moveTo(40, -138); c.lineTo(70, -146); c.lineTo(54, -112); c.closePath(); c.fill();
  } else if (pid === 'F') {
    c.fillStyle = bodyCol;
    c.beginPath(); c.roundRect(-18, -90, 36, 56, 10); c.fill();
    c.fillStyle = '#334155'; c.fillRect(-12, -34, 10, 34); c.fillRect(4, -34, 10, 34);
    c.fillStyle = '#CBD5E1'; c.beginPath(); c.arc(0, -106, 16, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#F8FAFC'; c.lineWidth = 6;
    c.beginPath(); c.moveTo(14, -74); c.lineTo(54, -114); c.stroke();
    c.fillStyle = trim; c.fillRect(10, -82, 16, 5);
  } else {
    c.fillStyle = darkCol;
    c.beginPath(); c.moveTo(-16, -106); c.lineTo(-48, -4); c.lineTo(-6, -4); c.closePath(); c.fill();
    c.fillStyle = bodyCol;
    c.beginPath(); c.roundRect(-22, -104, 44, 68, 12); c.fill();
    c.fillStyle = '#1E293B'; c.fillRect(-14, -36, 11, 36); c.fillRect(4, -36, 11, 36);
    c.fillStyle = '#FDE68A'; c.beginPath(); c.arc(0, -118, 16, 0, Math.PI * 2); c.fill();
    c.fillStyle = trim;
    c.beginPath();
    c.moveTo(-18, -128); c.lineTo(-22, -150); c.lineTo(-8, -138); c.lineTo(0, -156);
    c.lineTo(8, -138); c.lineTo(22, -150); c.lineTo(18, -128); c.closePath();
    c.fill();
    c.strokeStyle = trim; c.lineWidth = 7;
    c.beginPath(); c.moveTo(18, -76); c.lineTo(66, -134); c.stroke();
  }
  c.restore();
}

function drawSignatureAttack(
  c: CanvasRenderingContext2D,
  pid: PieceId,
  fromX: number,
  toX: number,
  groundY: number,
  prog: number,
  color: string
): void {
  const dir = toX > fromX ? 1 : -1;
  const dist = Math.abs(toX - fromX);
  c.save();
  if (pid === 'D') {
    const reach = Math.min(1, prog * 1.45) * dist;
    const g = c.createLinearGradient(fromX, groundY - 95, fromX + dir * reach, groundY - 75);
    g.addColorStop(0, '#FEF08A'); g.addColorStop(0.45, '#F97316'); g.addColorStop(1, 'rgba(239,68,68,0.05)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(fromX + dir * 32, groundY - 102);
    c.lineTo(fromX + dir * reach, groundY - 148);
    c.lineTo(fromX + dir * reach, groundY - 30);
    c.closePath();
    c.fill();
  } else if (pid === 'N') {
    for (let i = 0; i < 6; i++) {
      c.strokeStyle = i % 2 === 0 ? '#FEF08A' : color;
      c.lineWidth = 4;
      const ly = groundY - 38 - i * 16;
      const sx = fromX + dir * (prog * dist * 0.85 - i * 24);
      c.beginPath(); c.moveTo(sx - dir * 70, ly); c.lineTo(sx + dir * 20, ly); c.stroke();
    }
  } else if (pid === 'A') {
    for (let i = 0; i < 5; i++) {
      const p = Math.max(0, Math.min(1, prog * 1.4 - i * 0.08));
      const ax = fromX + dir * (20 + p * dist);
      const ay = groundY - 82 - Math.sin(p * Math.PI) * (50 + i * 10);
      c.strokeStyle = '#FEF08A'; c.lineWidth = 4;
      c.beginPath(); c.moveTo(ax - dir * 34, ay); c.lineTo(ax + dir * 10, ay); c.stroke();
      c.fillStyle = '#38BDF8'; c.beginPath(); c.arc(ax + dir * 10, ay, 4, 0, Math.PI * 2); c.fill();
    }
  } else if (pid === 'P') {
    c.strokeStyle = '#E0F2FE'; c.lineWidth = 14 * (1 - prog * 0.5);
    c.beginPath();
    c.arc(toX - dir * 30, groundY - 76, 84, dir > 0 ? -1.4 : Math.PI - 1.4, dir > 0 ? 1.2 : Math.PI + 1.2);
    c.stroke();
  } else if (pid === 'F') {
    for (let i = 0; i < 3; i++) {
      if (prog < i * 0.25) continue;
      c.strokeStyle = i === 2 ? '#FACC15' : '#FFFFFF';
      c.lineWidth = i === 2 ? 9 : 5;
      const ang = (i - 1) * 0.55;
      c.beginPath();
      c.moveTo(toX - Math.cos(ang) * 65, groundY - 74 - Math.sin(ang) * 65);
      c.lineTo(toX + Math.cos(ang) * 65, groundY - 74 + Math.sin(ang) * 65);
      c.stroke();
    }
  } else {
    c.strokeStyle = '#FEF08A'; c.lineWidth = 12;
    c.beginPath();
    c.moveTo(toX, 0);
    c.lineTo(toX - 24, groundY * 0.35);
    c.lineTo(toX + 20, groundY * 0.62);
    c.lineTo(toX, groundY - 20);
    c.stroke();
    c.fillStyle = 'rgba(250, 204, 21, 0.32)';
    c.beginPath(); c.arc(toX, groundY - 64, 88 * prog, 0, Math.PI * 2); c.fill();
  }
  c.restore();
}

function drawArenaHUD(
  c: CanvasRenderingContext2D,
  w: number,
  leftName: string,
  leftIcon: string,
  leftPct: number,
  hpLeft: number,
  leftColor: string,
  rightName: string,
  rightIcon: string,
  rightPct: number,
  hpRight: number,
  rightColor: string,
  breakdownText: string
): void {
  const pad = Math.max(24, w * 0.05);
  const barW = Math.min(390, w * 0.37);
  const barH = 28;
  const topY = 26;
  const leftX = pad;
  const rightX = w - pad - barW;

  const drawBar = (
    x: number,
    name: string,
    icon: string,
    pctWin: number,
    hp: number,
    color: string,
    alignRight: boolean
  ) => {
    c.fillStyle = '#0F172A';
    c.beginPath(); c.roundRect(x, topY, barW, barH, 8); c.fill();
    c.strokeStyle = '#FACC15'; c.lineWidth = 3; c.stroke();

    const fillW = Math.max(0, (barW - 6) * hp);
    c.fillStyle = hp < 0.3 ? '#EF4444' : color;
    const fx = alignRight ? x + barW - 3 - fillW : x + 3;
    c.beginPath(); c.roundRect(fx, topY + 3, fillW, barH - 6, 5); c.fill();

    c.fillStyle = '#FFFFFF';
    c.font = 'bold 17px sans-serif';
    c.textAlign = alignRight ? 'right' : 'left';
    c.fillText(`${icon} ${name}  (${pctWin}%)`, alignRight ? x + barW : x, topY + barH + 24);
  };

  drawBar(leftX, leftName, leftIcon, leftPct, hpLeft, leftColor, false);
  drawBar(rightX, rightName, rightIcon, rightPct, hpRight, rightColor, true);

  c.fillStyle = '#FACC15';
  c.beginPath(); c.arc(w / 2, topY + barH / 2, 28, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#78350F'; c.lineWidth = 3; c.stroke();
  c.fillStyle = '#0F172A'; c.font = '900 19px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('VS', w / 2, topY + barH / 2 + 1);

  c.fillStyle = 'rgba(15, 23, 42, 0.85)';
  c.beginPath(); c.roundRect(w / 2 - 180, topY + barH + 36, 360, 28, 14); c.fill();
  c.fillStyle = '#CBD5E1'; c.font = '600 13px sans-serif';
  c.fillText(breakdownText, w / 2, topY + barH + 50);
}
