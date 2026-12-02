// ═════════════════════════════════════════════════════════════════════════
// The editor page: drawing, frames, palette, preview, checks, files.
// The work in progress is kept in this browser (localStorage) between
// visits; "Save project" writes a file that can be reopened anywhere.
// ═════════════════════════════════════════════════════════════════════════
(function () {
  "use strict";
  const { img: I, project: P, profiles: PR } = window.P4C;
  const C = PR.rules;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const STORE = "p4c.project.v1";
  const OLD_STORE = "bcs.project.v1"; // before the tool had its name
  const PROFILE_STORE = "p4c.profile";

  const S = {
    p: P.create({ px: 64, frames: 5 }),
    scene: "dark",
    cur: 0,
    tool: "pencil",
    color: [27, 27, 36, 255],
    mirror: false,
    onion: true,
    grid: true,
    history: new P.History(),
    slugTouched: false,
    bytes: null,
    hover: null,
  };
  const frame = () => S.p.frames[S.cur];
  const px = () => S.p.px;

  // ── Small helpers ───────────────────────────────────────────────────────
  let toastTimer;
  function toast(msg, bad) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.toggle("bad", !!bad);
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
  }
  const debounce = (fn, ms) => {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  };
  function frameCanvas(f, size) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(f), size, size), 0, 0);
    return c;
  }
  function stripCanvas() {
    const s = I.joinStrip(S.p.frames, px());
    const c = document.createElement("canvas");
    c.width = s.width;
    c.height = s.height;
    c.getContext("2d").putImageData(new ImageData(s.data, s.width, s.height), 0, 0);
    return c;
  }
  const toBlob = (canvas) => new Promise((res) => canvas.toBlob(res, "image/png"));
  function download(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  const roleOf = (i) => (i < C.IDLE_FRAMES ? `Idle ${i + 1}` : `Talk ${i - C.IDLE_FRAMES + 1}`);

  // ── Change → redraw everything that depends on it ───────────────────────
  function changed({ refit = false } = {}) {
    if (S.cur >= S.p.frames.length) S.cur = S.p.frames.length - 1;
    if (refit) fitEditor(); else drawEditor();
    renderFrames();
    renderInUse();
    updatePreview();
    save();
  }

  const save = debounce(() => {
    try { localStorage.setItem(STORE, P.serialize(S.p)); } catch (e) { /* private window or full */ }
  }, 500);

  // ── Editor canvas ───────────────────────────────────────────────────────
  const ed = $("#editor");
  const ctx = ed.getContext("2d");
  let zoom = 16;

  function fitEditor() {
    const box = $("#stageBox").getBoundingClientRect();
    const room = Math.max(64, Math.min(box.width, box.height) - 24);
    zoom = Math.max(3, Math.floor(room / px()));
    ed.width = ed.height = px() * zoom;
    drawEditor();
  }

  function drawEditor() {
    const n = px(), z = zoom;
    // Checkerboard: two squares per pixel, so it never looks like art.
    const half = Math.max(2, z / 2);
    ctx.fillStyle = "#20202a";
    ctx.fillRect(0, 0, ed.width, ed.height);
    ctx.fillStyle = "#2a2a36";
    for (let y = 0; y * half < ed.height; y++)
      for (let x = (y & 1); x * half < ed.width; x += 2) ctx.fillRect(x * half, y * half, half, half);
    ctx.imageSmoothingEnabled = false;
    if (S.onion && S.cur > 0) {
      ctx.globalAlpha = 0.28;
      ctx.drawImage(frameCanvas(S.p.frames[S.cur - 1], n), 0, 0, n * z, n * z);
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(frameCanvas(frame(), n), 0, 0, n * z, n * z);
    if (S.grid && z >= 6) {
      ctx.strokeStyle = "rgba(255,255,255,0.07)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < n; i++) {
        ctx.moveTo(i * z + 0.5, 0); ctx.lineTo(i * z + 0.5, n * z);
        ctx.moveTo(0, i * z + 0.5); ctx.lineTo(n * z, i * z + 0.5);
      }
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.16)";
      ctx.beginPath();
      for (let i = 8; i < n; i += 8) {
        ctx.moveTo(i * z + 0.5, 0); ctx.lineTo(i * z + 0.5, n * z);
        ctx.moveTo(0, i * z + 0.5); ctx.lineTo(n * z, i * z + 0.5);
      }
      ctx.stroke();
    }
    if (S.mirror) {
      ctx.strokeStyle = "rgba(61,214,198,0.55)";
      ctx.beginPath();
      ctx.moveTo((n * z) / 2, 0); ctx.lineTo((n * z) / 2, n * z);
      ctx.stroke();
    }
    if (S.hover) {
      const [hx, hy] = S.hover;
      ctx.strokeStyle = "rgba(61,214,198,0.9)";
      ctx.strokeRect(hx * z + 0.5, hy * z + 0.5, z - 1, z - 1);
      if (S.mirror && hx !== n - 1 - hx) ctx.strokeRect((n - 1 - hx) * z + 0.5, hy * z + 0.5, z - 1, z - 1);
    }
  }

  function cellAt(e) {
    const r = ed.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * px());
    const y = Math.floor(((e.clientY - r.top) / r.height) * px());
    return [x, y];
  }
  const inside = ([x, y]) => x >= 0 && y >= 0 && x < px() && y < px();

  let stroke = null;
  function paint(x, y) {
    const c = stroke.tool === "eraser" ? [0, 0, 0, 0] : S.color;
    const pts = [[x, y]];
    if (S.mirror) pts.push([px() - 1 - x, y]);
    for (const [a, b] of pts) {
      if (!inside([a, b])) continue;
      const old = I.getPx(frame(), px(), a, b);
      if (old[3] === (c[3] ? 255 : 0) && (!c[3] || (old[0] === c[0] && old[1] === c[1] && old[2] === c[2]))) continue;
      I.setPx(frame(), px(), a, b, c);
      stroke.changed = true;
    }
  }
  function pick(x, y) {
    const c = I.getPx(frame(), px(), x, y);
    if (!c[3]) { setTool("eraser"); return; }
    setColor([c[0], c[1], c[2], 255]);
    if (S.tool === "picker" || S.tool === "eraser") setTool("pencil");
  }

  ed.addEventListener("contextmenu", (e) => e.preventDefault());
  ed.addEventListener("pointerdown", (e) => {
    const [x, y] = cellAt(e);
    if (!inside([x, y])) return;
    e.preventDefault();
    let tool = S.tool;
    if (e.button === 2) tool = "eraser";
    else if (e.button !== 0) return;
    if (e.altKey) tool = "picker";
    if (tool === "picker") return pick(x, y);
    S.history.record(S.p);
    if (tool === "fill") {
      let n = I.floodFill(frame(), px(), x, y, S.color);
      if (S.mirror) n += I.floodFill(frame(), px(), px() - 1 - x, y, S.color);
      if (!n) S.history.discard(); else changed();
      return;
    }
    stroke = { tool, last: [x, y], changed: false };
    try { ed.setPointerCapture(e.pointerId); } catch (err) { /* pen/touch already gone */ }
    paint(x, y);
    drawEditor();
  });
  ed.addEventListener("pointermove", (e) => {
    const cell = cellAt(e);
    S.hover = inside(cell) ? cell : null;
    $("#status").textContent = S.hover
      ? `x ${cell[0]}, y ${cell[1]} · ${roleOf(S.cur)} · ${px()} px · zoom ${zoom}×`
      : `${roleOf(S.cur)} · ${px()} px · zoom ${zoom}×`;
    if (stroke) {
      for (const [a, b] of I.line(stroke.last[0], stroke.last[1], cell[0], cell[1])) paint(a, b);
      stroke.last = cell;
    }
    drawEditor();
  });
  ed.addEventListener("pointerleave", () => { S.hover = null; drawEditor(); });
  const endStroke = () => {
    if (!stroke) return;
    if (!stroke.changed) S.history.discard(); else changed();
    stroke = null;
  };
  ed.addEventListener("pointerup", endStroke);
  ed.addEventListener("pointercancel", endStroke);

  // ── Tools and colours ───────────────────────────────────────────────────
  function setTool(t) {
    S.tool = t;
    $$(".tool").forEach((b) => b.classList.toggle("on", b.dataset.tool === t));
  }
  $$(".tool").forEach((b) => b.addEventListener("click", () => setTool(b.dataset.tool)));

  function setColor(rgba) {
    S.color = rgba;
    const h = I.hex(rgba[0], rgba[1], rgba[2]);
    $("#color").value = h;
    $("#colorHex").value = h;
    $$(".swatch").forEach((s) => s.classList.toggle("on", s.dataset.hex === h));
  }
  $("#color").addEventListener("input", (e) => setColor([...I.parseHex(e.target.value), 255]));
  $("#colorHex").addEventListener("change", (e) => {
    const c = I.parseHex(e.target.value);
    if (c) setColor([...c, 255]); else e.target.value = I.hex(...S.color.slice(0, 3));
  });
  $("#btnAddSwatch").addEventListener("click", () => {
    const h = I.hex(...S.color.slice(0, 3));
    if (!S.p.palette.includes(h)) S.p.palette.push(h);
    renderPalette();
    save();
  });

  function swatch(h, onRemove) {
    const b = document.createElement("button");
    b.className = "swatch";
    b.style.background = h;
    b.title = h;
    b.dataset.hex = h;
    if (h === I.hex(...S.color.slice(0, 3))) b.classList.add("on");
    b.addEventListener("click", () => {
      setColor([...I.parseHex(h), 255]);
      if (S.tool === "eraser" || S.tool === "picker") setTool("pencil");
    });
    if (onRemove) b.addEventListener("contextmenu", (e) => { e.preventDefault(); onRemove(); });
    return b;
  }
  function renderPalette() {
    const box = $("#palette");
    box.replaceChildren(...S.p.palette.map((h, i) =>
      swatch(h, () => { S.p.palette.splice(i, 1); renderPalette(); save(); })));
  }
  function renderInUse() {
    const used = I.usedColors(S.p.frames).slice(0, 40);
    $("#inUse").replaceChildren(...used.map((h) => swatch(h)));
  }

  const opt = (id, key, after) => {
    const el = $(id);
    el.checked = S[key];
    el.addEventListener("change", () => { S[key] = el.checked; drawEditor(); if (after) after(); });
  };
  opt("#optMirror", "mirror");
  opt("#optOnion", "onion");
  opt("#optGrid", "grid");

  // ── Frame operations ────────────────────────────────────────────────────
  function edit(fn) {
    S.history.record(S.p);
    fn();
    changed();
  }
  function select(i) {
    S.cur = Math.max(0, Math.min(S.p.frames.length - 1, i));
    drawEditor();
    renderFrames();
  }
  $$("[data-shift]").forEach((b) => b.addEventListener("click", () => {
    const [dx, dy] = b.dataset.shift.split(",").map(Number);
    edit(() => { S.p.frames[S.cur] = I.shift(frame(), px(), dx, dy); });
  }));
  $("#btnFlip").addEventListener("click", () => edit(() => { S.p.frames[S.cur] = I.flipX(frame(), px()); }));
  $("#btnClear").addEventListener("click", () => edit(() => { S.p.frames[S.cur] = I.blank(px()); }));
  $("#btnUndo").addEventListener("click", undo);
  $("#btnRedo").addEventListener("click", redo);
  function undo() {
    const pxBefore = px();
    if (S.history.undo(S.p)) { syncPxSelect(); changed({ refit: px() !== pxBefore }); }
  }
  function redo() {
    const pxBefore = px();
    if (S.history.redo(S.p)) { syncPxSelect(); changed({ refit: px() !== pxBefore }); }
  }

  const full = () => S.p.frames.length >= C.MAX_FRAMES;
  $("#btnAddFrame").addEventListener("click", () => {
    if (full()) return toast(`A sprite has at most ${C.MAX_FRAMES} frames`, true);
    edit(() => { S.p.frames.splice(S.cur + 1, 0, I.blank(px())); S.cur++; });
  });
  function duplicate() {
    if (full()) return toast(`A sprite has at most ${C.MAX_FRAMES} frames`, true);
    edit(() => { S.p.frames.splice(S.cur + 1, 0, frame().slice()); S.cur++; });
  }
  $("#btnDupFrame").addEventListener("click", duplicate);
  $("#btnDelFrame").addEventListener("click", () => {
    if (S.p.frames.length <= 1) return toast("Keep at least one frame", true);
    edit(() => { S.p.frames.splice(S.cur, 1); });
  });
  function move(d) {
    const j = S.cur + d;
    if (j < 0 || j >= S.p.frames.length) return;
    edit(() => {
      const f = S.p.frames;
      [f[S.cur], f[j]] = [f[j], f[S.cur]];
      S.cur = j;
    });
  }
  $("#btnLeft").addEventListener("click", () => move(-1));
  $("#btnRight").addEventListener("click", () => move(1));

  function renderFrames() {
    const n = S.p.frames.length;
    $("#frames").replaceChildren(...S.p.frames.map((f, i) => {
      const b = document.createElement("button");
      b.className = "frame " + (i < C.IDLE_FRAMES ? "idle" : "talk") + (i === S.cur ? " on" : "");
      b.title = i < C.IDLE_FRAMES ? "Idle loop: plays while the mic is on" : "Talking loop: plays while the guest talks";
      b.append(frameCanvas(f, px()));
      const s = document.createElement("small");
      s.textContent = roleOf(i);
      b.append(s);
      b.addEventListener("click", () => select(i));
      return b;
    }));
    $("#btnAddFrame").disabled = $("#btnDupFrame").disabled = n >= C.MAX_FRAMES;
    $("#btnDelFrame").disabled = n <= 1;
    $("#btnLeft").disabled = S.cur === 0;
    $("#btnRight").disabled = S.cur === n - 1;
  }

  // ── Size ────────────────────────────────────────────────────────────────
  // A size select with the profile's sizes (plus `keep`, if it is not one).
  function fillSizes(sel, value, keep) {
    const sizes = [...new Set([...C.SIZES, ...(keep ? [keep] : [])])].sort((a, b) => a - b);
    sel.replaceChildren(...sizes.map((n) => new Option(String(n), String(n))));
    sel.value = String(sizes.includes(value) ? value : C.DEFAULT_PX);
  }
  function syncPxSelect() { fillSizes($("#pxSel"), px(), px()); }
  $("#pxSel").addEventListener("change", (e) => {
    const to = Number(e.target.value);
    if (to === px()) return;
    if (to < px() && !confirm(`Shrink the canvas to ${to} px? The drawing keeps its size, so whatever is outside the new edges is cut off (bottom centre stays put). Undo brings it back.`)) {
      e.target.value = String(px());
      return;
    }
    edit(() => {
      S.p.frames = S.p.frames.map((f) => I.resizeCanvas(f, px(), to));
      S.p.px = to;
    });
    fitEditor();
  });

  // ── Name and id ─────────────────────────────────────────────────────────
  $("#label").addEventListener("input", (e) => {
    S.p.label = e.target.value.slice(0, C.LABEL_MAX);
    if (!S.slugTouched) { S.p.slug = PR.slugify(S.p.label); $("#slug").value = S.p.slug; }
    setPickLabel();
    renderChecks();
    save();
  });
  $("#slug").addEventListener("input", (e) => {
    S.slugTouched = !!e.target.value;
    S.p.slug = e.target.value.toLowerCase();
    renderChecks();
    save();
  });
  $("#slug").addEventListener("change", (e) => {
    S.p.slug = PR.slugify(e.target.value);
    e.target.value = S.p.slug;
    renderChecks();
    save();
  });

  // ── Preview and checks ──────────────────────────────────────────────────
  // The preview is built for the active profile: "badge" (on a round disc,
  // one per state, the talking one tilting) or "plain" (a few sizes).
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function buildPreview() {
    const pv = C.profile.preview || { kind: "plain", sizes: [32, 64] };
    const scene = el("div", "scene " + S.scene);
    const parts = [];
    if (pv.kind === "badge") {
      const h = el("h3", null, "On stream ");
      h.append(el("small", null, `${pv.displayPx} px on a ${pv.discPx} px badge`));
      parts.push(h);
      for (const st of pv.states) {
        const col = el("div", "stack");
        const b = el("div", "badge" + (st.glow ? " glow" : "") + (st.talking ? " talking" : ""));
        b.style.setProperty("--ring", st.ring);
        b.style.setProperty("--disc", pv.discPx + "px");
        b.style.setProperty("--wiggle-deg", (pv.wiggle ? pv.wiggle.deg : 0) + "deg");
        b.style.setProperty("--wiggle-ms", (pv.wiggle ? pv.wiggle.ms : 400) + "ms");
        const sp = el("span", "p4c-sprite");
        sp.style.setProperty("--fw", pv.displayPx + "px");
        b.append(sp);
        col.append(b, el("small", null, st.label));
        scene.append(col);
      }
      parts.push(scene);
      if (pv.pickerPx) {
        const ph = el("h3", null, "Picker ");
        ph.append(el("small", null, `${pv.pickerPx} px`));
        const chips = el("div", "chips");
        const dot = el("div", "chip");
        dot.append(el("span", "dotmark"), el("span", null, "None"));
        const mine = el("div", "chip on");
        const sp = el("span", "p4c-sprite");
        sp.style.setProperty("--fw", pv.pickerPx + "px");
        const name = el("span");
        name.id = "pickLabel";
        mine.append(sp, name);
        chips.append(dot, mine);
        parts.push(ph, chips);
      }
    } else {
      parts.push(el("h3", null, "Small sizes"));
      for (const size of pv.sizes || [32, 64]) {
        const col = el("div", "stack");
        const row = el("div", "chips");
        for (const talk of [false, true]) {
          const sp = el("span", "p4c-sprite" + (talk ? " talk" : ""));
          sp.style.setProperty("--fw", size + "px");
          row.append(sp);
        }
        col.append(row, el("small", null, `${size} px · idle, talking`));
        scene.append(col);
      }
      parts.push(scene);
    }
    $("#preview").replaceChildren(...parts);
    setPickLabel();
    updatePreview();
  }
  function setPickLabel() {
    const pl = $("#pickLabel");
    if (pl) pl.textContent = S.p.label || S.p.slug || "Sprite";
  }

  let previewUrl = null;
  const updatePreview = debounce(async () => {
    const canvas = stripCanvas();
    const blob = await toBlob(canvas);
    S.bytes = blob ? blob.size : null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = blob ? URL.createObjectURL(blob) : "";
    const n = S.p.frames.length;
    const idle = Math.max(1, Math.min(C.IDLE_FRAMES, n));
    $$(".side .p4c-sprite").forEach((sp) => {
      sp.style.setProperty("--src", `url("${previewUrl}")`);
      sp.style.setProperty("--frames", String(n));
      sp.style.setProperty("--idle", String(idle));
      sp.style.setProperty("--talk", String(Math.max(1, n - idle)));
      sp.style.setProperty("--idle-ms", C.IDLE_LOOP_MS + "ms");
      sp.style.setProperty("--talk-ms", C.TALK_LOOP_MS + "ms");
    });
    renderChecks();
  }, 120);

  $$("[data-scene]").forEach((b) => b.addEventListener("click", () => {
    $$("[data-scene]").forEach((x) => x.classList.toggle("on", x === b));
    S.scene = b.dataset.scene;
    const sc = $("#preview .scene");
    if (sc) sc.className = "scene " + S.scene;
  }));

  const empty = (f) => { for (let o = 3; o < f.length; o += 4) if (f[o]) return false; return true; };
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  function touchesEdge(f, n) {
    for (let i = 0; i < n; i++)
      for (const [x, y] of [[i, 0], [i, n - 1], [0, i], [n - 1, i]])
        if (f[(y * n + x) * 4 + 3]) return true;
    return false;
  }

  function renderChecks() {
    const n = S.p.frames.length;
    const list = PR.checkStrip({ width: n * px(), height: px(), bytes: S.bytes });
    list.push({
      ok: C.SLUG_RE.test(S.p.slug),
      text: S.p.slug
        ? `${C.SLUG_LABEL} "${S.p.slug}": ${C.SLUG_HINT}, up to ${C.SLUG_MAX}`
        : `Give it a ${C.SLUG_LABEL.toLowerCase()} (e.g. orange-cat)`,
    });
    $("#checks").replaceChildren(...list.map((r) => {
      const li = document.createElement("li");
      li.textContent = r.text;
      if (!r.ok) li.className = "bad";
      return li;
    }));
    S.passes = list.every((r) => r.ok);

    const hints = [];
    const blanks = S.p.frames.map((f, i) => (empty(f) ? roleOf(i) : null)).filter(Boolean);
    if (blanks.length) hints.push(`Empty: ${blanks.join(", ")}`);
    const talk = S.p.frames.slice(C.IDLE_FRAMES);
    if (talk.length && S.p.frames.length > C.IDLE_FRAMES && talk.every((f) => same(f, S.p.frames[0])))
      hints.push("The talking frames match Idle 1: nobody will see the mouth move");
    if (C.profile.preview && C.profile.preview.kind === "badge" && S.p.frames.some((f) => touchesEdge(f, px())))
      hints.push("The drawing touches the frame edge: it may look cut off on the round badge");
    const colors = I.usedColors(S.p.frames).length;
    if (colors > 24) hints.push(`${colors} colours: fewer colours read better at small sizes`);
    $("#hints").replaceChildren(...hints.map((t) => {
      const li = document.createElement("li");
      li.textContent = t;
      return li;
    }));
  }

  // ── Profile ─────────────────────────────────────────────────────────────
  $("#profileSel").replaceChildren(...PR.list().map((p) => {
    const o = new Option(p.name, p.id);
    o.title = p.description || "";
    return o;
  }));
  function applyProfile() {
    const p = PR.use(S.p.profile);
    S.p.profile = p.id;
    $("#profileSel").value = p.id;
    $("#profileSel").title = p.description || "";
    $("#slugLabel").textContent = C.SLUG_LABEL;
    $("#slug").maxLength = C.SLUG_MAX;
    $("#label").maxLength = C.LABEL_MAX;
    $("#checkTitle").textContent = `Export check · ${p.name}`;
    $("#btnExportJson").hidden = !(p.export && p.export.sheetJson);
    syncPxSelect();
    fillSizes($("#impPx"), px());
    try { localStorage.setItem(PROFILE_STORE, p.id); } catch (e) { /* no storage */ }
    buildPreview();
    renderFrames();
    renderChecks();
  }
  $("#profileSel").addEventListener("change", (e) => {
    S.p.profile = e.target.value;
    applyProfile();
    save();
  });

  // ── Files ───────────────────────────────────────────────────────────────
  function load(p, { keepHistory = false } = {}) {
    if (!keepHistory) S.history.clear();
    S.p = p;
    S.cur = 0;
    S.slugTouched = !!p.slug && p.slug !== PR.slugify(p.label);
    $("#label").value = p.label;
    $("#slug").value = p.slug;
    applyProfile();
    renderPalette();
    changed({ refit: true });
  }

  $("#btnNew").addEventListener("click", () => {
    fillSizes($("#newPx"), C.DEFAULT_PX);
    const counts = [];
    for (let n = Math.max(C.MIN_FRAMES, 1); n <= C.MAX_FRAMES; n++) counts.push(n);
    $("#newFrames").replaceChildren(...counts.map((n) => new Option(String(n), String(n))));
    $("#newFrames").value = String(Math.min(C.MAX_FRAMES, Math.max(C.MIN_FRAMES, 5)));
    $("#newDlg").showModal();
  });
  $("#newDlg").addEventListener("close", () => {
    if ($("#newDlg").returnValue !== "ok") return;
    load(P.create({ px: Number($("#newPx").value), frames: Number($("#newFrames").value), profile: S.p.profile }));
  });

  $("#btnSave").addEventListener("click", () => {
    const name = (S.p.slug || "sprite") + ".pix4closer.json";
    download(new Blob([P.serialize(S.p)], { type: "application/json" }), name);
    toast(`Saved ${name}`);
  });

  $("#btnExport").addEventListener("click", async () => {
    if (!S.passes && !confirm(`This strip does not pass the export check for ${C.profile.name} yet (see the list on the right). Export it anyway?`)) return;
    const blob = await toBlob(stripCanvas());
    const name = fileName() + ".png";
    download(blob, name);
    toast(`Exported ${name} (${(blob.size / 1024).toFixed(1)} KB)`);
  });
  const fileName = () => (C.SLUG_RE.test(S.p.slug) ? S.p.slug : "sprite");
  $("#btnExportJson").addEventListener("click", () => {
    const data = PR.sheetData({ name: fileName(), label: S.p.label, px: px(), frames: S.p.frames.length });
    download(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), fileName() + ".json");
    toast(`Exported ${fileName()}.json`);
  });

  function readImage(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => { res(im); setTimeout(() => URL.revokeObjectURL(url), 1000); };
      im.onerror = () => { rej(new Error("That image could not be read")); URL.revokeObjectURL(url); };
      im.src = url;
    });
  }

  async function openFile(file) {
    if (!file) return;
    try {
      if (/\.json$/i.test(file.name) || file.type === "application/json") {
        load(P.parse(await file.text()));
        toast(`Opened ${file.name}`);
        return;
      }
      const im = await readImage(file);
      P4C.importer.open(im, file.name);
    } catch (e) {
      toast(e.message || "That file could not be opened", true);
    }
  }
  $("#btnOpen").addEventListener("click", () => $("#fileIn").click());
  $("#btnImport").addEventListener("click", () => P4C.importer.open(null));
  $("#fileIn").addEventListener("change", (e) => { openFile(e.target.files[0]); e.target.value = ""; });

  // Drop anywhere: a project, a strip or a drawing. The import dialog takes
  // its own drops while it is open.
  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => { e.preventDefault(); dragDepth++; $("#dropzone").classList.add("show"); });
  window.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; $("#dropzone").classList.remove("show"); } });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    $("#dropzone").classList.remove("show");
    const f = e.dataTransfer.files[0];
    if (!f) return;
    if ($("#impDlg").open && !/\.json$/i.test(f.name)) readImage(f).then((im) => P4C.importer.open(im, f.name)).catch((er) => toast(er.message, true));
    else openFile(f);
  });

  // Frames from the import dialog.
  function takeFrames(frames, framePx, palette, mode) {
    S.history.record(S.p);
    if (mode === "replace") {
      S.p.frames = frames.slice(0, C.MAX_FRAMES);
      S.p.px = framePx;
      S.cur = 0;
    } else {
      const fit = frames.map((f) => (framePx === px() ? f : I.resizeCanvas(f, framePx, px())));
      const room = C.MAX_FRAMES - S.p.frames.length;
      if (room <= 0) { S.history.discard(); return toast(`A sprite has at most ${C.MAX_FRAMES} frames`, true); }
      if (fit.length > room) toast(`Only ${room} more fit (${C.MAX_FRAMES} frames at most)`, true);
      S.p.frames.splice(S.cur + 1, 0, ...fit.slice(0, room));
      S.cur++;
    }
    for (const h of palette) if (!S.p.palette.includes(h)) S.p.palette.push(h);
    syncPxSelect();
    renderPalette();
    changed({ refit: true });
  }

  // Frames from the motion dialog (js/motion-ui.js).
  //   talk   the talking loop: Idle 1–2 stay, the generated frames follow
  //   layer  the generated frames replace the talking frames they came from
  //   idle2  the one generated frame becomes Idle 2
  //   after  inserted after the current frame
  function applyMotion(target, gen) {
    if (!gen.length) return;
    S.history.record(S.p);
    const f = S.p.frames;
    const base = frame();
    if (target === "talk" || target === "layer") {
      const idle = [f[0] || base, f[1] || base.slice()];
      S.p.frames = [...idle, ...gen].slice(0, C.MAX_FRAMES);
      S.cur = C.IDLE_FRAMES;
    } else if (target === "idle2") {
      if (f.length < 2) f.push(gen[0]); else f[1] = gen[0];
      S.cur = 1;
    } else {
      const room = C.MAX_FRAMES - f.length;
      if (room <= 0) { S.history.discard(); return toast(`A sprite has at most ${C.MAX_FRAMES} frames`, true); }
      f.splice(S.cur + 1, 0, ...gen.slice(0, room));
      S.cur++;
    }
    changed();
    toast(target === "idle2" ? "Idle 2 updated" : `${gen.length} frame(s) added`);
  }
  $("#btnMotion").addEventListener("click", () => P4C.motionUI.open());

  // Frames from the recolour dialog (js/recolour-ui.js): same count and size.
  function replaceFrames(frames, message) {
    S.history.record(S.p);
    S.p.frames = frames;
    for (const h of I.usedColors(frames)) if (!S.p.palette.includes(h)) S.p.palette.push(h);
    renderPalette();
    changed();
    toast(message);
  }
  // A strip PNG of any frames, named, without touching the project.
  async function exportStrip(frames, name) {
    const s = I.joinStrip(frames, px());
    const c = document.createElement("canvas");
    c.width = s.width;
    c.height = s.height;
    c.getContext("2d").putImageData(new ImageData(s.data, s.width, s.height), 0, 0);
    download(await toBlob(c), name + ".png");
  }
  $("#btnRecolour").addEventListener("click", () => P4C.recolourUI.open());

  // ── Keyboard ────────────────────────────────────────────────────────────
  window.addEventListener("keydown", (e) => {
    if (document.querySelector("dialog[open]")) return;
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== "checkbox";
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
    if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); return redo(); }
    if ((e.ctrlKey || e.metaKey) && k === "s") { e.preventDefault(); return $("#btnSave").click(); }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    const tools = { b: "pencil", p: "pencil", e: "eraser", g: "fill", f: "fill", i: "picker" };
    if (tools[k]) return setTool(tools[k]);
    if (k === "m") { $("#optMirror").click(); return; }
    if (k === "o") { $("#optOnion").click(); return; }
    if (k === "d") return duplicate();
    if (k === "a") return P4C.motionUI.open();
    if (k === "r") return P4C.recolourUI.open();
    const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
    if (arrows[k]) {
      e.preventDefault();
      if (e.shiftKey) {
        const [dx, dy] = arrows[k];
        return edit(() => { S.p.frames[S.cur] = I.shift(frame(), px(), dx, dy); });
      }
      if (k === "arrowleft") select(S.cur - 1);
      if (k === "arrowright") select(S.cur + 1);
    }
  });

  window.addEventListener("resize", debounce(fitEditor, 100));

  // ── Start ───────────────────────────────────────────────────────────────
  window.P4C.app = {
    takeFrames, applyMotion, replaceFrames, exportStrip, toast, readImage, frameCanvas,
    fileName: () => fileName(),
    framePx: () => px(), project: () => S.p, current: () => S.cur,
  };
  setTool("pencil");
  setColor(S.color);
  let restored = null;
  let lastProfile = null;
  try {
    const t = localStorage.getItem(STORE) || localStorage.getItem(OLD_STORE);
    if (t) restored = P.parse(t);
    lastProfile = localStorage.getItem(PROFILE_STORE);
  } catch (e) { restored = null; }
  // A link can choose the target: index.html?profile=becloser
  const asked = new URLSearchParams(location.search).get("profile");
  const start = restored || S.p;
  if (asked && PR.get(asked)) start.profile = asked;
  else if (!restored && lastProfile && PR.get(lastProfile)) start.profile = lastProfile;
  load(start);
})();
