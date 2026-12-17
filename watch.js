// Страница просмотра с анимацией: сцена синхронизируется с YouTube-плеером.
// Состояние сцены — чистая функция времени видео: любая перемотка сразу даёт правильную картинку.
(() => {
const W = 1280, H = 720, GROUND = 560;
const root = document.getElementById("watch");
const base = root.dataset.base;                // /anim/53/
const cv = document.getElementById("stage"), ctx = cv.getContext("2d");
const capEl = document.getElementById("caption"), plotEl = document.getElementById("plot");
cv.width = W; cv.height = H;

// запасные спрайты, если для персонажа нет своего (дополняются из manifest.alias)
let SPRITE_OF = { peasant1: "farmer1", peasant2: "farmer2", peasant3: "farmer3", zombie1: "zombie", zombie2: "zombie", zombie3: "zombie", angel1: "angel" };
// какой спрайт рисовать: вариант по «облику» (look) или статусу — если такая картинка есть, иначе базовая
function spriteKey(a) {
  const base = SPRITE_OF[a.id] && !MAN.sprites[a.id] ? SPRITE_OF[a.id] : a.id;
  for (const v of [a.look, a.status]) if (v && MAN.sprites[a.id + "_" + v]) return a.id + "_" + v;
  return MAN.sprites[base] ? base : MAN.fallback || "shlepa";
}
let HEROES = ["sofia", "yulian", "vitya", "bagira", "titus"], PROPS = ["cart"];   // герои и предметы выпуска — из manifest.json
const img = {};                                 // кэш картинок
function load(name, src) {
  if (!img[name]) { const i = new Image(); i.src = src; img[name] = i; }
  return img[name];
}

let TL, MAN, INFO = {}, scenes = [], events = [], HPD = null;   // HPD — здоровье по ходу выпуска (data/hp/epNN.json)
Promise.all([fetch(base + "timeline.json").then(r => r.json()), fetch(base + "manifest.json").then(r => r.json())]).then(([tl, man]) => {
  TL = tl; MAN = man; HEROES = man.heroes || HEROES; PROPS = man.props || PROPS; SPRITE_OF = { ...SPRITE_OF, ...(man.alias || {}) }; scenes = tl.scenes.slice().sort((a, b) => a.t - b.t);
  events = tl.events.slice().sort((a, b) => a.t - b.t);
  Object.keys(man.sprites).forEach(k => load("s:" + k, base + "sprites/" + k + ".webp"));
  Object.keys(man.bgs).forEach(k => load("b:" + k, base + "bg/" + k + ".webp"));
  INFO = tl.info || {};
  HPD = tl.hp || null; if (HPD) HPD.events.sort((a, b) => a.t - b.t);
  buildPlot(tl.plot || []);
  requestAnimationFrame(frame);
});

// ---------- плеер ----------
// Источник видео: YouTube или зеркало на VK Видео (data-vk, та же запись — таймкоды совпадают).
// Ролики 18+ YouTube на чужих сайтах не показывает: для них сразу VK, для остальных — VK при ошибке встраивания.
const DBG = new URLSearchParams(location.search).get("at");   // ?at=SEC — показать сцену на конкретной секунде без плеера (для проверки)
let ready = false, clock = { t: 0, at: performance.now(), playing: false, rate: 1 };
let P = null;                                   // текущий плеер: { time(), rate(), seek(t), destroy() }
const VK = root.dataset.vk || "", YT_AGE = !!root.dataset.ytAge;
const vbox = root.querySelector(".vbox"), vsrc = document.getElementById("vsrc");
const scripts = {};
function loadScript(src) {
  return scripts[src] || (scripts[src] = new Promise((ok, fail) => { const e = document.createElement("script"); e.src = src; e.onload = ok; e.onerror = fail; document.head.appendChild(e); }));
}
const ytApi = new Promise(ok => { window.onYouTubeIframeAPIReady = ok; });
function useYT(start) {
  vbox.innerHTML = '<div id="yt"></div>';
  loadScript("https://www.youtube.com/iframe_api");
  ytApi.then(() => {
    const yp = new YT.Player("yt", { videoId: root.dataset.video, playerVars: { rel: 0, playsinline: 1, modestbranding: 1, start: Math.floor(start || 0) },
      events: { onReady: () => { ready = true; }, onStateChange: e => { clock.playing = e.data === 1; sync(); },
        onPlaybackRateChange: e => { clock.rate = e.data; },
        onError: e => { if (VK && [100, 101, 150, 153].includes(e.data)) switchTo("vk", "YouTube не показывает это видео на других сайтах — включено VK Видео."); } } });
    P = { time: () => yp.getCurrentTime ? yp.getCurrentTime() : clock.t, rate: () => yp.getPlaybackRate ? yp.getPlaybackRate() : 1,
          seek: t => { yp.seekTo(t, true); yp.playVideo(); }, destroy: () => { try { yp.destroy(); } catch (e) {} } };
  });
}
function useVK(start) {
  const [oid, id] = VK.split("_");
  const f = document.createElement("iframe");
  f.src = `https://vkvideo.ru/video_ext.php?oid=${oid}&id=${id}&hd=2&js_api=1`;
  f.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture; screen-wake-lock"; f.allowFullscreen = true; f.setAttribute("frameborder", "0");
  vbox.innerHTML = ""; vbox.appendChild(f);
  let vt = start || 0, vp = null;
  const me = P = { time: () => vt, rate: () => 1, seek: t => { if (vp) { vp.seek(t); vp.play(); } }, destroy: () => { if (vp) vp.destroy(); } };
  Promise.all([loadScript("https://vk.com/js/api/videoplayer.js"), new Promise(ok => f.addEventListener("load", ok, { once: true }))]).then(() => {
    if (P !== me) return;
    vp = VK_API().VideoPlayer(f);
    const at = d => { if (d && typeof d.time === "number") vt = d.time; };
    vp.on("inited", d => { at(d); ready = true; if (start > 1) { vp.seek(start); vt = start; } });
    vp.on("timeupdate", at); vp.on("seeked", d => { at(d); sync(); });
    for (const ev of ["started", "resumed"]) vp.on(ev, d => { at(d); clock.playing = true; sync(); });
    for (const ev of ["paused", "ended", "error", "adStarted"]) vp.on(ev, d => { at(d); clock.playing = false; sync(); });
  });
}
const VK_API = () => window.VK;                 // глобальный объект API VK (имя VK занято id ролика)
function switchTo(src, why) {
  const t = P ? P.time() : 0;
  if (P) P.destroy();
  P = null; ready = false; clock.playing = false;
  try { localStorage.setItem("watch-src", src); } catch (e) {}
  (src === "vk" ? useVK : useYT)(t);
  showSrc(src, why);
}
function showSrc(src, why) {
  if (!VK) return;
  vsrc.hidden = false;
  vsrc.innerHTML = (why ? `<span class="why">${why}</span> ` : "") + "Видео: " +
    [["yt", "YouTube"], ["vk", "VK Видео"]].map(([k, n]) => k === src ? `<b>${n}</b>` : `<button type="button" data-src="${k}">${n}</button>`).join(" · ") +
    (YT_AGE ? ` <span class="note">· на YouTube у выпуска ограничение 18+, встроенный плеер его не показывает</span>` : "");
  const b = vsrc.querySelector("button"); if (b) b.onclick = () => switchTo(b.dataset.src);
}
function sync() { if (!ready || !P) return; clock.t = P.time(); clock.at = performance.now(); clock.rate = P.rate(); }
function now() {
  if (DBG != null) return +DBG;
  if (!ready || !P) return clock.t;
  const real = P.time();
  if (!clock.playing) { clock.t = real; clock.at = performance.now(); clock.lastReal = real; return real; }
  let guess = clock.t + (performance.now() - clock.at) / 1000 * clock.rate;
  if (real !== clock.lastReal) {                 // пришло новое значение от плеера: мягко подтягиваем
    clock.lastReal = real;
    guess = Math.abs(real - guess) > 0.4 ? real : guess + (real - guess) * 0.3;
  }
  clock.t = guess; clock.at = performance.now(); return guess;
}
function seek(t) { if (ready && P) P.seek(Math.max(0, t - 1)); }
{
  let pref = null; try { pref = localStorage.getItem("watch-src"); } catch (e) {}
  const src = VK && (YT_AGE || pref === "vk") ? "vk" : "yt";
  if (src === "vk") useVK(0); else useYT(0);
  showSrc(src);
}

// ---------- сюжет под сценой ----------
function fmt(t) { t = Math.floor(t); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0"); }
const esc = x => String(x).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// значки бросков на пункте сюжета: кубик на каждый бросок (больше шести — кубик и число), крит 20 — золотой, крит 1 — красный
const D20 = cls => `<svg class="d20${cls}" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1 14.5 4.8v6.4L8 15 1.5 11.2V4.8z"/><path d="M8 1 4.6 10.4h6.8zM1.5 4.8l3.1 5.6M14.5 4.8l-3.1 5.6M4.6 10.4 8 15l3.4-4.6"/></svg>`;
function dice(p) {
  const n = p.rolls || 0; if (!n) return "";
  const n20 = p.n20 || 0, n1 = p.n1 || 0, word = n % 10 === 1 && n % 100 !== 11 ? "бросок" : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? "броска" : "бросков";
  const tip = `${n} ${word} на экране` + (n20 ? ` · крит 20: ${n20}` : "") + (n1 ? ` · крит 1: ${n1}` : "");
  const icons = n <= 6 ? Array.from({ length: n }, (_, i) => D20(i < n20 ? " c20" : i < n20 + n1 ? " c1" : "")).join("")
                       : D20(n20 ? " c20" : n1 ? " c1" : "") + `<b>×${n}</b>`;
  return `<span class="rolls-n" title="${tip}">${icons}</span>`;
}
// значки монет на пункте сюжета: получено — золотая монета, потрачено (переброс, отдана) — монета со знаком минус
const COIN = cls => `<svg class="coin${cls}" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5"/><circle cx="8" cy="8" r="4"/>${cls ? '<path d="M5.5 8h5"/>' : ""}</svg>`;
function coinWord(n) { return n % 10 === 1 && n % 100 !== 11 ? "монета" : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? "монеты" : "монет"; }
function coins(p) {
  const out = [];
  for (const [n, cls, verb] of [[p.coin_in || 0, "", "получено"], [p.coin_out || 0, " out", "потрачено"]]) {
    if (!n) continue;
    const icons = n <= 6 ? Array.from({ length: n }, () => COIN(cls)).join("") : COIN(cls) + `<b>×${n}</b>`;
    out.push(`<span class="coins-n${cls}" title="${verb}: ${n} ${coinWord(n)}">${icons}</span>`);
  }
  if (out.length && p.coin_bal != null)
    out.push(`<span class="coins-bal" title="монет на столе после этого: ${p.coin_bal}">= ${p.coin_bal}</span>`);
  return out.join("");
}
let plotItems = [];
function buildPlot(items) {
  plotItems = items;
  plotEl.innerHTML = items.map((p, i) => `<li data-i="${i}"${p.fight ? ' class="fight"' : ""}><button type="button"><span class="tc">${fmt(p.t)}</span> ${esc(p.text)}${dice(p)}${coins(p)}</button></li>`).join("");
  plotEl.addEventListener("click", e => { const b = e.target.closest("li"); if (b) seek(items[+b.dataset.i].t); });
}
let lastPlot = -2;
function markPlot(t) {
  let k = -1; plotItems.forEach((p, i) => { if (p.t <= t) k = i; });
  if (k === lastPlot) return; lastPlot = k;
  plotEl.querySelectorAll("li").forEach((li, i) => li.classList.toggle("now", i === k));
}

// ---------- симуляция ----------
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = p => p * p * (3 - 2 * p);
function sceneAt(t) { let s = scenes[0]; for (const c of scenes) if (c.t <= t) s = c; return s; }
function hashy(id) { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
const px = x => x / 100 * W;

function simulate(t) {
  const sc = sceneAt(t), i = scenes.indexOf(sc), end = i + 1 < scenes.length ? scenes[i + 1].t : 1e9;
  const A = {}, fx = [], bubbles = [], floats = [], act = {};
  const get = id => A[id] || (A[id] = { id, x: 50, face: 1, vis: false, alive: true, mv: null, hitAt: -9, status: null, look: null, lunge: null, dieAt: null, reviveAt: null });
  for (const [id, c] of Object.entries(sc.cast || {})) { const a = get(id); a.x = c.x; a.vis = true; a.look = c.look || null; a.face = c.face || (c.x > 62 ? -1 : 1); }
  const X = (a, tm) => { const m = a.mv; if (!m) return a.x; const p = clamp((tm - m.t0) / m.dur, 0, 1); return m.x0 + (m.x1 - m.x0) * ease(p); };
  for (const e of events) {
    if (e.t < sc.t || e.t >= end) continue;
    if (e.t > t) break;
    const a = e.id ? get(e.id) : null;
    const cur = a ? X(a, e.t) : 0;
    switch (e.do) {
      case "move": a.vis = true; a.mv = { x0: cur, x1: e.x, t0: e.t, dur: Math.max(e.dur || 2, .3) }; a.x = cur; a.face = e.x >= cur ? 1 : -1; break;
      case "face": a.face = e.dir; break;
      case "enter": a.vis = true; a.alive = true; a.x = e.from; a.mv = { x0: e.from, x1: e.x, t0: e.t, dur: Math.max(e.dur || 2, .3) }; a.face = e.x >= e.from ? 1 : -1; break;
      case "exit": a.mv = { x0: cur, x1: e.x, t0: e.t, dur: Math.max(e.dur || 2, .3), gone: true }; a.x = cur; a.face = e.x >= cur ? 1 : -1; break;
      case "attack": {
        if (e.target === e.id) break;
        const tg = get(e.target), dur = e.dur || 1, hit = e.t + dur * .5, tx = X(tg, hit), kind = ATK[e.kind] ? e.kind : "melee", K = ATK[kind];
        a.face = tx >= cur ? 1 : -1;
        const dpx = Math.abs(tx - cur) / 100 * W;   // снаряд летит со своей скоростью; огонь — струя, молния — мгновенно, кара — столп с неба
        const fly = K.pr === "flame" ? .55 : K.pr === "bolt" ? .06 : K.pr === "smite" ? .4 : K.v ? clamp(dpx / K.v, K.pr === "bullet" ? .1 : .28, .7) : 0;
        a.lunge = { t0: e.t, hit, rel: hit - fly, from: cur, to: tx - a.face * (kind === "charge" ? 5 : 8), face: a.face, kind };
        tg.hitAt = hit; tg.hitDir = a.face; tg.hitKind = kind;
        act[e.id] = Math.max(act[e.id] || 0, e.t + dur); act[e.target] = Math.max(act[e.target] || 0, hit + 1);
        floats.push({ id: e.target, text: e.dmg, t0: hit });
        fx.push({ kind: "atk", atk: kind, id: e.id, tg: e.target, x1: tx, rel: hit - fly, hit, t0: hit - fly - 1.1, dur: fly + 2.1 });
        break;
      }
      case "hurt": { const tg = get(e.id); act[e.id] = Math.max(act[e.id] || 0, e.t + 1.2); tg.hitAt = e.t; tg.hitDir = 0; floats.push({ id: e.id, text: e.dmg, t0: e.t }); break; }
      case "die": a.alive = false; a.dieAt = e.t; a.x = cur; a.mv = null; break;
      case "revive": a.alive = true; a.reviveAt = e.t; break;
      case "status": a.status = e.kind === "none" ? null : e.kind; break;
      case "look": a.look = e.as === "none" ? null : e.as; break;
      case "say": bubbles.push({ id: e.id, text: e.text, t0: e.t, dur: e.dur || 3 }); act[e.id] = Math.max(act[e.id] || 0, e.t + (e.dur || 3)); break;
      case "fx": fx.push({ kind: e.kind, x: e.x, t0: e.t, dur: e.dur || 2, id: e.id }); break;
    }
  }
  const active = Object.keys(act).filter(id => act[id] > t);
  let shake = 0;                                  // тряска кадра в момент попадания
  for (const a of Object.values(A)) { const L = a.lunge; if (L && t >= L.hit && t < L.hit + .22) shake = Math.max(shake, (SHAKE[L.kind] || 4) * (1 - (t - L.hit) / .22)); }
  return { sc, i, end, A, fx, bubbles, floats, X, active, shake };
}

// ---------- отрисовка ----------
const baseY = id => PROPS.includes(id) ? GROUND + 34 : GROUND + (hashy(id) % 5) * 13 - 14;
function drawBg(name, alpha = 1) {
  const im = img["b:" + name]; if (!im || !im.complete || !im.naturalWidth) { ctx.fillStyle = "#222"; ctx.fillRect(0, 0, W, H); return; }
  const r = Math.max(W / im.naturalWidth, H / im.naturalHeight), w = im.naturalWidth * r, h = im.naturalHeight * r;
  ctx.globalAlpha = alpha; ctx.drawImage(im, (W - w) / 2, (H - h) / 2, w, h); ctx.globalAlpha = 1;
}
const tintCv = document.createElement("canvas"), tintCtx = tintCv.getContext("2d");
function drawSprite(key, x, y, o) {
  const im = img["s:" + key], meta = MAN.sprites[key];
  if (!im || !im.complete || !im.naturalWidth) return null;
  let h = (meta.h || 0) * (o.scale || 1), w = im.naturalWidth * h / im.naturalHeight;
  if (meta.w) { w = meta.w * (o.scale || 1); h = im.naturalHeight * w / im.naturalWidth; }   // лежачие — по ширине
  ctx.save();
  ctx.translate(x, y + (o.dy || 0));
  if (o.rot) ctx.rotate(o.rot);
  if (o.face < 0) ctx.scale(-1, 1);
  ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
  if (o.frozen) ctx.filter = "grayscale(.8) brightness(1.15) sepia(.3) hue-rotate(170deg)";
  if (o.tint) {
    tintCv.width = Math.ceil(w); tintCv.height = Math.ceil(h);
    tintCtx.clearRect(0, 0, w, h); tintCtx.drawImage(im, 0, 0, w, h);
    tintCtx.globalCompositeOperation = "source-atop"; tintCtx.fillStyle = `rgba(255,30,30,${o.tint})`; tintCtx.fillRect(0, 0, w, h);
    tintCtx.globalCompositeOperation = "source-over";
    ctx.drawImage(tintCv, -w / 2, -h);
  } else ctx.drawImage(im, -w / 2, -h, w, h);
  ctx.restore();
  return { h, w };
}
function shadow(x, y, w, a = .35) { ctx.save(); ctx.fillStyle = `rgba(0,0,0,${a})`; ctx.beginPath(); ctx.ellipse(x, y - 2, w * .42, w * .09, 0, 0, 7); ctx.fill(); ctx.restore(); }

const BADGE = { paralyzed: "парализован", sleep: "спит", nakedsleep: "спит голый", naked: "голый", stun: "оглушён", shrunk: "уменьшен",
  chained: "в кандалах", caged: "в клетке", burning: "горит", poisoned: "отравлен" };
function drawActors(S, t) {
  const list = Object.values(S.A).filter(a => a.vis || a.mv);
  const info = {};
  const rows = list.map(a => {
    let x = S.X(a, t), vis = a.vis, alpha = 1, dy = 0, rot = 0, tint = 0, face = a.face, scale = 1, off = 0;
    if (a.mv && a.mv.gone && t >= a.mv.t0 + a.mv.dur) vis = false;
    let atk = false, ghost = false;
    const P = a.lunge && a.alive ? atkPose(a.lunge, t) : null;
    if (P) { x = P.x; dy = P.dy; rot = P.rot; face = a.lunge.face; atk = !!P.atk; ghost = !!P.ghost; }
    const since = t - a.hitAt;
    if (since >= 0 && since < .7) {                  // урон: красная вспышка, тряска, отброс и пошатывание (сила — по виду удара)
      const d = 1 - since / .7, kb = KNOCK[a.hitKind] || 18;
      tint = .7 * d; off = (a.hitDir || 0) * kb * Math.sin(Math.min(since / .2, 1) * Math.PI / 2) * d + Math.sin(since * 70) * 5 * d;
      rot += (a.hitDir || 0) * .13 * Math.sin(Math.min(since / .15, 1) * Math.PI / 2) * d;
    }
    if (!a.alive && a.dieAt != null) { const p = clamp((t - a.dieAt) / .6, 0, 1); rot = -ease(p) * Math.PI / 2 * (a.face || 1) * -1; dy = ease(p) * 0; alpha = .9 - .2 * p; tint = Math.max(tint, .15 * p); }
    else if (a.reviveAt != null && t - a.reviveAt < .8) { rot = (1 - (t - a.reviveAt) / .8) * 1.3 * a.face; }
    if (a.status === "invisible") alpha = .35;
    const moving = a.mv && t < a.mv.t0 + a.mv.dur && t >= a.mv.t0;
    if (moving && !P) dy += -Math.abs(Math.sin(t * 9 + hashy(a.id))) * 7;
    else if (a.alive && !P) dy += Math.sin(t * 2 + hashy(a.id)) * 1.6;   // дыхание
    return { a, x: px(x) + off, y: baseY(a.id), vis, alpha, dy, rot, tint, face, scale, atk, ghost };
  }).filter(r => r.vis).sort((p, q) => p.y - q.y);
  for (const r of rows) {
    const key0 = spriteKey(r.a), key = r.atk && MAN.sprites[key0 + "_atk"] ? key0 + "_atk" : key0;   // поза удара, если нарисована
    const meta = MAN.sprites[key] || { h: 280 }, variant = key0 !== r.a.id && MAN.sprites[r.a.id + "_" + (r.a.look || r.a.status)];
    shadow(r.x, r.y, meta.w ? meta.w * .8 : meta.h * .5, (r.a.alive ? .35 : .2) * clamp(1 + r.dy / 300, .3, 1));
    if (r.ghost) for (const [g, al] of [[3.2, .14], [1.6, .26]])   // след рывка
      drawSprite(key, r.x - r.face * px(g), r.y, { face: r.face, alpha: al * r.alpha, dy: r.dy * (1 + g * .04), rot: r.rot * .7 });
    const sz = drawSprite(key, r.x, r.y, { face: r.face, alpha: r.alpha, dy: r.dy, rot: r.rot, tint: r.tint, frozen: r.a.status === "paralyzed" && !variant });
    info[r.a.id] = { x: r.x, y: r.y, top: r.y + r.dy - (sz ? sz.h : meta.h), h: sz ? sz.h : meta.h, w: sz ? sz.w : meta.h * .5, face: r.face };
    if (r.a.status && BADGE[r.a.status] && r.a.alive && !variant) badge(BADGE[r.a.status], r.x, info[r.a.id].top - 6);
  }
  return info;
}
function badge(text, x, y) {
  ctx.save(); ctx.font = "600 17px system-ui,sans-serif"; const w = ctx.measureText(text).width + 18;
  ctx.fillStyle = "rgba(20,14,30,.85)"; ctx.strokeStyle = "#e8b64c"; ctx.lineWidth = 1.5;
  rr(x - w / 2, y - 26, w, 24, 12); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#f3d58a"; ctx.textAlign = "center"; ctx.fillText(text, x, y - 9); ctx.restore();
}
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function wrap(text, maxW) {
  const words = String(text).split(/\s+/), lines = []; let cur = "";
  for (const w of words) { const tt = cur ? cur + " " + w : w; if (ctx.measureText(tt).width > maxW && cur) { lines.push(cur); cur = w; } else cur = tt; }
  if (cur) lines.push(cur); return lines;
}
function drawActive(S, t, info) {
  for (const id of S.active) {
    const p = info[id]; if (!p) continue;
    const k = .75 + .25 * Math.sin(t * 6);
    ctx.save(); ctx.strokeStyle = `rgba(255,214,90,${k})`; ctx.lineWidth = 4; ctx.shadowColor = "#ffd65a"; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.ellipse(p.x, p.y - 2, Math.max(p.h * .3, 50), 14, 0, 0, 7); ctx.stroke(); ctx.restore();
  }
}
// наведение на карточку под сценой: фигурка этого персонажа подсвечивается на сцене (столб света, кольцо, стрелка над головой)
let hoverId = null;
function drawHover(t, info) {
  const p = hoverId && info[hoverId]; if (!p) return;
  const k = .8 + .2 * Math.sin(t * 5), top = p.top, w = Math.max(p.h * .32, 54);
  ctx.save();
  const g = ctx.createLinearGradient(0, top - 30, 0, p.y); g.addColorStop(0, "rgba(255,240,190,0)"); g.addColorStop(1, `rgba(255,240,190,${.28 * k})`);
  ctx.fillStyle = g; ctx.fillRect(p.x - w, top - 30, w * 2, p.y - top + 30);
  ctx.strokeStyle = `rgba(255,248,220,${k})`; ctx.lineWidth = 5; ctx.shadowColor = "#fff2c0"; ctx.shadowBlur = 18;
  ctx.beginPath(); ctx.ellipse(p.x, p.y - 2, w, 15, 0, 0, 7); ctx.stroke();
  const ay = Math.max(30, top - 22 - Math.abs(Math.sin(t * 4)) * 8);
  ctx.fillStyle = "#fff2c0"; ctx.strokeStyle = "#2a1d12"; ctx.lineWidth = 2.5; ctx.shadowBlur = 10;
  ctx.beginPath(); ctx.moveTo(p.x - 16, ay - 20); ctx.lineTo(p.x + 16, ay - 20); ctx.lineTo(p.x, ay); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}
function drawBubbles(S, t, info) {
  for (const b of S.bubbles) {
    if (t < b.t0 || t > b.t0 + b.dur) continue;
    const p = info[b.id]; if (!p) continue;
    ctx.save(); ctx.font = "500 21px system-ui,sans-serif";
    const lines = wrap(b.text, 300), w = Math.min(330, Math.max(...lines.map(l => ctx.measureText(l).width)) + 28), h = lines.length * 26 + 18;
    const a = clamp((t - b.t0) / .2, 0, 1) * clamp((b.t0 + b.dur - t) / .25, 0, 1);
    ctx.globalAlpha = a;
    let bx = clamp(p.x - w / 2, 10, W - w - 10), by = Math.max(10, p.top - h - 18);
    ctx.fillStyle = "#fbf3dc"; ctx.strokeStyle = "#2a1d12"; ctx.lineWidth = 2.5;
    rr(bx, by, w, h, 14); ctx.fill(); ctx.stroke();
    ctx.beginPath(); const tx = clamp(p.x, bx + 20, bx + w - 20); ctx.moveTo(tx - 9, by + h - 1); ctx.lineTo(tx + 3, by + h + 15); ctx.lineTo(tx + 10, by + h - 1); ctx.fillStyle = "#fbf3dc"; ctx.fill();
    ctx.beginPath(); ctx.moveTo(tx - 9, by + h); ctx.lineTo(tx + 3, by + h + 15); ctx.lineTo(tx + 10, by + h); ctx.stroke();
    ctx.fillStyle = "#2a1d12"; ctx.textAlign = "left"; lines.forEach((l, i) => ctx.fillText(l, bx + 14, by + 31 + i * 26));
    ctx.restore();
  }
}
function drawFloats(S, t, info) {
  for (const f of S.floats) {
    const p = info[f.id], k = (t - f.t0) / 1.5; if (!p || k < 0 || k > 1 || !f.text) continue;
    const crit = /крит/i.test(f.text), miss = /мимо|промах/i.test(f.text);
    ctx.save(); ctx.globalAlpha = 1 - Math.pow(k, 3); ctx.textAlign = "center";
    ctx.font = `800 ${crit ? 46 : 36}px system-ui,sans-serif`; ctx.lineWidth = 6; ctx.strokeStyle = "#1a0b0b"; ctx.lineJoin = "round";
    const x = p.x + Math.sin(k * 5) * 6, y = p.top + 40 - k * 80 - (crit ? 10 : 0), txt = /^\d+$/.test(f.text) ? "−" + f.text : f.text;
    ctx.strokeText(txt, x, y); ctx.fillStyle = miss ? "#c9c9d4" : crit ? "#ffd23f" : "#ff5a4a"; ctx.fillText(txt, x, y); ctx.restore();
  }
}
// ---------- удары ----------
// attack.kind: как движется атакующий (mv) и что летит к цели (pr, скорость v px/с) или вспыхивает на ней (im); c — цвет магии.
// Удар приходится на середину dur события; до него — замах, после — стоп-кадр попадания и возврат на место.
const ATK = {
  melee: { mv: "dash", im: "slash" }, claw: { mv: "pounce", im: "claw" }, bite: { mv: "pounce", im: "bite" },
  charge: { mv: "dash", im: "dust" }, swoop: { mv: "swoop", im: "slash" },
  shot: { mv: "aim", pr: "arrow", v: 2400 }, gun: { mv: "kick", pr: "bullet", v: 6000 }, throw: { mv: "throw", pr: "spin", v: 1500 },
  spell: { mv: "cast", pr: "orb", v: 1400, c: [200, 130, 255] }, fire: { mv: "cast", pr: "flame", c: [255, 140, 30] },
  ice: { mv: "cast", pr: "shard", v: 1900, c: [170, 225, 255] }, lightning: { mv: "cast", pr: "bolt", c: [190, 215, 255] },
  holy: { mv: "cast", pr: "smite", c: [255, 230, 150] }, dark: { mv: "cast", pr: "orb", v: 1100, c: [150, 60, 200] },
  poison: { mv: "cast", pr: "spit", v: 1300, c: [130, 220, 80] },
};
const KNOCK = { charge: 70, swoop: 44, melee: 30, claw: 26, bite: 26, gun: 24, lightning: 30, holy: 28, fire: 20 };
const SHAKE = { charge: 12, swoop: 9, gun: 6, lightning: 9, holy: 7, melee: 5, claw: 4, bite: 4 };
// поза атакующего в момент t: x — в процентах ширины, dy — подъём (минус — вверх), rot — наклон; atk — рисовать позу удара; ghost — след рывка
function atkPose(L, t) {
  if (!L) return null;
  const f = L.face, D = L.to - L.from, R = (a, b) => clamp((t - a) / (b - a), 0, 1), mv = ATK[L.kind].mv;
  if (mv === "dash") {                                  // рывок к цели: отступ-замах, бросок, стоп-кадр, возврат
    const ch = L.kind === "charge", w0 = L.hit - (ch ? .8 : .5), s0 = L.hit - (ch ? .32 : .17), back = L.hit + (ch ? .2 : .12), end = L.hit + .75;
    const lean = ch ? .34 : .22, step = ch ? 3 : 2;
    if (t < w0 || t > end) return null;
    if (t < s0) { const p = ease(R(w0, s0)); return { x: L.from - f * step * p, dy: 0, rot: -f * (ch ? .08 : .15) * p }; }
    if (t < L.hit) { const p = R(s0, L.hit); return { x: L.from - f * step * (1 - p) + (D + f * step) * p * p, dy: ch ? 0 : -Math.sin(Math.PI * p) * 16, rot: f * lean * p, atk: true, ghost: true }; }
    if (t < back) return { x: L.to, dy: 0, rot: f * lean, atk: true };
    const p = ease(R(back, end)); return { x: L.to - D * p, dy: -Math.sin(Math.PI * p) * 8, rot: f * lean * (1 - p), atk: p < .25 };
  }
  if (mv === "pounce") {                                // прыжок с когтями или пастью: присел, дуга в воздухе, отскок назад
    const w0 = L.hit - .55, s0 = L.hit - .3, back = L.hit + .15, end = L.hit + .8;
    if (t < w0 || t > end) return null;
    if (t < s0) { const p = ease(R(w0, s0)); return { x: L.from - f * .8 * p, dy: 0, rot: -f * .16 * p }; }
    if (t < L.hit) { const p = R(s0, L.hit); return { x: L.from - f * .8 + (D + f * .8) * ease(p), dy: -Math.sin(Math.PI * p) * 120, rot: f * (.55 * p - .15), atk: true, ghost: true }; }
    if (t < back) return { x: L.to, dy: 0, rot: f * .3, atk: true };
    const p = R(back, end); return { x: L.to - D * ease(p), dy: -Math.sin(Math.PI * p) * 70, rot: -f * .18 * Math.sin(Math.PI * p) };
  }
  if (mv === "swoop") {                                 // подлёт: взмыл вверх и назад, пикирует на цель, уходит вверх и обратно
    const w0 = L.hit - 1.05, s0 = L.hit - .42, back = L.hit + .15, end = L.hit + 1;
    if (t < w0 || t > end) return null;
    if (t < s0) { const p = ease(R(w0, s0)); return { x: L.from - f * 4 * p, dy: -240 * p, rot: -f * .25 * p }; }
    if (t < L.hit) { const p = R(s0, L.hit); return { x: L.from - f * 4 + (D + f * 4) * p * p, dy: -240 * (1 - p * p), rot: f * (.7 * p - .25), atk: true, ghost: true }; }
    if (t < back) return { x: L.to, dy: 0, rot: f * .4, atk: true };
    const p = ease(R(back, end)); return { x: L.to - D * p, dy: -Math.sin(Math.PI * p) * 190, rot: -f * .22 * Math.sin(Math.PI * p) };
  }
  if (mv === "aim" || mv === "kick" || mv === "throw") { // выстрел и бросок: прицел или замах, выпуск, отдача
    const r = L.rel, w0 = r - .5, end = r + .65, thr = mv === "throw";
    if (t < w0 || t > end) return null;
    if (t < r) { const p = ease(R(w0, r)); return { x: L.from - (thr ? f * 1.5 * p : 0), dy: thr ? -6 * p : 0, rot: -f * (thr ? .24 : .05) * p, atk: !thr || p > .85 }; }
    const p = R(r, end), k = Math.exp(-p * 6);
    if (thr) return { x: L.from - f * 1.5 * (1 - Math.min(p * 4, 1)) + f * 2.5 * Math.sin(Math.PI * Math.min(p * 1.4, 1)), dy: 0, rot: f * .28 * k, atk: p < .35 };
    const gun = mv === "kick";
    return { x: L.from - f * (gun ? 2.4 : 1.1) * Math.sin(Math.PI * Math.min(p * 1.4, 1)), dy: 0, rot: -f * (gun ? .16 : .08) * k, atk: p < .5 };
  }
  // cast: заклинатель приподнимается, копит силу и выбрасывает её вперёд
  const r = L.rel, w0 = r - .6, end = Math.max(L.hit, r) + .5;
  if (t < w0 || t > end) return null;
  if (t < r) { const p = ease(R(w0, r)); return { x: L.from - f * .8 * p, dy: -14 * p, rot: -f * .06 * p, atk: p > .55 }; }
  const p = R(r, end);
  return { x: L.from - f * .8 * (1 - Math.min(p * 3, 1)) + f * 1.2 * Math.sin(Math.PI * Math.min(p * 1.6, 1)), dy: -14 * (1 - p), rot: f * .09 * Math.sin(Math.PI * Math.min(p * 1.6, 1)), atk: p < .6 };
}
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a, 0, 1)})`;
function glow(x, y, r, c, a) { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(255,255,255,${clamp(a, 0, 1)})`); g.addColorStop(.35, rgba(c, a * .85)); g.addColorStop(1, rgba(c, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
function star(x, y, r, n, rot) { ctx.beginPath(); for (let i = 0; i < n * 2; i++) { const a = rot + i * Math.PI / n, rr2 = i % 2 ? r * .38 : r; ctx.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); } ctx.closePath(); }
// белая вспышка на весь кадр: молния и кара небесная
function drawFlash(S, t) {
  let a = 0;
  for (const f of S.fx) if (f.kind === "atk" && (f.atk === "lightning" || f.atk === "holy") && t >= f.hit && t < f.hit + .18) a = Math.max(a, .38 * (1 - (t - f.hit) / .18));
  if (a) { ctx.fillStyle = `rgba(255,255,245,${a})`; ctx.fillRect(0, 0, W, H); }
}
function drawAtk(f, t, info) {
  const K = ATK[f.atk] || ATK.melee, p = info[f.id], q = info[f.tg], c = K.c || [255, 230, 180];
  const tx = q ? q.x : px(f.x1), ty = q ? q.top + q.h * .5 : GROUND - 140;
  const fc = p ? p.face : (tx >= (p ? p.x : 0) ? 1 : -1);
  const hx = p ? p.x + fc * p.w * .3 : tx - 300, hy = p ? p.top + p.h * .42 : ty;   // рука/пасть атакующего
  const u = clamp((t - f.rel) / Math.max(f.hit - f.rel, .001), 0, 1), dx = tx - hx, dy0 = ty - hy, dist = Math.hypot(dx, dy0) || 1;
  // накопление силы у заклинателя
  if (K.mv === "cast" && t > f.rel - .55 && t < f.rel + .05) {
    const k = clamp((t - f.rel + .55) / .55, 0, 1);
    glow(hx, hy, 10 + 26 * k, c, .5 + .5 * k);
    for (let i = 0; i < 8; i++) { const a = i * .785 + t * 6, rr2 = 50 * (1 - ((t * 2.5 + i / 8) % 1)); ctx.fillStyle = rgba(c, .8 * k); ctx.beginPath(); ctx.arc(hx + Math.cos(a) * rr2, hy + Math.sin(a) * rr2, 3, 0, 7); ctx.fill(); }
  }
  const arcAt = (v, hgt) => [hx + dx * v, hy + dy0 * v - Math.sin(Math.PI * v) * hgt];
  if (t >= f.rel && t < f.hit) {                      // снаряд в полёте
    if (K.pr === "arrow") {
      const hg = Math.min(70, dist * .08), [x, y] = arcAt(u, hg), [x2, y2] = arcAt(Math.min(u + .02, 1), hg), a = Math.atan2(y2 - y, x2 - x);
      ctx.strokeStyle = "rgba(255,250,220,.35)"; ctx.lineWidth = 2; ctx.beginPath(); const [x0, y0] = arcAt(Math.max(u - .15, 0), hg); ctx.moveTo(x0, y0); ctx.lineTo(x, y); ctx.stroke();
      ctx.translate(x, y); ctx.rotate(a); ctx.strokeStyle = "#5a3b1e"; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-46, 0); ctx.lineTo(6, 0); ctx.stroke();
      ctx.fillStyle = "#d9d9e0"; ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(4, -6); ctx.lineTo(4, 6); ctx.fill();
      ctx.fillStyle = "#c03a2b"; ctx.beginPath(); ctx.moveTo(-46, 0); ctx.lineTo(-36, -7); ctx.lineTo(-30, 0); ctx.lineTo(-36, 7); ctx.fill();
    } else if (K.pr === "bullet") {
      const x = hx + dx * u, y = hy + dy0 * u, g = ctx.createLinearGradient(x - dx / dist * 140, y - dy0 / dist * 140, x, y);
      g.addColorStop(0, "rgba(255,220,120,0)"); g.addColorStop(1, "rgba(255,250,210,1)"); ctx.strokeStyle = g; ctx.lineWidth = 5; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(x - dx / dist * 140, y - dy0 / dist * 140); ctx.lineTo(x, y); ctx.stroke();
    } else if (K.pr === "spin") {
      const [x, y] = arcAt(u, dist * .22); ctx.translate(x, y); ctx.rotate(t * 22 * fc);
      ctx.fillStyle = "#cfd3da"; ctx.beginPath(); ctx.moveTo(26, 0); ctx.lineTo(0, -5); ctx.lineTo(0, 5); ctx.fill(); ctx.fillStyle = "#6b4423"; ctx.fillRect(-16, -4, 16, 8);
    } else if (K.pr === "orb" || K.pr === "spit") {
      const hg = K.pr === "spit" ? dist * .15 : 20;
      for (let i = 6; i >= 0; i--) { const [x, y] = arcAt(Math.max(u - i * .035, 0), hg); glow(x, y + Math.sin(t * 30 + i) * 3, (K.pr === "spit" ? 18 : 34) * (1 - i / 9), c, (1 - i / 7) * .9); }
    } else if (K.pr === "shard") {
      for (let i = 0; i < 3; i++) { const v = clamp(u * 1.25 - i * .12, 0, 1); if (v <= 0 || v >= 1) continue; const x = hx + dx * v, y = hy + dy0 * v + (i - 1) * 16;
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(dy0, dx)); ctx.fillStyle = "rgba(200,240,255,.95)"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(24, 0); ctx.lineTo(-14, -7); ctx.lineTo(-8, 0); ctx.lineTo(-14, 7); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
    }
  }
  if (K.pr === "bullet" && t >= f.rel && t < f.rel + .9) {   // вспышка выстрела и дымок
    const k = (t - f.rel);
    if (k < .09) { ctx.fillStyle = "#fff6c8"; star(hx + fc * 10, hy, 30 * (1 - k / .09) + 10, 7, t * 9); ctx.fill(); glow(hx + fc * 10, hy, 50, [255, 200, 80], 1 - k / .09); }
    for (let i = 0; i < 5; i++) { const kk = clamp(k * 1.4 - i * .06, 0, 1); if (!kk) continue; ctx.fillStyle = `rgba(200,200,205,${.45 * (1 - kk)})`; ctx.beginPath(); ctx.arc(hx + fc * (12 + i * 8), hy - kk * 60 - i * 4, 8 + kk * 22, 0, 7); ctx.fill(); }
  }
  if (K.pr === "flame" && t >= f.rel && t < f.hit + .35) {     // струя пламени конусом
    const reach = clamp((t - f.rel) / .22, 0, 1), fade = clamp((f.hit + .35 - t) / .2, 0, 1);
    for (let i = 0; i < 70; i++) { const h = hashy("fl" + i), v = ((t * 2.4 + (h % 100) / 100) % 1) * reach;
      const sp = (((h >> 5) % 100) / 100 - .5) * 90 * v, x = hx + dx * v - dy0 / dist * sp, y = hy + dy0 * v + dx / dist * sp - v * v * 20, rr2 = 6 + v * 30;
      ctx.fillStyle = `rgba(255,${(240 - v * 170) | 0},${(120 - v * 110) | 0},${(1 - v) * .8 * fade})`; ctx.beginPath(); ctx.arc(x, y, rr2, 0, 7); ctx.fill(); }
    if (t > f.hit - .1) glow(tx, ty, 90, c, .5 * fade);
  }
  if (K.pr === "bolt" && t >= f.hit - .06 && t < f.hit + .2) { // ломаная молния
    const sd = Math.floor(t * 40);
    for (const [w, col] of [[14, "rgba(150,190,255,.45)"], [5, "#f4f8ff"]]) {
      ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineJoin = "round"; ctx.beginPath(); ctx.moveTo(hx, hy);
      for (let i = 1; i < 12; i++) { const v = i / 12, j = ((hashy("b" + sd + i) % 100) / 100 - .5) * 70; ctx.lineTo(hx + dx * v - dy0 / dist * j, hy + dy0 * v + dx / dist * j); }
      ctx.lineTo(tx, ty); ctx.stroke(); }
  }
  if (K.pr === "smite" && t >= f.rel && t < f.hit + .35) {     // столп света с неба на цель
    const k = clamp((t - f.rel) / Math.max(f.hit - f.rel, .01), 0, 1), fade = clamp((f.hit + .35 - t) / .25, 0, 1), w = 30 + 50 * k;
    const g = ctx.createLinearGradient(tx - w, 0, tx + w, 0); g.addColorStop(0, rgba(c, 0)); g.addColorStop(.5, rgba(c, .85 * fade * (t < f.hit ? .5 + .5 * k : 1))); g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g; ctx.fillRect(tx - w, 0, w * 2, q ? q.y : GROUND);
  }
  // попадание
  const k = (t - f.hit) / .4;
  if (k < 0 || k > 1) return;
  const a = 1 - k;
  if (K.im === "slash") {                              // серп удара оружием
    ctx.save(); ctx.translate(tx, ty); ctx.scale(fc, 1); ctx.rotate(-.5);
    const sw = Math.min(k * 3, 1), R2 = (q ? q.h : 260) * .42;
    ctx.shadowColor = "#fff"; ctx.shadowBlur = 16; ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineCap = "round";
    for (let i = 0; i < 3; i++) { ctx.lineWidth = (12 - i * 4) * a; ctx.beginPath(); ctx.arc(-R2 * .3, 0, R2 + i * 8, -1.1, -1.1 + 2.2 * sw); ctx.stroke(); }
    ctx.restore();
  } else if (K.im === "claw") {                        // три кровавые полосы
    ctx.strokeStyle = `rgba(230,40,40,${a})`; ctx.lineCap = "round"; ctx.shadowColor = "#600"; ctx.shadowBlur = 6;
    const L2 = (q ? q.h : 260) * .45;
    for (let i = 0; i < 3; i++) { const v = clamp(k * 5 - i * .5, 0, 1); if (!v) continue; ctx.lineWidth = 8 * a;
      const ox = (i - 1) * 22 * fc; ctx.beginPath(); ctx.moveTo(tx + ox - fc * L2 * .35, ty - L2 * .45); ctx.lineTo(tx + ox - fc * L2 * .35 + fc * L2 * .7 * v, ty - L2 * .45 + L2 * .9 * v); ctx.stroke(); }
  } else if (K.im === "bite") {                        // смыкающиеся челюсти
    const o = 38 * (1 - Math.min(k * 4, 1)); ctx.fillStyle = `rgba(255,255,250,${a})`;
    for (const sg of [-1, 1]) { const y = ty + sg * (8 + o); for (let i = 0; i < 5; i++) { const x = tx - 40 + i * 20; ctx.beginPath(); ctx.moveTo(x - 9, y); ctx.lineTo(x + 9, y); ctx.lineTo(x, y - sg * 18); ctx.fill(); } }
    for (let i = 0; i < 6; i++) { ctx.fillStyle = `rgba(200,20,20,${a})`; ctx.beginPath(); ctx.arc(tx - 30 + i * 12, ty + 20 + k * 70 * (1 + i % 3 * .4), 4, 0, 7); ctx.fill(); }
  } else if (K.im === "dust") {                        // таран: облако пыли и искры
    for (let i = 0; i < 12; i++) { const h = hashy("d" + i); ctx.fillStyle = `rgba(170,140,100,${.55 * a})`; ctx.beginPath(); ctx.arc(tx + ((h % 160) - 80) * (.4 + k), (q ? q.y : GROUND) - 10 - (h >> 4) % 40 - k * 30, 14 + k * 30, 0, 7); ctx.fill(); }
  }
  // искры и кольцо — у всех попаданий
  ctx.shadowBlur = 0;
  const cc = K.pr ? c : [255, 240, 200];
  glow(tx, ty, 30 + 70 * k, cc, .9 * a);
  ctx.strokeStyle = rgba(cc, a); ctx.lineWidth = 3;
  for (let i = 0; i < 9; i++) { const an = i * .7 + f.hit, r1 = 20 + k * 60, r2 = r1 + 26 * a; ctx.beginPath(); ctx.moveTo(tx + Math.cos(an) * r1, ty + Math.sin(an) * r1); ctx.lineTo(tx + Math.cos(an) * r2, ty + Math.sin(an) * r2); ctx.stroke(); }
}

