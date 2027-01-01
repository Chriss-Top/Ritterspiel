'use strict';
/* =========================================================================
   Ritterburg – ein einfaches Ritterspiel für zwei Kinder gegen den Computer
   Alles wird direkt mit Canvas gezeichnet, keine Bilder nötig.
   ========================================================================= */

// ---------- Grundwerte ----------
const VERSION = '1.17';           // Versionsnummer, bei jeder neuen Version erhöhen
// Gibt es online schon eine neuere Version? Dann sofort die neue laden (umgeht den Browser-Speicher).
(function checkUpdate() {
  if (!/^https?:$/.test(location.protocol) || !window.fetch) return;
  fetch('version.txt?t=' + Date.now(), { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((v) => {
    v = v.trim();
    if (!/^[\d.]+$/.test(v) || v === VERSION) return;
    if (new URLSearchParams(location.search).get('v') === v) return;   // schon versucht, keine Endlosschleife
    location.replace(location.pathname + '?v=' + v);
  }).catch(() => {});
})();
const W = 1280, H = 720;          // Bildgröße
const T = 64;                     // Größe eines Bausteins
const TOP = 80;                   // Höhe der Anzeige oben
// Diese Werte hängen von der Spielart ab (siehe setLayout):
//  normal: Burg links, Angreifer von rechts
//  Mitte:  größeres Feld (feiner gezeichnet), Burg in der Mitte, Angreifer von beiden Seiten
let MID = false;
let COLS = 20, ROWS = 10;         // Spielfeld in Bausteinen
let WORLD_W = 1280, WORLD_H = 640;
let VIEW = 1;                     // Zoom beim Zeichnen
let CASTLE_C0 = 0, CASTLE_C1 = 8; // Burghof = Spalten CASTLE_C0 .. CASTLE_C1-1
let CASTLE_R0 = 0, CASTLE_R1 = 10; // und Reihen CASTLE_R0 .. CASTLE_R1-1
let KEEP = { c: 0, r: 4 };        // Burgturm (2x2 Bausteine)
let BELL = { c: 1, r: 7 };        // Glocke zum Starten der Welle
function setLayout(mid) {
  MID = mid;
  if (mid) {
    COLS = 30; ROWS = 15; VIEW = 2 / 3;
    CASTLE_C0 = 11; CASTLE_C1 = 19; CASTLE_R0 = 3; CASTLE_R1 = 11;
    KEEP = { c: 14, r: 6 }; BELL = { c: 12, r: 9 };
  } else {
    COLS = 20; ROWS = 10; VIEW = 1;
    CASTLE_C0 = 0; CASTLE_C1 = 8; CASTLE_R0 = 0; CASTLE_R1 = 10;
    KEEP = { c: 0, r: 4 }; BELL = { c: 1, r: 7 };
  }
  WORLD_W = COLS * T; WORLD_H = ROWS * T;
  bgCanvas = null;
}
const inCastle = (c, r) => c >= CASTLE_C0 && c < CASTLE_C1 && r >= CASTLE_R0 && r < CASTLE_R1;
const inCastleXY = (x, y) => inCastle(Math.floor(x / T), Math.floor(y / T));
const onField = (x, m = 10) => x > m && x < WORLD_W - m;   // noch im Bild (waagerecht)?
const onFieldE = (e, m = 10) => onField(e.x, m) && e.y > m && e.y < WORLD_H - m;   // noch im Bild (beide Richtungen)?
// Wohin zielen, damit der Schuss den laufenden Angreifer trifft
function leadPos(t, k) {
  const l = t.flee ? 0 : t.speed * k;
  return { x: t.x - l * (t.sx ?? t.side ?? 1), y: t.y - l * (t.sy || 0) };
}
const FONT = '"Trebuchet MS", "Comic Sans MS", "Segoe UI", sans-serif';

const ITEMS = ['wall', 'gold', 'silver', 'redcat', 'mudtrap', 'tower', 'gate', 'catwall', 'flag', 'net', 'catapult', 'dblcat', 'sling', 'crossbow', 'moat', 'bridge', 'trap', 'wobble', 'ropestar'];
const ITEM_NAME = { mudtrap: 'Matschfalle', wall: 'Mauer', gold: 'Goldblock', silver: 'Silberblock', redcat: 'Feuerblock', tower: 'Turm', gate: 'Gitter', catwall: 'Katapultmauer', flag: 'Fahne', net: 'Netz', catapult: 'Katapult', dblcat: 'Doppelkatapult', sling: 'Steinschleuder', crossbow: 'Armbrust', moat: 'Wassergraben',
  bridge: 'Zugbrücke', trap: 'Falle', wobble: 'Wackelschwert', ropestar: 'Seilstern' };
const ITEM_HP = { mudtrap: 1, wall: 10, gold: 99, silver: 99, redcat: 14, tower: 20, gate: 16, catwall: 12, flag: 0, net: 0, catapult: 6, dblcat: 8, sling: 8, crossbow: 6, moat: 1, bridge: 10, trap: 3, wobble: 8, ropestar: 8 };
// Was darf wohin? Fallen nur draußen auf die Wiese, Wackelschwerter überall, der Rest in den Burghof.
const FIELD_ITEMS = new Set(['mudtrap', 'trap', 'wobble', 'ropestar']);
const FLAG_ON = new Set(['wall', 'gold', 'silver', 'redcat', 'tower', 'gate', 'catwall']);   // hier kann man Fahnen einhämmern
const NET_ON = new Set(['wall', 'gold', 'silver', 'redcat', 'tower', 'catwall']);   // hier kann man ein Netz aufhängen
const UNBREAKABLE = new Set(['gold', 'silver']);   // diese Blöcke gehen nie kaputt
const FLAG_COLORS = ['#d64545', '#3a7bd5', '#ffd23f', '#3cb04a', '#9b59b6', '#ff8c2b'];
const CASTLE_ITEMS = new Set(['mudtrap', 'wall', 'gold', 'silver', 'redcat', 'tower', 'gate', 'catwall', 'catapult', 'dblcat', 'sling', 'crossbow', 'moat', 'bridge', 'wobble', 'ropestar']);
const STAR_RANGE = 380;   // so weit fliegt der Seilstern
const MAX_ALLIES = 8;
const SLING_WAVE = 4;    // ab dem Level vom Schwarzen Ritter (Welle 5) gibt es die Steinschleuder

const SWORD_NAME = ['', 'Holzschwert', 'Eisenschwert', 'Goldschwert', 'Laserschwert'];
const SWORD_DMG = [0, 1, 2, 3, 5];
const MAX_SWORD = 4;
const SHIELD_NAME = ['', 'Holzschild', 'Eisenschild', 'Goldschild'];
const SHIELD_PROTECT = [0, 0.3, 0.55, 0.8];

const ENEMY = {
  foot:   { hp: 3,  speed: 45, dmg: 1,   r: 18, tunic: '#d64545', plume: '#ffd23f', scale: 1 },
  rider:  { hp: 5,  speed: 85, dmg: 1.5, r: 22, tunic: '#8e44ad', plume: '#ff8c1a', scale: 1, horse: true },
  cheetah: { hp: 4, speed: 130, dmg: 1.5, r: 22, tunic: '#16a085', plume: '#ffd23f', scale: 1, horse: true, cheetah: true },
  archer: { hp: 2,  speed: 40, dmg: 1,   r: 18, tunic: '#e67e22', plume: '#d64545', scale: 1, range: 280 },
  boss:   { hp: 30, speed: 28, dmg: 2,   r: 30, tunic: '#2c2c3a', plume: '#e0262f', scale: 1.6 },
};

const WAVES = [
  { foot: 5 },
  { foot: 7, rider: 2, cheetah: 1 },
  { foot: 7, rider: 3, cheetah: 2, archer: 3 },
  { foot: 9, rider: 3, cheetah: 3, archer: 5 },
  { foot: 10, rider: 4, cheetah: 3, archer: 6, boss: 1 },
];

const P_KEYS = [
  { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
    action: ['Space'], build: ['KeyE', 'KeyQ'] },
  { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
    action: ['Enter', 'NumpadEnter', 'ControlRight'], build: ['ShiftRight', 'Numpad0', 'Period'] },
];

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// ---------- Tastatur ----------
const BOSS_BTN = { x: 1062, y: 90, w: 208, h: 40 };
const keys = {};
const justPressed = new Set();
const GAME_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter']);
window.addEventListener('keydown', (e) => {
  if (GAME_KEYS.has(e.code)) e.preventDefault();
  initAudio();
  if (!keys[e.code]) justPressed.add(e.code);
  keys[e.code] = true;
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
// Ein Klick ins Bild holt die Tastatur zum Spiel (wichtig, wenn die Seite eingebettet ist)
canvas.tabIndex = 0;
canvas.addEventListener('pointerdown', (ev) => {
  canvas.focus(); window.focus(); initAudio();
  const r = canvas.getBoundingClientRect();
  const x = (ev.clientX - r.left) * W / r.width, y = (ev.clientY - r.top) * H / r.height;
  if (typeof game !== 'undefined' && game && x >= BOSS_BTN.x && x <= BOSS_BTN.x + BOSS_BTN.w && y >= BOSS_BTN.y && y <= BOSS_BTN.y + BOSS_BTN.h) game.bossClick = true;
});
window.addEventListener('load', () => { try { canvas.focus(); } catch (e) { /* egal */ } });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; touches.clear(); });
const isDown = (list) => list.some((k) => keys[k]);
const wasPressed = (list) => list.some((k) => justPressed.has(k));

// ---------- Touch-Steuerung (Tablet ohne Tastatur) ----------
// Jeder Ritter bekommt einen Joystick (irgendwo auf seiner Bildhälfte wischen) und zwei Knöpfe.
// Die Finger drücken "unsichtbare Tasten", so funktioniert alles genau wie mit der Tastatur.
let touchMode = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
let lastPad = 0, wantFullscreen = false;
const TOUCH_KEYS = [
  { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', action: 'Space', build: 'KeyE' },
  { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', action: 'Enter', build: 'ShiftRight' },
];
const touches = new Map();   // Finger-ID -> was der Finger gerade macht
function setVKey(code, on) {
  if (on && !keys[code]) justPressed.add(code);
  keys[code] = on;
}
function touchPads() {
  if (!game || game.single) {
    return [{ id: 0, zone: [0, 940], home: { x: 180, y: 590 },
      btns: [{ k: 'action', x: 1196, y: 636, r: 60 }, { k: 'build', x: 1068, y: 660, r: 48 }] }];
  }
  return [
    { id: 0, zone: [0, W / 2], home: { x: 330, y: 520 }, btns: [{ k: 'action', x: 66, y: 650, r: 56 }, { k: 'build', x: 186, y: 666, r: 46 }] },
    { id: 1, zone: [W / 2, W], home: { x: 950, y: 520 }, btns: [{ k: 'action', x: 1214, y: 650, r: 56 }, { k: 'build', x: 1094, y: 666, r: 46 }] },
  ];
}
const STICK_R = 60;
function applyStick(t) {
  let dx = t.x - t.ox, dy = t.y - t.oy, len = Math.hypot(dx, dy);
  if (len > STICK_R) {   // Joystick wandert mit dem Finger mit
    t.ox = t.x - dx / len * STICK_R; t.oy = t.y - dy / len * STICK_R;
    dx = t.x - t.ox; dy = t.y - t.oy; len = STICK_R;
  }
  const k = TOUCH_KEYS[t.pad], on = len > 16, ax = Math.abs(dx), ay = Math.abs(dy);
  setVKey(k.right, on && dx > 0 && ax > ay * 0.45);
  setVKey(k.left, on && dx < 0 && ax > ay * 0.45);
  setVKey(k.down, on && dy > 0 && ay > ax * 0.45);
  setVKey(k.up, on && dy < 0 && ay > ax * 0.45);
}
function releaseTouch(id) {
  const t = touches.get(id);
  if (!t) return;
  touches.delete(id);
  const k = TOUCH_KEYS[t.pad];
  if (t.kind === 'btn') setVKey(t.key, false);
  else for (const d of ['up', 'down', 'left', 'right']) setVKey(k[d], false);
}
function toGame(ev) {
  const r = canvas.getBoundingClientRect();
  return { x: (ev.clientX - r.left) * W / r.width, y: (ev.clientY - r.top) * H / r.height };
}
function titleTap(q) {
  if (q.y >= 548 && q.y < 590) { titlePlayers = q.x < W / 2 ? 1 : 2; SFX.tick(); }
  else if (q.y >= 590 && q.y < 623) { titleInfinite = !titleInfinite; SFX.tick(); }
  else if (q.y >= 623 && q.y < 660) { titleMid = !titleMid; SFX.tick(); }
  else if (q.y >= 660) { justPressed.add('Space'); wantFullscreen = touchMode; }
}
function marketTap(q) {
  if (game.stateT < 0.4) return;
  for (let i = 0; i < SHOP.length; i++) {
    const c = cardPos(i);
    if (q.x < c.x || q.x > c.x + CARD.w || q.y < c.y || q.y > c.y + CARD.h) continue;
    const item = SHOP[i];
    let pl = game.players[0];
    // zwei Ritter: linke Kartenhälfte = Blau, rechte = Grün
    if (game.players.length > 1 && (item.per || item.id === 'go')) pl = game.players[q.x < c.x + CARD.w / 2 ? 0 : 1];
    game.market.cur[pl.id] = i;
    buy(pl, i);
    return;
  }
}
function hudTap(q) {   // Bauteil oben in der Leiste antippen = auswählen
  const i = Math.floor((q.x - 578) / SLOT_STEP);
  if (i < 0 || i >= ITEMS.length || q.y > 76) return;
  const p = game.players[game.single ? 0 : lastPad];
  if (!p) return;
  p.sel = i;
  SFX.tick();
  floater(p.x, p.y - 118, ITEM_NAME[ITEMS[i]], '#fff', false, 16);
}
window.addEventListener('pointerdown', (ev) => {
  if (ev.pointerType === 'touch') touchMode = true;
  const q = toGame(ev);
  const fb = fsButton();
  if (fb && q.x >= fb.x && q.x <= fb.x + fb.w && q.y >= fb.y && q.y <= fb.y + fb.h) return;   // das macht der Vollbild-Knopf
  if (mode === 'title') { titleTap(q); return; }
  if (!game) return;
  if (game.state === 'over' || game.state === 'win') { if (game.stateT > 1.2) justPressed.add('Enter'); return; }
  if (game.paused) { game.paused = false; return; }
  if (game.state === 'market') { marketTap(q); return; }
  if (q.y < TOP) { hudTap(q); return; }
  if (q.x >= BOSS_BTN.x && q.x <= BOSS_BTN.x + BOSS_BTN.w && q.y >= BOSS_BTN.y && q.y <= BOSS_BTN.y + BOSS_BTN.h) return;
  if (!touchMode) return;
  ev.preventDefault();
  const pads = touchPads();
  for (const pad of pads) {
    for (const b of pad.btns) {
      if (Math.hypot(q.x - b.x, q.y - b.y) < b.r + 16) {
        const key = TOUCH_KEYS[pad.id][b.k];
        touches.set(ev.pointerId, { kind: 'btn', pad: pad.id, key, b });
        setVKey(key, true);
        lastPad = pad.id;
        return;
      }
    }
  }
  const pad = pads.find((pd) => q.x >= pd.zone[0] && q.x < pd.zone[1]);
  if (!pad || [...touches.values()].some((t) => t.kind === 'stick' && t.pad === pad.id)) return;
  touches.set(ev.pointerId, { kind: 'stick', pad: pad.id, ox: q.x, oy: q.y, x: q.x, y: q.y });
  lastPad = pad.id;
}, { passive: false });
window.addEventListener('pointermove', (ev) => {
  const t = touches.get(ev.pointerId);
  if (!t || t.kind !== 'stick') return;
  const q = toGame(ev);
  t.x = q.x; t.y = q.y;
  applyStick(t);
  ev.preventDefault();
}, { passive: false });
const endTouch = (ev) => {
  releaseTouch(ev.pointerId);
  initAudio();
  if (wantFullscreen) {   // ganzer Bildschirm, damit nichts stört (geht nur beim Loslassen des Fingers)
    wantFullscreen = false;
    const el = document.documentElement;
    try {
      const pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen && el.webkitRequestFullscreen();
      if (pr && pr.then) pr.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {})).catch(() => {});
    } catch (e) { /* egal */ }
  }
};
window.addEventListener('pointerup', endTouch);
window.addEventListener('pointercancel', endTouch);
window.addEventListener('contextmenu', (ev) => ev.preventDefault());

// ---------- Vollbild ----------
// Knopf: auf dem Titelbild oben links, im Spiel links neben dem Schwarzer-Ritter-Knopf. Oder Taste F.
const FS_BTN_TITLE = { x: 16, y: 12, w: 156, h: 42 };
const FS_BTN_GAME = { x: 1012, y: 90, w: 42, h: 40 };
const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
let fsMsgT = 0;
function toggleFullscreen() {
  const el = document.documentElement;
  try {
    let pr;
    if (isFullscreen()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen && document.webkitExitFullscreen();
    else if (el.requestFullscreen || el.webkitRequestFullscreen) {
      pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      if (pr && pr.then) pr.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {}));
    } else fsMsgT = 3;
    if (pr && pr.catch) pr.catch(() => { fsMsgT = 3; });
  } catch (e) { fsMsgT = 3; }
  setTimeout(() => { try { canvas.focus(); } catch (e) { /* egal */ } }, 100);
}
function fsButton() {
  if (mode === 'title') return FS_BTN_TITLE;
  if (game && !game.paused && (game.state === 'build' || game.state === 'wave')) return FS_BTN_GAME;
  return null;
}
canvas.addEventListener('click', (ev) => {   // "click" zählt als echte Berührung, nur dann erlaubt der Browser Vollbild
  const b = fsButton();
  if (!b) return;
  const q = toGame(ev);
  if (q.x >= b.x && q.x <= b.x + b.w && q.y >= b.y && q.y <= b.y + b.h) toggleFullscreen();
});
window.addEventListener('keydown', (e) => { if (e.code === 'KeyF' && !e.repeat) toggleFullscreen(); });
function drawFsIcon(cx, cy, sz, on) {   // vier Ecken: nach außen = Vollbild an, nach innen = Vollbild aus
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  const a = sz / 2, c = sz * 0.22;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = cx + sx * a, y = cy + sy * a;
    ctx.beginPath();
    if (!on) { ctx.moveTo(x, y - sy * c * 1.6); ctx.lineTo(x, y); ctx.lineTo(x - sx * c * 1.6, y); }
    else { const ix = x - sx * c * 1.6, iy = y - sy * c * 1.6; ctx.moveTo(ix, y); ctx.lineTo(ix, iy); ctx.lineTo(x, iy); }
    ctx.stroke();
  }
}
function drawFsButton() {
  const b = fsButton();
  if (b) {
    const on = isFullscreen();
    ctx.fillStyle = 'rgba(43,29,18,0.6)'; rr(b.x, b.y, b.w, b.h, 10); ctx.fill();
    ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 2; ctx.stroke();
    if (b === FS_BTN_TITLE) {
      drawFsIcon(b.x + 22, b.y + b.h / 2, 18, on);
      txt(on ? 'Vollbild aus' : 'Vollbild', b.x + 44, b.y + b.h / 2, 18, '#fff', 'left', null);
    } else drawFsIcon(b.x + b.w / 2, b.y + b.h / 2, 20, on);
  }
  if (fsMsgT > 0) {
    fsMsgT -= 1 / 60;
    txt('Vollbild geht in diesem Browser leider nicht.', W / 2, 140, 22, '#fff');
  }
}

// ---------- Töne ----------
let actx = null, muted = false;
function initAudio() {
  if (!actx) {
    try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
  }
  if (actx && actx.state === 'suspended') actx.resume();
}
function tone(f, d, type = 'square', v = 0.1, f2 = null, delay = 0) {
  if (!actx || muted) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type === 'sawtooth' || type === 'square' ? 'triangle' : type;   // weiche Töne statt schnarrender
  v *= 0.8;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  g.gain.setValueAtTime(v, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g); g.connect(actx.destination);
  o.start(t); o.stop(t + d + 0.05);
}
function noise(d, v, freq = 1200) {
  if (!actx || muted) return;
  const len = Math.floor(actx.sampleRate * d);
  const buf = actx.createBuffer(1, len, actx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = actx.createBufferSource(); src.buffer = buf;
  const filt = actx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = freq * 0.7;
  const g = actx.createGain(); g.gain.value = v * 0.35;   // Rauschen (Knall, Rumpeln) deutlich leiser
  src.connect(filt); filt.connect(g); g.connect(actx.destination);
  src.start();
}
const SFX = {
  swing() { noise(0.12, 0.18, 1800); },
  launch() { tone(260, 0.25, 'sawtooth', 0.06, 1100); noise(0.15, 0.15, 2500); },
  magnet() { tone(1800, 0.18, 'sine', 0.07, 500); tone(900, 0.12, 'triangle', 0.04, 1600, 0.05); },
  laser() { tone(140, 0.3, 'sawtooth', 0.06, 520); tone(280, 0.3, 'square', 0.03, 900); },
  hit() { tone(520, 0.1, 'sine', 0.07, 300); },
  clang() { tone(1200, 0.12, 'triangle', 0.07, 900); },
  coin() { tone(988, 0.08, 'square', 0.06); tone(1319, 0.18, 'square', 0.06, null, 0.08); },
  build() { tone(160, 0.15, 'triangle', 0.3, 70); noise(0.1, 0.15, 500); },
  tap() { tone(700, 0.05, 'square', 0.05, 500); },
  tick() { tone(600, 0.05, 'square', 0.05); },
  bell() { tone(784, 1.4, 'sine', 0.25); tone(1568, 0.9, 'sine', 0.08); tone(1175, 1.1, 'sine', 0.06); },
  catapult() { tone(260, 0.35, 'sawtooth', 0.06, 90); },
  boom() { tone(320, 0.16, 'sine', 0.1, 110); noise(0.18, 0.3, 450); },   // Plopp!
  cannon() { tone(260, 0.14, 'sine', 0.09, 90); noise(0.14, 0.25, 600); },   // Puff!
  pew() { tone(1100, 0.08, 'triangle', 0.05, 600); },
  flee() { tone(700, 0.1, 'square', 0.05, 900); tone(500, 0.15, 'square', 0.05, 300, 0.1); },
  hurt() { tone(420, 0.18, 'sine', 0.07, 260); },
  crash() { noise(0.3, 0.3, 700); tone(300, 0.2, 'sine', 0.06, 150); },
  no() { tone(220, 0.15, 'square', 0.07); tone(180, 0.2, 'square', 0.07, null, 0.15); },
  buy() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.12, 'square', 0.05, null, i * 0.07)); },
  win() { [523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, 0.2, 'square', 0.06, null, i * 0.13)); },
  lose() { [392, 349, 311, 262].forEach((f, i) => tone(f, 0.3, 'triangle', 0.08, null, i * 0.22)); },
};

