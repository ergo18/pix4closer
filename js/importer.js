// ═════════════════════════════════════════════════════════════════════════
// Import: a drawing (an AI concept sheet, a scan, a painting) on a plain
// white, black, gray or transparent background → pixel-art frames.
//
//   1. background   found from the image's edges, or chosen, or clicked
//   2. frames       each separate drawing, or a rows × columns grid; the
//                   person clicks the ones to use, in order
//   3. pixel art    one shared palette and scale for all frames
// ═════════════════════════════════════════════════════════════════════════
(function () {
  "use strict";
  const { img: I, profiles: PR } = window.P4C;
  const C = PR.rules;
  const $ = (s) => document.querySelector(s);
  const dlg = $("#impDlg");
  const cv = $("#impCanvas");
  const cx = cv.getContext("2d");
  const WORK_MAX = 1600; // longest side the analysis works on

  const st = {
    im: null, name: "", work: null, detected: null, pickColor: null,
    maskKey: "", mask: null, cutout: null, boxes: [], order: [], boxKey: "",
    result: null,
  };

  const val = (id) => $(id).value;
  const num = (id) => Number($(id).value);
  const checked = (id) => $(id).checked;
  const mode = () => document.querySelector('input[name="impMode"]:checked').value;

  // Sliders show their value next to them.
  document.querySelectorAll("#impDlg .slider").forEach((l) => {
    const input = l.querySelector("input");
    const out = l.querySelector("output");
    const show = () => { out.textContent = input.value; };
    input.addEventListener("input", show);
    show();
  });

  function prepare(im) {
    const scale = Math.min(1, WORK_MAX / Math.max(im.naturalWidth, im.naturalHeight));
    const w = Math.max(1, Math.round(im.naturalWidth * scale));
    const h = Math.max(1, Math.round(im.naturalHeight * scale));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(im, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h);
    st.work = { width: w, height: h, data: d.data };
    st.detected = I.detectBackground(st.work);
    st.maskKey = st.boxKey = "";
    st.order = [];
    cv.width = w;
    cv.height = h;
    // Something that already is a strip can go in untouched.
    const H = im.naturalHeight, W = im.naturalWidth;
    const n = W / H;
    $("#impAsStrip").hidden = !(H >= C.MIN_PX && H <= C.MAX_PX && Number.isInteger(n) && n >= 1 && n <= C.MAX_FRAMES);
  }

  function background() {
    const v = val("#impBg");
    const d = st.detected;
    if (v === "transparent") return { kind: "transparent" };
    if (v === "white") return { kind: "color", color: [255, 255, 255] };
    if (v === "black") return { kind: "color", color: [0, 0, 0] };
    if (v === "gray") return { kind: "color", color: d && d.kind === "color" ? d.color : [128, 128, 128] };
    if (v === "pick" && st.pickColor) return { kind: "color", color: st.pickColor };
    return d;
  }

  function compute() {
    if (!st.work) return render();
    const { width: w, height: h } = st.work;
    const bg = background();
    const maskKey = JSON.stringify([bg, num("#impTol"), checked("#impEdges")]);
    if (maskKey !== st.maskKey) {
      st.mask = I.foregroundMask(st.work, bg, { tolerance: num("#impTol"), edgesOnly: checked("#impEdges") });
      st.maskKey = maskKey;
      st.cutout = null;
    }
    const boxKey = maskKey + JSON.stringify([mode(), num("#impGap"), num("#impRows"), num("#impCols")]);
    if (boxKey !== st.boxKey) {
      const rows = Math.max(1, Math.min(20, num("#impRows") || 1));
      const cols = Math.max(1, Math.min(20, num("#impCols") || 1));
      st.boxes = mode() === "grid"
        ? I.gridBoxes(st.mask, w, h, rows, cols)
        : I.findBlobs(st.mask, w, h, { gap: num("#impGap") });
      st.order = st.boxes.map((_, i) => i).slice(0, C.MAX_FRAMES);
      st.boxKey = boxKey;
    }
    const chosen = st.order.map((i) => st.boxes[i]).filter(Boolean);
    const outline = checked("#impOutline") ? I.parseHex(val("#impOutlineColor")) : null;
    st.result = chosen.length
      ? I.pixelate(st.work, st.mask, chosen, {
          px: num("#impPx"), padding: num("#impPad"), align: val("#impAlign"),
          colors: num("#impColors"), coverage: num("#impCov") / 100, keepDark: num("#impDark") / 100,
          cleanup: checked("#impStrays"), outline,
        })
      : { frames: [], palette: [] };
    render();
  }
  let timer;
  const later = () => { clearTimeout(timer); timer = setTimeout(compute, 90); };

  function render() {
    const has = !!st.work;
    $("#impReplace").disabled = $("#impAppend").disabled = !(st.result && st.result.frames.length);
    if (!has) {
      cv.width = 480; cv.height = 270;
      cx.clearRect(0, 0, 480, 270);
      $("#impInfo").textContent = "";
      $("#impResult").replaceChildren();
      $("#impWarn").textContent = "";
      return;
    }
    const { width: w, height: h, data } = st.work;
    // The image, or only what is kept.
    if (checked("#impCutout")) {
      if (!st.cutout) {
        const d = new ImageData(new Uint8ClampedArray(data), w, h);
        for (let i = 0; i < w * h; i++) if (!st.mask[i]) d.data[i * 4 + 3] = 0;
        st.cutout = d;
      }
      cx.putImageData(st.cutout, 0, 0);
    } else {
      cx.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
    }
    // Boxes: chosen ones numbered in lime, the rest dashed.
    const shown = cv.getBoundingClientRect().width || w;
    const k = w / shown;
    cx.lineWidth = Math.max(1, 2 * k);
    cx.font = `bold ${Math.round(14 * k)}px sans-serif`;
    st.boxes.forEach((b, i) => {
      const at = st.order.indexOf(i);
      cx.setLineDash(at < 0 ? [6 * k, 4 * k] : []);
      cx.strokeStyle = at < 0 ? "rgba(160,160,190,0.8)" : "#3dd6c6";
      cx.strokeRect(b.x - 2 * k, b.y - 2 * k, b.w + 4 * k, b.h + 4 * k);
      if (at >= 0) {
        const tag = String(at + 1) + (at < C.IDLE_FRAMES ? " idle" : " talk");
        const tw = cx.measureText(tag).width + 8 * k;
        cx.fillStyle = "#3dd6c6";
        cx.fillRect(b.x - 2 * k, b.y - 2 * k - 18 * k, tw, 18 * k);
        cx.fillStyle = "#111";
        cx.fillText(tag, b.x + 2 * k, b.y - 6 * k);
      }
    });
    cx.setLineDash([]);

    const bg = background();
    const sw = $("#impBgSwatch");
    sw.style.background = bg && bg.kind === "color" ? I.hex(...bg.color) : "repeating-conic-gradient(#888 0 25%, #ccc 0 50%) 0 0 / 8px 8px";
    const found = mode() === "grid" ? "cells with a drawing" : "drawings";
    $("#impInfo").textContent =
      `${st.name} · ${st.im.naturalWidth}×${st.im.naturalHeight}` +
      ` · background: ${st.detected.name}` +
      ` · ${st.boxes.length} ${found}, ${st.order.length} chosen`;

    const frames = st.result ? st.result.frames : [];
    const p = num("#impPx");
    $("#impResult").replaceChildren(...frames.map((f, i) => {
      const fig = document.createElement("figure");
      fig.append(P4C.app.frameCanvas(f, p));
      const cap = document.createElement("figcaption");
      cap.textContent = i < C.IDLE_FRAMES ? `Idle ${i + 1}` : `Talk ${i - C.IDLE_FRAMES + 1}`;
      fig.append(cap);
      return fig;
    }));

    const warn = [];
    if (!st.boxes.length) warn.push("Nothing found: try another background or move the slider.");
    else if (!st.order.length) warn.push("Click the drawings to use, in order.");
    else if (st.order.length < C.MIN_FRAMES)
      warn.push(`${st.order.length} frame(s): a sprite needs ${C.MIN_FRAMES}+ (2 idle, then talking). You can duplicate and edit frames afterwards.`);
    if (st.detected.name === "color" && val("#impBg") === "auto")
      warn.push("The background is not plain white, black or gray; check the cut-out.");
    $("#impWarn").textContent = warn.join(" ");
  }

  // Click: choose the background colour, or pick drawings in order.
  cv.addEventListener("click", (e) => {
    if (!st.work) return;
    const r = cv.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * st.work.width);
    const y = Math.floor(((e.clientY - r.top) / r.height) * st.work.height);
    if (val("#impBg") === "pick") {
      const o = (y * st.work.width + x) * 4;
      st.pickColor = [st.work.data[o], st.work.data[o + 1], st.work.data[o + 2]];
      return compute();
    }
    const hit = st.boxes
      .map((b, i) => ({ b, i }))
      .filter(({ b }) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h)
      .sort((a, b) => a.b.w * a.b.h - b.b.w * b.b.h)[0];
    if (!hit) return;
    const at = st.order.indexOf(hit.i);
    if (at >= 0) st.order.splice(at, 1);
    else if (st.order.length >= C.MAX_FRAMES) return P4C.app.toast(`${C.MAX_FRAMES} frames at most`, true);
    else st.order.push(hit.i);
    compute();
  });

  $("#impAll").addEventListener("click", () => { st.order = st.boxes.map((_, i) => i).slice(0, C.MAX_FRAMES); compute(); });
  $("#impNone").addEventListener("click", () => { st.order = []; compute(); });

  // Every setting recomputes.
  dlg.querySelectorAll(".imp-opts input, .imp-opts select").forEach((el) =>
    el.addEventListener(el.type === "range" ? "input" : "change", later));
  $("#impCutout").addEventListener("change", render);

  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = "image/*";
  picker.addEventListener("change", async () => {
    const f = picker.files[0];
    picker.value = "";
    if (!f) return;
    try { open(await P4C.app.readImage(f), f.name); } catch (e) { P4C.app.toast(e.message, true); }
  });
  $("#impChoose").addEventListener("click", () => picker.click());

  // Only the colours that made it into a frame: the rest of the palette is
  // usually the drawing's soft edges.
  const hexes = (pal) => {
    const used = new Set(I.usedColors(st.result.frames));
    return pal.map((c) => I.hex(...c)).filter((h) => used.has(h));
  };
  $("#impReplace").addEventListener("click", () => {
    P4C.app.takeFrames(st.result.frames, num("#impPx"), hexes(st.result.palette), "replace");
    dlg.close();
  });
  $("#impAppend").addEventListener("click", () => {
    P4C.app.takeFrames(st.result.frames, num("#impPx"), hexes(st.result.palette), "append");
    dlg.close();
  });
  $("#impAsStrip").addEventListener("click", () => {
    const im = st.im;
    const c = document.createElement("canvas");
    c.width = im.naturalWidth;
    c.height = im.naturalHeight;
    const g = c.getContext("2d");
    g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height);
    const { px, frames } = I.splitStrip({ width: c.width, height: c.height, data: d.data });
    P4C.app.takeFrames(frames, px, I.usedColors(frames).slice(0, 32), "replace");
    dlg.close();
  });
  $("#impCancel").addEventListener("click", () => dlg.close());

  function open(im, name) {
    if (!dlg.open) {
      $("#impPx").value = String(P4C.app.framePx());
      dlg.showModal();
    }
    if (im) {
      st.im = im;
      st.name = name || "image";
      st.pickColor = null;
      $("#impFile").textContent = st.name;
      prepare(im);
    }
    // Layout first, so the boxes' line width matches the shown size.
    requestAnimationFrame(compute);
  }

  (window.P4C = window.P4C || {}).importer = { open };
})();
