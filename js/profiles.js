// ═════════════════════════════════════════════════════════════════════════
// Profiles: where a sprite is going, and the rules it must follow there.
//
// The editor is the same for every target; a profile says which frame sizes
// and frame counts are allowed, how heavy the PNG may be, what the file is
// called, how fast the loops play, and how to preview it. Add a target by
// adding a file to profiles/ (see profiles/generic.js) and a <script> tag.
//
// Every sprite has the same shape: square frames side by side in one PNG.
// The first `frames.idle` are the idle loop, the rest the talking loop.
//
// `rules` is one live object: the active profile's limits, flattened. Code
// reads rules.MAX_FRAMES and so on; use() refills it in place, so anything
// holding a reference sees the change.
// ═════════════════════════════════════════════════════════════════════════
(function (root) {
  "use strict";

  const registry = new Map();
  const rules = {};
  let order = [];

  function register(p) {
    if (!p || !p.id) throw new Error("A profile needs an id");
    registry.set(p.id, p);
    order = [...registry.keys()];
    return p;
  }

  function flatten(p) {
    return {
      profile: p,
      IDLE_FRAMES: p.frames.idle,
      MIN_FRAMES: p.frames.min,
      MAX_FRAMES: p.frames.max,
      MIN_PX: p.px.min,
      MAX_PX: p.px.max,
      SIZES: p.px.sizes,
      DEFAULT_PX: p.px.default,
      MAX_BYTES: p.maxBytes || null,
      SLUG_RE: new RegExp(p.file.pattern),
      SLUG_MAX: p.file.max,
      SLUG_LABEL: p.file.label,
      SLUG_HINT: p.file.hint,
      LABEL_MAX: p.labelMax,
      IDLE_LOOP_MS: p.timing.idleLoopMs,
      TALK_LOOP_MS: p.timing.talkLoopMs,
    };
  }

  // Make a profile the active one (unknown ids fall back to the first).
  function use(id) {
    const p = registry.get(id) || registry.get(order[0]);
    for (const k of Object.keys(rules)) delete rules[k];
    Object.assign(rules, flatten(p));
    return p;
  }

  // A strip's size and weight → a list of { ok, text }, one per rule.
  function checkStrip({ width, height, bytes }, r = rules) {
    const out = [];
    const add = (ok, text) => out.push({ ok, text });
    add(height >= r.MIN_PX && height <= r.MAX_PX, `Frames ${r.MIN_PX}–${r.MAX_PX} px tall (this one: ${height})`);
    const square = height > 0 && width % height === 0;
    add(square, `Square frames side by side (${width} × ${height})`);
    const frames = square ? width / height : 0;
    add(frames >= r.MIN_FRAMES && frames <= r.MAX_FRAMES,
      `${r.MIN_FRAMES}–${r.MAX_FRAMES} frames: ${r.IDLE_FRAMES} idle, then talking (this one: ${frames || "?"})`);
    if (bytes != null && r.MAX_BYTES)
      add(bytes <= r.MAX_BYTES, `PNG at most ${r.MAX_BYTES / 1024} KB (this one: ${(bytes / 1024).toFixed(1)} KB)`);
    return out;
  }

  // A friendly name → a file name the profile accepts ("Orange Cat!" →
  // "orange-cat").
  function slugify(text, max = rules.SLUG_MAX || 24) {
    return String(text || "")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max)
      .replace(/-+$/g, "");
  }

  // What a game engine or a web page needs to play a strip.
  function sheetData({ name, label, px, frames }, r = rules) {
    const idle = Math.min(r.IDLE_FRAMES, frames);
    return {
      generator: "pix4closer",
      image: `${name}.png`,
      name: label || name,
      frameWidth: px,
      frameHeight: px,
      frames,
      animations: {
        idle: { from: 0, to: idle - 1, loopMs: r.IDLE_LOOP_MS },
        ...(frames > idle ? { talk: { from: idle, to: frames - 1, loopMs: r.TALK_LOOP_MS } } : {}),
      },
    };
  }

  const api = {
    rules, register, use, checkStrip, slugify, sheetData,
    get: (id) => registry.get(id),
    list: () => order.map((id) => registry.get(id)),
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else (root.P4C = root.P4C || {}).profiles = api;
})(typeof self !== "undefined" ? self : this);
