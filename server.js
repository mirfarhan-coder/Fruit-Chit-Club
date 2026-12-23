"use strict";
// Fruit Chits Club server. The server owns every chit and sends each player
// only what that player may see (their own hand, and the fruit of a pass only
// to the passer and the receiver).
const http = require("http"), fs = require("fs"), path = require("path");
const { WebSocketServer } = require("ws");
const PORT = process.env.PORT || 3000, FALL = 2400;
const FR = ["🥭", "🍎", "🍌", "🍊", "🍇", "🍓", "🍍", "🍉", "🍒", "🍋"];
const BN = ["Arjun", "Rohan", "Kabir", "Vikram", "Aman", "Dev", "Neil", "Sam", "Ishan", "Karan"];
const GN = ["Asha", "Meera", "Priya", "Diya", "Isha", "Anya", "Riya", "Tara", "Nisha", "Zoya"];
const HOOD = ["#2f6bff", "#ff4fa3", "#2fbf4f", "#ff9a1f", "#9b3fff", "#19c6d6", "#ee3a3a", "#7ccf2a", "#ffd21f", "#8a6a50"];
const rooms = new Map();
const rI = (v, lo, hi, d) => Number.isInteger(v) && v >= lo && v <= hi ? v : d;
function cleanAv(a, g) {
  a = a && typeof a === "object" ? a : {};
  return { g: (a.g || g) === "f" ? "f" : "m", hair: rI(a.hair, 0, 4, 0), hc: rI(a.hc, 0, 5, 0), skin: rI(a.skin, 0, 4, 1), eyes: rI(a.eyes, 0, 4, 0),
    nose: rI(a.nose, 0, 2, 1), lips: rI(a.lips, 0, 3, 0), out: rI(a.out, 0, 5, 0), acc: rI(a.acc, -1, 5, -1) };
}
const randAv = i => ({ g: Math.random() < .5 ? "m" : "f", hair: rnd(5), hc: rnd(6), skin: rnd(5), eyes: rnd(5), nose: rnd(3), lips: rnd(4), out: i % 6, acc: Math.random() < .3 ? rnd(6) : -1 });

