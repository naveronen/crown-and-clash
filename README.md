# ⚔️ Crown & Clash — Google TV + Phone QR Battle-Chess

A 2-player (or 1P vs. Smart Bot) medieval fantasy tactical battle-chess game built for **Google TV** with **Phone Touch Controllers** over local Wi-Fi.

## Highlights
- **7×7 Balanced Ruleset (`93.2/100` simulation score):** King, Dragon, Knight, Ranger, Halberdier, and Footman (promotes to Knight on enemy back row).
- **Rock-Paper-Scissors + Probabilistic Combat:** `Knight > Ranger > Halberdier > Knight` (75% base), `Ranger` hunts `Dragon` (65% base), **+10% Attacker Bonus**, and **+10% Center Throne Morale**. No "check" — slay the enemy King to win!
- **Google TV Screen:** QR code lobby, centered 7×7 board, live per-player thinking clocks (**No Limit / 5 Min / 20 Min**), pre-battle board charge animation, full-screen Mortal Kombat–style battles (3 stages, 3 choreographies, 6 unique piece attack animations & sounds), "Clock Strikes the King!" timeout scene, and Post-Fight Royal Victory Scene.
- **Phone Touch Controller:** Scan the TV's QR code to connect over Wi-Fi. Shows your oriented 7×7 touch board, possible moves, live Win % badges on enemy targets, and a side Percentages & Matchup panel.

## Quick Start (Local Dev)
```bash
npm install
npm test
npm run dev
```
Open `http://localhost:8080/tv.html` for the TV screen and `http://<LAN-IP>:8080/phone.html` on your phone.

## Build Android TV APK
```bash
npm run apk:debug
```
APK output: `android-tv/app/build/outputs/apk/debug/app-debug.apk`.
