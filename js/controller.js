// Mando desde el teléfono: se conecta a la pantalla por WebRTC (PeerJS) y envía los controles.
import { PEER_PREFIX, peerOptions } from './net.js';
import { PLANES, BAR_NAMES } from './planedata.js';

const $ = (s) => document.querySelector(s);

const store = {
  get(k, d) { try { const v = localStorage.getItem('af-' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('af-' + k, JSON.stringify(v)); } catch { /* */ } },
};
// identificador de este teléfono para recuperar el lugar si se corta la conexión (por pestaña)
let token = sessionStorage.getItem('af-token');
if (!token) { token = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem('af-token', token); }

const settings = { tilt: store.get('tilt', false), invert: store.get('invert', false), vib: store.get('vib', true) };

let peer = null, conn = null, room = null, phase = 'join', wantConnected = false, leader = false, gameMode = 'race';
let myPlane = store.get('plane', 0) % PLANES.length;

// ---------- pantallas ----------
function show(id) {
  for (const s of ['join', 'wait', 'pad', 'res']) $('#' + s).classList.toggle('hidden', s !== id);
}

const params = new URLSearchParams(location.search);
$('#room').value = (params.get('sala') || store.get('room', '') || '').toUpperCase();
$('#name').value = store.get('name', '');

$('#joinbtn').addEventListener('click', () => {
  const r = $('#room').value.trim().toUpperCase();
  if (r.length !== 4) { setJoinStatus('Escribe el código de 4 letras que aparece en la pantalla.', true); return; }
  store.set('name', $('#name').value.trim()); store.set('room', r);
  room = r;
  goFullscreen();
  requestWakeLock();
  if (settings.tilt) enableTilt();
  connect();
});

function setJoinStatus(t, err) { const s = $('#joinstatus'); s.textContent = t; s.classList.toggle('err', !!err); }

function goFullscreen() {
  const el = document.documentElement;
  const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : (el.webkitRequestFullscreen && el.webkitRequestFullscreen());
  if (p && p.then) p.then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
}

let wakeLock = null;
async function requestWakeLock() {
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch { /* */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (wantConnected) requestWakeLock();
    if (wantConnected && (!conn || !conn.open)) connect();
  }
});