function drawFx(S, t, info) {
  for (const f of S.fx) {
    const k = (t - f.t0) / f.dur; if (k < 0 || k > 1) continue;
    ctx.save();
    const fade = Math.min(k * 6, 1) * Math.min((1 - k) * 5, 1);
    if (f.kind === "atk") { drawAtk(f, t, info); ctx.restore(); continue; }
    if (f.kind === "shot") { const x = px(f.x0 + (f.x1 - f.x0) * k), p = info[f.id]; ctx.fillStyle = "#e8d9a0"; ctx.fillRect(x - 14, (p ? p.top + p.h * .4 : 400) - 2, 28, 4); }
    else if (f.kind === "spellbolt") { const x = px(f.x0 + (f.x1 - f.x0) * k), p = info[f.id]; const g = ctx.createRadialGradient(x, p ? p.top + p.h * .4 : 400, 2, x, p ? p.top + p.h * .4 : 400, 26); g.addColorStop(0, "#fff"); g.addColorStop(1, "rgba(150,220,120,0)"); ctx.fillStyle = g; ctx.fillRect(x - 30, (p ? p.top + p.h * .4 : 400) - 30, 60, 60); }
    else if (f.kind === "holy") {
      const cx = px(f.x), g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, `rgba(255,236,160,${.35 * fade})`); g.addColorStop(1, "rgba(255,236,160,0)");
      ctx.fillStyle = g; ctx.fillRect(cx - 260, 0, 520, H);
      for (let i = 0; i < 46; i++) { const h = hashy("h" + i), xx = cx - 250 + (h % 500), sp = 260 + (h >> 4) % 220, yy = ((t * sp + h) % (GROUND + 60)); ctx.fillStyle = `rgba(255,244,190,${.8 * fade})`; ctx.beginPath(); ctx.arc(xx, yy, 3 + h % 3, 0, 7); ctx.fill(); }
    } else if (f.kind === "light") {
      const cx = px(f.x), g = ctx.createLinearGradient(cx - 120, 0, cx + 120, 0); g.addColorStop(0, "rgba(255,255,230,0)"); g.addColorStop(.5, `rgba(255,255,235,${.85 * fade})`); g.addColorStop(1, "rgba(255,255,230,0)");
      ctx.fillStyle = g; ctx.fillRect(cx - 120 - 100 * (1 - k), 0, 240 + 200 * (1 - k), H);
    } else if (f.kind === "explosion") {
      const cx = px(f.x), cy = GROUND - 60, r = 40 + k * 190; const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, r); g.addColorStop(0, `rgba(255,250,200,${1 - k})`); g.addColorStop(.5, `rgba(255,140,30,${.8 * (1 - k)})`); g.addColorStop(1, "rgba(120,30,0,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
    } else if (f.kind === "poison") {
      const cx = px(f.x); for (let i = 0; i < 14; i++) { const h = hashy("p" + i); ctx.fillStyle = `rgba(110,220,90,${.55 * fade})`; ctx.beginPath(); ctx.arc(cx - 70 + h % 140 + Math.sin(t * 3 + i) * 10, GROUND - ((t * 60 + h) % 200), 6 + h % 8, 0, 7); ctx.fill(); }
    } else if (f.kind === "vines") {
      const cx = px(f.x); ctx.strokeStyle = `rgba(60,150,50,${fade})`; ctx.lineWidth = 7; ctx.lineCap = "round";
      for (let i = 0; i < 5; i++) { ctx.beginPath(); const len = 220 * Math.min(k * 3, 1); for (let s2 = 0; s2 <= 20; s2++) { const u = s2 / 20, yy = GROUND - u * len, xx = cx - 50 + i * 25 + Math.sin(u * 7 + i + t * 2) * 18; s2 ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); } ctx.stroke(); }
    } else if (f.kind === "gold") {
      const cx = px(f.x); for (let i = 0; i < 70; i++) { const h = hashy("g" + i), u = (k * 1.2 + (h % 100) / 400) % 1.2; ctx.fillStyle = `rgba(255,${200 + h % 50},70,${(1 - k) * .9})`; ctx.beginPath(); ctx.arc(cx - 60 + (h >> 3) % 120 + Math.sin(u * 6 + i) * 25, GROUND - 40 - u * 260, 2 + h % 4, 0, 7); ctx.fill(); }
    } else if (f.kind === "portal") {
      const cx = px(f.x), cy = GROUND - 140; ctx.translate(cx, cy);
      for (let i = 0; i < 5; i++) { ctx.strokeStyle = `rgba(${170 + i * 15},${90 + i * 20},255,${(.8 - i * .12) * fade})`; ctx.lineWidth = 6 - i; ctx.beginPath(); ctx.ellipse(0, 0, (60 - i * 9) * Math.min(k * 4, 1), (150 - i * 22) * Math.min(k * 4, 1), t * (i % 2 ? 1 : -1) * .8, 0, 7); ctx.stroke(); }
    } else if (f.kind === "water") {                 // струя воды: дуга капель от заклинателя к точке
      const p = info[f.id], x0 = p ? p.x : px(f.x) - 200, y0 = p ? p.top + p.h * .4 : GROUND - 150, x1 = px(f.x), y1 = GROUND - 90;
      for (let i = 0; i < 40; i++) { const u = ((i / 40) + t * 1.6) % 1, xx = x0 + (x1 - x0) * u, yy = y0 + (y1 - y0) * u - Math.sin(u * Math.PI) * 70;
        ctx.fillStyle = `rgba(120,190,255,${.75 * fade})`; ctx.beginPath(); ctx.arc(xx + Math.sin(i * 3.1) * 6, yy + Math.cos(i * 2.3) * 6, 5 + i % 4, 0, 7); ctx.fill(); }
    } else if (f.kind === "ice") {
      const cx = px(f.x); ctx.fillStyle = `rgba(190,230,255,${.55 * fade})`; ctx.strokeStyle = `rgba(240,250,255,${.9 * fade})`; ctx.lineWidth = 2;
      for (let i = 0; i < 9; i++) { const h = hashy("i" + i), hh = (90 + h % 160) * Math.min(k * 3, 1), xx = cx - 90 + i * 22;
        ctx.beginPath(); ctx.moveTo(xx - 12, GROUND); ctx.lineTo(xx, GROUND - hh); ctx.lineTo(xx + 12, GROUND); ctx.closePath(); ctx.fill(); ctx.stroke(); }
    } else if (f.kind === "fire") {
      const cx = px(f.x); for (let i = 0; i < 40; i++) { const h = hashy("f" + i), u = ((t * (.8 + (h % 7) / 10)) + (h % 100) / 100) % 1;
        const xx = cx - 110 + (h >> 3) % 220 + Math.sin(u * 8 + i) * 12, yy = GROUND - u * 260, r = (1 - u) * (14 + h % 12);
        ctx.fillStyle = `rgba(255,${120 + (1 - u) * 120 | 0},30,${(1 - u) * .85 * fade})`; ctx.beginPath(); ctx.arc(xx, yy, r, 0, 7); ctx.fill(); }
    } else if (f.kind === "swarm") {                 // саранча или рой крыс: тёмные точки носятся вокруг
      const cx = px(f.x); ctx.fillStyle = `rgba(30,24,14,${.85 * fade})`;
      for (let i = 0; i < 80; i++) { const h = hashy("w" + i), a2 = t * (2 + h % 5) + h, rad = 30 + (h >> 4) % 140;
        ctx.beginPath(); ctx.ellipse(cx + Math.cos(a2) * rad, GROUND - 150 + Math.sin(a2 * 1.3) * rad * .6, 5, 3, a2, 0, 7); ctx.fill(); }
    } else if (f.kind === "sparkle") {
      const cx = px(f.x); for (let i = 0; i < 20; i++) { const h = hashy("s" + i), a2 = t * 2 + h; ctx.fillStyle = `rgba(255,245,200,${fade * (.4 + .6 * Math.abs(Math.sin(a2)))})`; ctx.beginPath(); ctx.arc(cx - 90 + h % 180, GROUND - 40 - (h >> 4) % 240, 2 + h % 3, 0, 7); ctx.fill(); }
    }
    ctx.restore();
  }
}