const clean = x => String(x || "").replace(/[<>"&'`]/g, "").trim().slice(0, 12);
const rnd = n => Math.floor(Math.random() * n);
const fourFruit = h => { const c = {}; h.forEach(f => { c[f] = (c[f] || 0) + 1; }); return +Object.keys(c).find(k => c[k] >= 4); };
const four = h => h.length > 0 && h.every(x => x === h[0]);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const token = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
const cnt = (G, s) => G.taken.filter(t => t === s).length;
const free = G => G.taken.map((t, i) => t < 0 ? i : -1).filter(i => i >= 0);
const isBot = (R, s) => s >= R.G.humans || !R.players[s].ws;

// ---------- views (what each player is allowed to know) ----------
function view(R, k) {
  const G = R.G, ch = G.phase === "choose";
  const mp = {};
  if (ch) G.taken.forEach((t, i) => { if (t === k) mp[i] = G.pool[i]; });
  return {
    n: G.n, friends: G.friends, code: G.code, humans: G.humans, gen: G.gen, av: G.av, nm: G.nm, hc: G.hc,
    scores: G.scores, round: G.round, phase: G.phase, msg: G.msg, winner: G.winner, target: G.target,
    diff: G.diff, cid: G.cid, dealId: G.dealId, taken: G.taken, me: k, turn: G.seq ? G.turn : null, cnt: G.hands.map(h => h.length),
    dlIn: G.dl ? Math.max(0, G.dl - Date.now()) : 0,
    mine: ch ? Object.values(mp) : (G.hands[k] || []), mp,
    pass: G.pass ? (G.pass.from != null ? { r: G.pass.r, from: G.pass.from, to: G.pass.to, f: (k === G.pass.from || k === G.pass.to) ? G.pass.f : null } : { r: G.pass.r, gave: G.pass.o[k], got: G.pass.o[(k - 1 + G.n) % G.n] }) : null,
  };
}
function pushAll(R) { R.players.forEach(p => { if (p.ws) send(p.ws, { t: "st", s: view(R, p.seat) }); }); }
function lobby(R) {
  R.players.forEach(p => send(p.ws, { t: "lobby", code: R.code, size: R.size, host: p === R.players[0], tok: p.tok, players: R.players.map(q => ({ name: q.name || "Player", me: q === p })) }));
}
function chatAll(R, seat, x) { R.players.forEach(p => send(p.ws, { t: "chat", seat, x })); }

// ---------- game engine ----------
function clearTimers(R) { if (R.G) { clearTimeout(R.G.tmo); clearTimeout(R.G.claimT); } }
function startGame(R) {
  clearTimers(R);
  const n = R.size, gen = [], nm = [], hc = [], avs = [], c = { m: 0, f: 0 };
  for (let i = 0; i < n; i++) {
    const p = R.players[i], av = p ? p.av : randAv(i), g = av.g; avs.push(av);
    const dn = (g === "f" ? GN : BN)[c[g]++ % 10];
    gen.push(g); nm.push(p && p.name ? p.name : dn);
    hc.push(p && /^#[0-9a-f]{6}$/i.test(p.hood || "") ? p.hood : HOOD[i]);
  }
  R.players.forEach((p, i) => { p.seat = i; });
  R.G = { n, humans: R.players.length, friends: R.friends, code: R.code, gen: gen.join(""), av: avs, nm, hc,
    scores: Array(n).fill(0), round: 0, phase: "pick", msg: "", winner: -1, pass: null, target: R.target, diff: R.diff,
    picks: {}, pool: [], taken: [], hands: [], cid: 0, dealId: 0, dl: 0, autoN: [] };
  deal(R);
}
const dealMs = N => 2790 + 95 * N;
function deal(R) {
  const G = R.G; let hands;
  do {
    const d = []; for (let f = 0; f < G.n; f++) for (let k = 0; k < 4; k++) d.push(f);
    shuffle(d); hands = Array.from({ length: G.n }, (_, i) => d.slice(i * 4, i * 4 + 4));
  } while (hands.some(four));
  G.hands = hands; G.pool = []; G.taken = []; G.cid = Date.now(); G.dealId = G.cid; G.round++; G.seq = G.friends; G.turn = (G.round - 1) % G.n; G.turnId = 0;
  G.phase = "pick"; G.winner = -1; G.pass = null; G.picks = {};
  G.msg = "Pick a chit and pass it left."; G.dl = G.friends ? Date.now() + dealMs(4 * G.n) + 20000 : 0;
  clearTimeout(G.claimT); pushAll(R); arm(R); startTurn(R, dealMs(4 * G.n));
}
function botTakes(R, s) {
  const G = R.G, cid = G.cid, k = 4 - cnt(G, s), f = G.diff === "hard" ? .45 : G.diff === "easy" ? 1.5 : 1;
  for (let j = 0; j < k; j++) setTimeout(() => {
    if (R.G !== G || G.phase !== "choose" || G.cid !== cid) return;
    const fr = free(G);
    if (fr.length && cnt(G, s) < 4) take(R, s, fr[rnd(fr.length)]);
  }, FALL + 400 + (Math.random() * 3200 + j * 500) * f);
}
function take(R, seat, i) {
  const G = R.G;
  if (!G || G.phase !== "choose" || !Number.isInteger(i) || i < 0 || i >= G.taken.length || G.taken[i] >= 0 || cnt(G, seat) >= 4) return;
  G.taken[i] = seat;
  if (free(G).length) { pushAll(R); return; }
  G.hands = Array.from({ length: G.n }, () => []);
  G.taken.forEach((t, k) => G.hands[t].push(G.pool[k]));
  if (G.hands.some(four)) { deal(R); return; }
  G.phase = "pick"; G.msg = "Pick a chit and pass it left."; G.dl = G.friends ? Date.now() + 20000 : 0; G.picks = {};
  pushAll(R); arm(R);
}
function botGive(G, h) {
  const c = {}; h.forEach(f => { c[f] = (c[f] || 0) + 1; });
  let best = h[0]; h.forEach(f => { if (c[f] > c[best]) best = f; });
  if (G.diff === "easy" && Math.random() < .45) return rnd(h.length);
  const o = []; h.forEach((f, i) => { if (f !== best) o.push(i); });
  return o[rnd(o.length)];
}
function startTurn(R, delay) {
  const G = R.G; G.turnId = (G.turnId || 0) + 1; const id = G.turnId;
  if (G.seq && G.phase === "pick" && isBot(R, G.turn))
    setTimeout(() => { if (R.G === G && G.phase === "pick" && G.turnId === id) seqPass(R, G.turn, botGive(G, G.hands[G.turn])); }, delay + 900 + rnd(800));
}
function declare(R, w, auto) {
  const G = R.G; G.winner = w; G.dl = 0;
  if (w < G.humans && R.players[w].ws) { G.phase = "claim"; G.msg = "<b>" + G.nm[w] + "</b> has four! Tap I won!" + auto; clearTimeout(G.claimT); G.claimT = setTimeout(() => claim(R, w), 8000); pushAll(R); arm(R); }
  else win(R, w);
}
function seqPass(R, seat, i) {
  const G = R.G;
  if (!G || G.phase !== "pick" || G.turn !== seat || !Number.isInteger(i) || i < 0 || i >= G.hands[seat].length) return;
  const f = G.hands[seat].splice(i, 1)[0], to = (seat + 1) % G.n;
  G.hands[to].push(f); G.pass = { r: G.round + "." + Date.now(), from: seat, to, f }; G.turn = to;
  const auto = G.autoN.length ? " Auto-passed for " + G.autoN.join(", ") + "." : ""; G.autoN = [];
  let w = -1; for (let q = 0; q < G.n; q++) { const c = {}; G.hands[q].forEach(x => { c[x] = (c[x] || 0) + 1; }); if (Object.values(c).some(n => n >= 4)) { w = q; break; } }
  if (w >= 0) return declare(R, w, auto);
  G.msg = G.nm[seat] + " passed a chit to " + G.nm[to] + ". Now " + G.nm[to] + " passes." + auto;
  G.dl = Date.now() + 1700 + 20000; pushAll(R); arm(R); startTurn(R, 1700);
}
function pick(R, seat, i) {
  const G = R.G;
  if (G && G.seq) return seqPass(R, seat, i);
  if (!G || G.phase !== "pick" || seat >= G.humans || G.picks[seat] != null || !Number.isInteger(i) || i < 0 || i > 3) return;
  G.picks[seat] = i; tryResolve(R);
}
function tryResolve(R) {
  const G = R.G;
  if (!G || G.phase !== "pick") return;
  const need = [];
  for (let s = 0; s < G.humans; s++) if (R.players[s].ws && G.picks[s] == null) need.push(s);
  if (need.length) { G.msg = "Waiting for " + need.length + " player(s)\u2026"; pushAll(R); return; }
  resolve(R);
}
function resolve(R) {
  const G = R.G, n = G.n, give = [], out = [];
  for (let s = 0; s < n; s++) {
    const h = G.hands[s];
    give[s] = (s < G.humans && G.picks[s] != null) ? G.picks[s] : botGive(G, h);
    out[s] = h[give[s]];
  }
  G.hands.forEach((h, s) => h.splice(give[s], 1));
  for (let t = 0; t < n; t++) G.hands[(t + 1) % n].push(out[t]);
  G.pass = { r: G.round + "." + Date.now(), o: out }; G.picks = {};
  const auto = G.autoN.length ? " Auto-passed for " + G.autoN.join(", ") + "." : ""; G.autoN = [];
  let w = -1; for (let q = 0; q < n; q++) if (four(G.hands[q])) { w = q; break; }
  if (w < 0) {
    G.phase = "pick"; G.msg = "Nobody has four. Pass again." + auto; G.dl = G.friends ? Date.now() + 1700 + 20000 : 0;
    pushAll(R); arm(R); return;
  }
  G.winner = w; G.dl = 0;
  if (w < G.humans && R.players[w].ws) {
    G.phase = "claim"; G.msg = "<b>" + G.nm[w] + "</b> has four! Tap I won!" + auto;
    clearTimeout(G.claimT); G.claimT = setTimeout(() => claim(R, w), 8000); pushAll(R); arm(R);
  } else win(R, w);
}
function win(R, w) {
  const G = R.G; G.phase = "won"; G.dl = 0; G.scores[w] += 10;
  G.msg = "<b>" + G.nm[w] + "</b> won with four " + FR[fourFruit(G.hands[w])] + "!";
  if (G.scores[w] >= G.target) { G.phase = "over"; G.msg = "\uD83C\uDFC6 <b>" + G.nm[w] + "</b> reached " + G.target + " points and won the game!"; }
  pushAll(R); arm(R);
}
function claim(R, seat) {
  const G = R.G;
  if (G && G.phase === "claim" && G.winner === seat) { clearTimeout(G.claimT); win(R, seat); }
}
function next(R) {
  const G = R.G; if (!G) return;
  if (G.phase === "won") deal(R); else if (G.phase === "over") startGame(R);
}
function arm(R) {
  const G = R.G; clearTimeout(G.tmo);
  if (G.friends && (G.phase === "pick" || G.phase === "choose") && G.dl)
    G.tmo = setTimeout(() => G.phase === "choose" ? autoChoose(R) : autoPass(R), Math.max(0, G.dl - Date.now()));
}
function autoChoose(R) {
  const G = R.G;
  for (let s = 0; s < G.humans; s++) while (G.phase === "choose" && cnt(G, s) < 4) { const fr = free(G); take(R, s, fr[rnd(fr.length)]); }
}
function autoPass(R) {
  const G = R.G; if (G.phase !== "pick") return;
  if (G.seq) { if (G.turn < G.humans && R.players[G.turn].ws) { G.autoN = [G.nm[G.turn]]; seqPass(R, G.turn, botGive(G, G.hands[G.turn])); } return; }
  const names = [];
  for (let s = 0; s < G.humans; s++) if (R.players[s].ws && G.picks[s] == null) { names.push(G.nm[s]); G.picks[s] = botGive(G, G.hands[s]); }
  G.autoN = names; resolve(R);
}

// ---------- connections ----------
function mkPlayer(ws, m) {
  const av = cleanAv(m.av, m.gender);
  return { ws, name: clean(m.name), gender: av.g, av, hood: String(m.hood || ""), tok: token(), seat: -1 };
}
function handle(ws, m) {
  const R = ws.R, p = ws.p, G = R && R.G;
  switch (m.t) {
    case "create": {
      if (R) drop(ws);
      const size = [4, 6, 8, 10].includes(m.size) ? m.size : 4;
      const target = [100, 200, 300].includes(m.target) ? m.target : 200;
      const diff = ["easy", "normal", "hard"].includes(m.diff) ? m.diff : "normal";
      let code; do { code = String(10000 + rnd(90000)); } while (rooms.has(code));
      const room = { code, size, target, diff, friends: m.mode === "friends", players: [], G: null };
      const pl = mkPlayer(ws, m); room.players.push(pl); ws.R = room; ws.p = pl; rooms.set(code, room);
      if (room.friends) lobby(room);
      else {
        startGame(room);
        setTimeout(() => { if (room.G) chatAll(room, 1, "Good luck!"); }, 1200);
        setTimeout(() => { if (room.G) chatAll(room, 2, "Let\u2019s play!"); }, 2600);
      }
      break;
    }
    case "join": {
      const room = rooms.get(String(m.code || ""));
      if (!room) return send(ws, { t: "err", m: "Room not found.", leave: true });
      const old = m.tok && room.players.find(q => q.tok === m.tok);
      if (old) {
        if (old.ws && old.ws !== ws) { old.ws.R = null; old.ws.p = null; }
        old.ws = ws; ws.R = room; ws.p = old; clearTimeout(room.dead);
        if (room.G) send(ws, { t: "st", s: view(room, old.seat) }); else lobby(room);
        return;
      }
      if (room.G) return send(ws, { t: "err", m: "That game already started.", leave: true });
      if (room.players.length >= room.size) return send(ws, { t: "err", m: "That room is full.", leave: true });
      if (R) drop(ws);
      const pl = mkPlayer(ws, m); room.players.push(pl); ws.R = room; ws.p = pl; lobby(room);
      break;
    }
    case "start": if (R && !G && R.friends && p === R.players[0]) startGame(R); break;
    case "take": if (G && p && p.seat >= 0) take(R, p.seat, m.i); break;
    case "pick": if (G && p && p.seat >= 0) pick(R, p.seat, m.i); break;
    case "won": if (G && p) claim(R, p.seat); break;
    case "next": if (G && p) next(R); break;
    case "chat": {
      if (!G || !p) break;
      const now = Date.now(); if (now - (ws.lc || 0) < 300) break; ws.lc = now;
      const x = String(m.x || "").replace(/[<>"&]/g, "").slice(0, 60);
      if (x) chatAll(R, p.seat, x);
      break;
    }
    case "leave": drop(ws, true); break;
  }
}
function drop(ws, explicit) {
  const R = ws.R, p = ws.p; ws.R = null; ws.p = null;
  if (!R || !p) return;
  if (p.ws !== ws) return;
  if (!R.G) {
    const idx = R.players.indexOf(p);
    if (idx === 0) { R.players.slice(1).forEach(q => { send(q.ws, { t: "err", m: "The host left the room.", leave: true }); if (q.ws) { q.ws.R = null; q.ws.p = null; } }); rooms.delete(R.code); }
    else { R.players.splice(idx, 1); lobby(R); }
    return;
  }
  p.ws = null;
  if (explicit) p.tok = token();
  const G = R.G;
  if (!R.friends || R.players.every(q => !q.ws)) {
    if (!R.friends) { clearTimers(R); rooms.delete(R.code); return; }
    R.dead = setTimeout(() => { if (R.players.every(q => !q.ws)) { clearTimers(R); rooms.delete(R.code); } }, 300000);
    return;
  }
  if (G.phase === "choose") botTakes(R, p.seat);
  else if (G.phase === "pick") { if (G.seq) startTurn(R, 0); else tryResolve(R); }
  else if (G.phase === "claim" && G.winner === p.seat) claim(R, p.seat);
}

const STATIC = fs.existsSync(path.join(__dirname, "public")) ? path.join(__dirname, "public") : __dirname;
const TYPES = { ".html": "text/html; charset=utf-8", ".json": "application/manifest+json", ".js": "text/javascript", ".png": "image/png", ".svg": "image/svg+xml" };
const FILES = new Set(["index.html", "manifest.json", "sw.js", "icon-192.png", "icon-512.png"]);
const srv = http.createServer((q, r) => {
  const u = q.url.split("?")[0].split("#")[0];
  if (u === "/healthz") { r.writeHead(200); return r.end("ok"); }
  const f = u === "/" ? "index.html" : u.slice(1);
  if (FILES.has(f)) {
    fs.readFile(path.join(STATIC, f), (e, d) => {
      if (e) { r.writeHead(404); return r.end("Not found"); }
      r.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-cache" }); r.end(d);
    });
    return;
  }
  r.writeHead(404); r.end("Not found");
});
const wss = new WebSocketServer({ server: srv, path: "/ws", maxPayload: 4096 });
wss.on("connection", ws => {
  ws.alive = true; ws.R = null; ws.p = null;
  ws.on("pong", () => { ws.alive = true; });
  ws.on("message", raw => { let m; try { m = JSON.parse(raw); } catch (e) { return; } if (m && typeof m.t === "string") handle(ws, m); });
  ws.on("close", () => drop(ws));
  ws.on("error", () => {});
});
setInterval(() => wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); }), 30000);
srv.listen(PORT, () => console.log("Fruit Chits Club running on port " + PORT));
