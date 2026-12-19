/* AMAZONA — experience layer
   1. Live bowl: the Build Your Bowl picture fills as toppings are chosen
   2. Share my bowl: link that opens the same bowl ready to order + 1080×1920 story image
   3. Order again: last order on this device, one tap to add back
   4. Smart upsell from real Square data (44% of bowls get a paid add-on; Nutella, Biscoff, PB lead)
   5. Attribution: ?src=qr-cup / qr-counter / share is sent with the order (Square order metadata)
   Relies on globals from the main script: sel, BYO, VIA, SKU, SQN, DMAP, cart, addLine, renderCart, renderByo, fmt, $ */
(function () {
  "use strict";
  const PAGE = location.origin + location.pathname;
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ------------------------------------------------------------ attribution */
  const qs = new URLSearchParams(location.search);
  const src = (qs.get("src") || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 30);
  try { if (src) sessionStorage.setItem("amz-src", src); } catch (e) {}
  let firstSrc = src; try { firstSrc = sessionStorage.getItem("amz-src") || src; } catch (e) {}
  window.AMZ_ATTR = Object.assign({}, firstSrc ? { src: firstSrc } : {}, qs.get("b") ? { shared: true } : {});

  /* ----------------------------------------------------------- bowl picture */
  // Each topping is drawn from simple shapes (original illustration, not photos).
  const COL = {
    acai: ["#4A1C46", "#6E2E66"], coco: ["#F7F2E8", "#E4D9C6"],
    sauce: { "Pistachio sauce": "#9DB65A", "Organic honey": "#E0A42E", "Nutella": "#5B3121", "Biscoff": "#B5733A", "Bueno": "#C9A46B",
      "Italian chocolate": "#3A1F15", "Passionfruit pulp": "#F0B417", "Condensed milk": "#FFF4DE", "Raspberry & chia jam": "#B3213F",
      "Peanut butter": "#C58A45", "Almond butter": "#B88C5A" },
  };
  function rnd(seed) { let t = seed >>> 0; return () => { t = (t + 0x6D2B79F5) >>> 0; let x = Math.imul(t ^ (t >>> 15), 1 | t); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; } // mulberry32
  function hash(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
  // A point on the top of the soft serve mound (centre 150,104; flatter near the edges)
  function spot(r, spread) { const a = (r() * 2 - 1) * (spread || 1); const x = 150 + a * 74; const y = 136 - Math.cos(a * 1.25) * 30 + (r() - .5) * 16; return [x, y]; }

  const G = {
    banana: (x, y, r) => `<g transform="translate(${x} ${y}) rotate(${r() * 60 - 30})"><ellipse rx="9" ry="6" fill="#F7E9AE" stroke="#E2C86E" stroke-width="1.2"/><circle cx="-2" cy="0" r="1" fill="#B79A4C"/><circle cx="2" cy="-1" r="1" fill="#B79A4C"/><circle cx="1" cy="2" r="1" fill="#B79A4C"/></g>`,
    strawberry: (x, y, r) => `<g transform="translate(${x} ${y}) rotate(${r() * 70 - 35})"><path d="M0 9 C-9 3 -9 -6 -4 -7 C-2 -8 0 -6 0 -6 C0 -6 2 -8 4 -7 C9 -6 9 3 0 9Z" fill="#D7363F"/><path d="M-4 -7 L0 -10 L4 -7 L0 -6Z" fill="#4E8F3A"/><g fill="#F8D7A0"><circle cx="-3" cy="-1" r=".8"/><circle cx="2" cy="1" r=".8"/><circle cx="0" cy="4" r=".8"/><circle cx="3" cy="-3" r=".8"/></g></g>`,
    blueberry: (x, y) => `<g transform="translate(${x} ${y})"><circle r="5.2" fill="#38457F"/><circle cx="-1.6" cy="-1.8" r="1.4" fill="#8E9CD0" opacity=".8"/></g>`,
    raspberry: (x, y) => `<g transform="translate(${x} ${y})" fill="#D23F6A"><circle cx="-3" cy="0" r="3"/><circle cx="3" cy="0" r="3"/><circle cx="0" cy="-3" r="3"/><circle cx="0" cy="3" r="3"/><circle r="2.5" fill="#E8648A"/></g>`,
    kiwi: (x, y, r) => `<g transform="translate(${x} ${y}) rotate(${r() * 360})"><circle r="9" fill="#7E5A2E"/><circle r="8" fill="#8DBB3C"/><circle r="3.4" fill="#E9F2C2"/>${[0, 60, 120, 180, 240, 300].map(a => `<circle cx="${5.3 * Math.cos(a / 57.3)}" cy="${5.3 * Math.sin(a / 57.3)}" r=".9" fill="#1B1B12"/>`).join("")}</g>`,
    apple: (x, y, r) => `<g transform="translate(${x} ${y}) rotate(${r() * 80 - 40})"><path d="M-9 3 Q0 -9 9 3 Z" fill="#F4E7BF"/><path d="M-9 3 Q0 -9 9 3" fill="none" stroke="#C7323A" stroke-width="2"/></g>`,
    passionfruit: (x, y) => `<g transform="translate(${x} ${y})"><circle r="9" fill="#5B2A52"/><circle r="7.2" fill="#F2B51C"/>${[[-3, -2], [2, -3], [3, 2], [-2, 3], [0, 0]].map(([a, b]) => `<circle cx="${a}" cy="${b}" r="1.2" fill="#2B1A10"/>`).join("")}</g>`,
    granola: (x, y, r) => `<g transform="translate(${x} ${y})" fill="#B47838">${[0, 1, 2, 3].map(() => `<path transform="translate(${r() * 14 - 7} ${r() * 8 - 4}) rotate(${r() * 90})" d="M-3 -2 L2 -3 L4 1 L0 3 L-3 1Z"/>`).join("")}<circle cx="2" cy="-1" r="1.4" fill="#E1B276"/></g>`,
    nut: c => (x, y, r) => `<g transform="translate(${x} ${y})" fill="${c}">${[0, 1, 2, 3, 4].map(() => `<rect x="${r() * 14 - 7}" y="${r() * 8 - 4}" width="3.2" height="2.4" rx=".8" transform="rotate(${r() * 90})"/>`).join("")}</g>`,
    dots: (c, n, sz) => (x, y, r) => `<g fill="${c}">${Array.from({ length: n }, () => `<circle cx="${x + r() * 26 - 13}" cy="${y + r() * 12 - 6}" r="${sz}"/>`).join("")}</g>`,
    scoop: c => (x, y) => `<g transform="translate(${x} ${y - 10})"><path d="M-18 6 Q-20 -16 0 -18 Q20 -16 18 6 Q12 10 8 6 Q4 12 0 7 Q-5 12 -9 6 Q-14 10 -18 6Z" fill="${c}"/><path d="M-10 -10 Q-4 -15 4 -13" stroke="#fff" stroke-opacity=".55" stroke-width="2.5" fill="none" stroke-linecap="round"/></g>`,
    biscuit: (c, w, h, rx) => (x, y, r) => `<g transform="translate(${x} ${y - 8}) rotate(${r() * 30 - 15})"><rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${rx}" fill="${c}"/><rect x="${-w / 2 + 2}" y="${-h / 2 + 2}" width="${w - 4}" height="${h - 4}" rx="${Math.max(1, rx - 1)}" fill="none" stroke="#000" stroke-opacity=".12"/></g>`,
    oreo: (x, y, r) => `<g transform="translate(${x} ${y - 8}) rotate(${r() * 40 - 20})"><rect x="-10" y="-5" width="20" height="10" rx="5" fill="#2A211E"/><rect x="-10" y="-1.3" width="20" height="2.6" fill="#F6F1E6"/></g>`,
    bar: (c, stripe) => (x, y, r) => `<g transform="translate(${x} ${y - 14}) rotate(${r() * 24 - 12})"><rect x="-4" y="-16" width="8" height="30" rx="2.5" fill="${c}"/>${stripe ? `<path d="M-4 -8 H4 M-4 0 H4 M-4 8 H4" stroke="${stripe}" stroke-width="1.6"/>` : ""}</g>`,
    cube: c => (x, y, r) => `<g>${[0, 1, 2].map(() => `<rect x="${x + r() * 20 - 13}" y="${y + r() * 8 - 7}" width="6" height="6" rx="1.6" fill="${c[Math.floor(r() * c.length)]}" transform="rotate(${r() * 30 - 15} ${x} ${y})"/>`).join("")}</g>`,
    petal: (x, y, r) => `<g>${[0, 1, 2].map(() => `<ellipse cx="${x + r() * 22 - 11}" cy="${y + r() * 10 - 5}" rx="4" ry="2.2" fill="#E78AA3" transform="rotate(${r() * 180} ${x} ${y})"/>`).join("")}</g>`,
    shred: (c) => (x, y, r) => `<g stroke="${c}" stroke-width="1.6" stroke-linecap="round">${[0, 1, 2, 3, 4].map(() => { const a = x + r() * 24 - 12, b = y + r() * 10 - 5; return `<path d="M${a} ${b} l${r() * 6 - 3} ${r() * 4 - 2}"/>`; }).join("")}</g>`,
    oval: (c, rx, ry) => (x, y, r) => `<g fill="${c}">${[0, 1, 2].map(() => `<ellipse cx="${x + r() * 18 - 9}" cy="${y + r() * 8 - 4}" rx="${rx}" ry="${ry}" transform="rotate(${r() * 180} ${x} ${y})"/>`).join("")}</g>`,
  };
  const LOOK = {
    "Banana": [G.banana, 4], "Strawberries": [G.strawberry, 3], "Blueberries": [G.blueberry, 6], "Raspberries": [G.raspberry, 4],
    "Kiwi": [G.kiwi, 3], "Apple": [G.apple, 3], "Passionfruit": [G.passionfruit, 2],
    "Granola (Amazon Power)": [G.granola, 4], "Gluten-free granola": [G.granola, 4], "Supergrains granola": [G.granola, 4], "Paleo probiotic granola": [G.granola, 4], "Keto granola": [G.granola, 4],
    "Crushed pistachios": [G.nut("#9AB85A"), 3], "Crushed macadamia": [G.nut("#EEDCB6"), 3], "Crushed almonds": [G.nut("#D6A66B"), 3],
    "Coconut milk ice cream": [G.scoop("#FBF6EA"), 1, "top"], "Thai milk tea ice cream": [G.scoop("#E8A46A"), 1, "top"], "Mango ice cream": [G.scoop("#F6C24A"), 1, "top"],
    "Pistachio kataifi": [G.shred("#B9C46A"), 3], "Brownie bites": [G.cube(["#3D2317", "#4C2C1D"]), 2], "Kinder Bueno stick": [G.bar("#C89B5C", "#5A3524"), 1, "stand"],
    "Marshmallows": [G.cube(["#FBE3EA", "#FFFFFF", "#F6C9D6"]), 2], "Nutella biscuit": [G.biscuit("#D9A75E", 18, 18, 9), 1, "stand"],
    "Biscoff biscuit": [G.biscuit("#B5733A", 22, 12, 2), 1, "stand"], "Oreo cookie": [G.oreo, 1, "stand"],
    "Biscoff crumbs": [G.dots("#A9682F", 9, 1.6), 2], "Oreo crumbs": [G.dots("#2A211E", 9, 1.6), 2], "Choc chip mini cookies": [G.dots("#C99757", 4, 3.2), 2],
    "Chocolate mini bar": [G.bar("#3A1F15", "#5B3121"), 1, "stand"], "Cacao nibs": [G.dots("#3B2418", 9, 1.4), 2], "Chia seeds": [G.dots("#1F1A1C", 14, .9), 2],
    "Organic goji berries": [G.oval("#D8402E", 2.6, 1.6), 2], "3-mix quinoa": [G.dots("#F1E4C4", 14, 1.1), 2], "Golden flaxseeds": [G.oval("#D6A24A", 2, 1.1), 3],
    "Shredded coconut": [G.shred("#FFFFFF"), 3], "Organic dates": [G.oval("#6B3A1F", 4.5, 2.6), 2], "Organic figs": [G.oval("#7A3B5C", 4.5, 3.4), 2],
    "Rose petals": [G.petal, 2], "Plant protein powder": [G.dots("#F3EEE3", 18, .9), 2],
  };

  function softServe(base) {
    const twist = base === "Açaí & vegan coconut twist";
    const [a, a2] = base === "Vegan coconut" ? COL.coco : COL.acai;
    const [b, b2] = twist ? COL.coco : [a, a2];
    // three stacked swirls; the twist alternates colours
    const tiers = [[150, 148, 96, 28, a, a2], [150, 120, 74, 24, b, b2], [150, 94, 48, 18, a, a2]];
    return tiers.map(([cx, cy, rx, ry, f, s]) => `<path d="M${cx - rx} ${cy} Q${cx - rx} ${cy - ry * 1.6} ${cx} ${cy - ry * 1.5} Q${cx + rx} ${cy - ry * 1.6} ${cx + rx} ${cy} Q${cx} ${cy + ry * .6} ${cx - rx} ${cy}Z" fill="${f}"/><path d="M${cx - rx * .7} ${cy - ry * .5} Q${cx} ${cy - ry * 1.3} ${cx + rx * .7} ${cy - ry * .5}" stroke="${s}" stroke-width="3" fill="none" stroke-linecap="round" opacity=".8"/>`).join("") +
      `<path d="M150 58 q-7 7 0 14" stroke="${twist ? COL.coco[0] : a}" stroke-width="8" stroke-linecap="round" fill="none"/>`;
  }
  function drizzle(color, i) {
    const y0 = 112 + i * 8, amp = 7 + (i % 3) * 2;
    return `<path d="M74 ${y0 + 14} C100 ${y0 - amp} 126 ${y0 + amp + 10} 150 ${y0} S198 ${y0 - amp} 226 ${y0 + 14}" stroke="${color}" stroke-width="5.5" fill="none" stroke-linecap="round" opacity=".95"/><circle cx="${112 + i * 23}" cy="${y0 + 20}" r="3.2" fill="${color}"/>`;
  }
  // toppings: array of web names in pick order. Returns {svg, keys}
  function bowlSVG(state, opts) {
    opts = opts || {};
    const size = state.size, scale = { Starter: .86, Classic: .94, Power: 1, Ultimate: 1.06 }[size] || 1;
    const picks = ["Granola (Amazon Power)", "Strawberries", "Banana", ...state.toppings]; // V.I.A. comes with granola, strawberry, banana
    const parts = [], keys = [];
    const count = {};
    let dz = 0;
    picks.forEach((name, idx) => {
      count[name] = (count[name] || 0) + 1;
      const key = name + "#" + count[name] + (idx < 3 ? "#base" : "");
      if (COL.sauce[name]) { parts.push([5, key, drizzle(COL.sauce[name], dz++)]); keys.push(key); return; }
      const look = LOOK[name]; if (!look) return;
      const [fn, n, kind] = look, r = rnd(hash(key));
      let g = "";
      const big = (x, y, svg) => `<g transform="translate(${x} ${y}) scale(1.4) translate(${-x} ${-y})">${svg}</g>`;
      if (kind === "top") g = big(150, 74, fn(150, 74 - (count[name] - 1) * 4, r));
      else if (kind === "stand") { const [x] = spot(r, .7); const X = Math.round(x); g = big(X, 114, fn(X, 114, r)); }
      else for (let i = 0; i < n; i++) { const [x, y] = spot(r); const X = Math.round(x * 10) / 10, Y = Math.round(y * 10) / 10; g += big(X, Y, fn(X, Y, r)); }
      parts.push([kind === "stand" ? 7 : kind === "top" ? 8 : 4, key, g]); keys.push(key);
    });
    parts.sort((p, q) => p[0] - q[0]);
    const anim = opts.newKeys || new Set();
    const body = parts.map(([, k, g]) => `<g class="tp${anim.has(k) ? " drop" : ""}" data-k="${esc(k)}">${g}</g>`).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 250" role="img" aria-label="${esc(opts.label || "Your bowl")}">
      <defs><linearGradient id="bw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFDF8"/><stop offset="1" stop-color="#EADFCB"/></linearGradient></defs>
      <ellipse cx="150" cy="238" rx="${88 * scale}" ry="8" fill="#000" opacity=".16"/>
      <g transform="translate(150 160) scale(${scale}) translate(-150 -160)">
        ${softServe(state.base)}
        ${body}
        <path d="M50 158 Q56 232 150 234 Q244 232 250 158 Z" fill="url(#bw)"/>
        <path d="M50 158 H250" stroke="#C4993B" stroke-width="3"/>
        <path d="M58 178 Q150 194 242 178" stroke="#511E2C" stroke-width="15" fill="none" opacity=".95"/>
        <text x="150" y="191" text-anchor="middle" font-family="Georgia,serif" font-size="10" letter-spacing="3.4" fill="#C4993B">AMAZONA</text>
      </g></svg>`;
    return { svg, keys };
  }

  /* -------------------------------------------------------------- live bowl */
  const state = () => ({ base: sel.base, size: sel.size, toppings: BYO.filter(g => !g.single).flatMap(g => [...sel[g.id]]) });
  let prevKeys = new Set();
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function paintBowl() {
    const st = state(), first = !paintBowl.done;
    const { keys } = bowlSVG(st);
    const newKeys = first || reduceMotion ? new Set() : new Set(keys.filter(k => !prevKeys.has(k)));
    const out = bowlSVG(st, { newKeys, label: `Your ${st.size} bowl with ${st.toppings.length} extras` }).svg;
    document.querySelectorAll(".bowlviz").forEach(el => { el.innerHTML = out; });
    prevKeys = new Set(keys); paintBowl.done = true;
    const mini = $("byoMiniTotal"); if (mini) mini.textContent = $("sumTotal").textContent;
  }
  const _renderByo = renderByo;
  renderByo = function () { _renderByo(); paintBowl(); };

  // containers: inside the summary card, plus a sticky mini preview for phones
  $("byoSummary").insertAdjacentHTML("afterbegin", `<div class="bowlviz" aria-hidden="true"></div>`);
  $("steps").insertAdjacentHTML("beforebegin", `<div class="byo-mini"><div class="bowlviz" aria-hidden="true"></div><div><span>Your bowl</span><b id="byoMiniTotal"></b></div><button type="button" id="byoMiniAdd">Add</button></div>`);
  $("byoMiniAdd").onclick = () => $("byoAdd").click();

  // Social proof from real orders (13–19 Dec 2026, AMAZONA Gordon): most-added paid toppings
  const POPULAR = { "Nutella": "Most added", "Biscoff": "Fan favourite", "Peanut butter": "Fan favourite" };
  document.querySelectorAll("#steps .pill").forEach(p => { const t = POPULAR[p.dataset.n]; if (t) p.insertAdjacentHTML("beforeend", `<em class="pop">${t}</em>`); });

  /* ----------------------------------------------------------- share a bowl */
  const ORDER = BYO.filter(g => !g.single).map(g => g.id); // fruit, crunch, drizzle, fun
  const BASES = BYO.find(g => g.id === "base").items.map(x => x[0]);
  const SIZES_ = Object.keys(VIA);
  function encode() {
    const masks = ORDER.map(id => { const g = BYO.find(x => x.id === id); return g.items.reduce((m, [n], i) => sel[id].has(n) ? m + 2 ** i : m, 0).toString(36); });
    return [BASES.indexOf(sel.base), SIZES_.indexOf(sel.size), ...masks].join(".");
  }
  function decode(code) {
    const p = String(code).split("."); if (p.length !== 2 + ORDER.length) return false;
    const b = BASES[+p[0]], s = SIZES_[+p[1]]; if (!b || !s) return false;
    sel.base = b; sel.size = s;
    ORDER.forEach((id, k) => { const g = BYO.find(x => x.id === id), m = parseInt(p[2 + k], 36) || 0; sel[id] = new Set(g.items.filter((_, i) => Math.floor(m / 2 ** i) % 2).map(x => x[0])); });
    document.querySelectorAll("#steps .pills").forEach(box => { const id = box.dataset.g, g = BYO.find(x => x.id === id);
      box.querySelectorAll(".pill").forEach(pl => pl.setAttribute("aria-pressed", g.single ? sel[id] === pl.dataset.n : sel[id].has(pl.dataset.n))); });
    return true;
  }
  const shareUrl = name => PAGE + "?b=" + encode() + (name ? "&n=" + encodeURIComponent(name.slice(0, 40)) : "") + "&src=share#build";

  $("byoAdd").insertAdjacentHTML("afterend", `<button class="btn share-btn" id="byoShare" type="button">Share my bowl</button>`);
  document.body.insertAdjacentHTML("beforeend", `
  <div class="drawer share-sheet" id="shareSheet" hidden>
    <div class="panel" role="dialog" aria-modal="true" aria-labelledby="shareTitle">
      <button class="close" id="shareClose" type="button">Close</button>
      <h2 id="shareTitle">Share your bowl</h2>
      <p class="share-sub">Friends open your link and see this exact bowl, ready to order.</p>
      <div class="bowlviz share-viz" aria-hidden="true"></div>
      <label for="shareName">Give it a name</label>
      <input id="shareName" maxlength="40" placeholder="e.g. Jan's Pistachio Dream" autocomplete="off">
      <div class="share-actions">
        <button class="btn" id="shareLink" type="button" style="background:var(--accent);color:var(--accent-fg)">Share link</button>
        <button class="btn btn-ghost" id="shareStory" type="button">Story image</button>
      </div>
      <p class="share-note" id="shareNote" role="status"></p>
      <p class="share-tag">Post it and tag <b>@amazona_au</b> for a chance to be <b>Bowl of the Week</b>.</p>
    </div>
  </div>`);
  const sheet = $("shareSheet");
  $("byoShare").onclick = () => { sheet.hidden = false; try { $("shareName").value = store.get("amz-bowl-name") || ""; } catch (e) {} paintBowl(); $("shareName").focus(); };
  $("shareClose").onclick = () => { sheet.hidden = true; };
  sheet.addEventListener("click", e => { if (e.target === sheet) sheet.hidden = true; });
  const note = m => { $("shareNote").textContent = m; };
  const bowlName = () => { const n = $("shareName").value.trim(); store.set("amz-bowl-name", n); return n; };

  $("shareLink").onclick = async () => {
    const name = bowlName(), url = shareUrl(name), title = name || "My AMAZONA bowl";
    const text = `${title} 🍇 Build it at AMAZONA Gordon:`;
    if (navigator.share) { try { await navigator.share({ title, text, url }); note("Shared!"); return; } catch (e) { if (e.name === "AbortError") return; } }
    try { await navigator.clipboard.writeText(url); note("Link copied. Paste it anywhere."); }
    catch (e) { note(url); }
  };

  /* story image 1080×1920 */
  function qrSVG(text, px, fg, bg) {
    const q = window.AMZQR(text), n = q.size, m = 2, s = px / (n + m * 2);
    let d = ""; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.dark(r, c)) d += `M${(c + m) * s} ${(r + m) * s}h${s}v${s}h-${s}z`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${px} ${px}"><rect width="${px}" height="${px}" rx="${s * 2}" fill="${bg}"/><path d="${d}" fill="${fg}" shape-rendering="crispEdges"/></svg>`;
  }
  window.AMZ_QR_SVG = qrSVG;
  const loadSVG = svg => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); });
  function wrap(ctx, text, maxW) { const words = text.split(" "), lines = []; let line = ""; for (const w of words) { const t = line ? line + " " + w : w; if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; } if (line) lines.push(line); return lines; }
  async function storyBlob() {
    const name = bowlName() || "My AMAZONA bowl", st = state(), url = shareUrl(name);
    try { await document.fonts.ready; } catch (e) {}
    const W = 1080, H = 1920, c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d");
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#5C2333"); g.addColorStop(1, "#3A141F"); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = "rgba(220,239,253,.08)"; x.beginPath(); x.arc(W / 2, 760, 470, 0, Math.PI * 2); x.fill();
    x.textAlign = "center"; x.fillStyle = "#C4993B"; x.font = "600 56px 'Playfair Display', Georgia, serif"; x.fillText("A M A Z O N A", W / 2, 170);
    x.fillStyle = "rgba(247,241,232,.75)"; x.font = "500 26px Montserrat, sans-serif"; x.fillText("GORDON  ·  ORGANIC AÇAÍ SOFT SERVE", W / 2, 222);
    const bowl = await loadSVG(bowlSVG(st).svg); x.drawImage(bowl, 90, 330, 900, 750);
    x.fillStyle = "#F7F1E8"; x.font = "600 84px 'Playfair Display', Georgia, serif";
    let y = 1190; for (const l of wrap(x, name, 940).slice(0, 2)) { x.fillText(l, W / 2, y); y += 96; }
    x.fillStyle = "#C4993B"; x.font = "italic 400 38px Lora, Georgia, serif";
    const base = st.base.replace("Açaí & vegan coconut twist", "Açaí & coconut twist");
    x.fillText(`${st.size} · ${base}`, W / 2, y + 6); y += 70;
    x.fillStyle = "rgba(247,241,232,.88)"; x.font = "500 30px Montserrat, sans-serif";
    const tops = st.toppings.length ? st.toppings.join(" · ") : "Granola · strawberries · banana";
    for (const l of wrap(x, tops, 900).slice(0, 3)) { x.fillText(l, W / 2, y); y += 44; }
    const qr = await loadSVG(qrSVG(url, 300, "#3A141F", "#F7F1E8")); x.drawImage(qr, W / 2 - 150, 1500, 300, 300);
    x.fillStyle = "#F7F1E8"; x.font = "600 30px Montserrat, sans-serif"; x.fillText("Scan to order this exact bowl", W / 2, 1852);
    return new Promise(ok => c.toBlob(ok, "image/png"));
  }
  window.AMZ_STORY = storyBlob;
  $("shareStory").onclick = async () => {
    note("Making your story image…");
    try {
      const blob = await storyBlob(), file = new File([blob], "amazona-bowl.png", { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: "My AMAZONA bowl" }); note("Ready for your story. Tag @amazona_au!"); return; } catch (e) { if (e.name === "AbortError") { note(""); return; } } }
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "amazona-bowl.png"; document.body.appendChild(a); a.click(); a.remove();
      note("Saved. Add it to your story and tag @amazona_au!");
    } catch (e) { note("Couldn't make the image on this device. Try Share link instead."); }
  };

  /* open a shared bowl */
  if (qs.get("b") && decode(qs.get("b"))) {
    const who = (qs.get("n") || "").slice(0, 40);
    $("build").querySelector(".sec-head").insertAdjacentHTML("afterend",
      `<div class="shared-ribbon" role="status"><b>${who ? esc(who) : "A friend's bowl"}</b><span>Shared with you and ready to order. Add it as is, or make it yours.</span></div>`);
    renderByo();
    setTimeout(() => $("build").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" }), 300);
  }

  /* ------------------------------------------------------------ order again */
  window.AMZ_SAVE = function () {
    if (!cart.length) return;
    store.set("amz-last", { at: Date.now(), lines: cart.map(c => ({ n: c.n, detail: c.detail, price: c.price, sku: c.sku, mods: c.mods, dessert: c.dessert })) });
  };
  function orderAgain() {
    const last = store.get("amz-last"); if (!last || !last.lines || !last.lines.length || cart.length) return;
    const label = last.lines.slice(0, 2).map(l => l.n).join(" + ") + (last.lines.length > 2 ? ` +${last.lines.length - 2}` : "");
    const total = last.lines.reduce((a, l) => a + l.price, 0);
    $("menu").insertAdjacentHTML("beforebegin", `<div class="wrap again" id="again"><div class="again-card"><div><span class="eyebrow">Order again</span><b>${esc(label)}</b><small>Your last order · ${fmt(total)}</small></div><button class="btn" id="againAdd" type="button" style="background:var(--accent);color:var(--accent-fg)">Add to order</button></div></div>`);
    $("againAdd").onclick = () => { last.lines.forEach(l => cart.push(Object.assign({}, l))); renderCart(); $("again").remove(); $("drawer").hidden = false; };
  }
  orderAgain();

  /* ----------------------------------------------------------- smart upsell */
  // Real data: 44% of bowls get a paid add-on; Nutella (56), Biscoff (24), Peanut butter (22) lead.
  // So: offer a one-tap Nutella drizzle on a bowl without extras; then a drink; then a Basque slice.
  const BOWL_NAMES = new Set([...BOWLS.map(b => b.n), "Build your bowl"]);
  function upsell() {
    const box = $("smartUp"); if (!box) return;
    let html = "";
    const plain = cart.findIndex(c => BOWL_NAMES.has(c.n) && !(c.mods || []).some(m => (typeof m === "string" ? m : m.name) === "Nutella") && !/Nutella/.test(c.n + c.detail));
    const hasDrink = cart.some(c => !BOWL_NAMES.has(c.n) && !c.dessert);
    const hasDessert = cart.some(c => c.dessert);
    if (plain >= 0) html = `<span><b>Most added on bowls:</b> a Nutella drizzle</span><button type="button" data-up="nutella" data-i="${plain}">Add +2</button>`;
    else if (cart.length && !hasDrink) html = `<span><b>Pairs with açaí:</b> Iced Strawberry Matcha</span><button type="button" data-up="matcha">Add 12</button>`;
    else if (cart.length && !hasDessert) html = `<span><b>For later:</b> Original Basque slice</span><button type="button" data-up="basque">Add 9.9</button>`;
    box.innerHTML = html; box.hidden = !html;
    $("upsell").hidden = true; $("upsell2").hidden = true;
  }
  $("lines").insertAdjacentHTML("afterend", `<div class="smart-up" id="smartUp" hidden></div>`);
  $("smartUp").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.up === "nutella") {
      const c = cart[+b.dataset.i]; c.mods = (c.mods || []).concat(["Nutella"]); c.price += 2; c.detail += " · + Nutella drizzle"; renderCart();
    } else if (b.dataset.up === "matcha") {
      const m = DMAP["Iced Strawberry Matcha Latte"]; addLine("Iced Strawberry Matcha Latte", "As served", 12, m ? { sku: m.sku.Regular, mods: [] } : {});
    } else if (b.dataset.up === "basque") {
      cart.push({ n: "Original Basque", detail: "Per slice", price: 9.9, dessert: 1, sku: DMAP["BQ:Original"] && DMAP["BQ:Original"].sku.Regular }); renderCart();
    }
  });
  const _rc = renderCart;
  renderCart = function () { _rc(); upsell(); };

  paintBowl();
  renderCart();
})();