// ---------- карта маршрута ----------
// облик героя на карте — как в последней сцене с ним и по событиям «look» после неё (Гиммилут: овцедракон → Дракостя → дракон)
function mapLook(id, t) {
  let lk = null, lt = -1;
  for (const s of scenes) { if (s.t > t) break; const c = s.cast && s.cast[id]; if (c) { lk = c.look || null; lt = s.t; } }
  for (const e of events) { if (e.t > t) break; if (e.do === "look" && e.id === id && e.t >= lt) lk = e.as === "none" ? null : e.as; }
  return lk && MAN.sprites[id + "_" + lk] ? id + "_" + lk : id;
}
function drawMap(S, t) {
  drawBg("map");
  const N = MAN.nodes, sc = S.sc, a = N[sc.from], b = N[sc.to] || a;
  const k = clamp((t - sc.t) / Math.max(S.end - sc.t, 1), 0, 1);
  ctx.save(); ctx.lineCap = "round";
  const order = MAN.route; ctx.setLineDash([10, 12]); ctx.strokeStyle = "rgba(60,30,10,.55)"; ctx.lineWidth = 5;
  ctx.beginPath(); order.forEach((n, i) => { const p = N[n]; i ? ctx.lineTo(px(p.x), p.y / 100 * H) : ctx.moveTo(px(p.x), p.y / 100 * H); }); ctx.stroke();
  ctx.setLineDash([]); ctx.strokeStyle = "#c03a2b"; ctx.lineWidth = 7;
  const ia = order.indexOf(sc.from); ctx.beginPath();
  for (let i = 0; i <= ia; i++) { const p = N[order[i]]; i ? ctx.lineTo(px(p.x), p.y / 100 * H) : ctx.moveTo(px(p.x), p.y / 100 * H); }
  const cx = px(a.x + (b.x - a.x) * ease(k)), cy = (a.y + (b.y - a.y) * ease(k)) / 100 * H; ctx.lineTo(cx, cy); ctx.stroke();
  for (const n of order) { const p = N[n]; ctx.fillStyle = "#2a1d12"; ctx.beginPath(); ctx.arc(px(p.x), p.y / 100 * H, 9, 0, 7); ctx.fill(); ctx.fillStyle = "#f3d58a"; ctx.beginPath(); ctx.arc(px(p.x), p.y / 100 * H, 5, 0, 7); ctx.fill();
    ctx.font = "700 22px Georgia,serif"; ctx.textAlign = "center"; ctx.lineWidth = 5; ctx.strokeStyle = "rgba(245,230,190,.95)"; ctx.strokeText(p.name, px(p.x), p.y / 100 * H + 34); ctx.fillStyle = "#2a1d12"; ctx.fillText(p.name, px(p.x), p.y / 100 * H + 34); }
  ctx.restore();
  if (sc.cart && img["s:cart"] && img["s:cart"].naturalWidth) {
    const ci = img["s:cart"], ch = 100, cw = ci.naturalWidth * ch / ci.naturalHeight;
    ctx.save(); ctx.translate(cx, cy + 6 - Math.abs(Math.sin(t * 5)) * 2); if (b.x < a.x) ctx.scale(-1, 1); ctx.drawImage(ci, -cw / 2, -ch, cw, ch); ctx.restore();
  }
  HEROES.forEach((h0, i) => { const h = mapLook(h0, t), meta = MAN.sprites[h]; const s2 = 0.42; const im = img["s:" + h]; if (!im || !im.naturalWidth) return;
    const lift = sc.cart ? 34 : 0, hh = Math.min(meta.h, 300) * s2 * (sc.cart ? .8 : 1), ww = im.naturalWidth * hh / im.naturalHeight, bob = Math.abs(Math.sin(t * 6 + i)) * 4;
    ctx.save(); ctx.translate(cx + (i - 2) * (sc.cart ? 14 : 26), cy - bob - lift + (i % 2) * 8); ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.beginPath(); ctx.ellipse(0, 0, ww * .45, 6, 0, 0, 7); ctx.fill();
    if (b.x < a.x) ctx.scale(-1, 1); ctx.drawImage(im, -ww / 2, -hh, ww, hh); ctx.restore(); });
}