// ---------- conexión ----------
function connect() {
  wantConnected = true;
  $('#joinbtn').disabled = true;
  if (phase === 'join') setJoinStatus('Conectando…');
  if (!peer || peer.destroyed) {
    peer = new Peer(undefined, peerOptions());
    peer.on('open', () => openConn());
    peer.on('error', (e) => {
      if (e.type === 'peer-unavailable') {
        if (phase === 'join') { setJoinStatus('No encontré la sala ' + room + '. Revisa el código en la pantalla.', true); $('#joinbtn').disabled = false; wantConnected = false; }
        else retrySoon();
        return;
      }
      if (phase === 'join') { setJoinStatus('Error de conexión (' + e.type + '). Intenta de nuevo.', true); $('#joinbtn').disabled = false; }
      else retrySoon();
    });
    peer.on('disconnected', () => { if (wantConnected) setTimeout(() => { if (peer && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 1000); });
  } else if (peer.open) openConn();
  else if (peer.disconnected) peer.reconnect();
}

let retryT = null;
function retrySoon() {
  clearTimeout(retryT);
  retryT = setTimeout(() => { if (wantConnected && (!conn || !conn.open)) connect(); }, 2000);
}

function openConn() {
  if (conn) { try { conn.close(); } catch { /* */ } }
  const c = peer.connect(PEER_PREFIX + room, { reliable: true, serialization: 'json' });
  conn = c;
  const timeout = setTimeout(() => { if (!c.open && conn === c) { if (phase === 'join') { setJoinStatus('La pantalla no responde. ¿Está abierta la sala ' + room + '?', true); $('#joinbtn').disabled = false; } else retrySoon(); } }, 12000);
  c.on('open', () => {
    clearTimeout(timeout);
    $('#conn').classList.add('hidden');
    c.send({ t: 'join', name: $('#name').value.trim(), token, plane: myPlane });
  });
  c.on('data', onData);
  c.on('close', () => {
    if (conn !== c) return;
    if (wantConnected && phase !== 'join') { $('#conn').classList.remove('hidden'); retrySoon(); }
  });
  c.on('error', () => { if (conn === c && phase !== 'join') retrySoon(); });
}

function send(msg) { if (conn && conn.open) { try { conn.send(msg); } catch { /* */ } } }

function setMode(m) {
  gameMode = m === 'combat' ? 'combat' : 'race';
  $('#pad').classList.toggle('combat', gameMode === 'combat');
  $('#pad').classList.toggle('race', gameMode === 'race');
}

function onData(d) {
  if (!d || typeof d !== 'object') return;
  switch (d.t) {
    case 'welcome':
      document.documentElement.style.setProperty('--me', d.color);
      $('#me').style.background = d.color;
      $('#me').innerHTML = '';
      $('#me').append(document.createTextNode(d.name));
      { const s = document.createElement('small'); s.textContent = 'Jugador ' + (d.slot + 1) + ' · avión ' + d.colorName.toLowerCase(); $('#me').append(s); }
      if (typeof d.plane === 'number') setPlane(d.plane);
      if (phase === 'join') { phase = 'wait'; show('wait'); }
      break;
    case 'lobby':
      leader = !!d.leader;
      if (typeof d.plane === 'number') setPlane(d.plane);
      $('#plist').innerHTML = '';
      for (const p of d.players) {
        const el = document.createElement('div');
        const dot = document.createElement('i'); dot.style.background = p.color;
        const sm = document.createElement('small'); sm.textContent = p.plane;
        el.append(dot, document.createTextNode(p.name), sm); $('#plist').append(el);
      }
      $('#modebtn').textContent = (d.mode === 'race' ? '🏁 ' : '💥 ') + d.modeName;
      $('#mname').textContent = d.map;
      $('#tlabel').textContent = d.mode === 'race' ? 'Vueltas' : 'Gana con';
      $('#targetbtn').textContent = d.target;
      $('#waitinfo').textContent = d.modeName + ' · ' + d.map + ' · ' + d.target;
      $('#leaderbox').classList.toggle('hidden', !leader);
      $('#waitmsg').classList.toggle('hidden', leader);
      $('#resleader').classList.toggle('hidden', !leader);
      $('#reswait').classList.toggle('hidden', leader);
      setMode(d.mode);
      if (d.phase === 'lobby' && phase !== 'join' && phase !== 'wait') { phase = 'wait'; show('wait'); }
      break;
    case 'phase':
      if (d.phase === 'play') { phase = 'play'; setMode(d.mode); show('pad'); $('#hudmsg').textContent = ''; $('#dead').classList.add('hidden'); calibrate(); }
      else if (d.phase === 'lobby') { phase = 'wait'; show('wait'); }
      break;
    case 'hud':
      $('#hudpos').textContent = d.rank + 'º/' + d.n;
      if (gameMode === 'race') $('#hudinfo').textContent = 'Vuelta ' + d.lap + '/' + d.laps;
      else {
        $('#hudinfo').textContent = '⭐ ' + d.kills + '/' + d.target;
        $('#hpm i').style.width = d.hp + '%';
        $('#miscount').textContent = 'MISIL ×' + d.missiles;
        $('#misbtn').classList.toggle('empty', !d.missiles);
        $('#dead').classList.toggle('hidden', d.alive !== false);
      }
      $('#tbm').style.width = Math.round(d.turbo * 100) + '%';
      break;
    case 'ammo':
      $('#miscount').textContent = 'MISIL ×' + d.missiles;
      $('#misbtn').classList.toggle('empty', !d.missiles);
      break;
    case 'hit':
      vibrate(60);
      $('#pad').classList.remove('hit'); void $('#pad').offsetWidth; $('#pad').classList.add('hit');
      break;
    case 'down':
      vibrate([200, 60, 300]);
      break;
    case 'locked':
      vibrate([40, 40, 40, 40, 40]);
      $('#hudmsg').textContent = '⚠ ¡Misil!';
      clearTimeout(window.__lockT); window.__lockT = setTimeout(() => { if ($('#hudmsg').textContent === '⚠ ¡Misil!') $('#hudmsg').textContent = ''; }, 1500);
      break;
    case 'finish':
      $('#hudmsg').textContent = '¡Llegaste ' + d.place + 'º!';
      vibrate([60, 60, 60, 60, 200]);
      break;
    case 'results':
      phase = 'res'; show('res');
      renderResults(d.list, d.slot, d.mode);
      break;
    case 'full': setJoinStatus('La sala está llena (máximo 4 pilotos).', true); wantConnected = false; $('#joinbtn').disabled = false; break;
    case 'busy': setJoinStatus('Hay una partida en curso. Espera a que termine e intenta de nuevo.', true); wantConnected = false; $('#joinbtn').disabled = false; break;
    case 'kicked': wantConnected = false; phase = 'join'; show('join'); setJoinStatus('Te quitaron de la sala.', true); $('#joinbtn').disabled = false; break;
  }
}

function renderResults(list, slot, mode) {
  const ol = $('#reslist'); ol.innerHTML = '';
  let mine = null;
  for (const r of list || []) {
    const li = document.createElement('li');
    if (r.id === slot) { li.className = 'mine'; mine = r; }
    const b = document.createElement('b'); b.textContent = r.rank + 'º';
    const i = document.createElement('i'); i.style.background = r.color;
    const extra = mode === 'combat' ? '  ⭐' + r.kills : '';
    li.append(b, i, document.createTextNode(r.name + (r.bot ? ' (bot)' : '') + extra));
    ol.append(li);
  }
  $('#resplace').textContent = mine ? (mine.rank === 1 ? '🏆 ¡1º!' : (mode === 'combat' ? '💥 ' : '🏁 ') + mine.rank + 'º') : '🏁';
}

function vibrate(p) { if (settings.vib && navigator.vibrate) { try { navigator.vibrate(p); } catch { /* */ } } }

// ---------- elegir avión ----------
function setPlane(i) {
  myPlane = i; store.set('plane', i);
  const p = PLANES[i];
  $('#pname').textContent = '✈ ' + p.name;
  $('#pdesc').textContent = p.desc;
  $('#pbars').innerHTML = BAR_NAMES.map((n, k) => `<div><span>${n}</span><b>${'<i></i>'.repeat(p.bars[k])}${'<i class="off"></i>'.repeat(5 - p.bars[k])}</b></div>`).join('');
}
setPlane(myPlane);
$('#pprev').addEventListener('click', () => { setPlane((myPlane - 1 + PLANES.length) % PLANES.length); send({ t: 'plane', dir: -1 }); });
$('#pnext').addEventListener('click', () => { setPlane((myPlane + 1) % PLANES.length); send({ t: 'plane', dir: 1 }); });

// botones de la sala y resultados
$('#startbtn').addEventListener('click', () => send({ t: 'start' }));
$('#modebtn').addEventListener('click', () => send({ t: 'mode' }));
$('#mprev').addEventListener('click', () => send({ t: 'map', dir: -1 }));
$('#mnext').addEventListener('click', () => send({ t: 'map', dir: 1 }));
$('#targetbtn').addEventListener('click', () => send({ t: 'target' }));
$('#againbtn').addEventListener('click', () => send({ t: 'again' }));
$('#lobbybtn').addEventListener('click', () => send({ t: 'lobby' }));

// ---------- palanca y botones (multitáctil) ----------
const pad = $('#pad');
const pointers = new Map(); // pointerId -> clave del botón o 'stick'
const pressed = new Set();
const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
const STICK_R = 70;

function keyAt(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el || !el.closest) return null;
  if (el.closest('#stickzone') && !settings.tilt) return 'stick';
  const b = el.closest('[data-k]');
  return b ? b.dataset.k : null;
}
function moveStick(x, y) {
  let dx = x - stick.ox, dy = y - stick.oy;
  const l = Math.hypot(dx, dy);
  if (l > STICK_R) { dx *= STICK_R / l; dy *= STICK_R / l; }
  stick.x = dx / STICK_R; stick.y = -dy / STICK_R;
  $('#knob').style.transform = `translate(${dx}px, ${dy}px)`;
}
function recompute() {
  const now = new Set(pointers.values());
  now.delete(null); now.delete('stick');
  if (now.has('missile') && !pressed.has('missile')) { send({ t: 'missile' }); vibrate(25); }
  pressed.clear(); now.forEach((k) => pressed.add(k));
  document.querySelectorAll('#pad [data-k]').forEach((b) => b.classList.toggle('on', pressed.has(b.dataset.k)));
  sendInput(true);
}
pad.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.settings') || e.target.closest('.gear') || e.target.closest('#calib')) return;
  e.preventDefault();
  const k = keyAt(e.clientX, e.clientY);
  if (k === 'stick') {
    if (stick.id !== null) return;
    stick.id = e.pointerId;
    const zr = $('#stickzone').getBoundingClientRect();
    stick.ox = Math.max(zr.left + STICK_R, Math.min(zr.right - STICK_R, e.clientX));
    stick.oy = Math.max(zr.top + STICK_R, Math.min(zr.bottom - STICK_R, e.clientY));
    const base = $('#stickbase');
    base.classList.remove('hidden');
    base.style.left = (stick.ox - zr.left) + 'px'; base.style.top = (stick.oy - zr.top) + 'px';
    $('.stickhint').classList.add('hidden');
    moveStick(e.clientX, e.clientY);
  }
  pointers.set(e.pointerId, k);
  recompute();
});
pad.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  if (e.pointerId === stick.id) { moveStick(e.clientX, e.clientY); sendInput(false); return; }
  const k = keyAt(e.clientX, e.clientY);
  // el misil no se activa deslizando, y un botón no se convierte en palanca
  if (k !== pointers.get(e.pointerId) && k !== 'missile' && k !== 'stick') { pointers.set(e.pointerId, k); recompute(); }
});
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  pad.addEventListener(ev, (e) => {
    if (e.pointerId === stick.id) {
      stick.id = null; stick.x = 0; stick.y = 0;
      $('#knob').style.transform = 'translate(0,0)';
      $('#stickbase').classList.add('hidden');
    }
    if (pointers.delete(e.pointerId)) recompute();
  });
}
pad.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- inclinación ----------
let tiltX = 0, tiltY = 0, tiltOn = false, rawV = 0, neutralV = null;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function onMotion(e) {
  const g = e.accelerationIncludingGravity; if (!g || g.x === null) return;
  const mag = Math.hypot(g.x, g.y, g.z) || 9.8;
  const ang = (screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0;
  // componentes de la gravedad sobre los ejes horizontal y vertical de la pantalla
  let h, v;
  if (ang === 90) { h = -g.y; v = g.x; } else if (ang === 270 || ang === -90) { h = g.y; v = -g.x; } else if (ang === 180) { h = -g.x; v = -g.y; } else { h = g.x; v = g.y; }
  let sx = -(h / mag);
  let sv = v / mag;
  if (isIOS) { sx = -sx; sv = -sv; }
  rawV = sv;
  if (neutralV === null) neutralV = sv;
  let x = sx * 2.4, y = (sv - neutralV) * 2.6;
  if (Math.abs(x) < 0.06) x = 0;
  if (Math.abs(y) < 0.08) y = 0;
  tiltX = Math.max(-1, Math.min(1, x));
  tiltY = Math.max(-1, Math.min(1, y));
  $('#tiltplane').style.transform = `rotate(${tiltX * 50}deg) translateY(${-tiltY * 30}px)`;
}
function calibrate() { neutralV = tiltOn ? rawV : null; }
$('#calib').addEventListener('click', () => { neutralV = rawV; vibrate(30); });
async function enableTilt() {
  try {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      const r = await DeviceMotionEvent.requestPermission();
      if (r !== 'granted') { settings.tilt = false; $('#opt-tilt').checked = false; applySettings(); return; }
    }
  } catch { /* */ }
  if (!tiltOn) { window.addEventListener('devicemotion', onMotion); tiltOn = true; neutralV = null; }
}

