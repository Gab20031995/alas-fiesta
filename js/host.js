// Pantalla principal (anfitrión): sala, conexión con los teléfonos y partida en pantalla dividida.
import * as THREE from '../lib/three.module.min.js';
import { MAPS, World, WORLD } from './maps.js';
import { Match, ChaseCam } from './game.js';
import { PLANES } from './planes.js';
import { PEER_PREFIX, COLORS, makeCode, peerOptions, LOCAL_PEER } from './net.js';

const $ = (s) => document.querySelector(s);
const MAX_PLAYERS = 4;
const STEP = 1 / 60;
const LAP_OPTS = [1, 2, 3, 4, 5];
const KILL_OPTS = [3, 5, 10, 15];
const MODE_NAME = { race: 'Carrera', combat: 'Combate' };

// ---------- estado ----------
const options = { mode: 'race', map: 0, laps: 2, kills: 5, bots: true };
const slots = [null, null, null, null];
let match = null;         // partida real
let demo = null;          // partida de demostración en la sala
let mode = 'lobby';       // lobby | play | results
let lastResults = null;

// ---------- three.js ----------
const canvas = $('#view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
const scene = new THREE.Scene();
const hemi = new THREE.HemisphereLight(0xffffff, 0x445533, 1.5);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.8);
sun.position.set(300, 500, 200);
scene.add(sun);
const overviewCam = new THREE.PerspectiveCamera(50, 1, 5, 9000);
const fog = new THREE.Fog(0xffffff, 600, 2600);
scene.fog = fog;

const worldCache = {};
let world = null;
function setMap(i) {
  const def = MAPS[i];
  if (world) scene.remove(world.group);
  world = worldCache[def.id] || (worldCache[def.id] = new World(def));
  scene.add(world.group);
  scene.background = new THREE.Color(def.sky);
  fog.color.set(def.fog);
  hemi.groundColor.set(def.ground);
}

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  layoutHud();
}
window.addEventListener('resize', resize);

// ---------- sonido ----------
let actx = null;
function audio() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function beep(freq, dur = 0.15, type = 'square', vol = 0.12) {
  const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + dur);
  o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + dur);
}
function boom(vol = 0.25) {
  const a = audio(); if (!a) return;
  const len = a.sampleRate * 0.6, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5);
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  s.buffer = buf; f.type = 'lowpass'; f.frequency.value = 700; g.gain.value = vol;
  s.connect(f).connect(g).connect(a.destination); s.start();
}
let lastShotSound = 0;
window.addEventListener('pointerdown', audio);
window.addEventListener('keydown', audio);

// ---------- red (PeerJS) ----------
let peer = null;
let roomCode = sessionStorage.getItem('af-room') || makeCode();

function controllerUrl() {
  const u = new URL('control.html', location.href);
  u.search = '?sala=' + roomCode + (LOCAL_PEER ? '&afpeer=' + LOCAL_PEER : '');
  u.hash = '';
  return u.toString();
}