// ---------- бой и здоровье ----------
// бой — сцена, где по сценарию есть атаки или урон; здоровье героя = с карточки выпуска минус урон-числа из сценария
// (атака по нему и «hurt»), смерть — 0, после воскрешения здоровье неизвестно — не показываем
const isFight = sc => { const i = scenes.indexOf(sc), end = i + 1 < scenes.length ? scenes[i + 1].t : 1e9;
  return sc.bg !== "map" && events.some(e => (e.do === "attack" || e.do === "hurt") && e.t >= sc.t && e.t < end); };
function hpAt(id, t) {
  if (HPD) {                                          // собранные по выпуску значения: последнее известное к моменту t
    const ch = HPD.chars[id]; if (!ch || !ch.max) return null;
    let hp = ch.max;
    for (const e of HPD.events) { if (e.t > t) break; if (e.id === id) hp = e.hp; }
    return hp == null ? null : { hp, max: Math.max(ch.max, hp) };
  }
  const max = INFO[id] && INFO[id].hp; if (!max) return null;
  let hp = max;
  for (const e of events) {
    if (e.t > t) break;
    const d = parseInt(e.dmg, 10);
    if ((e.do === "attack" && e.target === id || e.do === "hurt" && e.id === id) && d > 0) hp = hp == null ? null : Math.max(0, hp - d);
    else if (e.do === "die" && e.id === id) hp = 0;
    else if (e.do === "revive" && e.id === id) hp = null;
  }
  return hp == null ? null : { hp, max };
}

