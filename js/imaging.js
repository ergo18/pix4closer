// ═════════════════════════════════════════════════════════════════════════
// Turning a drawing into pixel-art frames, and the pixel operations the
// editor needs. Pure functions on plain data, so Node can test them:
//
//   image  { width, height, data: Uint8ClampedArray RGBA }
//   mask   Uint8Array, 1 = part of the drawing, 0 = background
//   box    { x, y, w, h, count }   a region of the image (count = pixels)
//   frame  Uint8ClampedArray of px × px × 4, alpha only ever 0 or 255
//
// The import goes: background → mask → boxes (one per frame) → one shared
// palette → frames. Every frame of a sheet uses the same scale and anchor,
// so the animal does not grow, shrink or jump between frames.
// ═════════════════════════════════════════════════════════════════════════
(function (root) {
  "use strict";

  // ── Colours ─────────────────────────────────────────────────────────────
  const lum = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const hex = (r, g, b) => "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
  function parseHex(s) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(s || "").trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // ── Background ──────────────────────────────────────────────────────────
  function borderIndexes(w, h) {
    const out = [];
    for (let x = 0; x < w; x++) out.push(x, (h - 1) * w + x);
    for (let y = 1; y < h - 1; y++) out.push(y * w, y * w + w - 1);
    return out;
  }

  // What the sheet sits on: mostly transparent edges, or one colour (the
  // median of the edge pixels, so a stray mark on the border does not win).
  function detectBackground(img) {
    const { width: w, height: h, data } = img;
    const border = borderIndexes(w, h);
    let clear = 0;
    for (const i of border) if (data[i * 4 + 3] < 128) clear++;
    if (clear > border.length / 2) return { kind: "transparent", name: "transparent" };
    const ch = [[], [], []];
    for (const i of border) {
      if (data[i * 4 + 3] < 128) continue;
      for (let c = 0; c < 3; c++) ch[c].push(data[i * 4 + c]);
    }
    const color = ch.map((a) => a.sort((p, q) => p - q)[a.length >> 1]);
    const l = lum(...color);
    const spread = Math.max(...color) - Math.min(...color);
    const name = spread > 24 ? "color" : l > 0.85 ? "white" : l < 0.15 ? "black" : "gray";
    return { kind: "color", color, name };
  }

  // Which pixels are the drawing. With edgesOnly, only background that
  // touches the edge of the image goes (a flood fill), so a white belly on a
  // white sheet stays; without it, every pixel near the background colour
  // goes, which also clears enclosed gaps (between legs, inside a handle).
  function foregroundMask(img, bg, { tolerance = 40, edgesOnly = true } = {}) {
    const { width: w, height: h, data } = img;
    const n = w * h;
    const isBg = new Uint8Array(n);
    if (!bg || bg.kind === "transparent") {
      for (let i = 0; i < n; i++) isBg[i] = data[i * 4 + 3] < 128 ? 1 : 0;
    } else {
      const [br, bgc, bb] = bg.color;
      for (let i = 0; i < n; i++) {
        const o = i * 4;
        isBg[i] =
          data[o + 3] < 128 ||
          (Math.abs(data[o] - br) <= tolerance &&
            Math.abs(data[o + 1] - bgc) <= tolerance &&
            Math.abs(data[o + 2] - bb) <= tolerance)
            ? 1
            : 0;
      }
    }
    const mask = new Uint8Array(n);
    if (!edgesOnly || !bg || bg.kind === "transparent") {
      for (let i = 0; i < n; i++) mask[i] = isBg[i] ? 0 : 1;
      return mask;
    }
    // Flood from the edges through background-like pixels.
    const seen = new Uint8Array(n);
    const stack = new Int32Array(n);
    let sp = 0;
    for (const i of borderIndexes(w, h)) if (isBg[i] && !seen[i]) { seen[i] = 1; stack[sp++] = i; }
    while (sp) {
      const i = stack[--sp];
      const x = i % w;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w];
      for (const j of nb) {
        if (j < 0 || j >= n || seen[j] || !isBg[j]) continue;
        seen[j] = 1;
        stack[sp++] = j;
      }
    }
    for (let i = 0; i < n; i++) mask[i] = seen[i] ? 0 : data[i * 4 + 3] < 128 ? 0 : 1;
    return mask;
  }

  // ── Finding the frames ──────────────────────────────────────────────────
  function components(mask, w, h) {
    const n = w * h;
    const label = new Int32Array(n).fill(-1);
    const stack = new Int32Array(n);
    const out = [];
    for (let s = 0; s < n; s++) {
      if (!mask[s] || label[s] >= 0) continue;
      const id = out.length;
      const box = { x0: s % w, y0: (s / w) | 0, x1: s % w, y1: (s / w) | 0, count: 0 };
      let sp = 0;
      stack[sp++] = s;
      label[s] = id;
      while (sp) {
        const i = stack[--sp];
        const x = i % w;
        const y = (i / w) | 0;
        box.count++;
        if (x < box.x0) box.x0 = x;
        if (x > box.x1) box.x1 = x;
        if (y < box.y0) box.y0 = y;
        if (y > box.y1) box.y1 = y;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            const j = yy * w + xx;
            if (mask[j] && label[j] < 0) { label[j] = id; stack[sp++] = j; }
          }
        }
      }
      out.push(box);
    }
    return out;
  }

  const toBox = (b) => ({ x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1, count: b.count });

  // Boxes in reading order: rows top to bottom, left to right in a row.
  function readingOrder(boxes) {
    const sorted = boxes.slice().sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
    const rows = [];
    for (const b of sorted) {
      const cy = b.y + b.h / 2;
      let row = rows.find((r) => cy >= r.top && cy <= r.bottom);
      if (!row) { row = { top: b.y, bottom: b.y + b.h, items: [] }; rows.push(row); }
      row.items.push(b);
      row.top = Math.min(row.top, b.y);
      row.bottom = Math.max(row.bottom, b.y + b.h);
    }
    rows.sort((a, b) => a.top - b.top);
    return rows.flatMap((r) => r.items.sort((a, b) => a.x - b.x));
  }

  // One box per drawing on the sheet. Pieces closer than `gap` pixels join
  // (an eye, a whisker, a note floating by the mouth); specks smaller than
  // minShare of the biggest drawing are dropped (dust, JPEG noise, sparkles).
  function findBlobs(mask, w, h, { gap, minShare = 0.04 } = {}) {
    if (gap == null) gap = Math.max(2, Math.round(Math.min(w, h) * 0.012));
    let parts = components(mask, w, h);
    const dust = Math.max(2, Math.round(w * h * 0.00002));
    parts = parts.filter((p) => p.count >= dust);
    // Merge until nothing is near anything else.
    let merged = true;
    while (merged) {
      merged = false;
      outer: for (let i = 0; i < parts.length; i++) {
        for (let j = i + 1; j < parts.length; j++) {
          const a = parts[i];
          const b = parts[j];
          if (a.x0 - gap <= b.x1 && b.x0 - gap <= a.x1 && a.y0 - gap <= b.y1 && b.y0 - gap <= a.y1) {
            parts[i] = {
              x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0),
              x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1),
              count: a.count + b.count,
            };
            parts.splice(j, 1);
            merged = true;
            break outer;
          }
        }
      }
    }
    const biggest = parts.reduce((m, p) => Math.max(m, p.count), 0);
    return readingOrder(parts.filter((p) => p.count >= biggest * minShare).map(toBox));
  }

  // A sheet laid out as a rows × cols grid. Every cell gets the same window
  // (the union of what is drawn in any cell, relative to the cell), so the
  // artist's own placement is kept and nothing jitters. Empty cells skip.
  function gridBoxes(mask, w, h, rows, cols) {
    const cw = Math.floor(w / cols);
    const ch = Math.floor(h / rows);
    const cells = [];
    let u = null;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const ox = c * cw;
        const oy = r * ch;
        let x0 = cw, y0 = ch, x1 = -1, y1 = -1, count = 0;
        for (let y = 0; y < ch; y++) {
          const row = (oy + y) * w + ox;
          for (let x = 0; x < cw; x++) {
            if (!mask[row + x]) continue;
            count++;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
        if (!count) continue;
        cells.push({ ox, oy, count });
        u = u
          ? { x0: Math.min(u.x0, x0), y0: Math.min(u.y0, y0), x1: Math.max(u.x1, x1), y1: Math.max(u.y1, y1) }
          : { x0, y0, x1, y1 };
      }
    }
    if (!u) return [];
    return cells.map((c) => ({
      x: c.ox + u.x0, y: c.oy + u.y0, w: u.x1 - u.x0 + 1, h: u.y1 - u.y0 + 1, count: c.count,
    }));
  }

  // ── Palette ─────────────────────────────────────────────────────────────
  // A small seeded generator, so the same sheet and settings always give the
  // same sprite.
  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  }

  // k colours that best stand for the drawing (k-means, k-means++ start),
  // darkest first.
  function buildPalette(img, mask, boxes, k) {
    const { width: w, data } = img;
    const all = [];
    for (const b of boxes)
      for (let y = b.y; y < b.y + b.h; y++)
        for (let x = b.x; x < b.x + b.w; x++) {
          const i = y * w + x;
          if (mask[i]) all.push(i);
        }
    if (!all.length) return [];
    const step = Math.max(1, Math.floor(all.length / 30000));
    const pts = [];
    const uniq = new Map();
    for (let s = 0; s < all.length; s += step) {
      const o = all[s] * 4;
      const p = [data[o], data[o + 1], data[o + 2]];
      pts.push(p);
      uniq.set((p[0] << 16) | (p[1] << 8) | p[2], p);
    }
    const sortDark = (pal) => pal.sort((a, b) => lum(...a) - lum(...b));
    if (uniq.size <= k) return sortDark([...uniq.values()]);

    const rand = rng(pts.length * 31 + k);
    const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    const centers = [pts[Math.floor(rand() * pts.length)].slice()];
    const best = new Float64Array(pts.length).fill(Infinity);
    while (centers.length < k) {
      const c = centers[centers.length - 1];
      let sum = 0;
      for (let i = 0; i < pts.length; i++) {
        const d = d2(pts[i], c);
        if (d < best[i]) best[i] = d;
        sum += best[i];
      }
      if (!sum) break;
      let t = rand() * sum;
      let pick = pts.length - 1;
      for (let i = 0; i < pts.length; i++) { t -= best[i]; if (t <= 0) { pick = i; break; } }
      centers.push(pts[pick].slice());
    }
    const assign = new Int32Array(pts.length);
    for (let it = 0; it < 14; it++) {
      const sums = centers.map(() => [0, 0, 0, 0]);
      for (let i = 0; i < pts.length; i++) {
        let bi = 0, bd = Infinity;
        for (let c = 0; c < centers.length; c++) {
          const d = d2(pts[i], centers[c]);
          if (d < bd) { bd = d; bi = c; }
        }
        assign[i] = bi;
        const s = sums[bi];
        s[0] += pts[i][0]; s[1] += pts[i][1]; s[2] += pts[i][2]; s[3]++;
      }
      for (let c = 0; c < centers.length; c++)
        if (sums[c][3]) centers[c] = [0, 1, 2].map((q) => Math.round(sums[c][q] / sums[c][3]));
    }
    // Two centres can land on the same colour; keep one.
    const seen = new Set();
    return sortDark(centers.filter((c) => {
      const key = (c[0] << 16) | (c[1] << 8) | c[2];
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }));
  }

  function nearest(palette, r, g, b) {
    let bi = 0, bd = Infinity;
    for (let c = 0; c < palette.length; c++) {
      const p = palette[c];
      const d = (p[0] - r) ** 2 + (p[1] - g) ** 2 + (p[2] - b) ** 2;
      if (d < bd) { bd = d; bi = c; }
    }
    return bi;
  }

  // ── Drawing → frames ────────────────────────────────────────────────────
  // Each output pixel looks at the block of the drawing under it: mostly
  // background → transparent; otherwise the palette colour that covers most
  // of it. keepDark gives dark colours extra weight, so thin outlines and
  // eyes survive the shrink.
  function pixelate(img, mask, boxes, opts = {}) {
    const {
      px = 32, padding = 1, align = "bottom", colors = 12, coverage = 0.45,
      keepDark = 0.4, cleanup = true, outline = null,
    } = opts;
    const { width: w, height: h, data } = img;
    const palette = buildPalette(img, mask, boxes, Math.max(2, Math.min(64, colors)));
    if (!boxes.length || !palette.length) return { frames: [], palette };

    const weight = palette.map((p) => 1 + keepDark * 2 * (1 - lum(...p)));
    const cache = new Map();
    const indexAt = (i) => {
      const o = i * 4;
      const key = (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
      let v = cache.get(key);
      if (v === undefined) { v = nearest(palette, data[o], data[o + 1], data[o + 2]); cache.set(key, v); }
      return v;
    };

    const side = Math.max(...boxes.map((b) => Math.max(b.w, b.h)));
    const inner = Math.max(1, px - 2 * padding);
    const scale = inner / side; // output pixels per source pixel
    const votes = new Float64Array(palette.length);

    const frames = boxes.map((b) => {
      const f = new Uint8ClampedArray(px * px * 4);
      const dw = b.w * scale;
      const dh = b.h * scale;
      const ox = padding + (inner - dw) / 2;
      const oy = align === "bottom" ? px - padding - dh : padding + (inner - dh) / 2;
      for (let ty = 0; ty < px; ty++) {
        const sy0 = b.y + (ty - oy) / scale;
        const sy1 = b.y + (ty + 1 - oy) / scale;
        for (let tx = 0; tx < px; tx++) {
          const sx0 = b.x + (tx - ox) / scale;
          const sx1 = b.x + (tx + 1 - ox) / scale;
          // Whole source pixels under this output pixel; at least the one
          // under its centre when enlarging.
          let x0 = Math.floor(sx0), x1 = Math.ceil(sx1) - 1;
          let y0 = Math.floor(sy0), y1 = Math.ceil(sy1) - 1;
          if (x1 < x0) x1 = x0 = Math.floor((sx0 + sx1) / 2);
          if (y1 < y0) y1 = y0 = Math.floor((sy0 + sy1) / 2);
          if (x1 < b.x || x0 >= b.x + b.w || y1 < b.y || y0 >= b.y + b.h) continue;
          votes.fill(0);
          let total = 0, solid = 0;
          for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
              total++;
              // Outside this frame's box is background, even if another
              // frame of the sheet is drawn there.
              if (x < b.x || x >= b.x + b.w || y < b.y || y >= b.y + b.h || x >= w || y >= h || x < 0 || y < 0) continue;
              const i = y * w + x;
              if (!mask[i]) continue;
              solid++;
              votes[indexAt(i)] += 1;
            }
          }
          if (!total || solid / total < coverage) continue;
          let bi = 0, bv = -1;
          for (let c = 0; c < palette.length; c++) {
            const v = votes[c] * weight[c];
            if (v > bv) { bv = v; bi = c; }
          }
          const o = (ty * px + tx) * 4;
          f[o] = palette[bi][0]; f[o + 1] = palette[bi][1]; f[o + 2] = palette[bi][2]; f[o + 3] = 255;
        }
      }
      if (cleanup) removeStrays(f, px);
      if (outline) addOutline(f, px, outline);
      return f;
    });
    return { frames, palette };
  }

  // Lone pixels with no solid neighbour (up, down, left, right) go.
  function removeStrays(f, px) {
    const solid = (x, y) => x >= 0 && y >= 0 && x < px && y < px && f[(y * px + x) * 4 + 3] > 0;
    const lone = [];
    for (let y = 0; y < px; y++)
      for (let x = 0; x < px; x++)
        if (solid(x, y) && !solid(x - 1, y) && !solid(x + 1, y) && !solid(x, y - 1) && !solid(x, y + 1))
          lone.push((y * px + x) * 4);
    for (const o of lone) f[o] = f[o + 1] = f[o + 2] = f[o + 3] = 0;
    return lone.length;
  }

  // A one-pixel line around the drawing, in the empty pixels next to it.
  function addOutline(f, px, rgb) {
    const solid = (x, y) => x >= 0 && y >= 0 && x < px && y < px && f[(y * px + x) * 4 + 3] > 0;
    const ring = [];
    for (let y = 0; y < px; y++)
      for (let x = 0; x < px; x++)
        if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)))
          ring.push((y * px + x) * 4);
    for (const o of ring) { f[o] = rgb[0]; f[o + 1] = rgb[1]; f[o + 2] = rgb[2]; f[o + 3] = 255; }
    return ring.length;
  }

  // ── Editor operations ───────────────────────────────────────────────────
  const blank = (px) => new Uint8ClampedArray(px * px * 4);

  function getPx(f, px, x, y) {
    const o = (y * px + x) * 4;
    return [f[o], f[o + 1], f[o + 2], f[o + 3]];
  }
  function setPx(f, px, x, y, rgba) {
    if (x < 0 || y < 0 || x >= px || y >= px) return;
    const o = (y * px + x) * 4;
    const a = rgba && rgba[3] ? 255 : 0;
    f[o] = a ? rgba[0] : 0; f[o + 1] = a ? rgba[1] : 0; f[o + 2] = a ? rgba[2] : 0; f[o + 3] = a;
  }
  const samePx = (f, o, c) =>
    (f[o + 3] === 0 && !c[3]) || (f[o + 3] > 0 && c[3] && f[o] === c[0] && f[o + 1] === c[1] && f[o + 2] === c[2]);

  // Paint bucket: the touching area of the same colour (4-connected).
  function floodFill(f, px, x, y, rgba) {
    if (x < 0 || y < 0 || x >= px || y >= px) return 0;
    const from = getPx(f, px, x, y);
    const to = rgba && rgba[3] ? [rgba[0], rgba[1], rgba[2], 255] : [0, 0, 0, 0];
    if (samePx(f, (y * px + x) * 4, to)) return 0;
    const stack = [[x, y]];
    const seen = new Uint8Array(px * px);
    let n = 0;
    while (stack.length) {
      const [cx, cy] = stack.pop();
      if (cx < 0 || cy < 0 || cx >= px || cy >= px) continue;
      const i = cy * px + cx;
      if (seen[i] || !samePx(f, i * 4, from)) continue;
      seen[i] = 1;
      setPx(f, px, cx, cy, to);
      n++;
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    return n;
  }

  // Pixels on the straight line between two points (Bresenham).
  function line(x0, y0, x1, y1) {
    const pts = [];
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      pts.push([x0, y0]);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    return pts;
  }

  // Move the whole drawing; what slides off the edge is lost.
  function shift(f, px, dx, dy) {
    const out = blank(px);
    for (let y = 0; y < px; y++)
      for (let x = 0; x < px; x++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= px || ny >= px) continue;
        const s = (y * px + x) * 4, d = (ny * px + nx) * 4;
        for (let c = 0; c < 4; c++) out[d + c] = f[s + c];
      }
    return out;
  }

  function flipX(f, px) {
    const out = blank(px);
    for (let y = 0; y < px; y++)
      for (let x = 0; x < px; x++) {
        const s = (y * px + x) * 4, d = (y * px + (px - 1 - x)) * 4;
        for (let c = 0; c < 4; c++) out[d + c] = f[s + c];
      }
    return out;
  }

  // A bigger or smaller canvas, keeping the drawing's size: anchored at the
  // bottom centre, where the animal stands.
  function resizeCanvas(f, from, to) {
    const out = blank(to);
    const dx = Math.floor((to - from) / 2);
    const dy = to - from;
    for (let y = 0; y < from; y++)
      for (let x = 0; x < from; x++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= to || ny >= to) continue;
        const s = (y * from + x) * 4, d = (ny * to + nx) * 4;
        for (let c = 0; c < 4; c++) out[d + c] = f[s + c];
      }
    return out;
  }

  // Distinct solid colours across frames, as #rrggbb, most used first.
  function usedColors(frames) {
    const count = new Map();
    for (const f of frames)
      for (let o = 0; o < f.length; o += 4) {
        if (!f[o + 3]) continue;
        const k = hex(f[o], f[o + 1], f[o + 2]);
        count.set(k, (count.get(k) || 0) + 1);
      }
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
  }

  // ── Recolour ────────────────────────────────────────────────────────────
  // HSL: hue in degrees, saturation and lightness 0–1.
  function toHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }
  function toRgb(h, s, l) {
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return [f(0), f(8), f(4)].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255));
  }
  const GREYISH = 0.12;

  // The colours in `hexes` that belong with `pick`: the same hue give or take
  // `tolerance` degrees and not far in lightness (all the shades of a blue
  // dress, but not the cream muzzle next to an orange coat), or, for a grey
  // pick, the greys of similar lightness.
  function similarColours(hexes, pick, tolerance = 20) {
    const p = toHsl(...parseHex(pick));
    return hexes.filter((h) => {
      const c = toHsl(...parseHex(h));
      if (p[1] < GREYISH) return c[1] < GREYISH && Math.abs(c[2] - p[2]) <= 0.25;
      if (c[1] < GREYISH || Math.abs(c[2] - p[2]) > 0.3) return false;
      const d = Math.abs(c[0] - p[0]) % 360;
      return Math.min(d, 360 - d) <= tolerance;
    });
  }

  // Every pixel in one of the `sources` colours (#rrggbb) becomes the
  // target's hue. Shading is kept: each shade keeps its distance from the
  // sources' average lightness and saturation, around the target's own, so a
  // dark-to-light blue dress becomes a dark-to-light yellow one, not a flat
  // or muddy one. Returns new frames.
  function recolour(frames, sources, target) {
    const src = new Set(sources.map((h) => h.toLowerCase()));
    const [th, ts, tl] = toHsl(...parseHex(target));
    let n = 0, sumS = 0, sumL = 0;
    for (const f of frames)
      for (let o = 0; o < f.length; o += 4) {
        if (!f[o + 3] || !src.has(hex(f[o], f[o + 1], f[o + 2]))) continue;
        const [, s, l] = toHsl(f[o], f[o + 1], f[o + 2]);
        n++; sumS += s; sumL += l;
      }
    if (!n) return frames.map((f) => f.slice());
    const meanS = sumS / n, meanL = sumL / n;
    const cache = new Map();
    return frames.map((f) => {
      const g = f.slice();
      for (let o = 0; o < g.length; o += 4) {
        if (!g[o + 3]) continue;
        const key = hex(g[o], g[o + 1], g[o + 2]);
        if (!src.has(key)) continue;
        let rgb = cache.get(key);
        if (!rgb) {
          const [, s, l] = toHsl(g[o], g[o + 1], g[o + 2]);
          const s2 = ts < GREYISH || meanS === 0 ? ts : Math.min(1, s * (ts / meanS));
          rgb = toRgb(th, s2, Math.max(0.04, Math.min(0.96, l + (tl - meanL))));
          cache.set(key, rgb);
        }
        g[o] = rgb[0]; g[o + 1] = rgb[1]; g[o + 2] = rgb[2];
      }
      return g;
    });
  }

  // Team colours, as strategy games use them.
  const TEAM_COLOURS = [
    { id: "blue", hex: "#2f5fe0" }, { id: "red", hex: "#e02424" }, { id: "green", hex: "#2aa02a" },
    { id: "yellow", hex: "#f2cf1f" }, { id: "cyan", hex: "#22bfc4" }, { id: "magenta", hex: "#c22ac2" },
    { id: "grey", hex: "#8c8c8c" }, { id: "orange", hex: "#f07f1f" },
  ];

  // Strip ⇄ frames. A strip is an image `frames × px` wide and px tall.
  function joinStrip(frames, px) {
    const n = frames.length;
    const data = new Uint8ClampedArray(n * px * px * 4);
    frames.forEach((f, k) => {
      for (let y = 0; y < px; y++)
        data.set(f.subarray(y * px * 4, (y + 1) * px * 4), (y * n * px + k * px) * 4);
    });
    return { width: n * px, height: px, data };
  }
  function splitStrip(img) {
    const px = img.height;
    const n = Math.floor(img.width / px);
    const frames = [];
    for (let k = 0; k < n; k++) {
      const f = blank(px);
      for (let y = 0; y < px; y++)
        f.set(img.data.subarray((y * img.width + k * px) * 4, (y * img.width + (k + 1) * px) * 4), y * px * 4);
      // Pixel art has no half-transparent pixels: snap alpha.
      for (let o = 0; o < f.length; o += 4) if (f[o + 3] < 128) f[o] = f[o + 1] = f[o + 2] = f[o + 3] = 0; else f[o + 3] = 255;
      frames.push(f);
    }
    return { px, frames };
  }

  const api = {
    lum, hex, parseHex,
    detectBackground, foregroundMask, findBlobs, gridBoxes, readingOrder,
    buildPalette, pixelate, removeStrays, addOutline,
    blank, getPx, setPx, floodFill, line, shift, flipX, resizeCanvas, usedColors,
    toHsl, toRgb, similarColours, recolour, TEAM_COLOURS,
    joinStrip, splitStrip,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else (root.P4C = root.P4C || {}).img = api;
})(typeof self !== "undefined" ? self : this);