function showJoinInfo() {
  $('#code').textContent = roomCode;
  const url = controllerUrl();
  $('#joinurl').textContent = url.replace(/^https?:\/\//, '');
  const qr = qrcode(0, 'M');
  qr.addData(url); qr.make();
  $('#qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}

function startPeer() {
  const ns = $('#netstatus');
  ns.textContent = 'Conectando con el servidor…'; ns.classList.remove('err');
  peer = new Peer(PEER_PREFIX + roomCode, peerOptions());
  peer.on('open', () => {
    sessionStorage.setItem('af-room', roomCode);
    showJoinInfo();
    ns.textContent = 'Listo. Esperando pilotos.';
  });
  peer.on('connection', onConnection);
  peer.on('disconnected', () => { ns.textContent = 'Reconectando…'; setTimeout(() => { if (peer && !peer.destroyed) peer.reconnect(); }, 1000); });
  peer.on('error', (e) => {
    if (e.type === 'unavailable-id') { peer.destroy(); roomCode = makeCode(); startPeer(); return; }
    if (e.type === 'peer-unavailable') return;
    console.warn('peer error', e.type, e);
    ns.textContent = 'Problema de conexión (' + e.type + '). Reintentando…'; ns.classList.add('err');
    if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
      setTimeout(() => { if (peer.destroyed || peer.disconnected) { peer.destroy(); startPeer(); } }, 3000);
    }
  });
}

function send(p, msg) { if (p && p.conn && p.conn.open) { try { p.conn.send(msg); } catch { /* ignorar */ } } }
function broadcast(msg) { slots.forEach((p) => send(p, msg)); }

function onConnection(conn) {
  let player = null;
  conn.on('data', (d) => {
    if (!d || typeof d !== 'object') return;
    if (d.t === 'join') {
      const token = String(d.token || '').slice(0, 40);
      const name = String(d.name || '').trim().slice(0, 12) || null;
      const plane = Math.max(0, Math.min(PLANES.length - 1, Number(d.plane) | 0));
      // ¿reconexión?
      let p = slots.find((s) => s && s.kind === 'phone' && s.token === token && token);
      if (p) {
        if (p.conn && p.conn !== conn) { try { p.conn.close(); } catch { /* */ } }
        p.conn = conn; p.connected = true; if (name) p.name = name;
        const k = match && match.plane(p.slot); if (k) k.auto = false;
      } else {
        if (mode !== 'lobby') { conn.send({ t: 'busy' }); setTimeout(() => conn.close(), 500); return; }
        const free = slots.findIndex((s) => !s);
        if (free < 0) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 500); return; }
        p = { slot: free, name: name || COLORS[free].name, color: COLORS[free].hex, kind: 'phone', conn, token, plane, input: { x: 0, y: 0, f: 0, t: 0, b: 0 }, connected: true };
        slots[free] = p;
        beep(880, 0.1, 'triangle');
      }
      player = p;
      send(p, { t: 'welcome', slot: p.slot, name: p.name, color: p.color, colorName: COLORS[p.slot].name, plane: p.plane });
      if (mode === 'play') send(p, { t: 'phase', phase: 'play', mode: options.mode });
      if (mode === 'results') send(p, { t: 'results', list: lastResults, slot: p.slot, mode: options.mode });
      refreshLobby();
      return;
    }
    if (!player || slots[player.slot] !== player) return;
    const lead = isLeader(player);
    switch (d.t) {
      case 'in':
        player.input.x = clampNum(d.x, -1, 1); player.input.y = clampNum(d.y, -1, 1);
        player.input.f = d.f ? 1 : 0; player.input.t = d.tb ? 1 : 0; player.input.b = d.b ? 1 : 0;
        break;
      case 'missile': if (match) match.fireMissile(player.slot); break;
      case 'plane':
        if (mode === 'lobby') { player.plane = (player.plane + (d.dir || 1) + PLANES.length) % PLANES.length; refreshLobby(); startDemo(); }
        break;
      case 'start': if (lead && mode === 'lobby') startMatch(); break;
      case 'again': if (lead && mode === 'results') startMatch(); break;
      case 'lobby': if (lead && mode === 'results') toLobby(); break;
      case 'map': if (lead && mode === 'lobby') cycleMap(d.dir || 1); break;
      case 'mode': if (lead && mode === 'lobby') cycleMode(); break;
      case 'target': if (lead && mode === 'lobby') cycleTarget(); break;
    }
  });
  conn.on('close', () => {
    if (!player || slots[player.slot] !== player || player.conn !== conn) return;
    player.connected = false;
    if (mode === 'lobby') { slots[player.slot] = null; }
    else if (match) { const k = match.plane(player.slot); if (k) k.auto = true; }
    refreshLobby();
  });
}

