// ═════════════════════════════════════════════════════════════════════════
// The "Add motion" dialog: select the part that moves on the current frame,
// set its pivot, pick a movement and rhythm, and put the frames where they
// belong (talking loop, Idle 2, on top of existing talking frames, or after
// this frame). The maths is in motion.js.
// ═════════════════════════════════════════════════════════════════════════
(function () {
  "use strict";
  const { img: I, motion: M, profiles: PR } = window.P4C;
  const C = PR.rules;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const dlg = $("#motDlg");
  const cv = $("#motCanvas");
  const cx = cv.getContext("2d");
  const anim = $("#motAnim");
  const ax = anim.getContext("2d");

  const st = {
    px: 0, base: null, sel: null, pivot: null, pivotByHand: false,
    tool: "box", zoom: 8, drag: null, gen: [], seq: [], seqMs: 500, raf: 0, preset: null,
  };
  const num = (id) => Number($(id).value);

  // Sliders show their value.
  $$("#motDlg .slider").forEach((l) => {
    const input = l.querySelector("input");
    const out = l.querySelector("output");
    const show = () => { out.textContent = input.value; };
    input.addEventListener("input", show);
    l.show = show;
    show();
  });
  const setSlider = (id, v) => {
    const el = $(id);
    el.value = String(v);
    el.closest(".slider").show();
  };

  // ── Selection on the canvas ─────────────────────────────────────────────
  $$(".mtool").forEach((b) => b.addEventListener("click", () => {
    st.tool = b.dataset.mtool;
    $$(".mtool").forEach((x) => x.classList.toggle("on", x === b));
  }));
  const modeOf = (e) => (e.altKey ? "sub" : e.shiftKey ? "add" : "set");
  function cellAt(e) {
    const r = cv.getBoundingClientRect();
    return [
      Math.max(0, Math.min(st.px - 1, Math.floor(((e.clientX - r.left) / r.width) * st.px))),
      Math.max(0, Math.min(st.px - 1, Math.floor(((e.clientY - r.top) / r.height) * st.px))),
    ];
  }
  function brush([x, y], on) {
    const r = st.px >= 48 ? 1 : 0;
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i++) {
        const a = x + i, b = y + j;
        if (a >= 0 && b >= 0 && a < st.px && b < st.px) st.sel[b * st.px + a] = on ? 1 : 0;
      }
  }
  function selectionChanged() {
    if (!st.pivotByHand) {
      const b = M.bounds(st.sel, st.px);
      st.pivot = b ? [Math.round((b.x0 + b.x1) / 2), b.y1] : [st.px >> 1, st.px - 1];
    }
    compute();
  }

  cv.addEventListener("contextmenu", (e) => e.preventDefault());
  cv.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const c = cellAt(e);
    if (st.tool === "pivot") { st.pivot = c; st.pivotByHand = true; return compute(); }
    if (st.tool === "wand") { M.combine(st.sel, M.wandMask(st.base, st.px, c[0], c[1]), modeOf(e)); return selectionChanged(); }
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* pen/touch already gone */ }
    if (st.tool === "brush") {
      st.drag = { erase: e.button === 2 || e.altKey };
      brush(c, !st.drag.erase);
      draw();
    } else {
      st.drag = { from: c, to: c, mode: modeOf(e) };
      draw();
    }
  });
  cv.addEventListener("pointermove", (e) => {
    if (!st.drag) return;
    const c = cellAt(e);
    if (st.tool === "brush") brush(c, !st.drag.erase);
    else st.drag.to = c;
    draw();
  });
  const end = () => {
    if (!st.drag) return;
    if (st.tool === "box") {
      const { from, to, mode } = st.drag;
      M.combine(st.sel, M.rectMask(st.px, from[0], from[1], to[0], to[1]), mode);
    }
    st.drag = null;
    selectionChanged();
  };
  cv.addEventListener("pointerup", end);
  cv.addEventListener("pointercancel", end);

  $("#motAll").addEventListener("click", () => { st.sel = M.solidMask(st.base, st.px); selectionChanged(); });
  $("#motNone").addEventListener("click", () => { st.sel = new Uint8Array(st.px * st.px); selectionChanged(); });
  $("#motInvert").addEventListener("click", () => {
    const solid = M.solidMask(st.base, st.px);
    st.sel = st.sel.map((v, i) => (solid[i] && !v ? 1 : 0));
    selectionChanged();
  });

  // ── Presets ─────────────────────────────────────────────────────────────
  const darkest = () => {
    const used = I.usedColors([st.base]).map(I.parseHex).sort((a, b) => I.lum(...a) - I.lum(...b));
    return used.length ? I.hex(...used[0]) : "#1b1a24";
  };
  const PRESETS = {
    mouth: () => ({
      angle: 0, dx: 0, dy: Math.max(1, Math.round(st.px / 24)), stretch: 0, rhythm: "openclose", count: 4,
      behind: "color", color: darkest(), target: "talk",
      hint: "Box the lower jaw: from just under the upper lip down to the chin. It drops and the gap fills with the mouth colour.",
    }),
    head: () => ({
      angle: 8, dx: 0, dy: 0, stretch: 0, rhythm: "swing", count: 4, behind: "nearest", target: "talk",
      hint: "Select the head, then set the pivot on the neck. Works on top of mouth frames too: “On top of the current talking frames”.",
    }),
    limb: () => ({
      angle: 30, dx: 0, dy: 0, stretch: 0, rhythm: "openclose", count: 4, behind: "empty", target: "talk",
      hint: "Select the arm, sword or prop, then set the pivot at the shoulder or the hand. Use a negative turn to swing the other way. If the arm covers the body, try “Fill from around it”.",
    }),
    bounce: () => ({
      angle: 0, dx: 0, dy: -Math.max(1, Math.round(st.px / 20)), stretch: 0, rhythm: "openclose", count: 2,
      behind: "empty", target: "talk", all: true,
      hint: "The whole avatar hops. Good for avatars with no mouth, like robots and blobs.",
    }),
    breathe: () => ({
      angle: 0, dx: 0, dy: 0, stretch: 0.05, rhythm: "openclose", count: 2, behind: "empty", target: "idle2", all: true,
      hint: "A slow breath for the idle loop: the body grows a little taller from the feet.",
    }),
  };
  $$("[data-preset]").forEach((b) => b.addEventListener("click", () => {
    const p = PRESETS[b.dataset.preset]();
    st.preset = b.dataset.preset;
    $$("[data-preset]").forEach((x) => x.classList.toggle("on", x === b));
    setSlider("#motAngle", p.angle);
    setSlider("#motDx", p.dx);
    setSlider("#motDy", p.dy);
    setSlider("#motStretch", Math.round(p.stretch * 100));
    setSlider("#motCount", p.count);
    $("#motRhythm").value = p.rhythm;
    $("#motBehind").value = p.behind;
    if (p.color) $("#motColor").value = p.color;
    $("#motTarget").value = p.target;
    $("#motHint").textContent = p.hint;
    if (p.all && !st.sel.some((v) => v)) { st.sel = M.solidMask(st.base, st.px); st.pivotByHand = false; }
    if (p.all) st.tool = "pivot";
    selectionChanged();
  }));

  // ── Making the frames ───────────────────────────────────────────────────
  function opts() {
    return {
      pivot: st.pivot,
      smooth: $("#motSmooth").checked,
      behind: $("#motBehind").value,
      color: I.parseHex($("#motColor").value),
    };
  }
  const motionNow = () => ({
    angle: num("#motAngle"), dx: num("#motDx"), dy: num("#motDy"), stretch: num("#motStretch") / 100,
  });

  function compute() {
    const p = P4C.app.project();
    const target = $("#motTarget").value;
    const rhythm = $("#motRhythm").value;
    const talkNow = Math.max(0, p.frames.length - C.IDLE_FRAMES);
    const count = $("#motCount");
    count.disabled = target === "idle2" || target === "layer";
    const maxN = target === "after" ? Math.max(1, C.MAX_FRAMES - p.frames.length) : C.MAX_FRAMES - C.IDLE_FRAMES;
    if (num("#motCount") > maxN) setSlider("#motCount", maxN);

    const m = motionNow();
    const o = opts();
    const warn = [];
    const hasSel = st.sel.some((v) => v);
    const moves = m.angle || m.dx || m.dy || m.stretch;
    if (!hasSel) warn.push("Select the part that moves.");
    else if (!moves) warn.push("Nothing moves yet: set a turn, move or stretch.");

    if (target === "layer") {
      const amps = M.amplitudes(Math.max(1, talkNow), rhythm);
      st.gen = talkNow ? p.frames.slice(C.IDLE_FRAMES).map((f, k) =>
        M.generate(f, st.px, st.sel, m, [amps[k]], o)[0]) : [];
      if (!talkNow) warn.push("There are no talking frames yet to add this to.");
    } else if (target === "idle2") {
      st.gen = M.generate(st.base, st.px, st.sel, m, [1], o);
    } else {
      st.gen = M.generate(st.base, st.px, st.sel, m, M.amplitudes(num("#motCount"), rhythm), o);
      if (target === "after" && p.frames.length >= C.MAX_FRAMES) warn.push(`There is no room: ${C.MAX_FRAMES} frames at most.`);
    }
    if (target === "talk" && talkNow) warn.push(`Replaces the ${talkNow} talking frame(s) you have now (Undo brings them back).`);

    // What the loop will look like on stream.
    if (target === "idle2") { st.seq = [p.frames[0] || st.base, st.gen[0]]; st.seqMs = C.IDLE_LOOP_MS / 2; }
    else { st.seq = st.gen.length ? st.gen : [st.base]; st.seqMs = C.TALK_LOOP_MS / st.seq.length; }

    $("#motApply").disabled = !hasSel || !moves || !st.gen.length || (target === "after" && p.frames.length >= C.MAX_FRAMES);
    $("#motWarn").textContent = warn.join(" ");
    const sel = st.sel.reduce((a, b) => a + b, 0);
    $("#motInfo").textContent = `${sel} pixels selected · pivot ${st.pivot ? st.pivot.join(", ") : "—"}${st.pivotByHand ? "" : " (automatic: bottom middle of the part)"} · frame ${p.px} px`;
    $("#motThumbs").replaceChildren(...st.gen.map((f) => P4C.app.frameCanvas(f, st.px)));
    draw();
  }

  function draw() {
    const n = st.px, z = st.zoom;
    const half = Math.max(2, z / 2);
    cx.fillStyle = "#20202a";
    cx.fillRect(0, 0, cv.width, cv.height);
    cx.fillStyle = "#2a2a36";
    for (let y = 0; y * half < cv.height; y++)
      for (let x = y & 1; x * half < cv.width; x += 2) cx.fillRect(x * half, y * half, half, half);
    cx.imageSmoothingEnabled = false;
    cx.drawImage(P4C.app.frameCanvas(st.base, n), 0, 0, n * z, n * z);
    // The biggest move, faintly, so the pivot can be judged.
    if ($("#motGhost").checked && st.gen.length) {
      let peak = st.gen[0], best = -1;
      const amps = $("#motTarget").value === "talk" || $("#motTarget").value === "after"
        ? M.amplitudes(num("#motCount"), $("#motRhythm").value) : [1];
      amps.forEach((a, i) => { if (Math.abs(a) > best && st.gen[i]) { best = Math.abs(a); peak = st.gen[i]; } });
      cx.globalAlpha = 0.45;
      cx.drawImage(P4C.app.frameCanvas(peak, n), 0, 0, n * z, n * z);
      cx.globalAlpha = 1;
    }
    // Selection: tint and edges.
    const shown = st.sel.slice();
    if (st.drag && st.tool === "box") {
      const { from, to, mode } = st.drag;
      M.combine(shown, M.rectMask(n, from[0], from[1], to[0], to[1]), mode);
    }
    cx.fillStyle = "rgba(61,214,198,0.28)";
    for (let i = 0; i < shown.length; i++) if (shown[i]) cx.fillRect((i % n) * z, ((i / n) | 0) * z, z, z);
    cx.strokeStyle = "#3dd6c6";
    cx.lineWidth = 2;
    cx.beginPath();
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        if (!shown[y * n + x]) continue;
        const s = (a, b) => a >= 0 && b >= 0 && a < n && b < n && shown[b * n + a];
        if (!s(x, y - 1)) { cx.moveTo(x * z, y * z); cx.lineTo((x + 1) * z, y * z); }
        if (!s(x, y + 1)) { cx.moveTo(x * z, (y + 1) * z); cx.lineTo((x + 1) * z, (y + 1) * z); }
        if (!s(x - 1, y)) { cx.moveTo(x * z, y * z); cx.lineTo(x * z, (y + 1) * z); }
        if (!s(x + 1, y)) { cx.moveTo((x + 1) * z, y * z); cx.lineTo((x + 1) * z, (y + 1) * z); }
      }
    cx.stroke();
    // Pivot.
    if (st.pivot) {
      const px = (st.pivot[0] + 0.5) * z, py = (st.pivot[1] + 0.5) * z;
      cx.strokeStyle = "#ff8a65";
      cx.lineWidth = 2;
      cx.beginPath();
      cx.arc(px, py, Math.max(5, z * 0.7), 0, Math.PI * 2);
      cx.moveTo(px - z * 1.4, py); cx.lineTo(px + z * 1.4, py);
      cx.moveTo(px, py - z * 1.4); cx.lineTo(px, py + z * 1.4);
      cx.stroke();
    }
  }

  function loop(t) {
    if (!dlg.open) { st.raf = 0; return; }
    const f = st.seq[Math.floor(t / st.seqMs) % st.seq.length];
    ax.clearRect(0, 0, 128, 128);
    if (f) {
      ax.imageSmoothingEnabled = false;
      ax.drawImage(P4C.app.frameCanvas(f, st.px), 0, 0, 128, 128);
    }
    st.raf = requestAnimationFrame(loop);
  }

  // Every setting recomputes.
  dlg.querySelectorAll(".imp-opts input, .imp-opts select").forEach((el) =>
    el.addEventListener(el.type === "range" ? "input" : "change", compute));
  $("#motGhost").addEventListener("change", draw);
  $("#motCancel").addEventListener("click", () => dlg.close());
  $("#motApply").addEventListener("click", () => {
    P4C.app.applyMotion($("#motTarget").value, st.gen);
    dlg.close();
  });

  function open() {
    const p = P4C.app.project();
    const base = p.frames[P4C.app.current()];
    if (st.px !== p.px || !st.sel) {
      st.sel = new Uint8Array(p.px * p.px);
      st.pivot = null;
      st.pivotByHand = false;
    }
    st.px = p.px;
    st.base = base.slice();
    dlg.showModal();
    const box = cv.parentElement.getBoundingClientRect();
    st.zoom = Math.max(4, Math.floor((Math.min(box.width, box.height) - 16) / st.px));
    cv.width = cv.height = st.px * st.zoom;
    if (!st.preset) $("#motHint").textContent = "Pick a starting point, select the part that moves, and set its pivot.";
    selectionChanged();
    if (!st.raf) st.raf = requestAnimationFrame(loop);
  }

  (window.P4C = window.P4C || {}).motionUI = { open };
})();