// ---------- kleine Helfer ----------
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function ell(x, y, rx, ry, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); }
function circle(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); }
function txt(s, x, y, size, color, align = 'center', outline = '#2b1d12') {
  ctx.font = `bold ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (outline) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, size / 6);
    ctx.strokeStyle = outline;
    ctx.strokeText(s, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}
function star(x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5;
    const rad = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fill();
}

// ---------- Spielzustand ----------
let mode = 'title';      // 'title' oder 'play'
let titlePlayers = 2;
let titleInfinite = false;
let titleMid = false;
let game = null;

function makePlayer(id, n) {
  const keyset = n === 1
    ? Object.fromEntries(Object.keys(P_KEYS[0]).map((k) => [k, P_KEYS[0][k].concat(P_KEYS[1][k])]))
    : P_KEYS[id];
  return {
    id, keys: keyset,
    name: id ? 'Ritter Grün' : 'Ritter Blau',
    color: id ? '#3cb04a' : '#3a7bd5',
    plume: id ? '#ffe14d' : '#ff5a5a',
    x: KEEP.c * T + 220, y: KEEP.r * T + (n === 1 ? 74 : (id ? 134 : 14)),
    dir: 1, hp: 10, max: 10,
    sword: 1, swordLen: 1, shield: 1, horse: false, cheetah: false, mudSword: false,
    swing: 0, swingCd: 0, buildCd: 0, ko: 0, hurt: 0,
    sel: 0, walk: 0, moving: false, msgCd: 0,
  };
}

function newGame(n, infinite = false, mid = false) {
  setLayout(mid);
  const grid = [];
  for (let c = 0; c < COLS; c++) grid.push(new Array(ROWS).fill(null));
  const keep = { type: 'keep', c: KEEP.c, r: KEEP.r, w: 2, h: 2, hp: 30, max: 30, hurt: 0, anim: 0 };
  for (let c = 0; c < 2; c++) for (let r = 0; r < 2; r++) grid[KEEP.c + c][KEEP.r + r] = keep;
  const players = [];
  for (let i = 0; i < n; i++) players.push(makePlayer(i, n));
  game = {
    state: 'build', waveIdx: 0, coins: 0,
    flagN: 0, throwN: 0, slingGift: false,
    mid, sideFlip: 0,
    inv: { wall: mid ? 32 : 20, gold: 2, silver: 2, redcat: 1, mudtrap: 0, tower: 1, gate: 1, catwall: 1, flag: 3, net: 2, catapult: 1, dblcat: mid ? 1 : 0, sling: 0, crossbow: 1, moat: 6, bridge: 1, trap: 2, wobble: 1, ropestar: 1 },
    allies: [],
    grid, keep, structs: [keep], players,
    enemies: [], shots: [], bags: [], swords: [], horses: [], parts: [], floaters: [],
    infinite,
    spawnQueue: [], spawnTimer: 0, bagTimer: 2, waveDone: false, endTimer: 0,
    banner: null, bell: { swing: 0 },
    market: { cur: [0, 1], ready: [false, false] },
    paused: false, t: 0, stateT: 0,
    muds: [], mud: 0, mudTimer: 0, mudDone: false,
  };
  // ein paar Geldsäcke zum Start
  for (let i = 0; i < 2; i++) spawnBag();
  for (let i = 0; i < (mid ? 9 : 6); i++) spawnMud();   // Matsch liegt überall herum
  showBanner('Baut eure Burg!', 'Läutet dann die Glocke, um zu beginnen', 4);
}

function showBanner(text, sub = '', time = 2.5) { game.banner = { text, sub, t: time, max: time }; }
function floater(x, y, text, color = '#fff', screen = false, size = 22) {
  if (screen) game.floaters = game.floaters.filter((f) => !(f.screen && Math.abs(f.x - x) < 5));
  game.floaters.push({ x, y, text, color, t: 1.3, screen, size });
}
function burst(x, y, color, n = 8, speed = 120, kind = 'dot', size = 4) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), s = rand(speed * 0.3, speed);
    game.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.3,
      life: rand(0.4, 0.8), max: 0.8, color, kind, size: rand(size * 0.6, size * 1.2), rot: rand(0, 6) });
  }
}

// ---------- Burg / Bausteine ----------
function structCenter(s) {
  const w = s.w || 1, h = s.h || 1;
  return { x: (s.c + w / 2) * T, y: (s.r + h / 2) * T };
}
function placeStruct(type, c, r) {
  const s = { type, c, r, w: 1, h: 1, hp: ITEM_HP[type], max: ITEM_HP[type],
    cd: type === 'catapult' ? 1.5 : type === 'catwall' ? 0 : type === 'redcat' ? 1 : 0.5, anim: 0, hurt: 0, angle: 0, pop: 0.3,
    prog: 0, target: 0, crank: 0, flag: null, flagT: 0, net: false, animL: 0, animR: 0,
    dir: MID && (c + 0.5) * T < WORLD_W / 2 ? -1 : 1 };   // dir: in welche Richtung der Seilstern schießt    // prog/target/crank: nur für die Zugbrücke (0 = unten, 1 = oben)
  game.grid[c][r] = s;
  game.structs.push(s);
  return s;
}
function removeStruct(s) {
  game.grid[s.c][s.r] = null;
  const i = game.structs.indexOf(s);
  if (i >= 0) game.structs.splice(i, 1);
}
// Wassergraben, Fallen und eine heruntergelassene Zugbrücke halten niemanden auf
function isSolid(s) {
  if (s.type === 'moat' || s.type === 'trap' || s.type === 'mudtrap') return false;
  if (s.type === 'bridge') return s.prog > 0.5;
  return true;
}
function structAt(x, y) {
  const c = Math.floor(x / T), r = Math.floor(y / T);
  return c >= 0 && c < COLS && r >= 0 && r < ROWS ? game.grid[c][r] : null;
}
function inWater(x, y) {
  const s = structAt(x, y);
  return !!s && s.type === 'moat';
}
function isWaterTile(c, r) {
  const s = c >= 0 && c < COLS && r >= 0 && r < ROWS ? game.grid[c][r] : null;
  return !!s && (s.type === 'moat' || s.type === 'bridge');
}
function wobbleLevel() {
  return Math.max(...game.players.map((p) => p.sword));   // das Wackelschwert wächst mit dem besten Schwert mit
}
function structureHit(x, y, rad, shot = false) {
  const c0 = Math.floor((x - rad) / T), c1 = Math.floor((x + rad) / T);
  const r0 = Math.floor((y - rad) / T), r1 = Math.floor((y + rad) / T);
  for (let c = c0; c <= c1; c++) {
    for (let r = r0; r <= r1; r++) {
      if (c < 0 || c >= COLS || r < 0 || r >= ROWS) continue;
      const s = game.grid[c][r];
      if (!s || !isSolid(s) || (shot && s.type === 'gate')) continue;
      const nx = clamp(x, c * T, c * T + T), ny = clamp(y, r * T, r * T + T);
      if ((x - nx) ** 2 + (y - ny) ** 2 < rad * rad) return s;
    }
  }
  return null;
}
function damageStruct(s, d) {
  if (UNBREAKABLE.has(s.type)) {   // Gold und Silber: pling, nichts passiert
    s.hurt = 0.15;
    const c = structCenter(s);
    burst(c.x + rand(-15, 15), c.y + rand(-20, 0), s.type === 'gold' ? '#ffe14d' : '#ffffff', 3, 80, 'star', 4);
    if (Math.random() < 0.3) tone(s.type === 'gold' ? 1500 : 1700, 0.08, 'sine', 0.04);
    return;
  }
  s.hp -= d;
  s.hurt = 0.15;
  const c = structCenter(s);
  burst(c.x + rand(-15, 15), c.y + rand(-10, 10), '#9aa1a9', 4, 90);
  if (s.type === 'keep') {
    if (s.hp <= 0) { s.hp = 0; gameOver(); }
  } else if (s.hp <= 0) {
    removeStruct(s);
    if (s.type === 'bridge') placeStruct('moat', s.c, s.r).pop = 0;   // das Wasser bleibt
    burst(c.x, c.y, '#8f969e', 16, 200, 'dot', 7);
    burst(c.x, c.y, '#c9a66b', 8, 150);
    SFX.crash();
  }
}
function canBuildAt(c, r, item) {
  if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return false;
  const field = !inCastle(c, r);
  if (field ? !FIELD_ITEMS.has(item) : !CASTLE_ITEMS.has(item)) return false;
  if (game.grid[c][r]) return false;
  if (c === BELL.c && r === BELL.r) return false;
  for (const e of game.enemies) {
    if (e.flee) continue;
    const nx = clamp(e.x, c * T, c * T + T), ny = clamp(e.y, r * T, r * T + T);
    if ((e.x - nx) ** 2 + (e.y - ny) ** 2 < e.r * e.r) return false;
  }
  return true;
}

function flagTarget(p, any = false) {
  let best = null, bd = 44;
  for (const s of game.structs) {
    if (!FLAG_ON.has(s.type) || (s.flag && !any)) continue;
    const nx = clamp(p.x, s.c * T, s.c * T + T), ny = clamp(p.y, s.r * T, s.r * T + T);
    const d = Math.hypot(p.x - nx, p.y - ny);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
function netTarget(p, any = false) {
  let best = null, bd = 44;
  for (const s of game.structs) {
    if (!NET_ON.has(s.type) || (s.net && !any)) continue;
    const nx = clamp(p.x, s.c * T, s.c * T + T), ny = clamp(p.y, s.r * T, s.r * T + T);
    const d = Math.hypot(p.x - nx, p.y - ny);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
function hammerFlag(p, s) {
  game.inv.flag--;
  s.flag = FLAG_COLORS[game.flagN++ % FLAG_COLORS.length];
  s.flagT = 0;
  s.max += 5; s.hp = Math.min(s.max, s.hp + 5);   // eine Fahne macht den Block stärker
  p.swing = 0.25; p.buildCd = 0.3;
  for (let i = 0; i < 3; i++) tone(900 - i * 80, 0.05, 'square', 0.07, 500, i * 0.13);   // tock tock tock
  tone(660, 0.15, 'triangle', 0.08, 990, 0.42);
  const top = flagPole(s);
  burst(top.x, top.base, '#ffe9a8', 8, 120, 'star', 5);
  burst(top.x + 14, top.top + 10, s.flag, 12, 140, 'confetti', 7);
  floater(top.x, top.top - 16, 'Fahne eingehämmert!', '#fff', false, 20);
}
function flagPole(s) {
  const x = s.c * T + 32, y = s.r * T;
  if (s.type === 'tower') return { x: x + 22, base: y - 58, top: y - 104 };
  if (s.type === 'catwall') return { x: x - 22, base: y - 2, top: y - 46 };
  return { x, base: y - 2, top: y - 46 };
}

function findRepair(p) {
  let best = null, bd = 40;
  for (const s of game.structs) {
    if (s.type === 'keep' || s.type === 'moat' || s.hp >= s.max) continue;
    const nx = clamp(p.x, s.c * T, s.c * T + T), ny = clamp(p.y, s.r * T, s.r * T + T);
    const d = Math.hypot(p.x - nx, p.y - ny);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}

// ---------- Geldsäcke ----------
function spawnBag(x, y) {
  if (x === undefined) {
    for (let tries = 0; tries < 20; tries++) {
      x = rand(CASTLE_C0 * T + 30, CASTLE_C1 * T - 30);
      y = rand(CASTLE_R0 * T + 40, CASTLE_R1 * T - 30);
      if (!(x > KEEP.c * T - 30 && x < (KEEP.c + 2) * T + 30 && y > KEEP.r * T - 30 && y < (KEEP.r + 2) * T + 30)) break;
    }
  }
  game.bags.push({ x, y, v: 5, t: 0 });
}

// ---------- Wellen ----------
// Knopf: Ein Schwarzer Ritter kommt sofort!
function summonBoss() {
  if (game.state !== 'build' && game.state !== 'wave') return;
  if (game.state === 'build') ringBell();
  spawnEnemy('boss');
  game.waveDone = false;
  game.bossBtn = 0.4;
  tone(110, 0.6, 'sawtooth', 0.08, 70);
}
function drawBossButton() {
  if (game.state !== 'build' && game.state !== 'wave') return;
  const b = BOSS_BTN, press = game.bossBtn > 0 ? 2 : 0;
  ctx.save();
  ctx.translate(0, TOP + press);
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; rr(b.x + 2, b.y - TOP + 4 - press, b.w, b.h, 12); ctx.fill();
  ctx.fillStyle = '#2c2c3a'; rr(b.x, b.y - TOP, b.w, b.h, 12); ctx.fill();
  ctx.strokeStyle = '#e0262f'; ctx.lineWidth = 3; ctx.stroke();
  ctx.save(); ctx.beginPath(); rr(b.x, b.y - TOP, 44, b.h, 12); ctx.clip();
  drawKnight(b.x + 24, b.y - TOP + 78, { tunic: '#2c2c3a', plume: '#e0262f', dir: 1, walk: 0, sword: 1, shield: 1, emblem: '#2b1d12', helmet: '#4a4a55', angry: true, scale: 1 });
  ctx.restore();
  txt('Schwarzer Ritter!', b.x + 124, b.y - TOP + 14, 17, '#fff', 'center');
  txt(touchMode ? 'Hier antippen' : 'Taste B oder klicken', b.x + 124, b.y - TOP + 30, 11, '#ffb3b3', 'center', null);
  ctx.restore();
}
function ringBell() {
  game.bell.swing = 1;
  SFX.bell();
  if (game.state !== 'build') return;
  game.state = 'wave';
  game.stateT = 0;
  const w = WAVES[game.waveIdx];
  const q = [];
  for (const type of ['foot', 'rider', 'cheetah', 'archer']) for (let i = 0; i < Math.round((w[type] || 0) * (MID ? 1.3 : 1)); i++) q.push(type);
  for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
  // zuerst kommt immer ein einfacher Ritter
  const fi = q.indexOf('foot');
  if (fi > 0) { q.splice(fi, 1); q.unshift('foot'); }
  for (let i = 0; i < (w.boss || 0); i++) q.push('boss');
  game.spawnQueue = q;
  game.spawnTimer = 1.5;
  game.bagTimer = 3;
  game.waveDone = false;
  showBanner(`Welle ${game.waveIdx + 1}!`, game.waveIdx === WAVES.length - 1 ? 'Der Schwarze Ritter kommt!' : 'Die Raubritter kommen!', 2.5);
}
function enemySwordLevel(type) {
  if (type === 'boss') return 0;      // der Schwarze Ritter hat ein Schwert aus Himbeeren (siehe berry)
  if (type === 'archer') return 0;    // Schützen haben eine Armbrust
  const w = game.waveIdx, r = Math.random();
  const laser = 0.02 + 0.02 * w, gold = laser + 0.05 + 0.1 * w, iron = gold + 0.25 + 0.1 * w;
  return r < laser ? 4 : r < gold ? 3 : r < iron ? 2 : 1;
}
// side: 1 = von rechts, -1 = von links, 'top' = von oben, 'bottom' = von unten
function spawnEnemy(type, side) {
  const d = ENEMY[type];
  if (side === undefined) { side = 1; if (MID) side = [1, -1, 'top', 'bottom'][game.sideFlip++ % 4]; }
  const sx = side === 1 ? 1 : side === -1 ? -1 : 0, sy = side === 'top' ? -1 : side === 'bottom' ? 1 : 0;
  const hp = type === 'boss' ? d.hp : Math.ceil(d.hp * (1 + 0.2 * game.waveIdx));
  const x = sx > 0 ? WORLD_W + 40 : sx < 0 ? -40 : rand(4 * T, WORLD_W - 4 * T);
  const y = sy > 0 ? WORLD_H + 40 : sy < 0 ? -40 : rand(50, WORLD_H - 50);
  game.enemies.push({
    type, ...d, hp, max: hp,
    side: sx || (x < WORLD_W / 2 ? -1 : 1), sx, sy, x, y,
    sword: enemySwordLevel(type), berry: type === 'boss', atkCd: 1, swing: 0, hurt: 0, walk: rand(0, 5), flee: false, kx: 0, ky: 0, dir: sx ? -sx : 1, moving: true,
  });
  if (type === 'boss') showBanner('Der Schwarze Ritter!', 'Hihi, sein Schwert ist aus Himbeeren!', 3);
}
function startMarket() {
  game.state = 'market';
  game.stateT = 0;
  game.market.ready = [false, false];
  for (const p of game.players) { p.hp = p.max; p.ko = 0; }
}
function startBuild() {
  game.state = 'build';
  game.stateT = 0;
  showBanner('Baut weiter!', 'Läutet die Glocke für die nächste Welle', 3);
  if (game.waveIdx >= SLING_WAVE && !game.slingGift) {
    game.slingGift = true;
    game.inv.sling++;
    showBanner('Neu: Steinschleuder!', 'Ein Geschenk für das Level vom Schwarzen Ritter', 4);
    SFX.buy();
  }
}
function gameOver() {
  if (game.state === 'over') return;
  game.state = 'over';
  game.stateT = 0;
  SFX.lose();
}

// ---------- Kampf ----------
function damageEnemy(e, d, kx = 0, ky = 0) {
  if (e.flee || e.fall > 0) return;
  e.hp -= d;
  e.hurt = 0.2;
  const k = e.type === 'boss' ? 0.2 : 1;
  e.kx = kx * k; e.ky = ky * k;
  burst(e.x, e.y - 30 * e.scale, '#ffe14d', 5, 120, 'star', 6);
  SFX.hit();
  if (e.hp <= 0) defeat(e);
}
// Das Himbeerschwert zermatscht an der Burg: Die Burg bleibt heil, der Schwarze Ritter muss jetzt boxen
function breakBerrySword(e, s) {
  e.berry = false;
  e.boxing = true;
  e.dmg = 1;
  e.atkCd = 1.4; e.swing = 0.3;
  s.hurt = 0.15;
  const hx = e.x + e.dir * 30 * e.scale, hy = e.y - 30 * e.scale;
  burst(hx, hy, '#e0245e', 18, 200, 'dot', 7);
  burst(hx, hy, '#ff6f91', 10, 160, 'dot', 5);
  burst(hx, hy, '#5cb85c', 4, 120, 'confetti', 6);
  tone(260, 0.2, 'sine', 0.1, 120); noise(0.15, 0.4, 900);   // Matsch!
  floater(hx, hy - 50, 'MATSCH!', '#ff6f91', false, 28);
  floater(e.x, e.y - 145, 'Mein Himbeerschwert! Dann boxe ich eben!', '#fff', false, 18);
}
// Ist ein Schwarzer Ritter da, muss er die Besiegten im Kinderwagen schieben
function pramBoss() {
  return game.enemies.find((b) => b.type === 'boss' && !b.flee && !(b.fall > 0) && !b.gone);
}
function defeat(e) {
  e.flee = true;
  e.hurt = 0;
  if (e.type !== 'boss' && pramBoss()) {
    e.toPram = true;
    if (Math.random() < 0.25) floater(e.x, e.y - 95, ['Ab in den Kinderwagen!', 'Mama!', 'Schieb mich, Schwarzer Ritter!', 'Ich will in den Wagen!'][Math.floor(rand(0, 4))], '#ffe6f2', false, 16);
  }
  SFX.flee();
  if (e.sword > 0 && (e.type === 'boss' || Math.random() < 0.7)) {
    game.swords.push({ x: e.x + rand(-12, 12), y: clamp(e.y + rand(-6, 6), 20, WORLD_H - 10), level: e.sword, t: 0 });
    e.sword = 0;
  }
  if (e.type === 'boss') {
    for (let i = 0; i < 6; i++) spawnBag(e.x + rand(-60, 60), clamp(e.y + rand(-60, 60), 30, WORLD_H - 20));
    floater(e.x, e.y - 90, 'Der Schwarze Ritter flieht!', '#ffd23f', false, 26);
  } else {
    if (Math.random() < 0.5) spawnBag(e.x, e.y);
    if (Math.random() < 0.3) floater(e.x, e.y - 70, ['Hurra!', 'Juhu!', 'Tschüss!', 'Toll!'][Math.floor(rand(0, 4))], '#fff');
  }
}
function hurtPlayer(p, d) {
  if (p.ko > 0) return;
  p.hurt = 0.3;
  SFX.clang();
  if (game.infinite) return;          // unendlich Leben: nichts passiert
  p.hp -= d * (1 - SHIELD_PROTECT[p.shield]);
  if (p.hp <= 0) {
    p.hp = 0;
    p.ko = 4;
    SFX.hurt();
    floater(p.x, p.y - 95, 'Weiße Fahne! Kurz ausruhen...', '#fff');
  }
}
function nearestEnemy(x, y, range) {
  let best = null, bd = range;
  for (const e of game.enemies) {
    if (e.flee || e.fall > 0 || !onFieldE(e, -10)) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
function fireCatapult(s, target) {
  const c = structCenter(s);
  s.cd = 4.5;
  s.anim = 0.5;
  const { x: tx, y: ty } = leadPos(target, 0.9);
  const d = Math.hypot(tx - c.x, ty - c.y);
  game.shots.push({ kind: 'boulder', sx: c.x, sy: c.y, tx, ty, t: 0, dur: 0.6 + d / 900, peak: 80 + d * 0.25 });
  SFX.catapult();
}

// Roter Feuerblock: schießt Feuerbälle
function fireFireball(s, target) {
  const c = structCenter(s);
  const { x: tx, y: ty } = leadPos(target, 0.9);
  const d = Math.hypot(tx - c.x, ty - c.y);
  game.shots.push({ kind: 'boulder', fire: true, sx: c.x, sy: c.y - 20, tx, ty, t: 0, dur: 0.55 + d / 950, peak: 90 + d * 0.22, h0: 50, dmg: 3, rad: 70 });
  s.cd = 3.2;
  s.anim = 0.5;
  tone(200, 0.3, 'sawtooth', 0.05, 600);
  noise(0.2, 0.1, 1500);
}

// Doppelkatapult: je eine Kugel nach links und nach rechts
function nearestOnSide(x, y, range, side) {
  let best = null, bd = range;
  for (const e of game.enemies) {
    if (e.flee || e.fall > 0 || !onFieldE(e, -10) || (e.x - x) * side <= 0) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
function fireDouble(s) {
  const c = structCenter(s);
  let fired = false;
  for (const side of [-1, 1]) {
    const target = nearestOnSide(c.x, c.y, 1100, side);
    if (!target) continue;
    const { x: tx, y: ty } = leadPos(target, 0.9);
    const sx = c.x + side * 18;
    const d = Math.hypot(tx - sx, ty - c.y);
    game.shots.push({ kind: 'boulder', sx, sy: c.y, tx, ty, t: 0, dur: 0.6 + d / 900, peak: 80 + d * 0.25 });
    if (side < 0) s.animL = 0.5; else s.animR = 0.5;
    fired = true;
  }
  if (fired) { s.cd = 4.5; SFX.catapult(); }
  return fired;
}

// Steinschleuder: ein großer Stein, der beim Aufprall in viele kleine Steine zerspringt
function fireSling(s, target) {
  const c = structCenter(s);
  const { x: tx, y: ty } = leadPos(target, 0.9);
  const d = Math.hypot(tx - c.x, ty - c.y);
  game.shots.push({ kind: 'boulder', big: true, id: ++game.throwN, sx: c.x, sy: c.y - 10, tx, ty, t: 0, dur: 0.7 + d / 850, peak: 110 + d * 0.28, h0: 40, dmg: 0, rad: 0 });
  s.cd = 5;
  s.anim = 0.5;
  tone(180, 0.25, 'triangle', 0.1, 900);
  noise(0.12, 0.12, 3000);
}
function shatterStone(x, y, id) {
  SFX.boom();
  burst(x, y, '#9aa1a9', 16, 220, 'dot', 7);
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + rand(-0.1, 0.1), sp = rand(260, 430);
    game.shots.push({ kind: 'shard', id, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.7, h: 6, vh: rand(120, 260), life: 0.55 });
  }
  stoneHitArea(x, y, 40, id);
}
function stoneHitArea(x, y, rad, id) {
  for (const e of game.enemies) {
    if (e.flee || e.fall > 0) continue;
    if (Math.hypot(e.x - x, e.y - y) > rad + e.r) continue;
    stoneHit(e, id);
  }
}
// Kleine Steine verjagen jeden Angreifer sofort, nur der Schwarze Ritter braucht zwei Treffer
function stoneHit(e, id) {
  if (e.stoneId === id) return;   // pro Wurf zählt nur ein Treffer
  e.stoneId = id;
  e.hurt = 0.3;
  burst(e.x, e.y - 30 * e.scale, '#c9ccd1', 8, 140, 'dot', 4);
  if (e.type === 'boss') {
    e.stoneHits = (e.stoneHits || 0) + 1;
    if (e.stoneHits >= 2) {
      floater(e.x, e.y - 120, 'Aua aua! Ich geb auf!', '#fff', false, 24);
      defeat(e);
    } else {
      floater(e.x, e.y - 120, 'Aua! Noch einmal, dann ist er weg!', '#ffd23f', false, 20);
      tone(160, 0.2, 'square', 0.06, 110);
    }
  } else {
    floater(e.x, e.y - 70, ['Autsch!', 'Aua!', 'Ich hau ab!', 'Steine!!!'][Math.floor(rand(0, 4))], '#fff', false, 16);
    defeat(e);
  }
}

// ---------- Übergelaufene Ritter (Helfer) ----------
function makeAlly(e) {
  if (game.allies.length >= MAX_ALLIES) {
    floater(e.x, e.y - 70, 'Ich geh lieber nach Hause!', '#fff');
    return;
  }
  let x = 0, y = 0;
  for (let tries = 0; tries < 20; tries++) {
    x = rand(CASTLE_C0 * T + 40, CASTLE_C1 * T - 40); y = rand(CASTLE_R0 * T + 50, CASTLE_R1 * T - 40);
    if (!inWater(x, y) && !inKeep(x, y)) break;
  }
  const boss = e.type === 'boss';
  const a = {
    ally: true, type: e.type, x, y, homeX: x, homeY: y, r: e.r, scale: e.scale || 1,
    sword: e.sword || 1, crossbow: e.type === 'archer' && !e.disarmed, horse: !!e.horse, cheetah: !!e.cheetah,
    hp: boss ? 25 : 8, max: boss ? 25 : 8, dir: 1, walk: 0, moving: false, swing: 0, atkCd: 0.5, hurt: 0,
  };
  game.allies.push(a);
  burst(x, y - 30, '#ffe14d', boss ? 30 : 14, 150, 'star', 6);
  if (boss) {
    showBanner('Der Schwarze Ritter hilft euch!', 'Er ist in die Falle geplumpst!', 3);
    SFX.win();
  } else {
    floater(x, y - 80, 'Huch! Ich helfe jetzt euch!', '#b8ffb0', false, 20);
  }
  SFX.buy();
}
function hurtAlly(a, d) {
  a.hp -= d;
  a.hurt = 0.3;
  SFX.clang();
  if (a.hp <= 0) {
    a.gone = true;
    burst(a.x, a.y - 30, '#fff', 12, 120, 'star', 5);
    floater(a.x, a.y - 70, 'Puh, ich ruh mich aus!', '#fff', false, 18);
  }
}
function updateAllies(dt) {
  for (const a of game.allies) {
    a.hurt = Math.max(0, a.hurt - dt);
    a.swing = Math.max(0, a.swing - dt);
    a.atkCd -= dt;
    a.moving = false;
    const target = game.state === 'wave' ? nearestEnemy(a.x, a.y, a.crossbow ? 420 : 460) : null;
    let tx = a.homeX, ty = a.homeY, stop = 6;
    if (target) {
      a.dir = target.x < a.x ? -1 : 1;
      const d = dist(a, target);
      if (a.crossbow) {
        if (d < 290) {
          stop = 1e9;
          if (a.atkCd <= 0) {
            game.shots.push({ kind: 'bolt', x: a.x, y: a.y, vx: (target.x - a.x) / d * 650, vy: (target.y - a.y) / d * 650, h: 26, life: 1 });
            a.atkCd = 1.6; a.swing = 0.3; SFX.pew();
          }
        } else { tx = target.x; ty = target.y; }
      } else if (d < a.r + target.r + 10) {
        stop = 1e9;
        if (a.atkCd <= 0) {
          const dd = d || 1;
          damageEnemy(target, SWORD_DMG[a.sword], (target.x - a.x) / dd * 200, (target.y - a.y) / dd * 200);
          a.atkCd = 0.9; a.swing = 0.25; SFX.swing();
        }
      } else { tx = target.x; ty = target.y; }
    }
    const dx = tx - a.x, dy = ty - a.y, d = Math.hypot(dx, dy);
    if (d > stop) {
      const sp = (a.cheetah ? 190 : a.horse ? 140 : 95) * dt * (inWater(a.x, a.y) ? 0.55 : 1);
      a.x = clamp(a.x + dx / d * Math.min(sp, d), 16, WORLD_W - 16);
      a.y = clamp(a.y + dy / d * Math.min(sp, d), 16, WORLD_H - 6);
      if (Math.abs(dx) > 2) a.dir = dx > 0 ? 1 : -1;
      a.moving = true;
      a.walk += dt;
    }
  }
  game.allies = game.allies.filter((a) => !a.gone);
}

// ---------- Seilstern ----------
function starPos(s) {
  const ext = s.shot ? s.shot.ext : 0;
  return { x: s.dir < 0 ? s.c * T + 8 - ext : s.c * T + 56 + ext, y: s.r * T + 44 };
}
function fireStar(s, p) {
  if (s.dir < 0 ? p.x < s.c * T + 24 : p.x > s.c * T + 40) {     // der Knopf ist hinten (auf der Burgseite)
    if (p.msgCd <= 0) { floater(p.x, p.y - 85, 'Der Knopf ist hinten!'); p.msgCd = 0.8; }
    return;
  }
  if (s.shot || s.cd > 0) {
    if (p.msgCd <= 0) { floater(p.x, p.y - 85, 'Der Stern kommt gleich zurück!'); p.msgCd = 0.8; }
    return;
  }
  s.shot = { phase: 'out', ext: 0, loot: [], hit: new Set() };
  s.press = 0.3;
  SFX.launch();
}
function updateRopestars(dt) {
  for (const s of game.structs) {
    if (s.type !== 'ropestar') continue;
    s.press = Math.max(0, (s.press || 0) - dt);
    s.cd -= dt;
    const sh = s.shot;
    if (!sh) continue;
    if (sh.phase === 'out') {
      sh.ext += 760 * dt;
      starGrab(s);
      if (sh.ext >= STAR_RANGE || !onField(starPos(s).x, 20)) sh.phase = 'back';
    } else {
      sh.ext -= 480 * dt;
      starGrab(s);
      if (sh.ext <= 0) { s.shot = null; s.cd = 0.8; starDeliver(s, sh.loot); }
    }
  }
}
// Der Stern ist magnetisch: Er zieht den Angreifern Schwerter und Armbrüste weg
function starGrab(s) {
  const sp = starPos(s), sh = s.shot;
  for (const e of game.enemies) {
    if (e.flee || e.fall > 0 || sh.hit.has(e)) continue;
    if (e.disarmed && !(e.type === 'boss' && !e.barrel)) continue;
    if (Math.abs(e.x - sp.x) > 26 + e.r || Math.abs(e.y - sp.y) > 30 + e.r * 0.5) continue;
    sh.hit.add(e);
    if (e.disarmed) {   // zweiter Treffer beim Schwarzen Ritter: jetzt ist auch das Unterhemd weg!
      e.barrel = true;
      sh.loot.push('undies');
      burst(e.x, e.y - 50 * e.scale, '#ffffff', 16, 200, 'confetti', 8);
      burst(e.x, e.y - 50 * e.scale, '#e74c3c', 10, 180, 'confetti', 6);
      SFX.magnet();
      tone(300, 0.5, 'sawtooth', 0.05, 900, 0.1);
      floater(e.x, e.y - 120, 'HILFE! Mein Unterhemd!!!', '#fff', false, 26);
      floater(e.x, e.y - 90, 'Schnell in die Tonne!', '#ffd23f', false, 20);
      defeat(e);
      continue;
    }
    e.disarmed = true;
    e.stripped = true;                    // Schild, Rüstung und Helm sind auch weg: nur noch das Unterhemd bleibt
    const w = e.type === 'archer' ? 'bow' : e.berry ? 'berry' : e.boxing ? null : e.sword || 1;
    if (w) sh.loot.push(w);
    e.berry = false; e.boxing = false;
    sh.loot.push('shield', { armor: e.tunic });
    const hadHorse = !!e.horse;
    if (hadHorse) { sh.loot.push(e.cheetah ? { cheetah: true } : { horse: '#5a3a22' }); e.horse = false; }
    const hadCheetah = hadHorse && e.cheetah;
    e.cheetah = false;
    e.sword = 0;
    burst(e.x, e.y - 40 * e.scale, '#bfe6ff', 16, 180, 'star', 5);
    burst(e.x, e.y - 30 * e.scale, e.tunic, 10, 160, 'confetti', 7);
    SFX.magnet();
    if (hadHorse) tone(520, 0.3, 'sawtooth', 0.04, 820, 0.1);   // wieher!
    if (e.type === 'boss') {
      e.dmg = 1;                          // ohne Schwert haut er nur noch ganz schwach
      floater(e.x, e.y - 110, w ? 'Hey! Mein Himbeerschwert! Und meine Rüstung!' : 'Hey! Meine Rüstung!', '#fff', false, 22);
      floater(e.x, e.y - 140, 'Noch ein Treffer, dann ist das Unterhemd weg!', '#ffd23f', false, 16);
      damageEnemy(e, 5);
    } else {
      const say = hadCheetah ? ['Mein Gepard!!!', 'Mieze, komm zurück!'] : hadHorse ? ['Mein Pferd!!!', 'Hü! Komm zurück, Pferdchen!']
        : e.type === 'archer' ? ['Meine Armbrust!', 'Brr, ist das kalt!']
        : ['Schwupp!', 'Hey, mein Schwert!', 'Brr, ist das kalt!', 'Huch, mein Unterhemd!'];
      floater(e.x, e.y - 75, say[Math.floor(rand(0, say.length))], '#fff', false, 18);
      defeat(e);
    }
  }
  // liegende Schwerter zieht er auch an
  for (const sw of game.swords) {
    if (!sw.taken && Math.hypot(sw.x - sp.x, sw.y - sp.y) < 40) { sw.taken = true; sh.loot.push(sw.level); }
  }
}
// Zurück am Gerät fallen die eingesammelten Schwerter vor den Seilstern
function starDeliver(s, loot) {
  loot.forEach((l, i) => {
    const x = clamp(s.c * T + 32 + s.dir * (58 + (i % 3) * 22), 20, WORLD_W - 20), y = clamp(s.r * T + 30 + Math.floor(i / 3) * 18 + rand(-4, 4), 20, WORLD_H - 10);
    if (l === 'bow') {
      game.coins += 2;
      floater(x, y - 40, 'Armbrust: +2 Taler', '#ffd23f', false, 16);
    } else if (l === 'shield' || l.armor) {
      game.coins += 1;
    } else if (l === 'berry') {
      game.coins += 3;
      burst(x, y - 20, '#e0245e', 10, 120, 'dot', 5);
      floater(x, y - 55, 'Himbeeren! Lecker! +3 Taler', '#ff8fb1', false, 18);
    } else if (l === 'undies') {
      game.coins += 5;
      floater(x, y - 70, 'Unterhemd vom Schwarzen Ritter: +5 Taler!', '#ffd23f', false, 18);
    } else if (l.horse || l.cheetah) {
      const h = { x: clamp(s.c * T + 32 + s.dir * (88 + rand(-10, 30)), 30, WORLD_W - 30), y: clamp(s.r * T + 70 + rand(-10, 20), 30, WORLD_H - 10), t: 0, color: l.horse, cheetah: !!l.cheetah };
      game.horses.push(h);
      floater(h.x, h.y - 80, l.cheetah ? 'Ein Gepard! Wer will reiten?' : 'Ein Pferd! Wer will reiten?', '#ffd23f', false, 18);
    } else {
      game.swords.push({ x, y, level: l, t: 0 });
    }
  });
  const gear = loot.filter((l) => l === 'shield' || l.armor).length;
  if (gear) floater(s.c * T + 32 + s.dir * 58, s.r * T - 50, `Schilde & Rüstungen: +${gear} Taler`, '#ffd23f', false, 16);
  if (loot.length) { SFX.coin(); burst(s.c * T + 56, s.r * T + 40, '#ffe14d', 10, 120, 'star', 5); }
}

// ---------- Update ----------
function update(dt) {
  game.t += dt;
  game.stateT += dt;

  for (const p of game.parts) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 300 * dt; p.life -= dt; p.rot += dt * 5;
  }
  game.parts = game.parts.filter((p) => p.life > 0);
  for (const f of game.floaters) { f.y -= 35 * dt; f.t -= dt; }
  game.floaters = game.floaters.filter((f) => f.t > 0);
  game.bossBtn = Math.max(0, (game.bossBtn || 0) - dt);
  if (game.banner) { game.banner.t -= dt; if (game.banner.t <= 0) game.banner = null; }

  if (wasPressed(['KeyB']) || game.bossClick) summonBoss();
  game.bossClick = false;
  if (game.state === 'market') { updateMarket(); return; }
  if (game.state === 'over' || game.state === 'win') {
    if (game.state === 'win' && Math.random() < 0.6) {
      const colors = ['#ff5a5a', '#ffd23f', '#3a7bd5', '#3cb04a', '#ff8cdb'];
      game.parts.push({ x: rand(0, W), y: -20, vx: rand(-40, 40), vy: rand(0, 60), life: 3, max: 3,
        color: colors[Math.floor(rand(0, 5))], kind: 'confetti', size: 6, rot: rand(0, 6) });
    }
    return;
  }

  game.bell.swing = Math.max(0, game.bell.swing - dt * 0.5);
  for (const s of game.structs) {
    s.hurt = Math.max(0, s.hurt - dt);
    s.anim = Math.max(0, s.anim - dt);
    if (s.animL) s.animL = Math.max(0, s.animL - dt);
    if (s.animR) s.animR = Math.max(0, s.animR - dt);
    if (s.pop) s.pop = Math.max(0, s.pop - dt);
  }

  for (const p of game.players) updatePlayer(p, dt);
  for (const s of game.structs) {
    if (s.type !== 'bridge') continue;
    const before = s.prog;
    s.prog = s.target > s.prog ? Math.min(s.target, s.prog + dt / 1.2) : Math.max(s.target, s.prog - dt / 1.2);
    if (s.prog !== before) {
      s.crank += dt * 10 * (s.target ? 1 : -1);
      if (Math.floor(s.crank * 2) !== Math.floor((s.crank - dt * 10 * (s.target ? 1 : -1)) * 2)) tone(900, 0.03, 'square', 0.03);
    }
  }
  for (const s of game.structs) {
    if (s.type === 'gate') {
      const c = structCenter(s);
      const friend = game.players.some((q) => q.ko <= 0 && dist(q, c) < 60) || game.allies.some((a) => dist(a, c) < 60);
      const before = s.prog;
      s.prog = friend ? Math.min(1, s.prog + dt * 2.5) : Math.max(0, s.prog - dt * 2.5);
      if ((before === 0 && s.prog > 0) || (before > 0 && s.prog === 0)) { tone(220, 0.12, 'square', 0.05, 160); noise(0.08, 0.06, 2500); }
    }
    if (s.flag) s.flagT += dt;
    if (s.netHit) s.netHit = Math.max(0, s.netHit - dt);
  }
  updateAllies(dt);
  updateRopestars(dt);
  updateBags(dt);
  updateMud(dt);
  updateEnemies(dt);
  updateShots(dt);

  if (game.state === 'wave') {
    game.spawnTimer -= dt;
    if (game.spawnTimer <= 0 && game.spawnQueue.length) {
      spawnEnemy(game.spawnQueue.shift());
      game.spawnTimer = Math.max(1.1, 2.8 - game.waveIdx * 0.35) * rand(0.7, 1.3);
    }
    updateTowers(dt);
    if (!game.waveDone && game.spawnQueue.length === 0 && !game.enemies.some((e) => !e.flee)) {
      game.waveDone = true;
      game.endTimer = 2.5;
      const last = game.waveIdx === WAVES.length - 1;
      if (!last) { showBanner('Welle geschafft!', 'Super gemacht, ihr Ritter!', 2.5); SFX.win(); }
    }
    if (game.waveDone) {
      game.endTimer -= dt;
      if (game.waveIdx === WAVES.length - 1) {
        game.state = 'win'; game.stateT = 0; SFX.win();
      } else if (game.endTimer <= 0) {
        game.waveIdx++;
        startMarket();
      }
    }
  }
}

function updatePlayer(p, dt) {
  p.hurt = Math.max(0, p.hurt - dt);
  p.swing = Math.max(0, p.swing - dt);
  p.swingCd -= dt;
  p.buildCd -= dt;
  p.msgCd -= dt;
  if (p.ko > 0) {
    p.ko -= dt;
    if (p.ko <= 0) {
      p.ko = 0; p.hp = p.max;
      p.x = 190; p.y = 330 + (p.id ? 40 : -40);
      burst(p.x, p.y - 30, '#fff', 10, 100, 'star', 6);
    }
    return;
  }
  const k = p.keys;
  let mx = (isDown(k.right) ? 1 : 0) - (isDown(k.left) ? 1 : 0);
  let my = (isDown(k.down) ? 1 : 0) - (isDown(k.up) ? 1 : 0);
  p.moving = !!(mx || my);
  if (p.moving) {
    const len = Math.hypot(mx, my);
    const sp = (p.cheetah ? 330 : p.horse ? 260 : 165) * dt * (inWater(p.x, p.y) ? 0.55 : 1);
    if (mx) p.dir = mx > 0 ? 1 : -1;
    const nx = clamp(p.x + mx / len * sp, 16, WORLD_W - 16);
    const ny = clamp(p.y + my / len * sp, 16, WORLD_H - 6);
    if (!inKeep(nx, p.y)) p.x = nx;
    if (!inKeep(p.x, ny)) p.y = ny;
    p.walk += dt;
  }

  // Geldsäcke einsammeln
  for (const b of game.bags) {
    if (!b.taken && Math.hypot(b.x - p.x, b.y - p.y) < 36) {
      b.taken = true;
      game.coins += b.v;
      SFX.coin();
      floater(b.x, b.y - 40, `+${b.v} Taler`, '#ffd23f');
      burst(b.x, b.y - 15, '#ffd23f', 8, 120, 'star', 5);
    }
  }

  // Schwerter der Feinde aufheben
  for (const sw of game.swords) {
    if (sw.taken || Math.hypot(sw.x - p.x, sw.y - p.y) > 34) continue;
    sw.taken = true;
    if (sw.level === p.sword && p.swordLen < 5) {
      p.swordLen++;
      floater(p.x, p.y - 95, p.swordLen === 5 ? 'RIESENSCHWERT! 5/5' : `Schwert länger! ${p.swordLen}/5`, '#ffd23f', false, p.swordLen === 5 ? 28 : 22);
      burst(p.x + p.dir * 30, p.y - 30, '#ffe14d', 12, 150, 'star', 5);
      tone(500 + p.swordLen * 120, 0.15, 'triangle', 0.1, 900 + p.swordLen * 150);
    } else if (sw.level > p.sword) {
      p.sword = sw.level;
      const laser = sw.level === 4;
      floater(p.x, p.y - 95, laser ? 'LASERSCHWERT!!!' : `${SWORD_NAME[sw.level]}!`, laser ? '#7df9ff' : '#ffd23f', false, laser ? 32 : 24);
      burst(p.x, p.y - 40, laser ? '#7df9ff' : '#ffd23f', laser ? 24 : 12, 160, 'star', 6);
      SFX.buy();
      if (laser) SFX.laser();
    } else {
      game.coins += 2;
      floater(p.x, p.y - 85, 'Altes Schwert: +2 Taler', '#ffd23f', false, 18);
      SFX.coin();
    }
  }

  // in der Katapultmauer?
  const cwIn = structAt(p.x, p.y);
  const inCw = !!cwIn && cwIn.type === 'catwall' && p.ko <= 0;
  if (inCw && !p.inCw && game.state === 'wave') floater(p.x, p.y - 100, touchMode ? 'Schwert-Knopf: Feuer!' : p.id ? 'Enter: Feuer!' : 'Leertaste: Feuer!', '#ffd23f', false, 18);
  p.inCw = inCw;

  // eingefangene Pferde
  for (const h of game.horses) {
    if (h.taken || p.ko > 0 || Math.hypot(h.x - p.x, h.y - p.y) > 36) continue;
    h.taken = true;
    if (h.cheetah) {
      if (!p.cheetah) {
        p.horse = true; p.cheetah = true;
        floater(p.x, p.y - 100, 'Ein Gepard für dich! Wuuusch!', '#ffd23f', false, 22);
        burst(p.x, p.y - 30, '#f2b33d', 14, 160, 'star', 6);
        SFX.buy();
      } else {
        game.coins += 6;
        floater(p.x, p.y - 90, 'Gepard in den Stall: +6 Taler', '#ffd23f', false, 18);
        SFX.coin();
      }
    } else if (!p.horse) {
      p.horse = true;
      floater(p.x, p.y - 100, 'Ein Pferd für dich!', '#ffd23f', false, 22);
      burst(p.x, p.y - 30, '#ffd23f', 12, 140, 'star', 6);
      SFX.buy();
    } else {
      game.coins += 4;
      floater(p.x, p.y - 90, 'Pferd in den Stall: +4 Taler', '#ffd23f', false, 18);
      SFX.coin();
    }
  }

  // Aktionstaste (Schwert / Glocke / Katapult / Auswahl)
  if (wasPressed(k.action) && inCw && game.state === 'wave') {
    const target = nearestEnemy(cwIn.c * T + 32, cwIn.r * T + 32, 1300);
    if (!target) { if (p.msgCd <= 0) { floater(p.x, p.y - 90, 'Keine Feinde da!'); p.msgCd = 1; } }
    else if (cwIn.cd > 0) { if (p.msgCd <= 0) { floater(p.x, p.y - 90, 'Lädt noch...'); p.msgCd = 0.5; } }
    else { fireCatapult(cwIn, target); cwIn.cd = 1.4; floater(cwIn.c * T + 32, cwIn.r * T - 30, 'Wusch!', '#fff', false, 18); }
  } else if (wasPressed(k.action)) {
    const bc = { x: BELL.c * T + 32, y: BELL.r * T + 40 };
    const bridge = game.structs.find((s) => s.type === 'bridge' && dist(structCenter(s), p) < 52);
    const rstar = game.structs.find((s) => s.type === 'ropestar' && dist(structCenter(s), p) < 52);
    if (rstar && (!bridge || dist(structCenter(rstar), p) < dist(structCenter(bridge), p))) {
      fireStar(rstar, p);
    } else if (bridge) {
      bridge.target = bridge.target ? 0 : 1;
      floater(p.x, p.y - 85, bridge.target ? 'Brücke hoch!' : 'Brücke runter!', '#fff', false, 20);
    } else if (game.state === 'build') {
      if (Math.hypot(p.x - bc.x, p.y - bc.y) < 60) ringBell();
      else {
        // zum nächsten Bauteil, von dem noch etwas da ist
        for (let i = 1; i <= ITEMS.length; i++) {
          const n = (p.sel + i) % ITEMS.length;
          if (game.inv[ITEMS[n]] > 0 || i === ITEMS.length) { p.sel = n; break; }
        }
        SFX.tick();
        floater(p.x, p.y - 118, ITEM_NAME[ITEMS[p.sel]], '#fff', false, 16);
      }
    } else if (game.state === 'wave') {
      const cat = game.structs.find((s) => (s.type === 'catapult' || s.type === 'dblcat' || s.type === 'sling') && dist(structCenter(s), p) < 62);
      if (cat && cat.type === 'sling') {
        const target = nearestEnemy(cat.c * T + 32, cat.r * T + 32, 1300);
        if (!target) { if (p.msgCd <= 0) { floater(p.x, p.y - 80, 'Keine Feinde da!'); p.msgCd = 1; } }
        else if (cat.cd > 3.5) { if (p.msgCd <= 0) { floater(p.x, p.y - 80, 'Lädt noch...'); p.msgCd = 0.6; } }
        else fireSling(cat, target);
      } else if (cat && cat.type === 'dblcat') {
        if (cat.cd > 3.3) { if (p.msgCd <= 0) { floater(p.x, p.y - 80, 'Lädt noch...'); p.msgCd = 0.6; } }
        else if (!fireDouble(cat) && p.msgCd <= 0) { floater(p.x, p.y - 80, 'Keine Feinde da!'); p.msgCd = 1; }
      } else if (cat) {
        const target = nearestEnemy(cat.c * T + 32, cat.r * T + 32, 1300);
        if (!target) { if (p.msgCd <= 0) { floater(p.x, p.y - 80, 'Keine Feinde da!'); p.msgCd = 1; } }
        else if (cat.cd > 3.3) { if (p.msgCd <= 0) { floater(p.x, p.y - 80, 'Lädt noch...'); p.msgCd = 0.6; } }
        else fireCatapult(cat, target);
      } else if (p.swingCd <= 0) {
        swingSword(p);
      }
    }
  }

  // Bautaste
  if (wasPressed(k.build) && ITEMS[p.sel] === 'net') {
    const ns = netTarget(p);
    if (ns && game.inv.net > 0) {
      game.inv.net--;
      ns.net = true; ns.netHit = 0.4;
      p.swing = 0.25; p.buildCd = 0.3;
      SFX.build();
      tone(500, 0.12, 'triangle', 0.08, 800, 0.1);
      burst(ns.c * T + 32, ns.r * T + 20, '#d6b46e', 12, 120, 'dot', 4);
      floater(ns.c * T + 32, ns.r * T - 30, 'Netz gespannt!', '#fff', false, 20);
    } else {
      const rep = findRepair(p);
      if (rep) repair(p, rep);
      else if (p.msgCd <= 0) {
        floater(p.x, p.y - 85, ns ? 'Keine Netze mehr! (Markt)' : netTarget(p, true) ? 'Hier hängt schon ein Netz!' : 'Stell dich an eine Mauer oder einen Turm!', '#ffb3b3', false, 18);
        SFX.no(); p.msgCd = 0.8;
      }
    }
  } else if (wasPressed(k.build) && ITEMS[p.sel] === 'flag') {
    const fs = flagTarget(p);
    if (fs && game.inv.flag > 0) hammerFlag(p, fs);
    else {
      const rep = findRepair(p);
      if (rep) repair(p, rep);
      else if (p.msgCd <= 0) {
        const near = flagTarget(p, true);
        floater(p.x, p.y - 85, fs ? 'Keine Fahnen mehr! (Markt)' : near ? 'Hier weht schon eine Fahne!' : 'Stell dich an eine Mauer, einen Turm oder ein Gitter!', '#ffb3b3', false, 18);
        SFX.no(); p.msgCd = 0.8;
      }
    }
  } else if (wasPressed(k.build)) {
    const rep = findRepair(p);
    if (rep) repair(p, rep);
    else {
      const c = Math.floor(p.x / T), r = Math.floor(p.y / T);
      const item = ITEMS[p.sel];
      if (canBuildAt(c, r, item)) {
        if (game.inv[item] > 0) {
          game.inv[item]--;
          placeStruct(item, c, r);
          SFX.build();
          burst(c * T + 32, r * T + 56, '#c9a66b', 10, 120);
        } else if (p.msgCd <= 0) {
          floater(p.x, p.y - 85, item === 'wall' ? 'Keine Bausteine mehr!' : `Keine ${ITEM_NAME[item]} mehr!`, '#ffb3b3');
          SFX.no(); p.msgCd = 0.8;
        }
      } else if (p.msgCd <= 0 && c >= 0 && c < COLS && !game.grid[c][r]) {
        const field = !inCastle(c, r);
        if (field && !FIELD_ITEMS.has(item)) { floater(p.x, p.y - 85, `${ITEM_NAME[item]}: nur im Burghof!`, '#ffb3b3'); p.msgCd = 0.8; }
        else if (!field && !CASTLE_ITEMS.has(item)) { floater(p.x, p.y - 85, 'Fallen gehören raus auf die Wiese!', '#ffb3b3'); p.msgCd = 0.8; }
      }
    }
  } else if (isDown(k.build) && p.buildCd <= 0) {
    const rep = findRepair(p);
    if (rep) repair(p, rep);
  }
}
function inKeep(x, y) {
  return x > KEEP.c * T - 10 && x < (KEEP.c + 2) * T + 10 && y > KEEP.r * T - 4 && y < (KEEP.r + 2) * T + 10;
}
function repair(p, s) {
  s.hp = Math.min(s.max, s.hp + 1);
  p.buildCd = 0.22;
  p.swing = 0.15;
  SFX.tap();
  burst(s.c * T + 32, s.r * T + 30, '#ffe9a8', 4, 80, 'star', 4);
  if (s.hp >= s.max) floater(s.c * T + 32, s.r * T, s.type === 'trap' ? 'Falle wieder bereit!' : 'Repariert!', '#b8ffb0', false, 18);
}
function swingSword(p) {
  p.swing = 0.25;
  p.swingCd = 0.33;
  if (p.sword === 4) SFX.laser(); else SFX.swing();
  if (p.mudSword) throwMud(p);
  for (const e of game.enemies) {
    if (e.flee || e.fall > 0) continue;
    const dx = e.x - p.x, dy = e.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < 58 + (p.swordLen - 1) * 26 + e.r * 0.6 && (dx * p.dir > -12 || d < 28)) {
      damageEnemy(e, SWORD_DMG[p.sword], dx / d * 220, dy / d * 220);
    }
  }
}

// ---------- Matsch ----------
const MUD_COST = 5;
const SLOT_STEP = 468 / ITEMS.length;   // Breite der Fächer in der Vorratsleiste   // so viel Matsch braucht man für eine Matschfalle
function freeSpot(x0, x1, y0, y1) {
  for (let tries = 0; tries < 30; tries++) {
    const x = rand(x0, x1), y = rand(y0, y1);
    const s = structAt(x, y);
    if ((s && s.type !== 'trap' && s.type !== 'mudtrap') || inWater(x, y) || inKeep(x, y)) continue;
    if (Math.hypot(x - (BELL.c * T + 32), y - (BELL.r * T + 40)) < 60) continue;
    return { x, y };
  }
  return null;
}
function spawnMud() {
  const sp = freeSpot(40, WORLD_W - 40, 50, WORLD_H - 30);
  if (sp) game.muds.push({ x: sp.x, y: sp.y, t: 0, size: rand(0.8, 1.2), seed: Math.random() * 10 });
}
function updateMud(dt) {
  if (game.mudDone || (game.state !== 'build' && game.state !== 'wave')) return;
  for (const m of game.muds) m.t += dt;
  const want = MID ? 9 : 6;
  game.mudTimer -= dt;
  if (game.muds.length < want && game.mudTimer <= 0) { spawnMud(); game.mudTimer = 2.5; }
  for (const p of game.players) {
    if (p.ko > 0) continue;
    for (const m of game.muds) {
      if (m.taken || Math.hypot(m.x - p.x, m.y - p.y) > 30) continue;
      m.taken = true;
      game.mud++;
      burst(m.x, m.y - 6, '#7a5230', 8, 110, 'dot', 5);
      tone(180, 0.12, 'sine', 0.08, 90); noise(0.1, 0.3, 500);   // schmatz!
      floater(m.x, m.y - 50, `Matsch! ${game.mud}/${MUD_COST}`, '#c8a07a', false, 16);
      if (game.mud >= MUD_COST) {
        game.mud -= MUD_COST;
        game.inv.mudtrap++;
        floater(p.x, p.y - 110, 'Eine Matschfalle ist fertig!', '#ffd23f', false, 20);
        burst(p.x, p.y - 40, '#ffd23f', 10, 140, 'star', 5);
        SFX.buy();
      }
    }
  }
  game.muds = game.muds.filter((m) => !m.taken);
  // Haben alle ein Matschschwert? Dann braucht niemand mehr Matschfallen.
  if (game.players.every((p) => p.mudSword)) {
    game.mudDone = true;
    for (const s of game.structs.filter((s) => s.type === 'mudtrap')) removeStruct(s);
    game.inv.mudtrap = 0;
    game.muds = [];
    showBanner(game.players.length > 1 ? 'Beide haben ein Matschschwert!' : 'Du hast ein Matschschwert!', 'Die Matschfallen sind jetzt weg.', 3);
  }
}
// Ein Gegner plumpst in die Matschfalle: voller Matsch, sieht nichts, tappt langsam herum
function mudFall(e, s) {
  removeStruct(s);
  e.muddy = true;
  e.wanderT = 0;
  e.kx = 0; e.ky = 0;
  burst(e.x, e.y - 20 * e.scale, '#7a5230', 18, 200, 'dot', 8);
  burst(e.x, e.y - 20 * e.scale, '#a0744a', 10, 160, 'dot', 5);
  tone(150, 0.3, 'sine', 0.1, 70); noise(0.25, 0.5, 600);
  floater(e.x, e.y - 80 * e.scale, 'PLATSCH!', '#c8a07a', false, e.type === 'boss' ? 30 : 24);
  floater(e.x, e.y - 80 * e.scale - 30, 'Hilfe, ich seh nix!', '#fff', false, 16);
}
function updateMuddy(e, dt) {   // blind im Matsch herumtappen
  e.wanderT -= dt;
  if (e.wanderT <= 0) { e.wanderA = rand(0, Math.PI * 2); e.wanderT = rand(0.8, 2); }
  const sp = 24 * dt;
  const nx = e.x + Math.cos(e.wanderA) * sp, ny = e.y + Math.sin(e.wanderA) * sp;
  if (structureHit(nx, ny, e.r) || nx < 30 || nx > WORLD_W - 30 || ny < 30 || ny > WORLD_H - 15) e.wanderT = 0;
  else { e.x = nx; e.y = ny; }
  e.dir = Math.cos(e.wanderA) < 0 ? -1 : 1;
  e.moving = true;
  if (Math.random() < dt * 0.25) floater(e.x, e.y - 80 * e.scale, ['Ich seh nix!', 'Wo bin ich?', 'Igitt, Matsch!', 'Huhu?'][Math.floor(rand(0, 4))], '#fff', false, 15);
  // Wer ihn fängt, bekommt ein Matschschwert
  for (const p of game.players) {
    if (p.ko > 0 || Math.hypot(p.x - e.x, p.y - e.y) > e.r + 26) continue;
    e.muddy = false; e.mudded = true;
    floater(e.x, e.y - 90 * e.scale, 'Gefangen!', '#ffd23f', false, 22);
    if (!p.mudSword) {
      p.mudSword = true;
      floater(p.x, p.y - 120, 'Ein Matschschwert!', '#ffd23f', false, 22);
      burst(p.x, p.y - 40, '#7a5230', 12, 160, 'dot', 6);
      burst(p.x, p.y - 40, '#ffd23f', 10, 160, 'star', 5);
      SFX.buy();
    }
    defeat(e);
    return;
  }
}
// Matschbälle aus dem Matschschwert
function throwMud(p) {
  let best = null, bd = 700;
  for (const e of game.enemies) {
    if (e.flee || e.fall > 0) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d < bd) { bd = d; best = e; }
  }
  const base = best ? Math.atan2(best.y - p.y, best.x - p.x) : (p.dir > 0 ? 0 : Math.PI);
  for (const off of [-0.22, 0, 0.22]) {
    const a = base + off;
    game.shots.push({ kind: 'mudball', x: p.x + Math.cos(a) * 20, y: p.y + Math.sin(a) * 10, vx: Math.cos(a) * 420, vy: Math.sin(a) * 420, h: 30, life: 1.4 });
  }
  noise(0.15, 0.4, 700); tone(300, 0.15, 'sine', 0.06, 150);
}
function mudHit(e) {
  burst(e.x, e.y - 30 * e.scale, '#7a5230', 12, 170, 'dot', 7);
  tone(160, 0.15, 'sine', 0.08, 80);
  if (e.type === 'boss' && !e.mudOnce) {   // der Schwarze Ritter braucht zwei Matschbälle
    e.mudOnce = true;
    floater(e.x, e.y - 130, 'Igitt! Aber ich bleib hier!', '#fff', false, 18);
    return;
  }
  e.mudded = true; e.muddy = false;
  floater(e.x, e.y - 80 * e.scale, ['Igitt!', 'Iiiih, Matsch!', 'Igitt, igitt!'][Math.floor(rand(0, 3))], '#fff', false, 20);
  defeat(e);
}

function updateBags(dt) {
  for (const sw of game.swords) sw.t += dt;
  game.swords = game.swords.filter((sw) => !sw.taken && sw.t < 25);
  game.horses = game.horses.filter((h) => !h.taken);
  for (const b of game.bags) b.t += dt;
  game.bags = game.bags.filter((b) => !b.taken);
  if (game.state === 'wave') {
    game.bagTimer -= dt;
    if (game.bagTimer <= 0) {
      game.bagTimer = 3.5;
      if (game.bags.length < 8) spawnBag();
    }
  }
}

function updateEnemies(dt) {
  const kc = structCenter(game.keep);
  for (const e of game.enemies) {
    e.walk += dt;
    e.hurt = Math.max(0, e.hurt - dt);
    e.swing = Math.max(0, e.swing - dt);
    if (e.muddy && !e.flee) { updateMuddy(e, dt); continue; }
    if (e.flee && e.toPram) {
      const b = pramBoss();
      if (!b) e.toPram = false;   // der Schwarze Ritter ist weg: dann eben zu Fuß nach Hause
      else {
        const px = b.x + b.dir * 82, py = b.y - 4;   // dort steht der Kinderwagen
        const dx = px - e.x, dy = py - e.y, d = Math.hypot(dx, dy) || 1;
        if (d < 24) {
          e.gone = true;
          b.pram = (b.pram || 0) + 1;
          b.pramBump = 0.3;
          burst(px, py - 30, '#ffb3d9', 8, 120, 'star', 5);
          tone(880, 0.1, 'sine', 0.06); tone(1175, 0.15, 'sine', 0.06, null, 0.08);
          if (b.pram === 1) floater(px, py - 100, 'Schieb, Schwarzer Ritter, schieb!', '#ffd23f', false, 18);
          if (b.pram === 2 || b.pram % 5 === 0) floater(b.x, b.y - 160, ['Uff, ist der schwer!', 'Na toll, jetzt bin ich Babysitter!', 'Wer hat euch denn besiegt?'][Math.floor(rand(0, 3))], '#fff', false, 16);
        } else {
          const sp = 260 * dt;
          e.x += dx / d * Math.min(sp, d); e.y += dy / d * Math.min(sp, d);
          e.dir = dx < 0 ? -1 : 1; e.moving = true;
        }
        continue;
      }
    }
    if (e.flee) { const fx = e.sx ?? e.side ?? 1, fy = e.sy || 0; e.x += 230 * dt * fx; e.y += 230 * dt * fy; if (fx) e.dir = fx; e.moving = true; continue; }
    if (e.fall > 0) {   // rutscht durch die Falle
      e.fall -= dt;
      if (e.fall <= 0) { e.gone = true; makeAlly(e); }
      continue;
    }
    if (game.state !== 'wave') continue;

    // Rückstoß
    if (e.kx || e.ky) {
      const nx = e.x + e.kx * dt, ny = onFieldE(e, 0) ? clamp(e.y + e.ky * dt, e.r, WORLD_H - 10) : e.y;
      if (!structureHit(nx, ny, e.r)) { e.x = nx; e.y = ny; }
      const f = Math.pow(0.005, dt);
      e.kx *= f; e.ky *= f;
      if (Math.abs(e.kx) + Math.abs(e.ky) < 5) { e.kx = 0; e.ky = 0; }
    }
    e.atkCd -= dt;
    e.moving = false;

    let tp = null, td = 1e9;
    for (const p of game.players.concat(game.allies)) {
      if (p.ko > 0 || p.gone) continue;
      const d = dist(e, p);
      if (d < td) { td = d; tp = p; }
    }

    if (e.type === 'archer' && onFieldE(e, 20)) {
      let target = null, best = e.range;
      if (tp && td < best) { target = { x: tp.x, y: tp.y }; best = td; }
      for (const s of game.structs) {
        if (!isSolid(s) || s.type === 'gate') continue;
        const c = structCenter(s);
        const d = Math.hypot(c.x - e.x, c.y - e.y) - (s.w || 1) * T / 2;
        if (d < best) { best = d; target = c; }
      }
      if (target) {
        e.dir = target.x < e.x ? -1 : 1;
        if (e.atkCd <= 0) {
          const dx = target.x - e.x, dy = target.y - e.y, d = Math.hypot(dx, dy) || 1;
          game.shots.push({ kind: 'ebolt', x: e.x + e.dir * 10, y: e.y, vx: dx / d * 380, vy: dy / d * 380, h: 26, life: 2, dmg: e.dmg });
          e.atkCd = 2.4;
          e.swing = 0.3;
          SFX.pew();
        }
        continue;
      }
    }

    let tx = kc.x, ty = kc.y;
    if (tp && td < 170 && e.type !== 'archer') {
      tx = tp.x; ty = tp.y;
      if (td < e.r + 24) {
        e.dir = tp.x < e.x ? -1 : 1;
        if (e.atkCd <= 0 && !e.pram) { if (tp.ally) hurtAlly(tp, e.dmg); else hurtPlayer(tp, e.dmg); e.atkCd = 1.2; e.swing = 0.3; }
        continue;
      }
    }
    const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy) || 1;
    const swim = inWater(e.x, e.y);
    const sp = e.speed * dt * (swim ? 0.35 : 1);
    if (swim && Math.random() < dt * 4) burst(e.x + rand(-10, 10), e.y - 4, '#bfe6ff', 2, 60);
    const nx = e.x + dx / d * sp, ny = e.y + dy / d * sp;
    e.dir = dx < 0 ? -1 : 1;
    const s = structureHit(nx, ny, e.r);
    if (s) {
      if (e.pram) { /* beide Hände am Kinderwagen: er kann nicht hauen */ }
      else if (e.atkCd <= 0 && e.berry) breakBerrySword(e, s);
      else if (e.atkCd <= 0) { damageStruct(s, e.dmg); e.atkCd = 1.2; e.swing = 0.3; tone(180, 0.06, 'square', 0.04); }
    } else {
      e.x = nx; e.y = ny; e.moving = true;
    }
    // Falle?
    const tr = structAt(e.x, e.y);
    if (tr && tr.type === 'mudtrap' && onFieldE(e)) { mudFall(e, tr); continue; }
    if (tr && tr.type === 'trap' && tr.hp >= tr.max && onFieldE(e)) {
      tr.hp = 0;
      e.fall = 0.6;
      e.moving = false;
      floater(e.x, e.y - 70 * e.scale, e.type === 'boss' ? 'PLUMPS!!!' : 'Plumps!', '#fff', false, e.type === 'boss' ? 30 : 22);
      burst(e.x, e.y, '#8b6b3d', e.type === 'boss' ? 20 : 10, 120);
      tone(e.type === 'boss' ? 400 : 700, 0.5, 'sine', 0.1, 80);
    }
  }
  // nicht übereinander stehen
  const es = game.enemies.filter((e) => !e.flee && !(e.fall > 0));
  for (let i = 0; i < es.length; i++) {
    for (let j = i + 1; j < es.length; j++) {
      const a = es[i], b = es[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01;
      const min = (a.r + b.r) * 0.8;
      if (d < min) {
        const push = (min - d) / 2, ux = dx / d, uy = dy / d;
        if (!structureHit(a.x - ux * push, a.y - uy * push, a.r)) { a.x -= ux * push; a.y = clamp(a.y - uy * push, a.r, WORLD_H - 10); }
        if (!structureHit(b.x + ux * push, b.y + uy * push, b.r)) { b.x += ux * push; b.y = clamp(b.y + uy * push, b.r, WORLD_H - 10); }
      }
    }
  }
  game.enemies = game.enemies.filter((e) => !e.gone && !(e.flee && !e.toPram && !onFieldE(e, -80)));
}

function updateTowers(dt) {
  for (const s of game.structs) {
    if (s.type === 'tower') {   // der Turmwächter schießt von oben
      s.cd -= dt;
      const cx = s.c * T + 32, cy = s.r * T + 32;
      const t = nearestEnemy(cx, cy, 820);   // die Kanone reicht über die ganze Wiese
      if (t) {
        s.angle = t.x < cx ? -1 : 1;
        if (s.cd <= 0) {   // BUMM! Kanonenkugel vom Turm
          const { x: tx, y: ty } = leadPos(t, 0.5);
          const d = Math.hypot(tx - cx, ty - cy);
          game.shots.push({ kind: 'boulder', ball: true, sx: cx + s.angle * 24, sy: cy, tx, ty, t: 0, dur: 0.35 + d / 1100, peak: 30 + d * 0.12, h0: 108, dmg: 2, rad: 60 });
          s.cd = 1.8; s.anim = 0.4;
          SFX.cannon();
          burst(cx + s.angle * 30, s.r * T - 76, '#d9d9d9', 10, 70, 'dot', 9);
          burst(cx + s.angle * 30, s.r * T - 76, '#ffb347', 5, 120, 'star', 4);
        }
      }
      continue;
    }
    if (s.type === 'catwall') { s.cd -= dt; continue; }   // schießt nur, wenn ein Ritter drin ist
    if (s.type === 'wobble') {
      s.cd -= dt;
      if (s.cd <= 0) {
        const cx = s.c * T + 32, cy = s.r * T + 40;
        let hit = false;
        for (const e of game.enemies) {
          if (e.flee || e.fall > 0) continue;
          const d = Math.hypot(e.x - cx, e.y - cy);
          if (d < 46 + e.r) {
            damageEnemy(e, SWORD_DMG[wobbleLevel()], (e.x - cx) / (d || 1) * 260, (e.y - cy) / (d || 1) * 120);
            hit = true;
          }
        }
        if (hit) { s.cd = 0.6; SFX.swing(); }
      }
      continue;
    }
    if (s.type === 'redcat') {
      s.cd -= dt;
      if (s.cd <= 0) {
        const t = nearestEnemy(s.c * T + 32, s.r * T + 32, 1050);
        if (t) fireFireball(s, t); else s.cd = 0.5;
      }
      continue;
    }
    if (s.type === 'sling') {
      s.cd -= dt;
      if (s.cd <= 0) {
        const t = nearestEnemy(s.c * T + 32, s.r * T + 32, 1150);
        if (t) fireSling(s, t); else s.cd = 0.5;
      }
      continue;
    }
    if (s.type === 'dblcat') {
      s.cd -= dt;
      if (s.cd <= 0 && !fireDouble(s)) s.cd = 0.5;
      continue;
    }
    if (s.type === 'catapult') {
      s.cd -= dt;
      if (s.cd <= 0) {
        const t = nearestEnemy(s.c * T + 32, s.r * T + 32, 1000);
        if (t) fireCatapult(s, t); else s.cd = 0.5;
      }
    } else if (s.type === 'crossbow') {
      s.cd -= dt;
      const cx = s.c * T + 32, cy = s.r * T + 32;
      const t = nearestEnemy(cx, cy, 380);
      if (t) {
        s.angle = Math.atan2(t.y - cy, t.x - cx);
        if (s.cd <= 0) {
          const d = Math.hypot(t.x - cx, t.y - cy) || 1;
          game.shots.push({ kind: 'bolt', x: cx, y: cy, vx: (t.x - cx) / d * 650, vy: (t.y - cy) / d * 650, h: 34, life: 1 });
          s.cd = 1.3;
          SFX.pew();
        }
      }
    }
  }
}

function updateShots(dt) {
  for (const s of game.shots) {
    if (s.kind === 'boulder') {
      s.t += dt;
      if (s.fire && Math.random() < 0.7) {   // Funkenschweif
        const p = Math.min(1, s.t / s.dur);
        const fx = s.sx + (s.tx - s.sx) * p, gy = s.sy + (s.ty - s.sy) * p;
        const h = Math.sin(p * Math.PI) * s.peak + (s.h0 || 30) * (1 - p);
        game.parts.push({ x: fx + rand(-4, 4), y: gy - h + rand(-4, 4), vx: rand(-20, 20), vy: rand(-60, -20), life: 0.35, max: 0.35, color: Math.random() < 0.5 ? '#ffb347' : '#ff5a1f', kind: 'dot', size: rand(4, 8), rot: 0 });
      }
      if (s.t >= s.dur && s.fire) {
        burst(s.tx, s.ty - 10, '#ff7a1a', 16, 200, 'dot', 8);
        burst(s.tx, s.ty - 10, '#ffd23f', 10, 160, 'star', 5);
        burst(s.tx, s.ty - 10, '#9a9a9a', 8, 80, 'dot', 9);
        for (const e of game.enemies) {
          if (!e.flee && Math.hypot(e.x - s.tx, e.y - s.ty) < s.rad && Math.random() < 0.5) floater(e.x, e.y - 70 * e.scale, ['Heiß!', 'Aua, heiß!', 'Uiii!'][Math.floor(rand(0, 3))], '#ffb347', false, 16);
        }
      }
      if (s.t >= s.dur && s.big) { s.dead = true; shatterStone(s.tx, s.ty, s.id); continue; }
      if (s.t >= s.dur) {
        s.dead = true;
        SFX.boom();
        if (s.ball) burst(s.tx, s.ty - 10, '#ffb347', 8, 160, 'star', 5);
        burst(s.tx, s.ty, '#b59a6a', 14, 180, 'dot', 6);
        burst(s.tx, s.ty, '#7d7d7d', 6, 140, 'dot', 5);
        for (const e of game.enemies) {
          if (e.flee) continue;
          const d = Math.hypot(e.x - s.tx, e.y - s.ty);
          if (d < (s.rad || 75)) damageEnemy(e, s.dmg || 3, (e.x - s.tx) / (d || 1) * 200, (e.y - s.ty) / (d || 1) * 200);
        }
      }
      continue;
    }
    if (s.kind === 'shard') {
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      s.h = Math.max(0, s.h + s.vh * dt); s.vh -= 900 * dt;
      s.vx *= Math.pow(0.3, dt); s.vy *= Math.pow(0.3, dt);
      if (s.life <= 0) { s.dead = true; continue; }
      for (const e of game.enemies) {
        if (!e.flee && !(e.fall > 0) && e.stoneId !== s.id && Math.hypot(e.x - s.x, e.y - s.y) < e.r + 6) { stoneHit(e, s.id); s.dead = true; break; }
      }
      continue;
    }
    if (s.kind === 'mudball') {
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      if (s.life <= 0 || !onField(s.x, -40) || s.y < -20 || s.y > WORLD_H + 20) {
        s.dead = true;
        if (s.life <= 0) burst(s.x, s.y, '#7a5230', 5, 80, 'dot', 4);
        continue;
      }
      for (const e of game.enemies) {
        if (e.flee || e.fall > 0 || Math.hypot(e.x - s.x, e.y - s.y) > e.r + 10) continue;
        mudHit(e); s.dead = true; break;
      }
      continue;
    }
    s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
    if (s.life <= 0 || s.x < -60 || s.x > WORLD_W + 60 || s.y < -20 || s.y > WORLD_H + 20) { s.dead = true; continue; }
    if (s.kind === 'bolt' && s.giant) {   // Riesenpfeil wächst und schubst alle weg, die er trifft
      s.size = Math.min(7, s.size + dt * 6);
      for (const e of game.enemies) {
        if (e.flee || e.fall > 0 || s.hit.has(e)) continue;
        if (Math.hypot(e.x - s.x, e.y - s.y) < e.r + 6 * s.size) {
          s.hit.add(e);
          damageEnemy(e, 3, s.vx * 0.4, s.vy * 0.4);
        }
      }
    } else if (s.kind === 'bolt') {
      for (const e of game.enemies) {
        if (!e.flee && Math.hypot(e.x - s.x, e.y - s.y) < e.r + 6) {
          damageEnemy(e, 1, s.vx * 0.15, s.vy * 0.15);
          s.dead = true;
          break;
        }
      }
    } else if (s.kind === 'ebolt') {
      for (const p of game.players.concat(game.allies)) {
        if (p.ko <= 0 && !p.gone && Math.hypot(p.x - s.x, p.y - s.y) < 20) {
          if (p.ally) hurtAlly(p, s.dmg); else hurtPlayer(p, s.dmg);
          s.dead = true;
          break;
        }
      }
      if (!s.dead) {
        const st = structureHit(s.x, s.y, 3, true);   // durchs Gitter fliegen Pfeile einfach durch
        if (st && st.type === 'gold') {   // PLING! Der Goldblock schickt den Pfeil zurück, und der wird riesig
          s.kind = 'bolt';
          s.giant = true; s.size = 1; s.hit = new Set();
          s.vx = -s.vx * 1.1; s.vy = -s.vy * 1.1 + rand(-30, 30);
          s.x += s.vx * 0.04; s.y += s.vy * 0.04;
          s.life = 3;
          st.hurt = 0.15;
          burst(s.x, s.y - 26, '#ffe14d', 8, 140, 'star', 5);
          tone(1400, 0.12, 'sine', 0.08, 700); tone(500, 0.4, 'triangle', 0.06, 1200, 0.05);
          if (Math.random() < 0.7) floater(s.x, s.y - 50, 'Pling! Huiii!', '#ffe14d', false, 18);
        } else if (st && st.net) {   // BOING! Das Netz schießt den Pfeil zurück
          s.kind = 'bolt';
          s.vx = -s.vx * 1.4; s.vy = -s.vy * 1.4 + rand(-40, 40);
          s.x += s.vx * 0.03; s.y += s.vy * 0.03;
          s.life = 1.5;
          st.netHit = 0.4;
          tone(220, 0.18, 'sine', 0.12, 660);
          if (Math.random() < 0.6) floater(s.x, s.y - 40, 'Boing!', '#fff', false, 18);
        } else if (st) { damageStruct(st, s.dmg); s.dead = true; }
      }
    }
  }
  game.shots = game.shots.filter((s) => !s.dead);
}

// ---------- Markt ----------
const SHOP = [
  { id: 'sword', name: 'Besseres Schwert', per: true,
    price: (p) => (p.sword < MAX_SWORD ? [0, 12, 25, 45][p.sword] : null),
    apply: (p) => { p.sword++; return SWORD_NAME[p.sword]; } },
  { id: 'shield', name: 'Besserer Schild', per: true,
    price: (p) => (p.shield < 3 ? [0, 10, 20][p.shield] : null),
    apply: (p) => { p.shield++; return SHIELD_NAME[p.shield]; } },
  { id: 'horse', name: 'Pferd', per: true,
    price: (p) => (p.horse ? null : 15),
    apply: (p) => { p.horse = true; return 'Ein schnelles Pferd!'; } },
  { id: 'cheetah', name: 'Gepard', per: true,
    price: (p) => (p.cheetah ? null : 20),
    apply: (p) => { p.horse = true; p.cheetah = true; return 'Ein superschneller Gepard!'; } },
  { id: 'blocks', name: '5 Bausteine', price: () => 5,
    apply: () => { game.inv.wall += 5; return '+5 Bausteine'; } },
  { id: 'gold', name: '2 Goldblöcke', price: () => 12,
    apply: () => { game.inv.gold += 2; return '+2 Goldblöcke'; } },
  { id: 'silver', name: '2 Silberblöcke', price: () => 10,
    apply: () => { game.inv.silver += 2; return '+2 Silberblöcke'; } },
  { id: 'redcat', name: 'Feuerblock', price: () => 16,
    apply: () => { game.inv.redcat++; return '+1 Feuerblock'; } },
  { id: 'tower', name: 'Turm', price: () => 12,
    apply: () => { game.inv.tower++; return '+1 Turm'; } },
  { id: 'gate', name: 'Gitter', price: () => 8,
    apply: () => { game.inv.gate++; return '+1 Gitter'; } },
  { id: 'catwall', name: 'Katapultmauer', price: () => 14,
    apply: () => { game.inv.catwall++; return '+1 Katapultmauer'; } },
  { id: 'flag', name: '3 Fahnen', price: () => 5,
    apply: () => { game.inv.flag += 3; return '+3 Fahnen'; } },
  { id: 'net', name: '2 Netze', price: () => 6,
    apply: () => { game.inv.net += 2; return '+2 Netze'; } },
  { id: 'catapult', name: 'Katapult', price: () => 15,
    apply: () => { game.inv.catapult++; return '+1 Katapult'; } },
  { id: 'dblcat', name: 'Doppelkatapult', price: () => 22,
    apply: () => { game.inv.dblcat++; return '+1 Doppelkatapult'; } },
  { id: 'sling', name: 'Steinschleuder', locked: () => game.waveIdx < SLING_WAVE, price: () => (game.waveIdx < SLING_WAVE ? null : 18),
    apply: () => { game.inv.sling++; return '+1 Steinschleuder'; } },
  { id: 'crossbow', name: 'Armbrust', price: () => 10,
    apply: () => { game.inv.crossbow++; return '+1 Armbrust'; } },
  { id: 'moat', name: '4x Wassergraben', price: () => 6,
    apply: () => { game.inv.moat += 4; return '+4 Wassergraben'; } },
  { id: 'bridge', name: 'Zugbrücke', price: () => 12,
    apply: () => { game.inv.bridge++; return '+1 Zugbrücke'; } },
  { id: 'trap', name: '2 Fallen', price: () => 10,
    apply: () => { game.inv.trap += 2; return '+2 Fallen'; } },
  { id: 'wobble', name: 'Wackelschwert', price: () => 12,
    apply: () => { game.inv.wobble++; return '+1 Wackelschwert'; } },
  { id: 'ropestar', name: 'Seilstern', price: () => 15,
    apply: () => { game.inv.ropestar++; return '+1 Seilstern'; } },
  { id: 'heal', name: 'Burg heilen', price: () => (game.keep.hp < game.keep.max ? 8 : null),
    apply: () => { game.keep.hp = Math.min(game.keep.max, game.keep.hp + 10); return '+10 Herzen'; } },
  { id: 'go', name: 'Weiter!' },
];
const CARD = { w: 148, h: 152, gap: 8, x0: (W - (8 * 148 + 7 * 8)) / 2, y0: 172, cols: 8 };
function cardPos(i) {
  return { x: CARD.x0 + (i % CARD.cols) * (CARD.w + CARD.gap), y: CARD.y0 + Math.floor(i / CARD.cols) * (CARD.h + CARD.gap) };
}

function updateMarket() {
  const m = game.market;
  for (const p of game.players) {
    const k = p.keys;
    let cur = m.cur[p.id];
    const old = cur;
    if (wasPressed(k.left) && cur % CARD.cols > 0) cur--;
    if (wasPressed(k.right) && cur % CARD.cols < CARD.cols - 1 && cur + 1 < SHOP.length) cur++;
    if (wasPressed(k.up) && cur >= CARD.cols) cur -= CARD.cols;
    if (wasPressed(k.down) && cur + CARD.cols < SHOP.length) cur += CARD.cols;
    if (cur !== old) SFX.tick();
    m.cur[p.id] = cur;
    if (game.stateT > 0.4 && (wasPressed(k.action) || wasPressed(k.build))) buy(p, cur);
  }
  if (game.players.every((p) => m.ready[p.id])) startBuild();
}
function buy(p, idx) {
  const item = SHOP[idx];
  const cp = cardPos(idx);
  const fx = cp.x + CARD.w / 2, fy = cp.y + 20;
  if (item.id === 'go') {
    game.market.ready[p.id] = !game.market.ready[p.id];
    SFX.tick();
    return;
  }
  const price = item.price(p);
  if (price === null) {
    floater(fx, fy, item.id === 'heal' ? 'Die Burg ist ganz heil!' : item.locked ? 'Gibt es erst beim Schwarzen Ritter!' : 'Hast du schon!', '#fff', true);
    SFX.no();
  } else if (game.coins < price) {
    floater(fx, fy, 'Zu wenig Taler!', '#ffb3b3', true);
    SFX.no();
  } else {
    game.coins -= price;
    const msg = item.apply(p);
    floater(fx, fy, msg, '#b8ffb0', true);
    SFX.buy();
  }
}

// =========================================================================
//   Zeichnen
// =========================================================================
let bgCanvas = null;
function makeBackground() {
  const c = document.createElement('canvas');
  c.width = WORLD_W; c.height = WORLD_H;
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const PY = (KEEP.r + 1) * T, PX = (KEEP.c + 1) * T;   // Mitte des Burgturms: dort führen die Wege hin
  const pathY = (x) => PY + Math.sin(x / 90) * 25;
  const pathX = (y) => PX + Math.sin(y / 90) * 25;
  const x0 = CASTLE_C0 * T, x1 = CASTLE_C1 * T, y0 = CASTLE_R0 * T, y1 = CASTLE_R1 * T;
  const nearPath = (x, y) => (Math.abs(y - pathY(x)) < 45 && (x < x0 || x > x1)) || (MID && Math.abs(x - pathX(y)) < 45 && (y < y0 || y > y1));
  const inYard = (x, y) => x > x0 - 6 && x < x1 + 6 && y > y0 - 6 && y < y1 + 6;
  g.fillStyle = '#86c96a';
  g.fillRect(0, 0, WORLD_W, WORLD_H);
  const area = WORLD_W * WORLD_H / (1280 * 640);
  for (let i = 0; i < 260 * area; i++) {
    g.fillStyle = rnd() < 0.5 ? '#7dbf60' : '#92d276';
    g.beginPath();
    g.ellipse(rnd() * WORLD_W, rnd() * WORLD_H, 10 + rnd() * 30, 6 + rnd() * 14, 0, 0, Math.PI * 2);
    g.fill();
  }
  // Wege zur Burg
  g.fillStyle = '#d8b878';
  const hpath = (a, b) => {
    g.beginPath();
    for (let x = a; x <= b; x += 16) g.lineTo(x, pathY(x) - 38);
    for (let x = b; x >= a; x -= 16) g.lineTo(x, pathY(x) + 38);
    g.closePath(); g.fill();
  };
  const vpath = (a, b) => {
    g.beginPath();
    for (let y = a; y <= b; y += 16) g.lineTo(pathX(y) - 38, y);
    for (let y = b; y >= a; y -= 16) g.lineTo(pathX(y) + 38, y);
    g.closePath(); g.fill();
  };
  hpath(x1 - 20, WORLD_W);
  if (MID) { hpath(0, x0 + 20); vpath(0, y0 + 20); vpath(y1 - 20, WORLD_H); }
  for (let i = 0; i < 60 * area; i++) {
    const x = rnd() * WORLD_W, y = pathY(x) + (rnd() - 0.5) * 50;
    if (inYard(x, y) || (!MID && x < x1)) continue;
    g.fillStyle = '#c9a66b';
    g.beginPath(); g.ellipse(x, y, 3 + rnd() * 4, 2 + rnd() * 2, 0, 0, Math.PI * 2); g.fill();
  }
  // Grasbüschel und Blumen
  const flowerCols = ['#fff', '#ffe14d', '#ff8cdb', '#ff6b6b', '#b8a6ff'];
  for (let i = 0; i < 200 * area; i++) {
    const x = rnd() * WORLD_W, y = rnd() * WORLD_H;
    if (inYard(x, y) || nearPath(x, y)) continue;
    g.strokeStyle = '#5ea844'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x - 4, y - 7); g.lineTo(x, y); g.lineTo(x + 4, y - 8); g.moveTo(x, y); g.lineTo(x, y - 9); g.stroke();
  }
  for (let i = 0; i < 100 * area; i++) {
    const x = rnd() * WORLD_W, y = rnd() * WORLD_H;
    if (inYard(x, y) || nearPath(x, y)) continue;
    g.fillStyle = flowerCols[Math.floor(rnd() * flowerCols.length)];
    for (let k = 0; k < 5; k++) {
      const an = k * Math.PI * 2 / 5;
      g.beginPath(); g.arc(x + Math.cos(an) * 3.5, y + Math.sin(an) * 3.5, 2.6, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#ffb300'; g.beginPath(); g.arc(x, y, 2, 0, Math.PI * 2); g.fill();
  }
  // Burghof
  g.fillStyle = '#e2cf9c';
  g.fillRect(x0, y0, x1 - x0, y1 - y0);
  for (let i = 0; i < 300 * ((x1 - x0) * (y1 - y0)) / (512 * 640); i++) {
    g.fillStyle = rnd() < 0.5 ? '#d4bf88' : '#ead9aa';
    g.beginPath();
    g.ellipse(x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0), 6 + rnd() * 10, 4 + rnd() * 6, rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = 'rgba(120, 90, 40, 0.18)';
  g.lineWidth = 2;
  for (let cc = CASTLE_C0; cc < CASTLE_C1; cc++) for (let r = CASTLE_R0; r < CASTLE_R1; r++) g.strokeRect(cc * T + 1, r * T + 1, T - 2, T - 2);
  g.strokeStyle = 'rgba(110, 70, 30, 0.55)';
  g.lineWidth = 4;
  g.setLineDash([14, 10]);
  g.beginPath();
  if (x0 > 0) { g.moveTo(x0, y0); g.lineTo(x0, y1); }
  if (x1 < WORLD_W) { g.moveTo(x1, y0); g.lineTo(x1, y1); }
  if (y0 > 0) { g.moveTo(x0, y0); g.lineTo(x1, y0); }
  if (y1 < WORLD_H) { g.moveTo(x0, y1); g.lineTo(x1, y1); }
  g.stroke();
  g.setLineDash([]);
  bgCanvas = c;
}

// ---------- Figuren ----------
function drawHorse(walk, moving, color, blanket) {
  const a = moving ? Math.sin(walk * 14) * 5 : 0;
  ctx.fillStyle = color;
  [-17, -9, 10, 18].forEach((lx, i) => ctx.fillRect(lx + (i % 2 ? a : -a) * 0.6, -18, 5, 18));
  ctx.fillStyle = '#2b1d12';
  [-17, -9, 10, 18].forEach((lx, i) => ctx.fillRect(lx + (i % 2 ? a : -a) * 0.6, -3, 5, 3));
  ctx.strokeStyle = '#3b2412'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-24, -28); ctx.quadraticCurveTo(-38, -22 + a * 0.5, -32, -8); ctx.stroke();
  ctx.fillStyle = color;
  ell(0, -26, 27, 12); ctx.fill();
  ctx.beginPath(); ctx.moveTo(13, -32); ctx.lineTo(24, -52); ctx.lineTo(33, -47); ctx.lineTo(25, -22); ctx.closePath(); ctx.fill();
  ell(32, -49, 11, 6.5, 0.35); ctx.fill();
  ctx.beginPath(); ctx.moveTo(24, -55); ctx.lineTo(27, -63); ctx.lineTo(29, -54); ctx.fill();
  ctx.strokeStyle = '#3b2412'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(13, -36); ctx.lineTo(23, -55); ctx.stroke();
  ctx.fillStyle = '#111'; circle(31, -51, 1.7); ctx.fill();
  ctx.fillStyle = blanket; rr(-13, -40, 26, 14, 4); ctx.fill();
  ctx.fillStyle = '#ffd23f'; ctx.fillRect(-13, -29, 26, 3);
}
function drawCheetah(walk, moving, blanket) {
  const a = moving ? Math.sin(walk * 18) * 7 : 0;
  const body = '#f2b33d', spot = '#3a2a1a';
  // Schwanz mit schwarzen Ringen
  ctx.strokeStyle = body; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-24, -30); ctx.quadraticCurveTo(-44, -30 + a * 0.6, -46, -12); ctx.stroke();
  ctx.strokeStyle = spot; ctx.lineWidth = 4.5;
  ctx.beginPath(); ctx.moveTo(-45.5, -17); ctx.lineTo(-46, -12); ctx.stroke();
  // lange, dünne Beine
  ctx.fillStyle = body;
  [-18, -10, 11, 19].forEach((lx, i) => ctx.fillRect(lx + (i % 2 ? a : -a) * 0.8, -20, 4, 20));
  ctx.fillStyle = spot;
  [-18, -10, 11, 19].forEach((lx, i) => ctx.fillRect(lx + (i % 2 ? a : -a) * 0.8, -3, 4, 3));
  // schlanker Körper mit Punkten
  ctx.fillStyle = body; ell(0, -27, 28, 10); ctx.fill();
  ctx.fillStyle = '#fbe3b0'; ell(2, -21, 20, 4); ctx.fill();
  ctx.fillStyle = spot;
  for (const [sx, sy] of [[-20, -30], [-14, -24], [-6, -33], [2, -27], [9, -32], [16, -25], [20, -31], [-24, -25], [6, -22]]) { circle(sx, sy, 1.8); ctx.fill(); }
  // Hals und runder Kopf
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.moveTo(16, -33); ctx.lineTo(25, -44); ctx.lineTo(31, -38); ctx.lineTo(24, -24); ctx.closePath(); ctx.fill();
  circle(30, -43, 9); ctx.fill();
  circle(24, -51, 3); ctx.fill(); circle(34, -51, 3); ctx.fill();
  ctx.fillStyle = spot; circle(24, -51, 1.4); ctx.fill(); circle(34, -51, 1.4); ctx.fill();
  ctx.fillStyle = '#fbe3b0'; ell(35, -40, 5, 4); ctx.fill();
  ctx.fillStyle = '#111'; circle(32, -45, 1.8); ctx.fill(); circle(38.5, -41.5, 1.6); ctx.fill();
  ctx.strokeStyle = spot; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(31.5, -44); ctx.quadraticCurveTo(31, -39, 33.5, -37); ctx.stroke();   // Tränenstreifen
  // Satteldecke
  ctx.fillStyle = blanket; rr(-13, -41, 26, 13, 4); ctx.fill();
  ctx.fillStyle = '#ffd23f'; ctx.fillRect(-13, -31, 26, 3);
}
function drawShield(x, y, level, emblem) {
  const face = ['#a0703c', '#c9d1d9', '#ffcf33'][level - 1];
  const rim = ['#5b3a1a', '#6f7a84', '#b8860b'][level - 1];
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(-9, -11); ctx.lineTo(9, -11); ctx.lineTo(9, 0);
  ctx.quadraticCurveTo(9, 9, 0, 13); ctx.quadraticCurveTo(-9, 9, -9, 0);
  ctx.closePath();
  ctx.fillStyle = face; ctx.fill();
  ctx.lineWidth = 2.5; ctx.strokeStyle = rim; ctx.stroke();
  ctx.fillStyle = emblem;
  ctx.fillRect(-1.6, -8, 3.2, 17);
  ctx.fillRect(-6, -3.5, 12, 3.2);
  ctx.restore();
}
function drawSword(level, swing, hx = 11, hy = -24, hand = true, len = 1) {
  const laser = level === 4;
  const col = ['#c8a06a', '#dfe6ee', '#ffd23f', '#7df9ff'][level - 1];
  const L1 = [22, 27, 31, 36][level - 1];
  const L = L1 + (len - 1) * (L1 - 2);   // jedes gesammelte Schwert macht die Klinge ein Stück länger
  let a = -1.15;
  if (swing > 0) a = -2.3 + (1 - swing / 0.25) * 3.2;
  if (swing > 0) {
    ctx.strokeStyle = laser ? 'rgba(125,249,255,0.8)' : 'rgba(255,255,255,0.75)';
    ctx.lineWidth = laser ? 8 : 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(hx, hy, L + 6, -2.3, a); ctx.stroke();
  }
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(a);
  if (laser) {
    ctx.fillStyle = '#9aa3ad'; ctx.fillRect(-9, -2.8, 12, 5.6);
    ctx.fillStyle = '#444'; ctx.fillRect(-6, -2.8, 2, 5.6); ctx.fillRect(-2, -2.8, 2, 5.6);
    ctx.save();
    ctx.shadowColor = '#00e5ff'; ctx.shadowBlur = 14;
    ctx.fillStyle = col; rr(3, -3.5, L + 4, 7, 3.5); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffffff'; rr(4, -1.5, L + 2, 3, 1.5); ctx.fill();
  } else {
    ctx.fillStyle = '#6b4423'; ctx.fillRect(-7, -2, 8, 4);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(3, -2.8); ctx.lineTo(3 + L, -2.8); ctx.lineTo(3 + L + 6, 0); ctx.lineTo(3 + L, 2.8); ctx.lineTo(3, 2.8); ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#8a6d3b'; ctx.fillRect(0, -7, 3.5, 14);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (let i = 1; i < len; i++) ctx.fillRect(3 + i * (L1 - 2) - 1, -2.8, 2, 5.6);   // Nahtstellen zwischen den Schwertstücken
  }
  if (hand) { ctx.fillStyle = '#f6cfa6'; circle(-2, 0, 3.6); ctx.fill(); }
  ctx.restore();
}
function drawBerrySword(swing, hx = 11, hy = -24) {   // ein Spieß voller Himbeeren
  let a = -1.15;
  if (swing > 0) a = -2.3 + (1 - swing / 0.25) * 3.2;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(a);
  ctx.fillStyle = '#6b4423'; ctx.fillRect(-7, -2, 8, 4);
  ctx.fillStyle = '#4caf50'; ctx.fillRect(0, -6, 3.5, 12);
  ctx.strokeStyle = '#c8a06a'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(3, 0); ctx.lineTo(34, 0); ctx.stroke();
  for (let i = 0; i < 5; i++) {
    const bx = 8 + i * 6;
    ctx.fillStyle = '#d81b60'; circle(bx, 0, 4.2); ctx.fill();
    ctx.fillStyle = '#f06292';
    circle(bx - 1.5, -1.5, 1.1); ctx.fill(); circle(bx + 1.5, 0.5, 1.1); ctx.fill(); circle(bx - 1, 2, 1); ctx.fill();
  }
  ctx.fillStyle = '#66bb6a';
  ell(37, -2, 4, 2, -0.5); ctx.fill(); ell(37, 2, 4, 2, 0.5); ctx.fill();
  ctx.fillStyle = '#f6cfa6'; circle(-2, 0, 3.6); ctx.fill();
  ctx.restore();
}
function drawFists(swing) {   // ohne Schwert: Boxen!
  const punch = swing > 0 ? Math.sin((1 - swing / 0.25) * Math.PI) : 0;
  ctx.fillStyle = '#f6cfa6'; ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1;
  circle(10 + Math.max(0, punch) * 12, -26, 5); ctx.fill(); ctx.stroke();
  circle(4, -20, 4.5); ctx.fill(); ctx.stroke();
}
function drawGroundHorse(h) {
  h.t += 1 / 60;
  ctx.save();
  ctx.translate(h.x, h.y);
  ctx.fillStyle = 'rgba(0,0,0,0.22)'; ell(0, 0, 30, 6); ctx.fill();
  ctx.scale(-1, 1);   // schaut zur Burg
  ctx.translate(0, Math.abs(Math.sin(h.t * 3)) * -2);
  if (h.cheetah) drawCheetah(0, false, '#ffd23f'); else drawHorse(0, false, h.color, '#ffd23f');
  ctx.restore();
  if (Math.sin(h.t * 3) > 0.9) star(h.x + 14, h.y - 52, 5, '#fff');
}
function drawGroundSword(sw) {
  if (sw.t > 21 && Math.floor(sw.t * 8) % 2 === 0) return;   // blinkt kurz vor dem Verschwinden
  const sc = Math.min(1, sw.t * 6);
  ctx.save();
  ctx.translate(sw.x, sw.y);
  ctx.scale(sc, sc);
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ell(0, 0, 20, 4); ctx.fill();
  if (sw.level === 4) {
    ctx.fillStyle = `rgba(125,249,255,${0.25 + 0.15 * Math.sin(sw.t * 6)})`;
    ell(0, -4, 30, 10); ctx.fill();
  }
  ctx.translate(-16, -5 + Math.sin(sw.t * 3) * 1.5);
  ctx.rotate(1.15 - 0.15);
  drawSword(sw.level, 0, 0, 0, false);
  ctx.restore();
  if (Math.sin(sw.t * 3 + 1) > 0.92) star(sw.x + 12, sw.y - 14, 4, '#fff');
}
function drawHeldCrossbow() {
  ctx.save();
  ctx.translate(8, -26);
  ctx.fillStyle = '#6b4423'; ctx.fillRect(0, -2.5, 20, 5);
  ctx.strokeStyle = '#3d2a18'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(12, 0, 11, -1.25, 1.25); ctx.stroke();
  ctx.strokeStyle = '#eee'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(15.5, -10.4); ctx.lineTo(15.5, 10.4); ctx.stroke();
  ctx.fillStyle = '#f6cfa6'; circle(2, 0, 3.6); ctx.fill();
  ctx.restore();
}
function drawWhiteFlag(t) {
  const w = Math.sin(t * 10) * 3;
  ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(8, -20); ctx.lineTo(8, -78); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#999'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(8, -78); ctx.quadraticCurveTo(18, -82 + w, 30, -77); ctx.lineTo(30, -63);
  ctx.quadraticCurveTo(18, -68 + w, 8, -63); ctx.closePath(); ctx.fill(); ctx.stroke();
}

function drawKnight(x, y, o) {
  ctx.save();
  ctx.translate(x, y);
  const sc = o.scale || 1;
  ctx.scale(sc, sc);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ell(0, 0, o.horse && !o.ko ? 32 : 16, 6); ctx.fill();
  if (o.ko) { ctx.translate(-4, -8); ctx.rotate(-1.45 * (o.dir || 1)); }
  ctx.scale(o.dir < 0 ? -1 : 1, 1);
  const moving = o.moving && !o.ko;
  const step = moving ? Math.sin(o.walk * 14) : 0;
  if (o.horse && !o.ko) {
    if (o.cheetah) drawCheetah(o.walk, moving, o.tunic);
    else drawHorse(o.walk, moving, o.horseColor || '#a0673a', o.tunic);
    ctx.translate(0, -24);
  } else {
    ctx.fillStyle = o.barrel ? '#f6cfa6' : o.undies ? '#f4f4f4' : '#4a4a55';
    ctx.fillRect(-7 + step * 3, -13, 5, 13);
    ctx.fillRect(2 - step * 3, -13, 5, 13);
    ctx.fillStyle = '#3a2a1a';
    ctx.fillRect(-8 + step * 3, -3, 7, 3);
    ctx.fillRect(1 - step * 3, -3, 7, 3);
  }
  ctx.translate(0, moving ? -Math.abs(step) * 1.5 : 0);
  const flash = o.hurt > 0 && Math.floor(o.hurt * 30) % 2 === 0;
  if (o.barrel) {   // nur noch eine Holztonne mit Hosenträgern
    ctx.fillStyle = flash ? '#fff' : '#a0703c'; rr(-15, -38, 30, 34, 9); ctx.fill();
    ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 1.5;
    ctx.beginPath(); for (const bx of [-7, 0, 7]) { ctx.moveTo(bx, -37); ctx.lineTo(bx, -5); } ctx.stroke();
    ctx.fillStyle = '#7d8590'; ctx.fillRect(-15, -32, 30, 3.5); ctx.fillRect(-15, -13, 30, 3.5);
    ctx.strokeStyle = '#e74c3c'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(-6, -38); ctx.lineTo(-8, -46); ctx.moveTo(6, -38); ctx.lineTo(8, -46); ctx.stroke();
  } else if (o.undies) {   // Unterhemd mit roten Punkten
    ctx.fillStyle = flash ? '#ffffff' : '#fafafa'; rr(-10, -32, 20, 21, 6); ctx.fill();
    ctx.strokeStyle = '#d0d0d0'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#e74c3c';
    for (const [dx, dy] of [[-5, -27], [4, -25], [-2, -19], [6, -16], [-7, -15]]) { circle(dx, dy, 1.8); ctx.fill(); }
  } else {
    ctx.fillStyle = '#aeb6bf'; rr(-11, -34, 22, 24, 7); ctx.fill();
    ctx.fillStyle = flash ? '#ffffff' : o.tunic; rr(-10, -32, 20, 21, 6); ctx.fill();
    ctx.fillStyle = '#5b3a1a'; ctx.fillRect(-10, -17, 20, 3);
    ctx.fillStyle = '#ffd23f'; ctx.fillRect(-1.5, -17.5, 4, 4);
  }
  // Kopf
  ctx.fillStyle = flash ? '#fff' : '#f6cfa6'; circle(0, -44, 11); ctx.fill();
  ctx.fillStyle = 'rgba(255,120,120,0.45)'; circle(7, -40, 2.6); ctx.fill(); circle(-5, -40, 2.6); ctx.fill();
  if (o.undies || o.barrel) {   // ohne Helm: zerzauste Haare
    ctx.fillStyle = '#7a4a24';
    ctx.beginPath(); ctx.arc(0, -47, 11, Math.PI * 1.05, -0.05); ctx.closePath(); ctx.fill();
    for (const hx of [-6, 0, 6]) { ctx.beginPath(); ctx.moveTo(hx - 3, -55); ctx.lineTo(hx + 1, -61); ctx.lineTo(hx + 3, -55); ctx.fill(); }
  } else {
    ctx.fillStyle = o.helmet || '#c3cbd3';
    ctx.beginPath(); ctx.arc(0, -45, 12.5, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.fillRect(-13.5, -47, 27, 4);
    ctx.fillRect(2, -47, 2.6, 7);
  }
  if (o.ko) {
    ctx.strokeStyle = '#222'; ctx.lineWidth = 1.6;
    for (const ex of [-3, 7]) {
      ctx.beginPath(); ctx.moveTo(ex - 2, -44); ctx.lineTo(ex + 2, -40); ctx.moveTo(ex + 2, -44); ctx.lineTo(ex - 2, -40); ctx.stroke();
    }
  } else {
    ctx.fillStyle = '#222'; circle(-3, -42, 1.9); ctx.fill(); circle(7, -42, 1.9); ctx.fill();
  }
  if (o.angry) {
    ctx.strokeStyle = '#222'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-6.5, -46.5); ctx.lineTo(-0.5, -44.8); ctx.moveTo(10.5, -46.5); ctx.lineTo(4.5, -44.8); ctx.stroke();
  }
  ctx.strokeStyle = '#a0522d'; ctx.lineWidth = 1.6;
  ctx.beginPath();
  if (o.barrel) { ctx.fillStyle = 'rgba(255,90,90,0.6)'; circle(7, -40, 3.6); ctx.fill(); circle(-5, -40, 3.6); ctx.fill(); }   // ganz rote Bäckchen
  if (o.flee) ctx.arc(2, -35, 2.6, 0, Math.PI * 2);
  else ctx.arc(2, -38.5, 3.2, 0.25, Math.PI - 0.25);
  ctx.stroke();
  if (!o.undies && !o.barrel) { ctx.fillStyle = o.plume; ell(-5, -59, 5, 9, -0.6); ctx.fill(); }
  // Waffen
  if (o.flee) drawWhiteFlag(o.walk);
  else if (!o.ko) {
    if (o.weapon === 'crossbow') drawHeldCrossbow();
    else if (o.weapon === 'berry') drawBerrySword(o.swing || 0);
    else if (o.weapon === 'fists') drawFists(o.swing || 0);
    else if (o.mudSword) drawMudSword(o.swing || 0);
    else if (o.weapon !== 'none') drawSword(o.sword || 1, o.swing || 0, 11, -24, true, o.swordLen || 1);
    if (!o.undies && !o.barrel) drawShield(-11, -23, o.shield || 1, o.emblem || '#fff');
  }
  ctx.restore();
}

function drawWading(x, y, draw) {
  // nur der Oberkörper schaut aus dem Wasser
  ctx.save();
  ctx.beginPath(); ctx.rect(x - 90, y - 240, 180, 240 - 12); ctx.clip();
  ctx.translate(0, 16);
  draw();
  ctx.restore();
  const t = game.t;
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2;
  ell(x, y - 12, 18 + Math.sin(t * 6) * 2, 5); ctx.stroke();
}
function drawAlly(a) {
  const draw = () => drawKnight(a.x, a.y, {
    tunic: a.type === 'boss' ? '#2c2c3a' : '#5dade2', plume: '#ffffff', dir: a.dir, scale: a.scale || 1, walk: a.walk, moving: a.moving,
    swing: a.crossbow ? 0 : a.swing, sword: a.sword, shield: 1, emblem: '#ffd23f',
    horse: a.horse, cheetah: a.cheetah, horseColor: '#5a3a22', hurt: a.hurt, weapon: a.crossbow ? 'crossbow' : 'sword',
  });
  if (inWater(a.x, a.y)) drawWading(a.x, a.y, draw); else draw();
  const top = a.y - (a.horse ? 98 : 74) * (a.scale || 1);
  ctx.save(); ctx.translate(a.x, top); ctx.scale(0.22, 0.22); drawHeart(0, 0, '#ff4d6d'); ctx.restore();
  if (a.hp < a.max) {
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(a.x - 18, top - 14, 36, 6);
    ctx.fillStyle = '#6ad15a'; ctx.fillRect(a.x - 17, top - 13, 34 * a.hp / a.max, 4);
  }
}
function drawPlayer(p) {
  const ko = p.ko > 0;
  const cw = !ko && structAt(p.x, p.y);
  if (cw && cw.type === 'catwall') {
    ctx.save(); ctx.beginPath(); ctx.rect(p.x - 90, p.y - 260, 180, cw.r * T + 16 - (p.y - 260)); ctx.clip();
    drawKnight(p.x, p.y, { tunic: p.color, plume: p.plume, dir: p.dir, walk: p.walk, moving: false,
      swing: 0, sword: p.sword, shield: p.shield, emblem: p.color, horse: p.horse, cheetah: p.cheetah, horseColor: p.id ? '#e8e0d0' : '#8b5a2b', hurt: p.hurt, swordLen: p.swordLen });
    ctx.restore();
    drawCatwallArm(cw.c * T, cw.r * T, cw);   // das Katapult bleibt vorne sichtbar
    txt(p.id ? 'Grün' : 'Blau', p.x, p.y - (p.horse ? 100 : 76) - (showSelection(p) ? 30 : 0), 14, p.color, 'center', '#fff');
    if (showSelection(p)) drawSelection(p, p.y - (p.horse ? 100 : 76));
    return;
  }
  const wade = !ko && inWater(p.x, p.y);
  if (wade) { ctx.save(); ctx.beginPath(); ctx.rect(p.x - 90, p.y - 240, 180, 228); ctx.clip(); ctx.translate(0, 16); }
  drawKnight(p.x, p.y, {
    tunic: p.color, plume: p.plume, dir: p.dir, walk: ko ? game.t : p.walk, moving: ko ? false : p.moving,
    swing: p.swing, sword: p.sword, shield: p.shield, emblem: p.color,
    horse: p.horse, cheetah: p.cheetah, horseColor: p.id ? '#e8e0d0' : '#8b5a2b', hurt: p.hurt, flee: ko, swordLen: p.swordLen, mudSword: p.mudSword,
  });
  if (wade) {
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2;
    ell(p.x, p.y - 12, 18 + Math.sin(game.t * 6) * 2, 5); ctx.stroke();
  }
  // Name
  const top = p.y - (p.horse ? 100 : 76);
  txt(p.id ? 'Grün' : 'Blau', p.x, top - (showSelection(p) ? 30 : 0), 14, p.color, 'center', '#fff');
  if (showSelection(p)) drawSelection(p, top);
}
function showSelection(p) {
  return p.ko <= 0 && (game.state === 'build' || inCastleXY(p.x, p.y));
}
function drawSelection(p, top) {
  const item = ITEMS[p.sel];
  const n = game.inv[item];
  ctx.fillStyle = 'rgba(255,248,225,0.92)';
  rr(p.x - 34, top - 22, 68, 30, 8); ctx.fill();
  ctx.strokeStyle = p.color; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.save();
  ctx.translate(p.x - 30, top - 21);
  ctx.scale(0.42, 0.42);
  drawItemIcon(item, 0, 6);
  ctx.restore();
  txt(`x${n}`, p.x + 14, top - 6, 16, n > 0 ? '#2b1d12' : '#c0392b', 'center', null);
}

function drawEnemy(e) {
  if (e.fall > 0) {   // verschwindet im Loch
    const k = e.fall / 0.6;
    ctx.save(); ctx.translate(e.x, e.y); ctx.rotate((1 - k) * 4); ctx.scale(k, k); ctx.translate(-e.x, -e.y);
    drawKnight(e.x, e.y, { tunic: e.tunic, plume: e.plume, dir: e.dir, walk: 0, sword: e.sword || 1, shield: 1,
      emblem: '#2b1d12', helmet: '#9aa3ad', horse: e.horse, cheetah: e.cheetah, horseColor: '#5a3a22', scale: e.scale, flee: true });
    ctx.restore();
    return;
  }
  if (!e.flee && inWater(e.x, e.y)) { e.swimDraw = true; drawWading(e.x, e.y, () => drawEnemyBody(e)); }
  else drawEnemyBody(e);
  if (e.muddy || e.mudded) drawMudOn(e);
  if (e.pram) drawPram(e);
  drawEnemyHp(e);
}
const PRAM_COLS = ['#e67e22', '#d64545', '#8e44ad', '#2e86de', '#27ae60'];
function drawPram(e) {   // Kinderwagen mit den besiegten Rittern als Babys
  if (e.pramBump > 0) e.pramBump -= 1 / 60;
  const bump = Math.max(0, e.pramBump || 0) * 20;
  const roll = (e.moving || e.flee) ? e.walk * 10 : 0;
  ctx.save();
  ctx.translate(e.x + e.dir * 82, e.y);
  ctx.scale(e.dir < 0 ? -1.3 : 1.3, 1.3);
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ell(0, 0, 34, 6); ctx.fill();
  // Griff zum Schwarzen Ritter hin
  ctx.strokeStyle = '#555'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-22, -26); ctx.lineTo(-40, -52); ctx.lineTo(-48, -52); ctx.stroke();
  // Räder
  for (const wx of [-18, 18]) {
    ctx.fillStyle = '#333'; circle(wx, -9, 9); ctx.fill();
    ctx.fillStyle = '#ddd'; circle(wx, -9, 3); ctx.fill();
    ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let k = 0; k < 3; k++) { const a = roll + k * Math.PI / 3; ctx.moveTo(wx - Math.cos(a) * 8, -9 - Math.sin(a) * 8); ctx.lineTo(wx + Math.cos(a) * 8, -9 + Math.sin(a) * 8); }
    ctx.stroke();
  }
  // Babys (Köpfe mit Helm und Schnuller)
  const n = Math.min(e.pram, 4);
  for (let i = 0; i < n; i++) {
    const bx = -16 + (n === 1 ? 16 : i * 32 / (n - 1)), by = -44 - bump * (i % 2 ? 0.6 : 1) + Math.sin(game.t * 5 + i) * 1.5;
    ctx.fillStyle = '#f6cfa6'; circle(bx, by, 8); ctx.fill();
    ctx.fillStyle = '#9aa3ad'; ctx.beginPath(); ctx.arc(bx, by - 1, 8.5, Math.PI, 0); ctx.fill();
    ctx.fillStyle = PRAM_COLS[i % PRAM_COLS.length]; ell(bx - 3, by - 10, 3, 5, -0.6); ctx.fill();
    ctx.fillStyle = '#2b1d12'; circle(bx - 3, by + 1, 1.2); ctx.fill(); circle(bx + 3, by + 1, 1.2); ctx.fill();
    ctx.fillStyle = '#ff8fb1'; circle(bx, by + 5, 2.6); ctx.fill();   // Schnuller
    ctx.fillStyle = '#fff'; circle(bx, by + 5, 1); ctx.fill();
  }
  // Wanne
  ctx.fillStyle = '#ff9ec7';
  ctx.beginPath(); ctx.moveTo(-28, -40); ctx.lineTo(28, -40); ctx.quadraticCurveTo(30, -16, 14, -16); ctx.lineTo(-14, -16); ctx.quadraticCurveTo(-30, -16, -28, -40); ctx.fill();
  ctx.fillStyle = '#ffd1e6'; ctx.fillRect(-28, -42, 56, 5);
  // Verdeck
  ctx.fillStyle = '#e8669c';
  ctx.beginPath(); ctx.moveTo(-28, -40); ctx.quadraticCurveTo(-30, -66, -6, -66); ctx.lineTo(-10, -40); ctx.closePath(); ctx.fill();
  for (let k = 0; k < 3; k++) { ctx.fillStyle = '#fff'; circle(-6 + k * 12, -28, 2.2); ctx.fill(); }
  ctx.restore();
  if (e.pram > 4) txt(`x${e.pram}`, e.x + e.dir * 82, e.y - 98, 18, '#fff');
}
function drawEnemyBody(e) {
  drawKnight(e.x, e.y, {
    tunic: e.tunic, plume: e.plume, dir: e.dir, walk: e.walk, moving: e.moving || e.flee,
    swing: e.weapon === 'crossbow' ? 0 : (e.swing > 0 ? e.swing * 0.83 : 0), sword: e.sword || 1, shield: 1,
    emblem: '#2b1d12', helmet: e.type === 'boss' ? '#4a4a55' : '#9aa3ad', angry: !e.flee,
    horse: e.horse, cheetah: e.cheetah, horseColor: '#5a3a22', hurt: e.hurt, flee: e.flee, scale: e.scale, barrel: e.barrel,
    weapon: e.disarmed || e.pram ? 'none' : e.type === 'archer' ? 'crossbow' : e.boxing ? 'fists' : e.berry ? 'berry' : 'sword', undies: e.stripped,
  });
}
function drawEnemyHp(e) {
  if (!e.flee && e.hp < e.max) {
    const w = e.type === 'boss' ? 80 : 34;
    const y = e.y - (e.horse ? 92 : 78) * e.scale;
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(e.x - w / 2 - 1, y - 1, w + 2, 7);
    ctx.fillStyle = '#ff5a5a'; ctx.fillRect(e.x - w / 2, y, w * Math.max(0, e.hp) / e.max, 5);
  }
}

// ---------- Bauwerke ----------
const WALL_COLORS = {
  stone:  ['#8f969e', '#a9b0b8', '#9aa1a9', '#b9c0c7', '#6f757c'],
  gold:   ['#e3ad1c', '#ffd84d', '#efbe2c', '#ffe680', '#a8780a'],
  silver: ['#b9c0c8', '#e4e8ec', '#c9cfd5', '#f4f6f8', '#878f98'],
  red:    ['#c0392b', '#e0604f', '#cc4535', '#ef8a7c', '#7e2318'],
};
function drawWall(x, y, s, look = 'stone') {
  const [base, top, mer, merTop, line] = WALL_COLORS[look];
  const dmg = s && !UNBREAKABLE.has(s.type) ? 1 - s.hp / s.max : 0;
  const flash = s && s.hurt > 0;
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(x + 4, y + 58, 60, 6);
  ctx.fillStyle = flash ? '#e8e8e8' : base; rr(x + 2, y + 6, 60, 56, 5); ctx.fill();
  ctx.fillStyle = flash ? '#fff' : top; rr(x + 2, y + 6, 60, 10, 4); ctx.fill();
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = flash ? '#f0f0f0' : mer; rr(x + 4 + i * 20, y - 6, 16, 15, 3); ctx.fill();
    ctx.fillStyle = flash ? '#fff' : merTop; ctx.fillRect(x + 5 + i * 20, y - 5, 14, 4);
  }
  ctx.strokeStyle = line; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 4, y + 30); ctx.lineTo(x + 60, y + 30);
  ctx.moveTo(x + 4, y + 46); ctx.lineTo(x + 60, y + 46);
  for (const vx of [22, 42]) { ctx.moveTo(x + vx, y + 16); ctx.lineTo(x + vx, y + 30); ctx.moveTo(x + vx, y + 46); ctx.lineTo(x + vx, y + 61); }
  for (const vx of [12, 32, 52]) { ctx.moveTo(x + vx, y + 30); ctx.lineTo(x + vx, y + 46); }
  ctx.stroke();
  if (dmg > 0.35) {
    ctx.strokeStyle = '#333'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + 18, y + 12); ctx.lineTo(x + 26, y + 26); ctx.lineTo(x + 20, y + 36); ctx.lineTo(x + 30, y + 50); ctx.stroke();
  }
  if (dmg > 0.65) {
    ctx.beginPath(); ctx.moveTo(x + 50, y + 18); ctx.lineTo(x + 42, y + 32); ctx.lineTo(x + 48, y + 44); ctx.stroke();
    ctx.fillStyle = '#6f757c'; ctx.fillRect(x + 44, y - 6, 16, 8);
  }
}
function drawCatapult(x, y, s) {
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ell(x + 32, y + 60, 30, 6); ctx.fill();
  ctx.fillStyle = '#9b6b3a'; rr(x + 4, y + 40, 56, 10, 3); ctx.fill();
  ctx.strokeStyle = '#7a4f27'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x + 20, y + 44); ctx.lineTo(x + 32, y + 22); ctx.lineTo(x + 44, y + 44); ctx.stroke();
  const rest = -2.75, fired = -1.15;
  const p = s ? s.anim / 0.5 : 0;
  const ang = rest + (fired - rest) * (p > 0.8 ? (1 - p) * 5 : p / 0.8);
  ctx.save();
  ctx.translate(x + 32, y + 26);
  ctx.rotate(ang);
  ctx.fillStyle = '#8a5a2b'; ctx.fillRect(-4, -3.5, 36, 7);
  ctx.fillStyle = '#5b3a1a'; ell(32, -3, 8, 5); ctx.fill();
  if (!s || s.cd <= 3.3) { ctx.fillStyle = '#8d8d8d'; circle(32, -7, 6); ctx.fill(); }
  ctx.restore();
  ctx.fillStyle = '#5b3a1a';
  circle(x + 15, y + 52, 9); ctx.fill(); circle(x + 49, y + 52, 9); ctx.fill();
  ctx.fillStyle = '#c99a5b';
  circle(x + 15, y + 52, 3); ctx.fill(); circle(x + 49, y + 52, 3); ctx.fill();
  if (s && s.hurt > 0) { ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(x + 4, y + 18, 56, 44); }
}
function drawSling(x, y, s) {
  const pull = s ? (s.anim > 0 ? 0 : Math.min(1, Math.max(0, 1 - s.cd / 4))) : 0.6;   // Gummi wird langsam gespannt
  const snap = s && s.anim > 0 ? s.anim / 0.5 : 0;
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ell(x + 32, y + 60, 24, 6); ctx.fill();
  ctx.fillStyle = s && s.hurt > 0 ? '#ddd' : '#8a5a2b'; rr(x + 12, y + 48, 40, 12, 4); ctx.fill();
  // Astgabel
  ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x + 32, y + 50); ctx.lineTo(x + 32, y + 30); ctx.lineTo(x + 18, y + 6); ctx.moveTo(x + 32, y + 30); ctx.lineTo(x + 46, y + 6); ctx.stroke();
  ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x + 31, y + 48); ctx.lineTo(x + 31, y + 32); ctx.stroke();
  // Gummiband mit Lederschlaufe
  const px = x + 32, py = y + 22 + pull * 22 - snap * 18;
  ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x + 18, y + 7); ctx.lineTo(px - 6, py); ctx.moveTo(x + 46, y + 7); ctx.lineTo(px + 6, py); ctx.stroke();
  ctx.fillStyle = '#5b3a1a'; ell(px, py, 8, 5); ctx.fill();
  if (!s || s.cd <= 3.5) { ctx.fillStyle = '#8d8d8d'; circle(px, py - 4, 8); ctx.fill(); ctx.fillStyle = '#b3b3b3'; circle(px - 3, py - 7, 2.5); ctx.fill(); }
  ctx.fillStyle = '#ffd23f'; circle(x + 18, y + 6, 3); ctx.fill(); circle(x + 46, y + 6, 3); ctx.fill();
}
function drawDblArm(anim, hasStone) {
  const rest = -2.75, fired = -1.15;
  const p = anim / 0.5;
  const ang = rest + (fired - rest) * (p > 0.8 ? (1 - p) * 5 : p / 0.8);
  ctx.save();
  ctx.rotate(ang);
  ctx.fillStyle = '#8a5a2b'; ctx.fillRect(-4, -3, 30, 6);
  ctx.fillStyle = '#5b3a1a'; ell(27, -3, 7, 4.5); ctx.fill();
  if (hasStone) { ctx.fillStyle = '#8d8d8d'; circle(27, -6.5, 5.5); ctx.fill(); }
  ctx.restore();
}
function drawDoubleCatapult(x, y, s) {
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ell(x + 32, y + 60, 31, 6); ctx.fill();
  ctx.fillStyle = '#9b6b3a'; rr(x + 2, y + 40, 60, 10, 3); ctx.fill();
  ctx.strokeStyle = '#7a4f27'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x + 18, y + 44); ctx.lineTo(x + 32, y + 18); ctx.lineTo(x + 46, y + 44); ctx.stroke();
  const ready = !s || s.cd <= 3.3;
  // Arm nach rechts
  ctx.save(); ctx.translate(x + 34, y + 22); drawDblArm(s ? s.animR : 0, ready); ctx.restore();
  // Arm nach links (gespiegelt)
  ctx.save(); ctx.translate(x + 30, y + 22); ctx.scale(-1, 1); drawDblArm(s ? s.animL : 0, ready); ctx.restore();
  ctx.fillStyle = '#ffd23f'; circle(x + 32, y + 20, 3); ctx.fill();
  // Pfeile links/rechts auf dem Sockel
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.moveTo(x + 6, y + 45); ctx.lineTo(x + 12, y + 41.5); ctx.lineTo(x + 12, y + 48.5); ctx.fill();
  ctx.beginPath(); ctx.moveTo(x + 58, y + 45); ctx.lineTo(x + 52, y + 41.5); ctx.lineTo(x + 52, y + 48.5); ctx.fill();
  ctx.fillStyle = '#5b3a1a';
  for (const wx of [10, 26, 38, 54]) { circle(x + wx, y + 54, 6); ctx.fill(); }
  ctx.fillStyle = '#c99a5b';
  for (const wx of [10, 26, 38, 54]) { circle(x + wx, y + 54, 2); ctx.fill(); }
  if (s && s.hurt > 0) { ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(x + 2, y + 16, 60, 46); }
}
function drawNet(x, y, s) {
  const top = s.type === 'tower' ? y - 44 : y - 2, bot = y + 60;
  ctx.save();
  ctx.beginPath(); ctx.rect(x + 3, top, 58, bot - top); ctx.clip();
  ctx.strokeStyle = 'rgba(214,180,110,0.95)'; ctx.lineWidth = 2;
  ctx.beginPath();
  for (let k = -80; k < 80; k += 12) { ctx.moveTo(x + k, top); ctx.lineTo(x + k + (bot - top), bot); ctx.moveTo(x + 64 - k, top); ctx.lineTo(x + 64 - k - (bot - top), bot); }
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x + 3, top); ctx.lineTo(x + 61, top); ctx.stroke();
  ctx.fillStyle = '#8a5a2b'; circle(x + 4, top, 3.5); ctx.fill(); circle(x + 60, top, 3.5); ctx.fill();
  if (s.netHit > 0) {   // wackelt nach einem Treffer
    ctx.strokeStyle = `rgba(255,255,255,${s.netHit * 2})`; ctx.lineWidth = 3;
    ctx.strokeRect(x + 3, top, 58, bot - top);
  }
}
function drawCrossbowTower(x, y, s) {
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ell(x + 32, y + 60, 26, 6); ctx.fill();
  ctx.strokeStyle = '#7a4f27'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x + 14, y + 60); ctx.lineTo(x + 22, y + 28); ctx.moveTo(x + 50, y + 60); ctx.lineTo(x + 42, y + 28); ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x + 17, y + 48); ctx.lineTo(x + 46, y + 38); ctx.moveTo(x + 47, y + 48); ctx.lineTo(x + 18, y + 38); ctx.stroke();
  ctx.fillStyle = '#9b6b3a'; rr(x + 10, y + 20, 44, 12, 3); ctx.fill();
  ctx.save();
  ctx.translate(x + 32, y + 18);
  ctx.rotate(s ? s.angle : 0);
  ctx.fillStyle = '#6b4423'; ctx.fillRect(-12, -3, 28, 6);
  ctx.strokeStyle = '#3d2a18'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(8, 0, 14, -1.3, 1.3); ctx.stroke();
  ctx.strokeStyle = '#eee'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(8 + 14 * Math.cos(1.3), -14 * Math.sin(1.3)); ctx.lineTo(-6, 0); ctx.lineTo(8 + 14 * Math.cos(1.3), 14 * Math.sin(1.3)); ctx.stroke();
  if (!s || s.cd < 0.9) { ctx.fillStyle = '#ccc'; ctx.fillRect(-6, -1, 26, 2); }
  ctx.restore();
  if (s && s.hurt > 0) { ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(x + 10, y + 6, 44, 56); }
}
function drawItemIcon(item, x, y) {
  if (item === 'wall') drawWall(x, y, null);
  else if (item === 'gold' || item === 'silver') { drawWall(x, y, null, item); drawShiny(x, y, item, null); }
  else if (item === 'redcat') drawRedcat(x, y, null);
  else if (item === 'tower') { ctx.save(); ctx.translate(x + 32, y + 62); ctx.scale(0.55, 0.55); drawTower(-32, -62, null); ctx.restore(); }
  else if (item === 'gate') drawGate(x, y, null);
  else if (item === 'catwall') drawCatwall(x, y, null);
  else if (item === 'flag') {
    ctx.fillStyle = '#7a8088'; rr(x + 16, y + 50, 32, 12, 4); ctx.fill();
    drawFlag(x + 28, y + 52, y + 2, '#d64545', 1, 0.6);
  }
  else if (item === 'catapult') drawCatapult(x, y, null);
  else if (item === 'dblcat') drawDoubleCatapult(x, y, null);
  else if (item === 'sling') drawSling(x, y, null);
  else if (item === 'net') drawNet(x, y, { type: 'wall', netHit: 0 });
  else if (item === 'crossbow') drawCrossbowTower(x, y, null);
  else if (item === 'moat') drawMoat(x, y, null);
  else if (item === 'bridge') drawBridge(x, y, null);
  else if (item === 'trap') drawTrap(x, y, null);
  else if (item === 'mudtrap') drawMudTrap(x, y);
  else if (item === 'wobble') drawWobble(x, y, null);
  else drawRopestar(x, y, null);
}
function drawFlag(px, base, top, color, rise, t) {
  ctx.strokeStyle = '#5b3a1a'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(px, base); ctx.lineTo(px, top); ctx.stroke();
  ctx.fillStyle = '#ffd23f'; circle(px, top - 2, 3.5); ctx.fill();
  const fy = base - 6 - (base - 6 - (top + 2)) * Math.min(1, rise);   // Fahne wird hochgezogen
  const w = 30, h = 19;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(px + 1, fy);
  for (let i = 0; i <= 6; i++) { const k = i / 6; ctx.lineTo(px + 1 + k * w, fy + Math.sin(t * 6 - k * 4) * 3 * k); }
  for (let i = 6; i >= 0; i--) { const k = i / 6; ctx.lineTo(px + 1 + k * w, fy + h + Math.sin(t * 6 - k * 4) * 3 * k); }
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1.5; ctx.stroke();
  star(px + 14, fy + h / 2 + Math.sin(t * 6 - 1.9) * 1.5, 5, '#fff');
}
function drawTower(x, y, s) {
  const dmg = s ? 1 - s.hp / s.max : 0;
  const flash = s && s.hurt > 0;
  ctx.fillStyle = 'rgba(0,0,0,0.22)'; ell(x + 32, y + 60, 30, 6); ctx.fill();
  // runder Turmkörper
  ctx.fillStyle = flash ? '#e8e8e8' : '#8f969e'; rr(x + 6, y - 46, 52, 108, 6); ctx.fill();
  ctx.fillStyle = flash ? '#fff' : '#a3aab2'; ctx.fillRect(x + 10, y - 44, 12, 104);
  ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(x + 46, y - 44, 10, 104);
  ctx.strokeStyle = '#6f757c'; ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) { const yy = y - 30 + i * 16; ctx.moveTo(x + 7, yy); ctx.lineTo(x + 57, yy); }
  for (let i = 0; i < 6; i++) { const yy = y - 30 + i * 16, off = i % 2 ? 0 : 12; ctx.moveTo(x + 20 + off, yy); ctx.lineTo(x + 20 + off, yy + 16); }
  ctx.stroke();
  // Plattform mit Zinnen
  ctx.fillStyle = flash ? '#f0f0f0' : '#9aa1a9'; rr(x + 1, y - 56, 62, 14, 4); ctx.fill();
  // Turmwächter (steht hinter der Kanone)
  const d = s ? (s.angle || -1) : -1;
  const gx = x + 32 - d * 15;
  ctx.fillStyle = '#3a7bd5'; rr(gx - 7, y - 72, 14, 14, 4); ctx.fill();
  ctx.fillStyle = '#ffd9b3'; circle(gx, y - 78, 7); ctx.fill();
  ctx.fillStyle = '#9aa3ad'; ctx.beginPath(); ctx.arc(gx, y - 79, 7.5, Math.PI, 0); ctx.fill();
  ctx.fillRect(gx - 9, y - 80, 18, 2.5);
  ctx.fillStyle = '#2b1d12'; circle(gx + d * 3, y - 77, 1.4); ctx.fill();
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = flash ? '#f0f0f0' : '#9aa1a9'; rr(x + 2 + i * 16, y - 68, 12, 14, 3); ctx.fill();
    ctx.fillStyle = flash ? '#fff' : '#b9c0c7'; ctx.fillRect(x + 3 + i * 16, y - 67, 10, 4);
  }
  // Kanone auf den Zinnen
  const rec = s && s.anim > 0 ? -d * s.anim * 14 : 0;
  ctx.save();
  ctx.translate(x + 32 + d * 2 + rec, y - 72);
  ctx.scale(d, 1);
  ctx.rotate(-0.22);
  ctx.fillStyle = '#2f3138'; rr(-10, -6, 32, 12, 5); ctx.fill();
  ctx.fillStyle = '#1d1e23'; rr(18, -7.5, 7, 15, 3); ctx.fill();
  ctx.fillStyle = '#555863'; ctx.fillRect(-6, -4, 22, 2.5);
  ctx.fillStyle = '#ffd23f'; ctx.fillRect(2, -6, 3, 12);
  ctx.restore();
  ctx.fillStyle = '#7a4f27'; circle(x + 32 - d * 2 + rec, y - 66, 6); ctx.fill();
  ctx.fillStyle = '#c99a5b'; circle(x + 32 - d * 2 + rec, y - 66, 2); ctx.fill();
  // Lunte in der Hand des Wächters, mit Funken
  ctx.strokeStyle = '#5b3a1a'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(gx + d * 5, y - 66); ctx.lineTo(gx + d * 12, y - 76); ctx.stroke();
  const tt = game ? game.t : 0;
  ctx.fillStyle = Math.sin(tt * 25) > 0 ? '#ffd23f' : '#ff7a1a'; circle(gx + d * 12, y - 77, 2.6); ctx.fill();
  // Fenster und Tür
  ctx.fillStyle = '#2b2b33';
  ctx.beginPath(); ctx.moveTo(x + 26, y - 4); ctx.lineTo(x + 26, y - 18); ctx.arc(x + 32, y - 18, 6, Math.PI, 0); ctx.lineTo(x + 38, y - 4); ctx.fill();
  ctx.fillStyle = '#7a4f27';
  ctx.beginPath(); ctx.moveTo(x + 21, y + 62); ctx.lineTo(x + 21, y + 40); ctx.arc(x + 32, y + 40, 11, Math.PI, 0); ctx.lineTo(x + 43, y + 62); ctx.fill();
  ctx.strokeStyle = '#5b3a1a'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x + 32, y + 30); ctx.lineTo(x + 32, y + 62); ctx.stroke();
  ctx.fillStyle = '#ffd23f'; circle(x + 37, y + 48, 1.8); ctx.fill();
  if (dmg > 0.35) {
    ctx.strokeStyle = '#333'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + 14, y - 40); ctx.lineTo(x + 22, y - 26); ctx.lineTo(x + 16, y - 12); ctx.lineTo(x + 24, y + 4); ctx.stroke();
  }
  if (dmg > 0.65) {
    ctx.beginPath(); ctx.moveTo(x + 50, y + 4); ctx.lineTo(x + 42, y + 18); ctx.lineTo(x + 48, y + 30); ctx.stroke();
    ctx.fillStyle = '#6f757c'; ctx.fillRect(x + 50, y - 68, 12, 8);
  }
}
function drawCatwall(x, y, s) {
  drawWall(x, y + 8, s);
  drawCatwallArm(x, y, s);
}
function drawShiny(x, y, look, s) {   // glänzende Gold-/Silberblöcke funkeln
  const t = game ? game.t : 0;
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.moveTo(x + 8, y + 58); ctx.lineTo(x + 22, y + 10); ctx.lineTo(x + 30, y + 10); ctx.lineTo(x + 16, y + 58); ctx.fill();
  const k = (t * 0.8 + (s ? s.c * 0.37 + s.r * 0.61 : 0)) % 2.5;
  if (k < 0.6) star(x + 14 + k * 60, y + 18 + Math.sin(k * 5) * 10, 3 + Math.sin(k / 0.6 * Math.PI) * 4, '#fff');
  if (look === 'gold') { ctx.fillStyle = '#fff3b0'; star(x + 50, y + 44, 4, '#fff8d0'); }
}
function drawRedcat(x, y, s) {   // roter Block mit Feuerball-Katapult
  drawWall(x, y + 8, s, 'red');
  drawCatwallArm(x, y, s, true);
}
function drawCatwallArm(x, y, s, fire = false) {   // eingebautes Katapult oben auf der Mauer
  const rest = -2.75, fired = -1.15;
  const p = s ? s.anim / 0.5 : 0;
  const ang = rest + (fired - rest) * (p > 0.8 ? (1 - p) * 5 : p / 0.8);
  ctx.strokeStyle = '#7a4f27'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x + 22, y + 6); ctx.lineTo(x + 32, y - 12); ctx.lineTo(x + 42, y + 6); ctx.stroke();
  ctx.save();
  ctx.translate(x + 32, y - 10);
  ctx.rotate(ang);
  ctx.fillStyle = '#8a5a2b'; ctx.fillRect(-4, -3, 30, 6);
  ctx.fillStyle = '#5b3a1a'; ell(27, -3, 7, 4.5); ctx.fill();
  if (fire) {
    if (!s || s.cd <= 1.5) {   // glühender Feuerball liegt bereit
      ctx.fillStyle = '#ff7a1a'; circle(27, -6.5, 6.5); ctx.fill();
      ctx.fillStyle = '#ffd23f'; circle(27, -6.5, 3.5); ctx.fill();
    }
  } else if (!s || s.cd <= 0) { ctx.fillStyle = '#8d8d8d'; circle(27, -6.5, 5.5); ctx.fill(); }
  ctx.restore();
  ctx.fillStyle = '#ffd23f'; circle(x + 32, y - 10, 2.5); ctx.fill();
}
function drawGate(x, y, s) {
  const open = s ? s.prog : 0;
  const flash = s && s.hurt > 0;
  const dmg = s ? 1 - s.hp / s.max : 0;
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(x + 4, y + 58, 60, 6);
  // dunkler Torbogen
  ctx.fillStyle = 'rgba(40,30,25,0.35)'; ctx.fillRect(x + 14, y + 10, 36, 52);
  // Fallgitter
  ctx.save();
  ctx.beginPath(); ctx.rect(x + 14, y + 8, 36, 54); ctx.clip();
  const gy = y + 8 - open * 46;
  ctx.strokeStyle = flash ? '#ddd' : '#3d4249'; ctx.lineWidth = 4; ctx.lineCap = 'butt';
  ctx.beginPath();
  for (let i = 0; i < 4; i++) { const bx = x + 18.5 + i * 9; ctx.moveTo(bx, gy); ctx.lineTo(bx, gy + 50); }
  for (let j = 0; j < 3; j++) { const by = gy + 12 + j * 14; ctx.moveTo(x + 14, by); ctx.lineTo(x + 50, by); }
  ctx.stroke();
  ctx.fillStyle = flash ? '#ddd' : '#3d4249';
  for (let i = 0; i < 4; i++) { const bx = x + 18.5 + i * 9; ctx.beginPath(); ctx.moveTo(bx - 3, gy + 50); ctx.lineTo(bx, gy + 56); ctx.lineTo(bx + 3, gy + 50); ctx.fill(); }
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) { const bx = x + 17.5 + i * 9; ctx.moveTo(bx, gy); ctx.lineTo(bx, gy + 50); }
  ctx.stroke();
  ctx.restore();
  // Steinrahmen
  ctx.fillStyle = flash ? '#e8e8e8' : '#8f969e';
  rr(x + 2, y + 2, 13, 60, 4); ctx.fill();
  rr(x + 49, y + 2, 13, 60, 4); ctx.fill();
  ctx.fillStyle = flash ? '#fff' : '#a9b0b8'; rr(x + 2, y - 2, 60, 12, 4); ctx.fill();
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = flash ? '#f0f0f0' : '#9aa1a9'; rr(x + 4 + i * 20, y - 12, 16, 13, 3); ctx.fill();
    ctx.fillStyle = flash ? '#fff' : '#b9c0c7'; ctx.fillRect(x + 5 + i * 20, y - 11, 14, 4);
  }
  ctx.strokeStyle = '#6f757c'; ctx.lineWidth = 2;
  ctx.beginPath();
  for (const yy of [24, 42]) { ctx.moveTo(x + 3, y + yy); ctx.lineTo(x + 14, y + yy); ctx.moveTo(x + 50, y + yy); ctx.lineTo(x + 61, y + yy); }
  ctx.stroke();
  if (dmg > 0.5) {
    ctx.strokeStyle = '#333'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + 6, y + 6); ctx.lineTo(x + 11, y + 20); ctx.lineTo(x + 6, y + 34); ctx.stroke();
  }
}
function drawMoat(x, y, s) {
  const t = game ? game.t : 0;
  ctx.fillStyle = '#3f97d6'; ctx.fillRect(x, y, T, T);
  ctx.fillStyle = '#5bb0ea'; ctx.fillRect(x + 4, y + 4, T - 8, T - 8);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    const yy = y + 14 + i * 18;
    ctx.beginPath();
    for (let k = 0; k <= 4; k++) {
      const xx = x + 6 + k * 13;
      const wy = yy + Math.sin(t * 2.5 + k * 1.3 + i * 2 + x * 0.05) * 2.5;
      if (k) ctx.lineTo(xx, wy); else ctx.moveTo(xx, wy);
    }
    ctx.stroke();
  }
  // Ufer, wo kein Wasser weitergeht
  ctx.fillStyle = '#9c7a48';
  const c = s ? s.c : -9, r = s ? s.r : -9;
  if (!s || !isWaterTile(c, r - 1)) ctx.fillRect(x, y, T, 5);
  if (!s || !isWaterTile(c, r + 1)) ctx.fillRect(x, y + T - 5, T, 5);
  if (!s || !isWaterTile(c - 1, r)) ctx.fillRect(x, y, 5, T);
  if (!s || !isWaterTile(c + 1, r)) ctx.fillRect(x + T - 5, y, 5, T);
}
function drawBridge(x, y, s) {
  const prog = s ? s.prog : 0;
  const lift = Math.sin(prog * Math.PI / 2), L = 56 * Math.cos(prog * Math.PI / 2), H = 62 * lift;
  const hx = x + 8;
  // Brett (klappt an der Burgseite nach oben)
  ctx.fillStyle = '#a0703c';
  ctx.beginPath();
  ctx.moveTo(hx, y + 8); ctx.lineTo(hx + L, y + 8 - H); ctx.lineTo(hx + L, y + 56 - H); ctx.lineTo(hx, y + 56);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath();
  for (let i = 1; i < 4; i++) { const f = i / 4; ctx.moveTo(hx + L * f, y + 8 - H * f); ctx.lineTo(hx + L * f, y + 56 - H * f); }
  ctx.stroke();
  if (s && s.hurt > 0) { ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fill(); }
  // Pfosten und Ketten
  ctx.fillStyle = '#7a4f27';
  ctx.fillRect(x + 1, y - 26, 7, 38); ctx.fillRect(x + 1, y + 30, 7, 32);
  ctx.strokeStyle = '#555'; ctx.lineWidth = 2; ctx.setLineDash([3, 2]);
  ctx.beginPath(); ctx.moveTo(x + 5, y - 22); ctx.lineTo(hx + L, y + 10 - H); ctx.moveTo(x + 5, y + 32); ctx.lineTo(hx + L, y + 54 - H); ctx.stroke();
  ctx.setLineDash([]);
  // Kurbel
  const a = s ? s.crank : 0;
  ctx.fillStyle = '#5b3a1a'; circle(x + 5, y - 6, 8); ctx.fill();
  ctx.strokeStyle = '#d9b47c'; ctx.lineWidth = 2;
  ctx.beginPath();
  for (let k = 0; k < 4; k++) { ctx.moveTo(x + 5, y - 6); ctx.lineTo(x + 5 + Math.cos(a + k * Math.PI / 2) * 7, y - 6 + Math.sin(a + k * Math.PI / 2) * 7); }
  ctx.stroke();
  ctx.fillStyle = '#ffd23f'; circle(x + 5 + Math.cos(a) * 7, y - 6 + Math.sin(a) * 7, 2.5); ctx.fill();
}
function drawMudBlob(x, y, r, seed) {   // unregelmäßiger Matschfleck
  ctx.beginPath();
  for (let i = 0; i <= 10; i++) {
    const a = i / 10 * Math.PI * 2, rr2 = r * (0.8 + 0.25 * Math.sin(a * 3 + seed));
    const px = x + Math.cos(a) * rr2, py = y + Math.sin(a) * rr2 * 0.6;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath(); ctx.fill();
}
function drawMudPuddle(m) {
  const sc = Math.min(1, m.t * 4) * m.size;
  ctx.fillStyle = '#5a3a1c'; drawMudBlob(m.x, m.y, 32 * sc, m.seed);
  ctx.fillStyle = '#7a5230'; drawMudBlob(m.x - 2, m.y - 2, 25 * sc, m.seed + 2);
  ctx.fillStyle = 'rgba(255,255,255,0.25)'; ell(m.x - 7 * sc, m.y - 4 * sc, 5 * sc, 2 * sc); ctx.fill();
  const bub = (game.t * 0.7 + m.seed) % 2;
  if (bub < 0.5) { ctx.strokeStyle = '#a0744a'; ctx.lineWidth = 1.5; circle(m.x + 6 * sc, m.y - 1, 2 + bub * 6); ctx.stroke(); }
}
function drawMudTrap(x, y) {   // Matschfalle: ein großer, blubbernder Matschtopf im Boden
  ctx.fillStyle = '#4a2f16'; drawMudBlob(x + 32, y + 36, 30, 1);
  ctx.fillStyle = '#6b4423'; drawMudBlob(x + 31, y + 34, 24, 3);
  ctx.fillStyle = '#8b5e34'; drawMudBlob(x + 28, y + 31, 12, 5);
  const t = game ? game.t : 0;
  for (let i = 0; i < 3; i++) {
    const k = (t * 0.9 + i * 0.7) % 2;
    if (k < 0.6) { ctx.strokeStyle = '#b08458'; ctx.lineWidth = 1.5; circle(x + 18 + i * 12, y + 32 + (i % 2) * 6, 1.5 + k * 6); ctx.stroke(); }
  }
  ctx.fillStyle = 'rgba(255,255,255,0.3)'; ell(x + 22, y + 28, 5, 2); ctx.fill();
}
function drawMudOn(e) {   // Matsch auf dem Ritter: Helm, Gesicht (da sieht er nichts mehr) und Bauch
  const s = e.scale, x = e.x, y = e.y, d = e.dir || 1;
  ctx.fillStyle = '#6b4423';
  drawMudBlob(x + 2 * s * d, y - 40 * s, 16 * s, 1);
  drawMudBlob(x - 2 * s, y - 52 * s, 12 * s, 2);
  drawMudBlob(x + 4 * s * d, y - 20 * s, 11 * s, 3);
  ctx.fillStyle = '#8b5e34';
  drawMudBlob(x + 4 * s * d, y - 42 * s, 7 * s, 4);
  drawMudBlob(x - 6 * s, y - 14 * s, 6 * s, 5);
  // Tropfen
  for (let i = 0; i < 3; i++) {
    const k = (game.t * 1.3 + i * 0.5 + e.x * 0.01) % 1;
    ctx.fillStyle = '#6b4423'; circle(x + (i - 1) * 8 * s, y - 30 * s + k * 26 * s, 2.5 * s); ctx.fill();
  }
  if (e.muddy) {   // Fragezeichen: er sieht nichts
    txt('?', x + 18 * s, y - 70 * s + Math.sin(game.t * 4) * 3, 20, '#fff');
  }
}
function drawMudSword(swing, hx = 11, hy = -24) {   // Holzschwert voller Matsch, es tropft
  let a = -1.15;
  if (swing > 0) a = -2.3 + (1 - swing / 0.25) * 3.2;
  if (swing > 0) {
    ctx.strokeStyle = 'rgba(122,82,48,0.6)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(hx, hy, 36, -2.3, a); ctx.stroke();
  }
  ctx.save(); ctx.translate(hx, hy); ctx.rotate(a);
  ctx.fillStyle = '#6b4423'; ctx.fillRect(-7, -2, 8, 4);
  ctx.fillStyle = '#a07848'; ctx.beginPath(); ctx.moveTo(3, -3); ctx.lineTo(31, -3); ctx.lineTo(37, 0); ctx.lineTo(31, 3); ctx.lineTo(3, 3); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5a3a1c';
  for (const [bx, r] of [[12, 4.5], [21, 5.5], [30, 4.5]]) { circle(bx, 0, r); ctx.fill(); }
  ctx.fillStyle = '#8b5e34'; circle(20, -2, 2.5); ctx.fill();
  ctx.fillStyle = '#8a6d3b'; ctx.fillRect(0, -7, 3.5, 14);
  ctx.fillStyle = '#f6cfa6'; circle(-2, 0, 3.6); ctx.fill();
  ctx.restore();
}
function drawMudCounter() {   // Matsch-Anzeige unter dem Schwarzer-Ritter-Knopf
  if (game.mudDone || (game.state !== 'build' && game.state !== 'wave')) return;
  const x = 1062, y = 136, w = 208, h = 30;
  ctx.fillStyle = 'rgba(43,29,18,0.6)'; rr(x, y, w, h, 10); ctx.fill();
  ctx.strokeStyle = '#a0744a'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#5a3a1c'; drawMudBlob(x + 20, y + 17, 11, 1);
  ctx.fillStyle = '#8b5e34'; drawMudBlob(x + 19, y + 16, 6, 3);
  for (let i = 0; i < MUD_COST; i++) {
    ctx.fillStyle = i < game.mud ? '#8b5e34' : 'rgba(255,255,255,0.2)';
    circle(x + 44 + i * 18, y + h / 2, 6.5); ctx.fill();
  }
  txt(game.inv.mudtrap > 0 ? `Fallen: ${game.inv.mudtrap}` : 'Matsch', x + w - 10, y + h / 2, 14, '#f3dcc0', 'right', null);
}
function drawTrap(x, y, s) {
  const cx = x + 32, cy = y + 38;
  if (s && s.hp < s.max) {
    ctx.fillStyle = '#2e1f12'; ell(cx, cy, 25, 15); ctx.fill();
    ctx.fillStyle = '#120b05'; ell(cx, cy + 2, 18, 10); ctx.fill();
    ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 3;
    for (let i = 0; i < s.hp; i++) { ctx.beginPath(); ctx.moveTo(cx - 22, cy - 8 + i * 8); ctx.lineTo(cx + 22, cy - 4 + i * 8); ctx.stroke(); }
    return;
  }
  ctx.fillStyle = '#a8875a'; ell(cx, cy, 27, 16); ctx.fill();
  ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 24, cy - 6); ctx.lineTo(cx + 22, cy + 8);
  ctx.moveTo(cx - 20, cy + 9); ctx.lineTo(cx + 24, cy - 7);
  ctx.moveTo(cx - 6, cy - 14); ctx.lineTo(cx + 4, cy + 14);
  ctx.moveTo(cx - 26, cy + 1); ctx.lineTo(cx + 26, cy);
  ctx.stroke();
  ctx.fillStyle = '#6cbf4c';
  for (const [lx, ly] of [[-12, -4], [10, 4], [2, -9], [-4, 8], [16, -6]]) { ell(cx + lx, cy + ly, 5, 2.5, lx * 0.1); ctx.fill(); }
}
function drawMagnetStar(x, y, r, rot, active) {
  const t = game ? game.t : 0;
  if (active) {   // magnetische Wellen
    ctx.strokeStyle = 'rgba(120,200,255,0.7)'; ctx.lineWidth = 2;
    for (let i = 0; i < 2; i++) {
      const k = (t * 3 + i * 0.5) % 1;
      ctx.globalAlpha = 1 - k;
      circle(x, y, r + 4 + k * 18); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  star(0, 0, r + 2, '#8a6d1d');
  star(0, 0, r, '#ffd23f');
  star(-1, -1, r * 0.55, '#fff3a0');
  // Hufeisen-Magnet in der Mitte
  ctx.lineWidth = 3.5; ctx.lineCap = 'butt';
  ctx.strokeStyle = '#e0262f';
  ctx.beginPath(); ctx.arc(0, 1, 4.5, Math.PI, 0, true); ctx.stroke();
  ctx.strokeStyle = '#dfe6ee';
  ctx.beginPath(); ctx.moveTo(-4.5, 1); ctx.lineTo(-4.5, -3); ctx.moveTo(4.5, 1); ctx.lineTo(4.5, -3); ctx.stroke();
  ctx.restore();
}
function drawRopestar(x, y, s) {
  if (s && s.dir < 0) {   // gespiegelt: schießt nach links
    ctx.save(); ctx.translate(2 * x + 64, 0); ctx.scale(-1, 1);
    drawRopestarInner(x, y, s);
    ctx.restore();
  } else drawRopestarInner(x, y, s);
}
function drawRopestarInner(x, y, s) {
  const t = game ? game.t : 0;
  const sh = s ? s.shot : null;
  const ext = sh ? sh.ext : 0;
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ell(x + 32, y + 60, 26, 6); ctx.fill();
  // Sockel und Abschussrohr
  ctx.fillStyle = s && s.hurt > 0 ? '#ddd' : '#8a5a2b'; rr(x + 6, y + 46, 50, 14, 4); ctx.fill();
  ctx.fillStyle = '#9aa3ad'; rr(x + 18, y + 34, 32, 14, 5); ctx.fill();
  ctx.fillStyle = '#6f7a84'; ctx.fillRect(x + 46, y + 34, 5, 14);
  // Seilrolle
  ctx.fillStyle = '#a0703c'; circle(x + 28, y + 41, 7); ctx.fill();
  ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 1.5; circle(x + 28, y + 41, 4); ctx.stroke();
  // Knopf hinten
  const press = s && s.press > 0 ? 3 : 0;
  ctx.fillStyle = '#5b3a1a'; ctx.fillRect(x + 6, y + 30, 8, 18);
  ctx.fillStyle = '#7a1010'; ell(x + 10, y + 31, 7, 3.5); ctx.fill();
  ctx.fillStyle = '#e0262f'; ell(x + 10, y + 28 + press, 6, 3.5); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.6)'; ell(x + 8, y + 27 + press, 2.5, 1.2); ctx.fill();
  // Seil und Stern
  const sx = x + 56 + ext, sy = y + 40;
  if (ext > 0) {
    ctx.strokeStyle = '#c9a66b'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(x + 50, y + 41);
    ctx.quadraticCurveTo((x + 50 + sx) / 2, y + 41 + Math.min(14, ext * 0.04), sx - 10, sy);
    ctx.stroke();
  }
  // eingesammelte Waffen kleben am Stern
  if (sh) {
    sh.loot.forEach((l, i) => {
      const a = i * 2.1 + t * 2;
      ctx.save(); ctx.translate(sx + Math.cos(a) * 18, sy + Math.sin(a) * 14); ctx.rotate(a); ctx.scale(0.6, 0.6);
      if (l === 'bow') { ctx.strokeStyle = '#3d2a18'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 9, -1.3, 1.3); ctx.stroke(); }
      else if (l === 'shield') drawShield(0, 0, 1, '#2b1d12');
      else if (l.armor) {
        ctx.fillStyle = '#aeb6bf'; rr(-9, -10, 18, 20, 6); ctx.fill();
        ctx.fillStyle = l.armor; rr(-8, -9, 16, 17, 5); ctx.fill();
        ctx.fillStyle = '#9aa3ad'; ctx.beginPath(); ctx.arc(0, -13, 8, Math.PI, 0); ctx.fill();
      } else if (l.horse) { ctx.scale(0.55, 0.55); ctx.translate(0, 14); drawHorse(0, false, l.horse, '#c0392b'); }
      else if (l.cheetah) { ctx.scale(0.55, 0.55); ctx.translate(0, 14); drawCheetah(0, false, '#c0392b'); }
      else if (l === 'undies') {
        ctx.fillStyle = '#fafafa'; rr(-8, -9, 16, 18, 5); ctx.fill();
        ctx.fillStyle = '#e74c3c'; for (const [dx, dy] of [[-3, -4], [3, -1], [-2, 4]]) { circle(dx, dy, 1.8); ctx.fill(); }
      }
      else drawSword(l, 0, 0, 0, false);
      ctx.restore();
    });
  }
  drawMagnetStar(sx, sy, 15, sh ? t * 12 : Math.sin(t * 2) * 0.15, !!sh);
}
function drawWobble(x, y, s) {
  const t = game ? game.t : 0;
  const phase = t * 7 + (s ? s.c * 1.7 + s.r : 0);
  const bob = Math.sin(phase * 2) * 4;
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ell(x + 32, y + 60, 18, 5); ctx.fill();
  ctx.fillStyle = s && s.hurt > 0 ? '#ddd' : '#8a5a2b'; rr(x + 18, y + 48, 28, 12, 3); ctx.fill();
  ctx.strokeStyle = '#9aa3ad'; ctx.lineWidth = 3;
  const top = y + 26 + bob;
  ctx.beginPath(); ctx.moveTo(x + 32, y + 48);
  for (let i = 1; i <= 6; i++) ctx.lineTo(x + 32 + (i % 2 ? 7 : -7), y + 48 - (y + 48 - top) * i / 6);
  ctx.stroke();
  ctx.save();
  ctx.translate(x + 32, top);
  ctx.rotate(0.3 + Math.sin(phase) * 1.0);    // wippt nach vorne und nach oben
  drawSword(s ? wobbleLevel() : 2, 0, 0, 0, false);
  ctx.restore();
  ctx.fillStyle = '#6b4423'; circle(x + 32, top, 4); ctx.fill();
}

function drawKeep(s) {
  const x = s.c * T, y = s.r * T;
  const flash = s.hurt > 0;
  ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(x + 10, y + 120, 120, 10);
  ctx.fillStyle = flash ? '#ddd' : '#8f969e'; rr(x + 6, y + 4, 116, 124, 6); ctx.fill();
  ctx.fillStyle = flash ? '#eee' : '#a9b0b8'; rr(x + 6, y + 4, 116, 12, 5); ctx.fill();
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = '#9aa1a9'; rr(x + 8 + i * 23, y - 10, 18, 18, 3); ctx.fill();
    ctx.fillStyle = '#b9c0c7'; ctx.fillRect(x + 9 + i * 23, y - 9, 16, 4);
  }
  ctx.strokeStyle = '#6f757c'; ctx.lineWidth = 2;
  ctx.beginPath();
  for (let row = 0; row < 7; row++) {
    const yy = y + 18 + row * 16;
    ctx.moveTo(x + 8, yy); ctx.lineTo(x + 120, yy);
    for (let bx = (row % 2 ? 16 : 30); bx < 116; bx += 28) { ctx.moveTo(x + bx, yy); ctx.lineTo(x + bx, yy + 16); }
  }
  ctx.stroke();
  // Fenster
  ctx.fillStyle = '#3b2a1a';
  ctx.beginPath(); ctx.moveTo(x + 56, y + 56); ctx.lineTo(x + 56, y + 40); ctx.arc(x + 64, y + 40, 8, Math.PI, 0); ctx.lineTo(x + 72, y + 56); ctx.closePath(); ctx.fill();
  // Tor
  ctx.fillStyle = '#7a4a22';
  ctx.beginPath(); ctx.moveTo(x + 46, y + 128); ctx.lineTo(x + 46, y + 98); ctx.arc(x + 64, y + 98, 18, Math.PI, 0); ctx.lineTo(x + 82, y + 128); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#5b3a1a'; ctx.lineWidth = 2;
  ctx.beginPath(); for (const bx of [55, 64, 73]) { ctx.moveTo(x + bx, y + 84); ctx.lineTo(x + bx, y + 128); } ctx.stroke();
  ctx.fillStyle = '#ffd23f'; circle(x + 76, y + 110, 2.5); ctx.fill();
  // Fahne
  ctx.strokeStyle = '#5b3a1a'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x + 64, y - 8); ctx.lineTo(x + 64, y - 66); ctx.stroke();
  const t = game ? game.t : performance.now() / 1000;
  const w1 = Math.sin(t * 4) * 4, w2 = Math.sin(t * 4 + 1.5) * 4;
  ctx.fillStyle = '#3a7bd5';
  ctx.beginPath(); ctx.moveTo(x + 66, y - 66); ctx.quadraticCurveTo(x + 82, y - 70 + w1, x + 100, y - 64 + w2); ctx.lineTo(x + 100, y - 54 + w2);
  ctx.quadraticCurveTo(x + 82, y - 60 + w1, x + 66, y - 56); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#3cb04a';
  ctx.beginPath(); ctx.moveTo(x + 66, y - 56); ctx.quadraticCurveTo(x + 82, y - 60 + w1, x + 100, y - 54 + w2); ctx.lineTo(x + 100, y - 44 + w2);
  ctx.quadraticCurveTo(x + 82, y - 50 + w1, x + 66, y - 46); ctx.closePath(); ctx.fill();
  star(x + 82, y - 56 + w1 * 0.7, 5, '#ffd23f');
}
function drawBell() {
  const x = BELL.c * T, y = BELL.r * T;
  if (game.state === 'build') {
    const a = 0.45 + 0.4 * Math.sin(game.t * 5);
    ctx.fillStyle = `rgba(255, 230, 80, ${a * 0.35})`;
    circle(x + 32, y + 36, 40); ctx.fill();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ell(x + 32, y + 62, 28, 5); ctx.fill();
  ctx.strokeStyle = '#7a4f27'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x + 10, y + 62); ctx.lineTo(x + 10, y + 6); ctx.moveTo(x + 54, y + 62); ctx.lineTo(x + 54, y + 6); ctx.stroke();
  ctx.fillStyle = '#9b6b3a'; rr(x + 4, y + 2, 56, 9, 3); ctx.fill();
  const sw = Math.sin(game.t * 12) * game.bell.swing * 0.6;
  ctx.save();
  ctx.translate(x + 32, y + 10);
  ctx.rotate(sw);
  ctx.strokeStyle = '#5b3a1a'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 8); ctx.stroke();
  ctx.fillStyle = '#f2c14e'; ctx.strokeStyle = '#a8791a'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-12, 30); ctx.quadraticCurveTo(-13, 8, 0, 8); ctx.quadraticCurveTo(13, 8, 12, 30); ctx.lineTo(16, 35); ctx.lineTo(-16, 35); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#fff3c4'; ctx.fillRect(-7, 14, 3, 12);
  ctx.fillStyle = '#a8791a'; circle(sw * -8, 37, 3.5); ctx.fill();
  ctx.restore();
  if (game.state === 'build') txt('Glocke: Los!', x + 32, y + 76, 14, '#fff');
}
function drawStructHp(s) {
  if (UNBREAKABLE.has(s.type) || s.type === 'keep' || s.type === 'moat' || s.type === 'trap' || s.hp >= s.max) return;
  const x = s.c * T + 8, y = s.r * T - (s.type === 'tower' ? 78 : s.flag ? 54 : 14), w = 48;
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x - 1, y - 1, w + 2, 7);
  const f = Math.max(0, s.hp / s.max);
  ctx.fillStyle = f > 0.5 ? '#6ad15a' : f > 0.25 ? '#ffd23f' : '#ff5a5a';
  ctx.fillRect(x, y, w * f, 5);
}
function drawStruct(s) {
  if (s.type === 'keep') { drawKeep(s); return; }
  const x = s.c * T, y = s.r * T;
  ctx.save();
  if (s.pop > 0) {
    const k = 1 + s.pop * 0.8;
    ctx.translate(x + 32, y + 64); ctx.scale(k, 2 - k); ctx.translate(-x - 32, -y - 64);
  }
  if (s.type === 'wall') drawWall(x, y, s);
  else if (s.type === 'gold' || s.type === 'silver') { drawWall(x, y, s, s.type); drawShiny(x, y, s.type, s); }
  else if (s.type === 'redcat') drawRedcat(x, y, s);
  else if (s.type === 'tower') drawTower(x, y, s);
  else if (s.type === 'gate') drawGate(x, y, s);
  else if (s.type === 'catwall') drawCatwall(x, y, s);
  else if (s.type === 'catapult') drawCatapult(x, y, s);
  else if (s.type === 'dblcat') drawDoubleCatapult(x, y, s);
  else if (s.type === 'sling') drawSling(x, y, s);
  else if (s.type === 'crossbow') drawCrossbowTower(x, y, s);
  else if (s.type === 'moat') drawMoat(x, y, s);
  else if (s.type === 'bridge') drawBridge(x, y, s);
  else if (s.type === 'trap') drawTrap(x, y, s);
  else if (s.type === 'mudtrap') drawMudTrap(x, y);
  else if (s.type === 'wobble') drawWobble(x, y, s);
  else drawRopestar(x, y, s);
  if (s.net) drawNet(x, y, s);
  if (s.flag) { const f = flagPole(s); drawFlag(f.x, f.base, f.top, s.flag, s.flagT * 1.5, game.t + s.c * 0.7 + s.r * 0.3); }
  ctx.restore();
}
function drawBag(b) {
  const bob = Math.sin(b.t * 4) * 2;
  const sc = Math.min(1, b.t * 5);
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.scale(sc, sc);
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ell(0, 0, 12, 4); ctx.fill();
  ctx.fillStyle = '#b07a3c';
  ell(0, -11 + bob, 13, 11); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-6, -20 + bob); ctx.lineTo(-9, -29 + bob); ctx.lineTo(0, -25 + bob); ctx.lineTo(9, -29 + bob); ctx.lineTo(6, -20 + bob); ctx.fill();
  ctx.fillStyle = '#6b4423'; ctx.fillRect(-7, -22 + bob, 14, 3);
  ctx.fillStyle = '#ffd23f'; circle(0, -10 + bob, 5.5); ctx.fill();
  ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 1.5; ctx.stroke();
  if (Math.sin(b.t * 3) > 0.9) star(8, -24 + bob, 4, '#fff');
  ctx.restore();
}

function drawShots() {
  for (const s of game.shots) {
    if (s.kind === 'boulder') {
      const p = Math.min(1, s.t / s.dur);
      const x = s.sx + (s.tx - s.sx) * p, gy = s.sy + (s.ty - s.sy) * p;
      const h = Math.sin(p * Math.PI) * s.peak + (s.h0 || 30) * (1 - p);
      ctx.fillStyle = 'rgba(0,0,0,0.2)'; ell(x, gy, 9, 3); ctx.fill();
      if (s.fire) {   // Feuerball
        ctx.fillStyle = 'rgba(0,0,0,0.2)'; ell(x, gy, 10, 3); ctx.fill();
        ctx.fillStyle = 'rgba(255,90,30,0.45)'; circle(x, gy - h, 14); ctx.fill();
        ctx.fillStyle = '#ff7a1a'; circle(x, gy - h, 10); ctx.fill();
        ctx.fillStyle = '#ffd23f'; circle(x - 2, gy - h - 2, 5.5); ctx.fill();
        ctx.fillStyle = '#fff6c0'; circle(x - 3, gy - h - 3, 2.2); ctx.fill();
      } else if (s.big) {   // großer Stein mit Rissen
        ctx.fillStyle = 'rgba(0,0,0,0.2)'; ell(x, gy, 14, 4); ctx.fill();
        ctx.fillStyle = '#7d828a'; circle(x, gy - h, 14); ctx.fill();
        ctx.fillStyle = '#a3a8ae'; circle(x - 4, gy - h - 5, 5); ctx.fill();
        ctx.strokeStyle = '#4d5258'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(x - 6, gy - h + 4); ctx.lineTo(x + 1, gy - h - 1); ctx.lineTo(x + 8, gy - h + 6); ctx.stroke();
      } else if (s.ball) {
        ctx.fillStyle = '#26262c'; circle(x, gy - h, 7.5); ctx.fill();
        ctx.fillStyle = '#6a6a75'; circle(x - 2.5, gy - h - 2.5, 2.3); ctx.fill();
      } else {
        ctx.fillStyle = '#8d8d8d'; circle(x, gy - h, 9); ctx.fill();
        ctx.fillStyle = '#b3b3b3'; circle(x - 3, gy - h - 3, 3); ctx.fill();
      }
    } else if (s.kind === 'mudball') {
      ctx.fillStyle = 'rgba(0,0,0,0.18)'; ell(s.x, s.y, 7, 2.5); ctx.fill();
      ctx.fillStyle = '#6b4423'; circle(s.x, s.y - s.h, 8); ctx.fill();
      ctx.fillStyle = '#8b5e34'; circle(s.x - 2, s.y - s.h - 2, 4); ctx.fill();
      ctx.fillStyle = '#5a3a1c'; circle(s.x - s.vx * 0.02, s.y - s.h - s.vy * 0.02, 4); ctx.fill();
    } else if (s.kind === 'shard') {
      ctx.fillStyle = 'rgba(0,0,0,0.18)'; ell(s.x, s.y, 3, 1.2); ctx.fill();
      ctx.fillStyle = '#8d9299'; circle(s.x, s.y - s.h, 3.4); ctx.fill();
      ctx.fillStyle = '#c2c6cb'; circle(s.x - 1, s.y - s.h - 1, 1.2); ctx.fill();
    } else {
      const a = Math.atan2(s.vy, s.vx);
      ctx.save();
      ctx.translate(s.x, s.y - s.h);
      ctx.rotate(a);
      if (s.giant) {
        ctx.scale(s.size, s.size);
        ctx.shadowColor = '#ffd23f'; ctx.shadowBlur = 8;
      }
      ctx.fillStyle = s.giant ? '#c99a2e' : s.kind === 'bolt' ? '#5b3a1a' : '#3d2a18';
      ctx.fillRect(-10, -1.5, 18, 3);
      ctx.fillStyle = s.giant ? '#ffe680' : '#ccc';
      ctx.beginPath(); ctx.moveTo(8, -3.5); ctx.lineTo(14, 0); ctx.lineTo(8, 3.5); ctx.fill();
      ctx.fillStyle = s.giant ? '#ffd23f' : s.kind === 'bolt' ? '#3a7bd5' : '#d64545';
      ctx.fillRect(-11, -3, 4, 6);
      ctx.restore();
    }
  }
}
function drawParticles() {
  for (const p of game.parts) {
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.max * 1.5));
    if (p.kind === 'star') star(p.x, p.y, p.size, p.color);
    else if (p.kind === 'confetti') {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); ctx.restore();
    } else { ctx.fillStyle = p.color; circle(p.x, p.y, p.size / 2); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
}
function drawFloaters(screen) {
  for (const f of game.floaters) {
    if (!!f.screen !== screen) continue;
    ctx.globalAlpha = Math.min(1, f.t * 2);
    txt(f.text, f.x, f.y, screen ? f.size : f.size / Math.max(VIEW, 0.8), f.color);
  }
  ctx.globalAlpha = 1;
}

function drawWorld() {
  ctx.save();
  ctx.translate(0, TOP);
  ctx.beginPath(); ctx.rect(0, 0, W, H - TOP); ctx.clip();
  ctx.scale(VIEW, VIEW);   // in der Mitte-Spielart ist das Feld größer und wird kleiner gezeichnet
  if (!bgCanvas) makeBackground();
  ctx.drawImage(bgCanvas, 0, 0);
  if (game.state === 'build') {
    ctx.fillStyle = `rgba(255,255,255,${0.06 + 0.04 * Math.sin(game.t * 3)})`;
    ctx.fillRect(CASTLE_C0 * T, CASTLE_R0 * T, (CASTLE_C1 - CASTLE_C0) * T, (CASTLE_R1 - CASTLE_R0) * T);
  }
  // Bauvorschau
  if (game.state === 'build' || game.state === 'wave') {
    for (const p of game.players) {
      if (p.ko > 0) continue;
      const c = Math.floor(p.x / T), r = Math.floor(p.y / T);
      const item = ITEMS[p.sel];
      if (item === 'net') {
        const ns = netTarget(p);
        if (!ns) continue;
        ctx.globalAlpha = game.inv.net > 0 ? 0.5 : 0.2;
        drawNet(ns.c * T, ns.r * T, { type: ns.type, netHit: 0 });
        ctx.globalAlpha = 1;
        ctx.strokeStyle = p.color; ctx.lineWidth = 3; ctx.setLineDash([8, 6]);
        ctx.strokeRect(ns.c * T + 3, ns.r * T + 3, T - 6, T - 6);
        ctx.setLineDash([]);
        continue;
      }
      if (item === 'flag') {
        const fs = flagTarget(p);
        if (!fs) continue;
        const f = flagPole(fs);
        ctx.globalAlpha = game.inv.flag > 0 ? 0.5 : 0.2;
        drawFlag(f.x, f.base, f.top, FLAG_COLORS[game.flagN % FLAG_COLORS.length], 1, game.t);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = p.color; ctx.lineWidth = 3; ctx.setLineDash([8, 6]);
        ctx.strokeRect(fs.c * T + 3, fs.r * T + 3, T - 6, T - 6);
        ctx.setLineDash([]);
        continue;
      }
      if (!canBuildAt(c, r, item)) continue;
      ctx.globalAlpha = game.inv[item] > 0 ? 0.35 : 0.15;
      if (item === 'tower') drawTower(c * T, r * T, null); else drawItemIcon(item, c * T, r * T);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = p.color; ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(c * T + 3, r * T + 3, T - 6, T - 6);
      ctx.setLineDash([]);
    }
  }
  // flache Bodenteile (Wasser, Fallen) liegen unter allem
  for (const s of game.structs) {
    if (s.type === 'moat' || s.type === 'trap' || s.type === 'mudtrap') drawStruct(s);
  }
  for (const m of game.muds) drawMudPuddle(m);
  for (const s of game.structs) {
    if (s.type === 'moat' || s.type === 'trap' || s.type === 'mudtrap') continue;
    else if (s.type === 'bridge') drawMoat(s.c * T, s.r * T, s);
  }
  const list = [];
  for (const s of game.structs) {
    if (s.type === 'moat' || s.type === 'trap' || s.type === 'mudtrap') continue;
    list.push({ y: s.type === 'keep' ? (s.r + 2) * T - 12 : s.type === 'bridge' && s.prog < 0.5 ? s.r * T : s.r * T + 10, f: () => drawStruct(s) });
  }
  for (const a of game.allies) list.push({ y: a.y, f: () => drawAlly(a) });
  list.push({ y: BELL.r * T + 10, f: drawBell });
  for (const b of game.bags) list.push({ y: b.y, f: () => drawBag(b) });
  for (const sw of game.swords) list.push({ y: sw.y, f: () => drawGroundSword(sw) });
  for (const h of game.horses) list.push({ y: h.y, f: () => drawGroundHorse(h) });
  for (const p of game.players) list.push({ y: p.y, f: () => drawPlayer(p) });
  for (const e of game.enemies) list.push({ y: e.y, f: () => drawEnemy(e) });
  list.sort((a, b) => a.y - b.y);
  for (const d of list) d.f();
  for (const s of game.structs) drawStructHp(s);
  drawShots();
  drawParticles();
  drawFloaters(false);
  ctx.restore();
  drawBossButton();
}

function drawHUD() {
  const g = ctx.createLinearGradient(0, 0, 0, TOP);
  g.addColorStop(0, '#8a5a2b'); g.addColorStop(1, '#6b4423');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, TOP);
  ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, 27); ctx.lineTo(W, 27); ctx.moveTo(0, 53); ctx.lineTo(W, 53); ctx.stroke();
  ctx.fillStyle = '#3d2a18'; ctx.fillRect(0, TOP - 4, W, 4);

  drawPlayerPanel(game.players[0], 10);
  if (game.players[1]) drawPlayerPanel(game.players[1], W - 232);

  // Burg
  ctx.save(); ctx.translate(262, 18); ctx.scale(0.3, 0.3); drawHeart(0, 0, '#ff4d6d'); ctx.restore();
  txt('Burg', 300, 22, 18, '#fff', 'left');
  const k = game.keep, f = k.hp / k.max;
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; rr(258, 38, 184, 22, 8); ctx.fill();
  ctx.fillStyle = f > 0.5 ? '#6ad15a' : f > 0.25 ? '#ffd23f' : '#ff5a5a';
  rr(261, 41, Math.max(10, 178 * f), 16, 6); ctx.fill();
  txt(`${Math.ceil(k.hp)} / ${k.max}`, 350, 49, 14, '#fff');

  // Taler
  drawBag({ x: 482, y: 60, t: 1 });
  txt(`${game.coins}`, 502, 42, 30, '#ffd23f', 'left');
  txt('Taler', 502, 66, 12, '#fff', 'left');

  // Vorrat
  ITEMS.forEach((item, i) => {
    const x = 578 + i * SLOT_STEP, sw = SLOT_STEP - 2;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; rr(x, 6, sw, 68, 6); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.rect(x, 6, sw, 50); ctx.clip();
    ctx.translate(x + 0.5, 25); ctx.scale(0.33, 0.33); drawItemIcon(item, 0, 4); ctx.restore();
    txt(`${game.inv[item]}`, x + sw / 2, 63, 13, game.inv[item] > 0 ? '#fff' : '#ff9a9a');
  });

  // Welle
  txt(`Welle ${Math.min(game.waveIdx + 1, WAVES.length)}/${WAVES.length}`, 442, 22, 15, '#fff', 'right');
  const phase = { build: 'Bauzeit', wave: 'Kampf!', market: 'Markt', over: '', win: 'Gewonnen!' }[game.state];
  txt(phase, 350, 71, 13, game.state === 'wave' ? '#ff9a9a' : '#b8ffb0');
}
function drawHeart(x, y, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y + 30);
  ctx.bezierCurveTo(x - 60, y - 10, x - 25, y - 50, x, y - 20);
  ctx.bezierCurveTo(x + 25, y - 50, x + 60, y - 10, x, y + 30);
  ctx.fill();
}
function drawPlayerPanel(p, x) {
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; rr(x, 6, 222, 68, 12); ctx.fill();
  ctx.strokeStyle = p.color; ctx.lineWidth = 3; ctx.stroke();
  ctx.save();
  ctx.beginPath(); ctx.rect(x, 6, 60, 68); ctx.clip();
  drawKnight(x + 30, 118, { tunic: p.color, plume: p.plume, dir: 1, walk: 0, sword: p.sword, shield: p.shield, emblem: p.color, scale: 1.3 });
  ctx.restore();
  txt(p.name, x + 66, 20, 16, '#fff', 'left');
  const f = p.ko > 0 ? 0 : p.hp / p.max;
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; rr(x + 66, 32, 146, 12, 5); ctx.fill();
  ctx.fillStyle = f > 0.5 ? '#6ad15a' : f > 0.25 ? '#ffd23f' : '#ff5a5a';
  if (game.infinite) { ctx.fillStyle = '#6ad15a'; rr(x + 68, 34, 142, 8, 4); ctx.fill(); txt('∞', x + 139, 37, 22, '#fff'); }
  else if (f > 0) { rr(x + 68, 34, Math.max(6, 142 * f), 8, 4); ctx.fill(); }
  ctx.save(); ctx.translate(x + 76, 64); ctx.rotate(-0.8); ctx.scale(0.8, 0.8);
  if (p.mudSword) drawMudSword(0, 0, -10); else drawSword(p.sword, 0, -10, 0);
  ctx.restore();
  drawShield(x + 104, 60, p.shield, p.color);
  if (p.horse) { ctx.save(); ctx.translate(x + 134, 72); ctx.scale(0.42, 0.42); if (p.cheetah) drawCheetah(0, false, p.color); else drawHorse(0, false, p.id ? '#e8e0d0' : '#8b5a2b', p.color); ctx.restore(); }
  if (p.swordLen > 1) txt(`x${p.swordLen}`, x + 92, 46, 13, '#ffd23f', 'center');
  if (p.ko > 0) txt('ruht sich aus...', x + 180, 61, 11, '#ffe14d', 'center');
}

function drawTouch() {
  if (!touchMode || game.paused || (game.state !== 'build' && game.state !== 'wave')) return;
  const two = !game.single;
  for (const pad of touchPads()) {
    const col = pad.id ? '#3cb04a' : '#3a7bd5';
    const stick = [...touches.values()].find((t) => t.kind === 'stick' && t.pad === pad.id);
    // Joystick
    const ox = stick ? stick.ox : pad.home.x, oy = stick ? stick.oy : pad.home.y;
    ctx.globalAlpha = stick ? 0.75 : 0.35;
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; circle(ox, oy, STICK_R); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      ctx.save(); ctx.translate(ox + Math.cos(a) * 44, oy + Math.sin(a) * 44); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-4, -7); ctx.lineTo(-4, 7); ctx.fill(); ctx.restore();
    }
    const kx = stick ? stick.x : ox, ky = stick ? stick.y : oy;
    ctx.fillStyle = col; circle(kx, ky, 26); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; circle(kx - 7, ky - 7, 8); ctx.fill();
    if (!stick) { ctx.globalAlpha = 0.8; txt(two ? (pad.id ? 'Grün: hier wischen' : 'Blau: hier wischen') : 'Hier wischen = laufen', ox, oy - 78, 16, '#fff'); }
    ctx.globalAlpha = 1;
    // Knöpfe
    for (const b of pad.btns) {
      const down = [...touches.values()].some((t) => t.kind === 'btn' && t.b === b);
      ctx.globalAlpha = down ? 0.95 : 0.6;
      ctx.fillStyle = down ? col : 'rgba(43,29,18,0.45)'; circle(b.x, b.y, b.r); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 5; ctx.stroke();
      ctx.save(); ctx.translate(b.x, b.y - 8);
      if (b.k === 'action') {
        if (game.state === 'build') { ctx.scale(0.55, 0.55); drawItemIcon(ITEMS[game.players[pad.id] ? game.players[pad.id].sel : 0], -32, -36); }
        else { ctx.scale(1.4, 1.4); ctx.rotate(0.5); drawSword(3, 0, -14, 0, false); }
      } else { ctx.scale(0.42, 0.42); drawWall(-32, -36, null); }
      ctx.restore();
      ctx.globalAlpha = 1;
      txt(b.k === 'build' ? 'Bauen' : game.state === 'build' ? 'Wechseln' : 'Schwert', b.x, b.y + b.r * 0.55, b.r > 55 ? 17 : 15, '#fff');
    }
  }
}
function drawHints() {
  let s;
  if (game.state === 'build') s = 'Bauen: E / Shift rechts  •  Bauteil wechseln: Leertaste / Enter  •  Falle, Wackelschwert & Seilstern auch draußen  •  Fertig? Zur Glocke!';
  else if (game.state === 'wave') s = 'Schwert: Leertaste / Enter (am Katapult: schießen, an Zugbrücke & Seilstern: drücken)  •  Bauen & reparieren: E / Shift rechts';
  else return;
  if (touchMode) return;
  if (touchMode) s = game.state === 'build'
    ? 'Bauen-Knopf: bauen  •  Wechseln-Knopf oder oben antippen: anderes Bauteil  •  Fertig? Zur Glocke laufen und Wechseln drücken!'
    : 'Schwert-Knopf: hauen (am Katapult: schießen, an Zugbrücke & Seilstern: drücken)  •  Bauen-Knopf halten: reparieren';
  else if (game.single) s = s.replace(/ \/ Shift rechts/g, '').replace(/ \/ Enter/g, '');
  ctx.fillStyle = 'rgba(43,29,18,0.7)';
  ctx.fillRect(0, H - 26, W, 26);
  txt(s, W / 2, H - 13, 14, '#fff3c4', 'center', null);
}

function drawBanner() {
  const b = game.banner;
  if (!b) return;
  const age = b.max - b.t;
  const a = Math.min(1, age * 4, b.t * 2);
  const sc = 0.7 + 0.3 * Math.min(1, age * 5);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(W / 2, 250);
  ctx.scale(sc, sc);
  ctx.fillStyle = 'rgba(43,29,18,0.75)';
  rr(-380, -60, 760, b.sub ? 130 : 100, 24); ctx.fill();
  ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 4; ctx.stroke();
  txt(b.text, 0, -12, 56, '#ffd23f');
  if (b.sub) txt(b.sub, 0, 44, 24, '#fff');
  ctx.restore();
}

function drawMarket() {
  ctx.fillStyle = 'rgba(43,29,18,0.82)';
  ctx.fillRect(0, 0, W, H);
  txt('Markt', W / 2, 46, 48, '#ffd23f');
  txt('Was wollt ihr kaufen?', W / 2, 90, 22, '#fff');
  drawBag({ x: W / 2 - 50, y: 152, t: 1 });
  txt(`${game.coins} Taler`, W / 2 - 30, 136, 26, '#ffd23f', 'left');
  const m = game.market;
  SHOP.forEach((item, i) => {
    const { x, y } = cardPos(i);
    ctx.fillStyle = item.id === 'go' ? '#d6f5c9' : '#f3e3bd';
    rr(x, y, CARD.w, CARD.h, 16); ctx.fill();
    ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 4; ctx.stroke();
    ctx.save(); ctx.translate(x + CARD.w / 2, y + 56); ctx.scale(0.62, 0.62); drawShopIcon(item.id, 0, 0); ctx.restore();
    txt(item.name, x + CARD.w / 2, y + 100, 15, '#2b1d12', 'center', null);
    if (item.id === 'go') {
      game.players.forEach((p, j) => {
        const px = x + CARD.w / 2 + (game.players.length > 1 ? (j ? 48 : -48) : 0);
        txt(m.ready[p.id] ? `${p.id ? 'Grün' : 'Blau'}: bereit!` : `${p.id ? 'Grün' : 'Blau'}: ...`, px, y + 136, 14, p.color, 'center', '#fff');
      });
    } else if (item.per) {
      game.players.forEach((p, j) => {
        const price = item.price(p);
        const two = game.players.length > 1;
        const label = price === null ? 'hast du' : `${price} Taler`;
        txt(`${p.id ? 'Grün' : 'Blau'}: ${label}`, x + CARD.w / 2, y + (two ? (j ? 134 : 119) : 136), two ? 13 : 15, price !== null && price > game.coins ? '#c0392b' : p.color, 'center', '#fff');
      });
    } else {
      const price = item.price();
      txt(price === null ? (item.locked && item.locked() ? 'ab Welle 5' : '—') : `${price} Taler`, x + CARD.w / 2, y + 136, 18, price !== null && price > game.coins ? '#c0392b' : '#8a5a2b', 'center', null);
    }
  });
  game.players.forEach((p) => {
    const { x, y } = cardPos(m.cur[p.id]);
    const inset = p.id === 1 ? 8 : -4;
    ctx.strokeStyle = p.color; ctx.lineWidth = 6;
    rr(x + inset, y + inset, CARD.w - inset * 2, CARD.h - inset * 2, 16 - inset / 2); ctx.stroke();
    txt(p.id ? 'Grün' : 'Blau', x + (p.id ? CARD.w - 34 : 34), y + (p.id ? 24 : 12), 16, '#fff', 'center', p.color);
  });
  if (touchMode) {   // zwei Ritter: Karten mit Blau/Grün-Preisen teilen sich in zwei Hälften
    if (!game.single) SHOP.forEach((item, i) => {
      if (!item.per && item.id !== 'go') return;
      const c = cardPos(i);
      ctx.strokeStyle = 'rgba(43,29,18,0.25)'; ctx.lineWidth = 2; ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.moveTo(c.x + CARD.w / 2, c.y + 8); ctx.lineTo(c.x + CARD.w / 2, c.y + CARD.h - 8); ctx.stroke();
      ctx.setLineDash([]);
    });
  }
  if (touchMode) txt(game.single ? 'Tippe auf eine Karte zum Kaufen  •  Fertig? „Weiter!" antippen'
    : 'Karte antippen: linke Hälfte = Blau, rechte Hälfte = Grün  •  Fertig? Beide tippen auf „Weiter!"', W / 2, 700, 18, '#fff3c4', 'center', null);
  else txt(game.single
    ? 'Auswählen: Pfeiltasten / WASD  •  Kaufen: Leertaste / Enter  •  Wenn ihr fertig seid: „Weiter!" wählen'
    : 'Blau: WASD + Leertaste   •   Grün: Pfeiltasten + Enter   •   Fertig? Beide „Weiter!" wählen', W / 2, 700, 18, '#fff3c4', 'center', null);
  drawFloaters(true);
}
function drawPadlock(x, y) {
  ctx.strokeStyle = '#5b5f66'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y - 6, 6, Math.PI, 0); ctx.stroke();
  ctx.fillStyle = '#ffd23f'; rr(x - 9, y - 6, 18, 14, 3); ctx.fill();
  ctx.fillStyle = '#5b3a1a'; circle(x, y, 2.2); ctx.fill();
}
function drawShopIcon(id, cx, cy) {
  ctx.save();
  ctx.translate(cx, cy);
  if (id === 'sword') {
    ctx.save(); ctx.translate(-40, 34); ctx.scale(2, 2); drawSword(3, 0, 0, 0, false); ctx.restore();
    ctx.save(); ctx.translate(-8, 38); ctx.scale(2, 2); drawSword(4, 0, 0, 0, false); ctx.restore();
  } else if (id === 'shield') {
    ctx.save(); ctx.translate(-26, 0); ctx.scale(2.6, 2.6); drawShield(0, 0, 2, '#3a7bd5'); ctx.restore();
    ctx.save(); ctx.translate(30, 0); ctx.scale(2.6, 2.6); drawShield(0, 0, 3, '#3cb04a'); ctx.restore();
  } else if (id === 'horse') {
    ctx.save(); ctx.translate(-6, 44); ctx.scale(1.6, 1.6); drawHorse(0, false, '#8b5a2b', '#ffd23f'); ctx.restore();
  } else if (id === 'cheetah') {
    ctx.save(); ctx.translate(-4, 44); ctx.scale(1.6, 1.6); drawCheetah(0, false, '#ffd23f'); ctx.restore();
  } else if (id === 'blocks') {
    ctx.save(); ctx.scale(0.9, 0.9);
    drawWall(-64, -30, null); drawWall(0, -30, null); drawWall(-32, -78, null);
    ctx.restore();
  } else if (id === 'tower') {
    ctx.save(); ctx.scale(0.78, 0.78); drawTower(-32, -16, null); ctx.restore();
  } else if (id === 'gate') {
    ctx.save(); ctx.scale(1.4, 1.4); drawGate(-32, -36, null); ctx.restore();
  } else if (id === 'gold' || id === 'silver') {
    ctx.save(); ctx.scale(1.2, 1.2);
    drawWall(-64, -30, null, id); drawShiny(-64, -30, id, null);
    drawWall(0, -30, null, id); drawShiny(0, -30, id, null);
    ctx.restore();
  } else if (id === 'redcat') {
    ctx.save(); ctx.scale(1.3, 1.3); drawRedcat(-32, -30, null); ctx.restore();
  } else if (id === 'catwall') {
    ctx.save(); ctx.scale(1.3, 1.3); drawCatwall(-32, -30, null); ctx.restore();
  } else if (id === 'flag') {
    const t = game ? game.t : 0;
    drawFlag(-50, 50, -40, '#d64545', 1, t);
    drawFlag(-10, 50, -55, '#3a7bd5', 1, t + 1);
    drawFlag(30, 50, -40, '#ffd23f', 1, t + 2);
  } else if (id === 'sling') {
    ctx.save(); ctx.scale(1.5, 1.5); drawSling(-32, -40, null); ctx.restore();
    if (game && game.waveIdx < SLING_WAVE) { ctx.save(); ctx.scale(2.2, 2.2); drawPadlock(0, 4); ctx.restore(); }
  } else if (id === 'dblcat') {
    ctx.save(); ctx.scale(1.4, 1.4); drawDoubleCatapult(-32, -40, null); ctx.restore();
  } else if (id === 'net') {
    ctx.save(); ctx.scale(1.2, 1.2);
    drawWall(-64, -36, null); drawNet(-64, -36, { type: 'wall', netHit: 0 });
    drawWall(0, -36, null); drawNet(0, -36, { type: 'wall', netHit: 0 });
    ctx.restore();
  } else if (id === 'catapult') {
    ctx.save(); ctx.scale(1.4, 1.4); drawCatapult(-32, -40, null); ctx.restore();
  } else if (id === 'crossbow') {
    ctx.save(); ctx.scale(1.4, 1.4); drawCrossbowTower(-32, -40, null); ctx.restore();
  } else if (id === 'moat') {
    ctx.save(); ctx.scale(1.2, 1.2); drawMoat(-64, -36, null); drawMoat(0, -36, null); ctx.restore();
  } else if (id === 'bridge') {
    ctx.save(); ctx.scale(1.5, 1.5); drawBridge(-32, -36, null); ctx.restore();
  } else if (id === 'trap') {
    ctx.save(); ctx.scale(1.4, 1.4); drawTrap(-66, -40, null); drawTrap(0, -40, null); ctx.restore();
  } else if (id === 'ropestar') {
    ctx.save(); ctx.scale(1.6, 1.6); drawRopestar(-36, -40, null); ctx.restore();
  } else if (id === 'wobble') {
    ctx.save(); ctx.scale(1.6, 1.6); drawWobble(-32, -40, null); ctx.restore();
  } else if (id === 'heal') {
    ctx.save(); ctx.scale(0.9, 0.9); drawHeart(0, 0, '#ff4d6d'); ctx.restore();
    txt('+10', 0, -2, 24, '#fff', 'center', '#b0203a');
  } else if (id === 'go') {
    ctx.strokeStyle = '#5b3a1a'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-30, 50); ctx.lineTo(-30, -50); ctx.stroke();
    ctx.fillStyle = '#3a7bd5'; ctx.fillRect(-28, -50, 60, 22);
    ctx.fillStyle = '#3cb04a'; ctx.fillRect(-28, -28, 60, 22);
    star(2, -28, 10, '#ffd23f');
  }
  ctx.restore();
}

function drawOverlay(title, sub, color) {
  ctx.fillStyle = 'rgba(43,29,18,0.7)';
  ctx.fillRect(0, 0, W, H);
  txt(title, W / 2, 280, 64, color);
  txt(sub, W / 2, 360, 28, '#fff');
  if (game.stateT > 1.2 && Math.floor(game.t * 2) % 2 === 0) txt(touchMode ? 'Tippen, um nochmal zu spielen' : 'Drückt Leertaste oder Enter, um nochmal zu spielen', W / 2, 460, 24, '#fff3c4');
}

// ---------- Titelbild ----------
function drawTitle(t) {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#7ec8f5'); sky.addColorStop(0.6, '#cdeefe'); sky.addColorStop(0.6, '#86c96a'); sky.addColorStop(1, '#6db552');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  // Wolken
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  for (let i = 0; i < 4; i++) {
    const cx = ((i * 380 + t * 18) % (W + 300)) - 150, cy = 60 + (i % 2) * 50;
    ell(cx, cy, 60, 22); ctx.fill(); ell(cx + 40, cy - 12, 40, 22); ctx.fill(); ell(cx - 40, cy + 4, 36, 16); ctx.fill();
  }
  // Burg
  const fakeGame = game;
  game = { t, state: 'title', bell: { swing: 0 } };
  ctx.save();
  ctx.translate(W / 2 - 128 * 0.9, 285);
  ctx.scale(0.9, 0.9);
  for (let i = -3; i <= 4; i++) { if (i === 0 || i === 1) continue; drawWall(i * 64, 64 + 32, null); }
  drawKeep({ c: 0, r: 0, w: 2, h: 2, hurt: 0 });
  ctx.restore();
  game = fakeGame;
  drawKnight(W / 2 - 320, 560, { tunic: '#3a7bd5', plume: '#ff5a5a', dir: 1, walk: t, moving: true, sword: 2, shield: 2, emblem: '#3a7bd5', scale: 1.6, swing: (t % 2) < 0.25 ? 0.25 - (t % 2) : 0 });
  if (titlePlayers === 2) drawKnight(W / 2 + 320, 560, { tunic: '#3cb04a', plume: '#ffe14d', dir: -1, walk: t, moving: true, sword: 3, shield: 3, emblem: '#3cb04a', scale: 1.6, horse: true, horseColor: '#e8e0d0' });

  txt('Ritterburg', W / 2, 120, 96, '#ffd23f', 'center', '#5b3a1a');
  txt('Baut eure Burg und verteidigt sie gegen die frechen Raubritter!', W / 2, 190, 26, '#fff', 'center', '#5b3a1a');

  drawKeyCard(40, 270, 'Ritter Blau', '#3a7bd5', ['W A S D', 'Leertaste', 'E'], ['laufen', 'Schwert', 'bauen']);
  if (titlePlayers === 2) drawKeyCard(W - 300, 270, 'Ritter Grün', '#3cb04a', ['Pfeiltasten', 'Enter', 'Shift rechts'], ['laufen', 'Schwert', 'bauen']);

  ctx.fillStyle = 'rgba(43,29,18,0.75)'; rr(W / 2 - 330, 548, 660, 166, 20); ctx.fill();
  txt(touchMode ? 'ein Ritter            zwei Ritter' : '1 = ein Ritter      2 = zwei Ritter', W / 2, 572, 22, '#fff3c4', 'center', null);
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  const sx = titlePlayers === 1 ? W / 2 - 172 : W / 2 + 4;
  rr(sx, 556, 170, 32, 10); ctx.fill();
  txt(touchMode ? 'unendlich Leben:' : 'L = unendlich Leben:', W / 2 + 40, 606, 22, '#fff3c4', 'right', null);
  ctx.fillStyle = titleInfinite ? '#3cb04a' : '#8a5a2b'; rr(W / 2 + 52, 592, 90, 28, 10); ctx.fill();
  txt(titleInfinite ? 'AN ∞' : 'AUS', W / 2 + 97, 606, 18, '#fff', 'center', null);
  txt(touchMode ? 'Burg in der Mitte (Angriff von 4 Seiten):' : '4 = Burg in der Mitte (Angriff von 4 Seiten):', W / 2 + 160, 640, 20, '#fff3c4', 'right', null);
  ctx.fillStyle = titleMid ? '#d64545' : '#8a5a2b'; rr(W / 2 + 172, 626, 120, 28, 10); ctx.fill();
  txt(titleMid ? 'AN – schwer!' : 'AUS', W / 2 + 232, 640, 17, '#fff', 'center', null);
  if (touchMode) {
    const pulse = 1 + Math.sin(t * 5) * 0.03;
    ctx.save(); ctx.translate(W / 2, 688); ctx.scale(pulse, pulse);
    ctx.fillStyle = '#3cb04a'; rr(-190, -22, 380, 44, 14); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
    txt('Hier tippen: Los geht\'s!', W / 2, 688, 26, '#fff');
  } else if (Math.floor(t * 2) % 2 === 0) txt('Leertaste oder Enter = Los geht\'s!', W / 2, 688, 28, '#ffd23f');
  txt((touchMode ? '' : 'F = Vollbild   •   ') + (muted ? 'M = Ton an' : 'M = Ton aus'), W - 20, H - 16, 14, '#fff', 'right');
  txt(`Version ${VERSION}`, W - 16, 18, 16, '#fff', 'right');
  txt(touchMode ? 'Tipp: Einfach antippen, was ihr wollt!' : 'Tipp: Erst einmal ins Bild klicken, dann gehen die Tasten.', 20, H - 16, 14, '#fff', 'left');
}
function drawKeyCard(x, y, title, color, keysList, what) {
  ctx.fillStyle = 'rgba(255,248,225,0.92)'; rr(x, y, 260, 170, 16); ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.stroke();
  txt(title, x + 130, y + 26, 24, color, 'center', '#fff');
  keysList.forEach((k, i) => {
    const yy = y + 66 + i * 36;
    ctx.font = `bold 17px ${FONT}`;
    const w = ctx.measureText(k).width + 20;
    ctx.fillStyle = '#fff'; rr(x + 16, yy - 14, w, 28, 6); ctx.fill();
    ctx.strokeStyle = '#8a8a8a'; ctx.lineWidth = 2; ctx.stroke();
    txt(k, x + 16 + w / 2, yy, 17, '#2b1d12', 'center', null);
    txt(what[i], x + 244, yy, 18, '#5b3a1a', 'right', null);
  });
}

// ---------- Hauptschleife ----------
let last = performance.now();
let titleT = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  if (justPressed.has('KeyM')) muted = !muted;

  if (mode === 'title') {
    titleT += dt;
    if (justPressed.has('Digit1') || justPressed.has('Numpad1')) { titlePlayers = 1; SFX.tick(); }
    if (justPressed.has('Digit2') || justPressed.has('Numpad2')) { titlePlayers = 2; SFX.tick(); }
    if (justPressed.has('KeyL') || justPressed.has('Digit3') || justPressed.has('Numpad3')) { titleInfinite = !titleInfinite; SFX.tick(); }
    if (justPressed.has('Digit4') || justPressed.has('Numpad4')) { titleMid = !titleMid; SFX.tick(); }
    if (justPressed.has('Space') || justPressed.has('Enter') || justPressed.has('NumpadEnter')) {
      newGame(titlePlayers, titleInfinite, titleMid);
      game.single = titlePlayers === 1;
      mode = 'play';
      SFX.bell();
    }
    drawTitle(titleT);
    drawFsButton();
  } else {
    if (justPressed.has('KeyP') || justPressed.has('Escape')) game.paused = !game.paused;
    if ((game.state === 'over' || game.state === 'win') && game.stateT > 1.2 &&
        (justPressed.has('Space') || justPressed.has('Enter') || justPressed.has('NumpadEnter'))) {
      mode = 'title';
      justPressed.clear();
      requestAnimationFrame(frame);
      return;
    }
    if (!game.paused) update(dt);
    ctx.clearRect(0, 0, W, H);
    drawWorld();
    drawHUD();
    drawHints();
    drawMudCounter();
    drawTouch();
    drawFsButton();
    if (game.state === 'market') drawMarket();
    if (game.state === 'over') drawOverlay('Oh nein!', 'Die Raubritter haben die Burg erobert. Versucht es nochmal!', '#ff9a9a');
    if (game.state === 'win') { drawOverlay('Hurra! Gewonnen!', 'Ihr habt die Burg tapfer verteidigt!', '#ffd23f'); drawParticles(); }
    drawBanner();
    if (game.paused) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, 0, W, H);
      txt('Pause', W / 2, H / 2 - 20, 72, '#fff');
      txt(touchMode ? 'Tippen zum Weiterspielen' : 'Drücke P zum Weiterspielen', W / 2, H / 2 + 40, 26, '#fff3c4');
    }
  }
  if (touchMode && window.innerHeight > window.innerWidth * 1.05) {   // Hochformat: bitte drehen
    ctx.fillStyle = 'rgba(43,29,18,0.85)'; ctx.fillRect(0, 0, W, H);
    txt('Bitte das Tablet quer halten!', W / 2, H / 2 - 20, 64, '#ffd23f');
    txt('Dann passt die ganze Burg auf den Bildschirm.', W / 2, H / 2 + 50, 30, '#fff');
  }
  justPressed.clear();
  requestAnimationFrame(frame);
}

makeBackground();
requestAnimationFrame(frame);