function clampNum(v, a, b) { v = Number(v); if (!isFinite(v)) return 0; return Math.max(a, Math.min(b, v)); }
function leader() { return slots.find((s) => s && (s.kind === 'kbd' || s.connected)) || null; }
function isLeader(p) { return leader() === p; }

// ---------- teclado ----------
const KEYSETS = [
  { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', fire: 'Space', missile: 'Enter', turbo: 'ShiftRight', label: 'Flechas' },
  { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', fire: 'KeyF', missile: 'KeyG', turbo: 'ShiftLeft', label: 'WASD' },
];
const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  for (const p of slots) {
    if (p && p.kind === 'kbd' && KEYSETS[p.keyset].missile === e.code && match) match.fireMissile(p.slot);
  }
  if (mode === 'play' && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
function readKeyboard() {
  for (const p of slots) {
    if (!p || p.kind !== 'kbd') continue;
    const ks = KEYSETS[p.keyset];
    p.input.x = (keys.has(ks.right) ? 1 : 0) - (keys.has(ks.left) ? 1 : 0);
    p.input.y = (keys.has(ks.up) ? 1 : 0) - (keys.has(ks.down) ? 1 : 0);
    p.input.f = keys.has(ks.fire) ? 1 : 0;
    p.input.t = keys.has(ks.turbo) ? 1 : 0;
    p.input.b = 0;
  }
}
$('#add-kbd').addEventListener('click', () => {
  const used = slots.filter((s) => s && s.kind === 'kbd').map((s) => s.keyset);
  const ks = [0, 1].find((k) => !used.includes(k));
  const free = slots.findIndex((s) => !s);
  if (ks === undefined || free < 0) return;
  slots[free] = { slot: free, name: COLORS[free].name, color: COLORS[free].hex, kind: 'kbd', keyset: ks, plane: free % PLANES.length, input: { x: 0, y: 0, f: 0, t: 0, b: 0 }, connected: true };
  refreshLobby();
});

// ---------- sala ----------
function targetText() { return options.mode === 'race' ? options.laps + (options.laps === 1 ? ' vuelta' : ' vueltas') : options.kills + ' derribos'; }

function refreshLobby() {
  const box = $('#slots'); box.innerHTML = '';
  slots.forEach((p, i) => {
    const d = document.createElement('div');
    d.className = 'slot' + (p ? ' on' : '');
    const c = COLORS[i];
    if (p) {
      const sub = p.kind === 'kbd' ? 'Teclado (' + KEYSETS[p.keyset].label + ')' : (p.connected ? 'Teléfono' : 'Desconectado…');
      d.innerHTML = `<div class="dot" style="background:${c.hex}"></div><div><div class="nm"></div><div class="pl">✈ ${PLANES[p.plane].name}</div><div class="sub">J${i + 1} · ${sub}${isLeader(p) ? ' · líder' : ''}</div></div><button class="kick" title="Quitar">✕</button>`;
      d.querySelector('.nm').textContent = p.name;
      d.querySelector('.kick').addEventListener('click', () => {
        if (mode !== 'lobby') return;
        send(p, { t: 'kicked' }); if (p.conn) setTimeout(() => p.conn.close(), 300);
        slots[i] = null; refreshLobby();
      });
    } else {
      d.innerHTML = `<div class="dot" style="background:${c.hex};opacity:.3"></div><div><div class="nm" style="opacity:.5">Libre</div><div class="sub">J${i + 1} · esperando…</div></div>`;
    }
    box.appendChild(d);
  });
  const n = slots.filter(Boolean).length;
  $('#start').disabled = n === 0;
  $('#opt-mode').textContent = (options.mode === 'race' ? '🏁 Carrera' : '💥 Combate') + ' ▸';
  $('#opt-map').textContent = MAPS[options.map].name + ' ▸';
  $('#lbl-target').firstChild.textContent = options.mode === 'race' ? 'Vueltas ' : 'Derribos para ganar ';
  $('#opt-target').textContent = (options.mode === 'race' ? options.laps : options.kills) + ' ▸';
  $('#opt-bots').textContent = options.bots ? 'Sí ▸' : 'No ▸';
  const ld = leader();
  slots.forEach((p) => p && send(p, {
    t: 'lobby', leader: p === ld, phase: mode, mode: options.mode, modeName: MODE_NAME[options.mode], map: MAPS[options.map].name, target: targetText(), plane: p.plane,
    players: slots.filter(Boolean).map((q) => ({ slot: q.slot, name: q.name, color: q.color, plane: PLANES[q.plane].name })),
  }));
}

function cycleMap(dir = 1) {
  options.map = (options.map + dir + MAPS.length) % MAPS.length;
  setMap(options.map);
  startDemo();
  refreshLobby();
}
function cycleMode() {
  options.mode = options.mode === 'race' ? 'combat' : 'race';
  startDemo();
  refreshLobby();
}
function cycleTarget() {
  if (options.mode === 'race') options.laps = LAP_OPTS[(LAP_OPTS.indexOf(options.laps) + 1) % LAP_OPTS.length];
  else options.kills = KILL_OPTS[(KILL_OPTS.indexOf(options.kills) + 1) % KILL_OPTS.length];
  refreshLobby();
}
$('#opt-mode').addEventListener('click', cycleMode);
$('#opt-map').addEventListener('click', () => cycleMap(1));
$('#opt-target').addEventListener('click', cycleTarget);
$('#opt-bots').addEventListener('click', () => { options.bots = !options.bots; refreshLobby(); });
$('#start').addEventListener('click', () => startMatch());
$('#again').addEventListener('click', () => startMatch());
$('#tolobby').addEventListener('click', () => toLobby());
$('#fs').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.();
});

// ---------- partida ----------
const BOT_NAMES = ['Nube', 'Ciclón', 'Cometa', 'Trueno'];
let viewports = [];   // { planeId, cam, rect, el } ; planeId null = vista general

function startDemo() {
  if (demo) demo.dispose();
  demo = new Match(scene, world, COLORS.map((c, i) => ({ id: 'd' + i, name: BOT_NAMES[i], color: c.hex, bot: true, plane: PLANES[(slots[i] ? slots[i].plane : i) % PLANES.length].id })),
    { mode: options.mode, laps: 99, demo: true });
}

function startMatch() {
  const humans = slots.filter(Boolean);
  if (!humans.length) return;
  audio();
  if (demo) { demo.dispose(); demo = null; }
  if (match) match.dispose();
  const entrants = humans.map((p) => ({ id: p.slot, name: p.name, color: p.color, bot: false, plane: PLANES[p.plane].id }));
  if (options.bots) {
    for (let i = 0; i < MAX_PLAYERS; i++) if (!slots[i]) entrants.push({ id: 'b' + i, name: BOT_NAMES[i], color: COLORS[i].hex, bot: true, plane: PLANES[i % PLANES.length].id });
  }
  for (let i = entrants.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [entrants[i], entrants[j]] = [entrants[j], entrants[i]]; }
  match = new Match(scene, world, entrants, { mode: options.mode, laps: options.laps, kills: options.kills }, onMatchEvent);
  for (const p of humans) { const k = match.plane(p.slot); k.input = p.input; k.auto = p.kind === 'phone' && !p.connected; }
  viewports = humans.map((p) => ({ planeId: p.slot, cam: new ChaseCam() }));
  if (viewports.length === 3) viewports.push({ planeId: null, cam: null });
  mode = 'play';
  $('#lobby').classList.add('hidden');
  $('#results').classList.add('hidden');
  $('#timer').classList.remove('hidden');
  $('#minimap').classList.remove('hidden');
  $('#fs').classList.add('hidden');
  $('#feed').innerHTML = '';
  buildHud();
  layoutHud();
  broadcast({ t: 'phase', phase: 'play', mode: options.mode });
  refreshLobby();
}

function toLobby() {
  if (match) { match.dispose(); match = null; }
  mode = 'lobby';
  slots.forEach((p, i) => { if (p && p.kind === 'phone' && !p.connected) slots[i] = null; });
  viewports = [];
  $('#hud').innerHTML = '';
  $('#feed').innerHTML = '';
  $('#results').classList.add('hidden');
  $('#lobby').classList.remove('hidden');
  $('#timer').classList.add('hidden');
  $('#minimap').classList.add('hidden');
  $('#fs').classList.remove('hidden');
  startDemo();
  broadcast({ t: 'phase', phase: 'lobby' });
  refreshLobby();
}

function bigText(txt, color) {
  const el = $('#bigtext');
  el.textContent = txt; el.style.color = color || '#ffe066';
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
}
function feed(html) {
  const f = $('#feed'), d = document.createElement('div');
  d.innerHTML = html; f.appendChild(d);
  while (f.children.length > 5) f.firstChild.remove();
  setTimeout(() => d.remove(), 5000);
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tag = (p) => `<span style="color:${p.color}">${esc(p.name)}</span>`;

function vpFor(plane) { return viewports.find((v) => v.planeId === plane.id); }
function flash(plane, txt, ms = 1200) {
  const v = vpFor(plane); if (!v || !v.el) return;
  const m = v.el.querySelector('.msg'); m.textContent = txt; m.classList.add('show');
  clearTimeout(v.msgT); v.msgT = setTimeout(() => m.classList.remove('show'), ms);
}

function onMatchEvent(type, k, data) {
  const p = k && typeof k.id === 'number' ? slots[k.id] : null;
  switch (type) {
    case 'count': bigText(String(data)); beep(440, 0.25); break;
    case 'go': bigText(options.mode === 'race' ? '¡A VOLAR!' : '¡AL ATAQUE!', '#4dff9a'); beep(880, 0.5); break;
    case 'ring': if (p) beep(1046, 0.08, 'triangle', 0.08); break;
    case 'lap': if (p) { flash(k, data === match.laps ? '¡Última vuelta!' : 'Vuelta ' + data); beep(660, 0.12, 'triangle'); } break;
    case 'finish':
      if (p) { flash(k, '¡Meta! ' + k.place + 'º', 100000); send(p, { t: 'finish', place: k.place }); beep(988, 0.4, 'triangle'); }
      feed(`🏁 ${tag(k)} llegó ${k.place}º`);
      break;
    case 'shot': {
      const now = performance.now();
      if (now - lastShotSound > 70) { lastShotSound = now; beep(180 + Math.random() * 40, 0.04, 'square', 0.025); }
      break;
    }
    case 'missile': beep(300, 0.3, 'sawtooth', 0.05); if (p) send(p, { t: 'ammo', missiles: k.missiles }); break;
    case 'locked': if (p) { send(p, { t: 'locked' }); const v = vpFor(k); if (v) { const l = v.el.querySelector('.lock'); l.style.display = 'block'; clearTimeout(v.lockT); v.lockT = setTimeout(() => { l.style.display = 'none'; }, 1500); } } break;
    case 'hit': if (p) { const now = performance.now(); if (!k.lastVib || now - k.lastVib > 250) { k.lastVib = now; send(p, { t: 'hit' }); } } break;
    case 'kill': if (p) { flash(k, '¡Derribo! ⭐' + k.kills, 1200); beep(1320, 0.2, 'triangle'); } feed(`💥 ${tag(k)} derribó a ${tag(data.victim)}`); break;
    case 'down': boom(0.25); if (p) { send(p, { t: 'down' }); } break;
    case 'crash': if (p) flash(k, '¡Choque!', 1400); if (options.mode === 'combat') feed(`🪨 ${tag(k)} se estrelló`); break;
    case 'pickup': if (p) { flash(k, data === 'salud' ? '❤️ +Salud' : '🚀 +2 misiles', 900); send(p, { t: 'ammo', missiles: k.missiles }); } beep(1500, 0.08, 'sine', 0.08); break;
    case 'done': showResults(data); break;
  }
}

function fmtTime(t) {
  if (t == null) return '—';
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
}

function showResults(list) {
  lastResults = list;
  mode = 'results';
  $('#restitle').textContent = options.mode === 'race' ? '🏁 Resultados de la carrera' : '💥 Resultados del combate';
  const ol = $('#podium'); ol.innerHTML = '';
  for (const r of list) {
    const li = document.createElement('li');
    const right = options.mode === 'race' ? fmtTime(r.time) : `⭐ ${r.kills} · 💀 ${r.deaths}`;
    li.innerHTML = `<span class="p">${r.rank}º</span><span class="dot" style="background:${r.color}"></span><span class="n"></span><span class="t">${right}</span>`;
    li.querySelector('.n').textContent = r.name + (r.bot ? ' (bot)' : '') + ' · ' + r.plane;
    ol.appendChild(li);
  }
  bigText(options.mode === 'race' ? '¡FIN!' : '¡FIN DEL COMBATE!', '#ffe066');
  setTimeout(() => {
    if (mode !== 'results') return;
    $('#results').classList.remove('hidden');
    $('#timer').classList.add('hidden');
  }, 2500);
  slots.forEach((p) => send(p, { t: 'results', list: lastResults, slot: p && p.slot, mode: options.mode }));
  refreshLobby();
}

// ---------- HUD y pantalla dividida ----------
function rectsFor(n) {
  if (n <= 1) return [{ x: 0, y: 0, w: 1, h: 1 }];
  if (n === 2) return [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }];
  return [{ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }];
}

function buildHud() {
  const hud = $('#hud'); hud.innerHTML = '';
  const rects = rectsFor(viewports.length);
  const race = options.mode === 'race';
  viewports.forEach((v, i) => {
    v.rect = rects[i];
    const el = document.createElement('div'); el.className = 'vp' + (v.rect.x >= 0.5 ? ' right' : '');
    if (v.planeId !== null) {
      const k = match.plane(v.planeId);
      el.innerHTML = `<div class="top"><div class="stats"></div></div>
        <div class="bottom"><div class="who"></div><div class="pos"></div>
          <div class="bars">${race ? '' : '<div class="bar hp"><i></i></div>'}<div class="bar tb"><i></i></div></div></div>
        <div class="cross"></div><div class="warn">⚠ ¡Regresa a la zona!</div><div class="lock">⚠ ¡Misil fijado en ti!</div>
        <div class="dead"></div><div class="msg"></div>`;
      el.querySelector('.who').textContent = '✈ ' + k.name;
      el.querySelector('.who').style.background = k.color;
    }
    hud.appendChild(el); v.el = el;
  });
}

function layoutHud() {
  for (const v of viewports) {
    if (!v.el) continue;
    Object.assign(v.el.style, { left: v.rect.x * 100 + '%', top: v.rect.y * 100 + '%', width: v.rect.w * 100 + '%', height: v.rect.h * 100 + '%' });
  }
  const mm = $('#minimap'), tm = $('#timer');
  const n = viewports.length, H = window.innerHeight;
  let size = Math.round(Math.min(H * 0.26, 240));
  let cx = '50%', cy = '50%';
  if (n === 1) { cx = (window.innerWidth - size / 2 - 16) + 'px'; cy = (H - size / 2 - 16) + 'px'; }
  if (n === 3) { size = Math.round(H * 0.36); cx = '75%'; cy = '75%'; }
  Object.assign(mm.style, { width: size + 'px', height: size + 'px', left: cx, top: cy, transform: 'translate(-50%,-50%)', bottom: 'auto' });
  if (n === 1) Object.assign(tm.style, { left: '50%', top: '8px' });
  else if (n === 3) Object.assign(tm.style, { left: '75%', top: 'calc(50% + 8px)' });
  else Object.assign(tm.style, { left: '50%', top: `calc(50% - ${size / 2 + 44}px)` });
}

const ordinal = (n) => `${n}<sup>º</sup>`;
let hudTimer = 0;
const projV = new THREE.Vector3();
function updateHud(dt) {
  if (!match) return;
  const race = match.mode === 'race';
  for (const v of viewports) {
    if (v.planeId === null) continue;
    const k = match.plane(v.planeId), el = v.el;
    el.querySelector('.pos').innerHTML = ordinal(k.rank) + `<span style="font-size:.4em;opacity:.7">/${match.planes.length}</span>`;
    el.querySelector('.stats').innerHTML = race
      ? `<span>Vuelta ${Math.max(1, Math.min(k.lap, match.laps))}/${match.laps}</span><span style="opacity:.8">◎ ${k.nextRing === 0 ? match.world.NR : k.nextRing}/${match.world.NR}</span>`
      : `<span>⭐ ${k.kills}/${match.killTarget}</span><span>🚀 ${k.missiles}</span>`;
    if (!race) el.querySelector('.hp i').style.width = Math.max(0, k.hp / k.type.hp * 100) + '%';
    el.querySelector('.tb i').style.width = (k.turbo * 100) + '%';
    el.querySelector('.warn').style.display = k.warn && k.alive ? 'block' : 'none';
    const dead = el.querySelector('.dead');
    if (!k.alive && !race) { dead.style.display = 'flex'; dead.textContent = '💥 Derribado · vuelves en ' + Math.ceil(k.respawnT); }
    else dead.style.display = 'none';
    // mira
    const cr = el.querySelector('.cross');
    if (!race && k.alive && v.cam) {
      projV.copy(k.pos).addScaledVector(k.fwd, 160).project(v.cam.cam);
      cr.style.display = 'block';
      cr.style.left = ((projV.x + 1) / 2 * 100) + '%';
      cr.style.top = ((1 - projV.y) / 2 * 100) + '%';
    } else cr.style.display = 'none';
  }
  $('#timer').textContent = race ? fmtTime(match.time) : fmtTime(Math.max(0, match.timeLimit - match.time)).replace(/\.\d+$/, '');
  hudTimer -= dt;
  if (hudTimer <= 0) {
    hudTimer = 0.25;
    for (const p of slots) {
      if (!p || p.kind !== 'phone') continue;
      const k = match.plane(p.slot); if (!k) continue;
      send(p, race
        ? { t: 'hud', rank: k.rank, n: match.planes.length, lap: Math.max(1, Math.min(k.lap, match.laps)), laps: match.laps, turbo: +k.turbo.toFixed(2), finished: k.finished }
        : { t: 'hud', rank: k.rank, n: match.planes.length, hp: Math.max(0, Math.round(k.hp / k.type.hp * 100)), kills: k.kills, target: match.killTarget, missiles: k.missiles, turbo: +k.turbo.toFixed(2), alive: k.alive });
    }
  }
  drawMinimap();
}

// minimapa: terreno visto desde arriba (−z arriba) con los aviones como flechas
function drawMinimap() {
  const c = $('#minimap').getContext('2d'), W = 220;
  c.save();
  c.clearRect(0, 0, W, W);
  c.beginPath(); c.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2); c.clip();
  c.globalAlpha = 0.85; c.drawImage(world.minimap, 0, 0, W, W); c.globalAlpha = 1;
  const xf = (x, z) => [(x + WORLD) / (2 * WORLD) * W, (z + WORLD) / (2 * WORLD) * W];
  if (match.mode === 'race') {
    c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 2; c.beginPath();
    for (let i = 0; i <= world.S; i += 6) { const s = world.samples[i % world.S].p; const [x, y] = xf(s.x, s.z); i ? c.lineTo(x, y) : c.moveTo(x, y); }
    c.closePath(); c.stroke();
    const [sx, sy] = xf(world.rings[0].pos.x, world.rings[0].pos.z);
    c.fillStyle = '#fff'; c.fillRect(sx - 4, sy - 4, 8, 8);
  } else if (match.pickups) {
    for (const k of match.pickups) if (k.on) { const [x, y] = xf(k.pos.x, k.pos.z); c.fillStyle = k.type === 'salud' ? '#3dff7a' : '#ff5a3d'; c.fillRect(x - 3, y - 3, 6, 6); }
  }
  const ps = [...match.planes].sort((a, b) => (a.bot ? 0 : 1) - (b.bot ? 0 : 1));
  for (const p of ps) {
    if (!p.alive) continue;
    const [x, y] = xf(p.pos.x, p.pos.z);
    const s = p.bot ? 6 : 9;
    c.save(); c.translate(x, y); c.rotate(Math.PI - p.yaw);
    c.beginPath(); c.moveTo(0, -s); c.lineTo(s * 0.75, s * 0.8); c.lineTo(0, s * 0.4); c.lineTo(-s * 0.75, s * 0.8); c.closePath();
    c.fillStyle = p.color; c.fill(); c.lineWidth = p.bot ? 1.5 : 2.5; c.strokeStyle = p.bot ? '#222' : '#fff'; c.stroke();
    c.restore();
  }
  c.restore();
}