// ---------- карточки персонажей под сценой ----------
const cardsEl = document.getElementById("cards");
const stageBox = document.querySelector(".watch-stage .sbox");
let cardSig = "", cardEls = {};
function updateCards(S, t) {
  const ids = Object.values(S.A).filter(a => a.vis && !(a.mv && a.mv.gone && t >= a.mv.t0 + a.mv.dur) && INFO[a.id] && !INFO[a.id].hidden && S.sc.bg !== "map").map(a => a.id);
  if (S.sc.bg === "map") HEROES.forEach(h => ids.push(h));
  const order = id => (HEROES.indexOf(id) >= 0 ? HEROES.indexOf(id) : 10 + Object.keys(INFO).indexOf(id));
  ids.sort((a, b) => order(a) - order(b));
  const lookOf = id => { const a = S.A[id], k = a && spriteKey(a); return k && k !== id ? k : null; };
  const sig = ids.map(id => id + (lookOf(id) ? ":" + lookOf(id) : "")).join(",");
  if (sig !== cardSig) {
    cardSig = sig; cardEls = {}; hoverId = null;
    cardsEl.innerHTML = "";
    for (const id of ids) {
      const inf = INFO[id], base = lookOf(id) || (SPRITE_OF[id] && !MAN.sprites[id] ? SPRITE_OF[id] : id);
      const d = document.createElement("div"); d.className = "pcard" + (HEROES.includes(id) ? " hero" : "");
      const im = document.createElement("img"); im.src = base_url(base); im.alt = ""; im.loading = "lazy";
      const tx = document.createElement("div"); tx.className = "pt";
      const nm = document.createElement("b"), sub = inf.actor || inf.role;   // имя и игрок — ссылки на их страницы, если такие есть
      nm.appendChild(linkOrText(inf.name, inf.url)); tx.appendChild(nm);
      if (sub) { const sp = document.createElement("span"); sp.appendChild(linkOrText(sub, inf.actor && inf.actor_url)); tx.appendChild(sp); }
      const st = document.createElement("i"); st.className = "pst"; tx.appendChild(st);
      const hp = document.createElement("span"); hp.className = "php"; hp.hidden = true;
      hp.innerHTML = '<span class="phb"><span></span></span><em></em>'; tx.appendChild(hp);
      d.addEventListener("mouseenter", () => { hoverId = id; });
      d.addEventListener("mouseleave", () => { if (hoverId === id) hoverId = null; });
      if (inf.url) d.addEventListener("click", e => { if (!e.target.closest("a")) location.href = inf.url; });   // вся карточка ведёт на страницу персонажа
      d.append(im, tx); cardsEl.appendChild(d); cardEls[id] = { d, st, hp };
    }
  }
  const act = new Set(S.active), fight = isFight(S.sc);
  stageBox.classList.toggle("fight", fight);
  for (const id of ids) {
    const c = cardEls[id], a = S.A[id]; if (!c) continue;
    const h = fight && (HPD || HEROES.includes(id) && !(a && a.look === "dragon")) ? hpAt(id, t) : null;   // без данных по выпуску — только герои, у дракона здоровья с карточки нет
    c.hp.hidden = !h;
    if (h) { const k = h.hp / h.max, txt = `${h.hp}/${h.max}`;
      if (c.hp.lastChild.textContent !== txt) { c.hp.lastChild.textContent = txt; c.hp.title = `Здоровье: ${txt}`; }
      const bar = c.hp.firstChild.firstChild; bar.style.width = (k * 100).toFixed(1) + "%"; bar.className = k <= .25 ? "low" : k <= .5 ? "mid" : ""; }
    c.d.classList.toggle("on", act.has(id));
    c.d.classList.toggle("down", !!a && !a.alive);
    const lab = a && !a.alive ? "повержен" : a && a.status && BADGE[a.status] ? BADGE[a.status] : a && a.status === "nakedsleep" ? "спит голый" : "";
    if (c.st.textContent !== lab) c.st.textContent = lab;
  }
}
const base_url = k => base + "sprites/" + k + ".webp";
function linkOrText(text, url) {
  if (!url) return document.createTextNode(text);
  const a = document.createElement("a"); a.href = url; a.textContent = text; return a;
}

