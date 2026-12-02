// ═════════════════════════════════════════════════════════════════════════
// The "Recolour" dialog: pick the colours to change (a dress, a cape, a
// team's trousers) and a new colour; every frame changes the same way, with
// its shading kept. "Export every team colour" saves one PNG per team colour
// and leaves the sprite as it is. The maths is in imaging.js (recolour).
// ═════════════════════════════════════════════════════════════════════════
(function () {
  "use strict";
  const { img: I } = window.P4C;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const dlg = $("#recDlg");
  const before = $("#recBefore");
  const after = $("#recAfter");

  const st = { frames: [], px: 0, cur: 0, colours: [], sel: new Set(), target: I.TEAM_COLOURS[1].hex, result: [] };

  const tol = $("#recTol");
  const tolOut = tol.closest(".slider").querySelector("output");
  const showTol = () => { tolOut.textContent = tol.value; };
  tol.addEventListener("input", showTol);
  showTol();

  // Clicking a colour takes in its shades too (or leaves them all out).
  function toggle(hex) {
    const group = I.similarColours(st.colours, hex, Number(tol.value));
    if (st.sel.has(hex)) group.forEach((h) => st.sel.delete(h));
    else group.forEach((h) => st.sel.add(h));
    compute();
  }

  function swatch(hex) {
    const b = document.createElement("button");
    b.className = "swatch" + (st.sel.has(hex) ? " sel" : "");
    b.style.background = hex;
    b.title = hex;
    b.addEventListener("click", () => toggle(hex));
    return b;
  }

  // The team colours, then whatever the colour box says.
  $("#recTeams").replaceChildren(...I.TEAM_COLOURS.map((t) => {
    const b = document.createElement("button");
    const dot = document.createElement("i");
    dot.style.background = t.hex;
    b.append(dot, t.id);
    b.dataset.hex = t.hex;
    b.addEventListener("click", () => { st.target = t.hex; $("#recCustom").value = t.hex; compute(); });
    return b;
  }));
  $("#recCustom").addEventListener("input", (e) => { st.target = e.target.value; compute(); });

  function paint(canvas, frame) {
    canvas.width = canvas.height = st.px;
    canvas.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(frame), st.px, st.px), 0, 0);
  }

  function compute() {
    const sources = [...st.sel];
    st.result = sources.length ? I.recolour(st.frames, sources, st.target) : st.frames.map((f) => f.slice());
    $("#recColours").replaceChildren(...st.colours.map(swatch));
    $$("#recTeams button").forEach((b) => b.classList.toggle("on", b.dataset.hex === st.target));
    paint(before, st.frames[st.cur]);
    paint(after, st.result[st.cur]);
    $("#recStrip").replaceChildren(...st.result.map((f) => P4C.app.frameCanvas(f, st.px)));
    $("#recCount").textContent = sources.length ? `${sources.length} of ${st.colours.length} colours chosen` : "";
    $("#recWarn").textContent = sources.length ? "" : "Choose the colours to change.";
    $("#recApply").disabled = $("#recExportAll").disabled = !sources.length;
  }

  // Click the drawing to choose the colour under the pointer.
  before.addEventListener("click", (e) => {
    const r = before.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * st.px);
    const y = Math.floor(((e.clientY - r.top) / r.height) * st.px);
    const p = I.getPx(st.frames[st.cur], st.px, x, y);
    if (p[3]) toggle(I.hex(p[0], p[1], p[2]));
  });
  tol.addEventListener("change", compute);
  $("#recNone").addEventListener("click", () => { st.sel.clear(); compute(); });
  $("#recCancel").addEventListener("click", () => dlg.close());
  $("#recApply").addEventListener("click", () => {
    P4C.app.replaceFrames(st.result, "Recoloured every frame");
    dlg.close();
  });
  $("#recExportAll").addEventListener("click", async () => {
    const sources = [...st.sel];
    const base = P4C.app.fileName();
    for (const t of I.TEAM_COLOURS) {
      await P4C.app.exportStrip(I.recolour(st.frames, sources, t.hex), `${base}-${t.id}`);
      // Browsers drop downloads that arrive all at once.
      await new Promise((r) => setTimeout(r, 250));
    }
    P4C.app.toast(`Exported ${I.TEAM_COLOURS.length} team colours`);
  });

  function open() {
    const p = P4C.app.project();
    st.frames = p.frames.map((f) => f.slice());
    st.px = p.px;
    st.cur = P4C.app.current();
    const colours = I.usedColors(st.frames);
    // Keep the choice when the sprite's colours have not changed.
    if (colours.join() !== st.colours.join()) st.sel.clear();
    st.colours = colours;
    dlg.showModal();
    compute();
  }

  (window.P4C = window.P4C || {}).recolourUI = { open };
})();