// ---------- bucle principal ----------
let acc = 0, last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  tick(dt);
}
function tick(dt) {
  readKeyboard();
  acc += dt;
  let n = 0;
  while (acc >= STEP && n < 8) {
    if (match) match.step(STEP);
    else if (demo) demo.step(STEP);
    acc -= STEP; n++;
  }
  if (n >= 8) acc = 0;
  render(dt);
  if (match) updateHud(dt);
}

const tmpV = new THREE.Vector3();
function placeOverview(cam, aspect, t) {
  cam.aspect = aspect; cam.updateProjectionMatrix();
  if (t === undefined) { cam.position.set(0, 2300, 900); cam.lookAt(tmpV.set(0, 0, 80)); return; }
  const a = t * 0.04, R = 1500;
  cam.position.set(Math.sin(a) * R, 700, Math.cos(a) * R);
  cam.lookAt(tmpV.set(0, 80, 0));
}

function render(dt) {
  const W = window.innerWidth, H = window.innerHeight;
  if (!match) {
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
    if (demo) demo.prepareView(null);
    placeOverview(overviewCam, W / H, performance.now() / 1000);
    scene.fog = null;
    renderer.render(scene, overviewCam);
    scene.fog = fog;
    return;
  }
  renderer.setScissorTest(true);
  for (const v of viewports) {
    const r = v.rect, x = Math.round(r.x * W), w = Math.round(r.w * W), h = Math.round(r.h * H), y = Math.round(H - (r.y * H) - h);
    renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, h);
    if (v.planeId === null) {
      match.prepareView(null);
      placeOverview(overviewCam, w / h);
      scene.fog = null;
      renderer.render(scene, overviewCam);
      scene.fog = fog;
    } else {
      const k = match.plane(v.planeId);
      match.prepareView(k);
      if (v.cam.cam.aspect !== w / h) { v.cam.cam.aspect = w / h; v.cam.cam.updateProjectionMatrix(); }
      v.cam.update(k, dt, world);
      renderer.render(scene, v.cam.cam);
    }
  }
}

// ---------- inicio ----------
setMap(options.map);
startDemo();
resize();
refreshLobby();
requestAnimationFrame(frame);
if (typeof Peer === 'undefined') { $('#netstatus').textContent = 'No se pudo cargar PeerJS.'; }
else startPeer();

// para pruebas automáticas
window.__af = { get match() { return match; }, get demo() { return demo; }, slots, startMatch, toLobby, options, tick, cycleMap, cycleMode, render };