// ---------- ajustes ----------
function applySettings() {
  $('#stickzone').classList.toggle('hidden', settings.tilt);
  $('#tiltbox').classList.toggle('hidden', !settings.tilt);
  for (const k of Object.keys(settings)) store.set(k, settings[k]);
}
for (const k of ['tilt', 'invert', 'vib']) {
  const el = $('#opt-' + k); el.checked = settings[k];
  el.addEventListener('change', () => { settings[k] = el.checked; if (k === 'tilt' && el.checked) enableTilt(); applySettings(); });
}
$('#settingsbtn').addEventListener('click', () => $('#settings').classList.remove('hidden'));
$('#closesettings').addEventListener('click', () => $('#settings').classList.add('hidden'));
applySettings();

// ---------- envío de controles ----------
let lastSent = '', lastTime = 0;
const r2 = (v) => Math.round(v * 100) / 100;
function currentInput() {
  let x = settings.tilt ? tiltX : stick.x;
  let y = settings.tilt ? tiltY : stick.y;
  if (settings.invert) y = -y;
  return { t: 'in', x: r2(x), y: r2(y), f: pressed.has('fire') ? 1 : 0, tb: pressed.has('turbo') ? 1 : 0, b: pressed.has('brake') ? 1 : 0 };
}
function sendInput(force) {
  if (phase !== 'play') return;
  const inp = currentInput();
  const key = inp.x + '|' + inp.y + '|' + inp.f + '|' + inp.tb + '|' + inp.b;
  const now = performance.now();
  if (key === lastSent && !force && now - lastTime < 250) return;
  if (!force && key !== lastSent && now - lastTime < 33) return; // máx. ~30 por segundo
  send(inp); lastSent = key; lastTime = now;
}
setInterval(() => sendInput(false), 40);

// para pruebas automáticas
window.__afc = { get phase() { return phase; }, stick, pressed, send, setPlane };