// ---------- кадр ----------
let fadeAt = -99, lastSceneId = null;
function frame() {
  const t = now();
  const S = simulate(t), sc = S.sc;
  if (sc.id !== lastSceneId) { lastSceneId = sc.id; fadeAt = performance.now(); capEl.textContent = sc.title || ""; }
  ctx.clearRect(0, 0, W, H);
  if (sc.bg === "map") { drawMap(S, t); }
  else {
    ctx.save(); if (S.shake) ctx.translate(Math.sin(t * 91) * S.shake, Math.cos(t * 77) * S.shake * .6);
    drawBg(sc.bg);
    // лёгкое затемнение по краям для читаемости
    const v = ctx.createLinearGradient(0, H * .55, 0, H); v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,.35)"); ctx.fillStyle = v; ctx.fillRect(0, H * .55, W, H * .45);
    const info = drawActors(S, t);
    drawActive(S, t, info); drawHover(t, info); drawFx(S, t, info); ctx.restore(); drawFlash(S, t); drawFloats(S, t, info); drawBubbles(S, t, info);
    S.info = info;
  }
  const fd = (performance.now() - fadeAt) / 450; if (fd < 1) { ctx.fillStyle = `rgba(8,6,12,${1 - fd})`; ctx.fillRect(0, 0, W, H); }
  updateCards(S, t);
  markPlot(t);
  requestAnimationFrame(frame);
}
})();
