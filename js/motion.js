// ═════════════════════════════════════════════════════════════════════════
// Motion: new frames made by moving one part of a frame. Not every avatar
// talks with its mouth: a knight swings a sword, an owl tilts its head, a
// robot bounces. So "talking" is any part, turned around a pivot, moved and
// stretched, over a few frames with a rhythm.
//
//   selection  Uint8Array px × px, 1 = the part that moves
//   pivot      [x, y] pixel the part turns and stretches around
//   motion     { angle (°), dx, dy (px), stretch (fraction, + = taller) }
//              at the peak; each frame uses a share of it (amplitudes)
//   behind     what shows where the part was: "empty", "nearest" (the
//              colour around it), or "color" (e.g. the inside of a mouth)
//
// Turning pixel art with plain nearest-neighbour sampling breaks lines, so
// "smooth" turning first enlarges the part 8× with Scale2x (three times) and
// samples that (the RotSprite idea): lines stay one pixel wide and joined.
// ═════════════════════════════════════════════════════════════════════════
(function (root) {
  "use strict";

  const view = (f) => new Uint32Array(f.buffer, f.byteOffset, f.length >> 2);

  // ── Scale2x ─────────────────────────────────────────────────────────────
  function scale2x(src, w, h) {
    const W = w * 2;
    const out = new Uint32Array(W * h * 2);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const E = src[y * w + x];
        const B = y > 0 ? src[(y - 1) * w + x] : E;
        const H = y < h - 1 ? src[(y + 1) * w + x] : E;
        const D = x > 0 ? src[y * w + x - 1] : E;
        const F = x < w - 1 ? src[y * w + x + 1] : E;
        let e0 = E, e1 = E, e2 = E, e3 = E;
        if (B !== H && D !== F) {
          if (D === B) e0 = D;
          if (B === F) e1 = F;
          if (D === H) e2 = D;
          if (H === F) e3 = F;
        }
        const o = y * 2 * W + x * 2;
        out[o] = e0; out[o + 1] = e1; out[o + W] = e2; out[o + W + 1] = e3;
      }
    }
    return out;
  }

  // ── Selection ───────────────────────────────────────────────────────────
  // mode: "set" replaces, "add" adds, "sub" removes.
  function combine(sel, part, mode) {
    for (let i = 0; i < sel.length; i++) {
      if (mode === "set") sel[i] = part[i];
      else if (mode === "add") sel[i] = sel[i] | part[i];
      else if (part[i]) sel[i] = 0;
    }
    return sel;
  }
  function rectMask(px, x0, y0, x1, y1) {
    const m = new Uint8Array(px * px);
    const [a, b] = [Math.max(0, Math.min(x0, x1)), Math.min(px - 1, Math.max(x0, x1))];
    const [c, d] = [Math.max(0, Math.min(y0, y1)), Math.min(px - 1, Math.max(y0, y1))];
    for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) m[y * px + x] = 1;
    return m;
  }
  // The touching area of one colour (like the fill tool).
  function wandMask(frame, px, x, y) {
    const m = new Uint8Array(px * px);
    const v = view(frame);
    const at = v[y * px + x];
    const same = (i) => (at >>> 24 === 0 ? v[i] >>> 24 === 0 : v[i] === at);
    const stack = [y * px + x];
    while (stack.length) {
      const i = stack.pop();
      if (m[i] || !same(i)) continue;
      m[i] = 1;
      const cx = i % px;
      if (cx > 0) stack.push(i - 1);
      if (cx < px - 1) stack.push(i + 1);
      if (i >= px) stack.push(i - px);
      if (i < px * (px - 1)) stack.push(i + px);
    }
    return m;
  }
  function solidMask(frame, px) {
    const v = view(frame);
    const m = new Uint8Array(px * px);
    for (let i = 0; i < m.length; i++) m[i] = v[i] >>> 24 ? 1 : 0;
    return m;
  }
  function bounds(sel, px) {
    let x0 = px, y0 = px, x1 = -1, y1 = -1;
    for (let i = 0; i < sel.length; i++) {
      if (!sel[i]) continue;
      const x = i % px, y = (i / px) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    return x1 < 0 ? null : { x0, y0, x1, y1 };
  }

  // ── Moving a part ───────────────────────────────────────────────────────
  function transform(frame, px, sel, t) {
    const {
      angle = 0, dx = 0, dy = 0, stretch = 0, pivot = [px / 2, px / 2],
      smooth = true, behind = "empty", color = [0, 0, 0],
    } = t;
    const src = view(frame.slice());
    const out = frame.slice();
    const o32 = view(out);

    // 1. Lift the part out, and fill where it was.
    const part = new Uint32Array(px * px);
    for (let i = 0; i < sel.length; i++) {
      if (!sel[i]) continue;
      part[i] = src[i];
      o32[i] = 0;
    }
    if (behind === "color") {
      const c = (255 << 24) | (color[2] << 16) | (color[1] << 8) | color[0];
      for (let i = 0; i < sel.length; i++) if (sel[i] && src[i] >>> 24) o32[i] = c >>> 0;
    } else if (behind === "nearest") {
      // Grow the colours around the part into the hole, one ring at a time.
      let ring = [];
      const filled = new Uint8Array(px * px);
      for (let i = 0; i < sel.length; i++) if (!sel[i] && src[i] >>> 24) { filled[i] = 1; ring.push(i); }
      while (ring.length) {
        const next = [];
        for (const i of ring) {
          const x = i % px;
          for (const j of [x > 0 ? i - 1 : -1, x < px - 1 ? i + 1 : -1, i - px, i + px]) {
            if (j < 0 || j >= px * px || filled[j] || !sel[j] || !(src[j] >>> 24)) continue;
            filled[j] = 1;
            o32[j] = o32[i];
            next.push(j);
          }
        }
        ring = next;
      }
    }

    // 2. Put the part back, turned, stretched and moved. Each output pixel
    //    asks where it came from (the inverse), so there are no holes.
    const turns = angle !== 0 || stretch !== 0;
    const S = smooth && turns ? 8 : 1;
    let big = part, W = px;
    if (S > 1) {
      big = scale2x(scale2x(scale2x(part, px, px), px * 2, px * 2), px * 4, px * 4);
      W = px * 8;
    }
    const rad = (angle * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const sy = Math.max(0.05, 1 + stretch);
    const cx = pivot[0] + 0.5, cy = pivot[1] + 0.5;
    for (let y = 0; y < px; y++) {
      for (let x = 0; x < px; x++) {
        const qx = x + 0.5 - dx - cx;
        const qy = y + 0.5 - dy - cy;
        const rx = cos * qx + sin * qy;
        const ry = (-sin * qx + cos * qy) / sy;
        const ix = Math.floor((cx + rx) * S);
        const iy = Math.floor((cy + ry) * S);
        if (ix < 0 || iy < 0 || ix >= W || iy >= W) continue;
        const v = big[iy * W + ix];
        if (v >>> 24) o32[y * px + x] = v;
      }
    }
    return out;
  }

  // How far along the peak each frame is.
  //   openclose  starts at rest, out, back:   4 → 0, ½, 1, ½
  //   swing      one way, then the other:     4 → 0, 1, 0, −1
  //   oneway     builds up, then snaps back:  3 → ⅓, ⅔, 1
  function amplitudes(n, rhythm) {
    n = Math.max(1, Math.round(n));
    if (n === 1) return [1];
    const r = (v) => Math.round(v * 1000) / 1000;
    if (rhythm === "swing") {
      if (n === 2) return [1, -1];
      return Array.from({ length: n }, (_, k) => r(Math.sin((2 * Math.PI * k) / n)));
    }
    if (rhythm === "oneway") return Array.from({ length: n }, (_, k) => r((k + 1) / n));
    return Array.from({ length: n }, (_, k) => r(1 - Math.abs((2 * k) / n - 1)));
  }

  // One frame per amplitude. Moves snap to whole pixels.
  function generate(frame, px, sel, motion, amps, opts = {}) {
    return amps.map((a) => {
      if (a === 0) return frame.slice();
      return transform(frame, px, sel, {
        ...opts,
        angle: (motion.angle || 0) * a,
        dx: Math.round((motion.dx || 0) * a),
        dy: Math.round((motion.dy || 0) * a),
        stretch: (motion.stretch || 0) * a,
      });
    });
  }

  const api = { scale2x, combine, rectMask, wandMask, solidMask, bounds, transform, amplitudes, generate };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else (root.P4C = root.P4C || {}).motion = api;
})(typeof self !== "undefined" ? self : this);
