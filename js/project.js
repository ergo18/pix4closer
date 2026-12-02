// ═════════════════════════════════════════════════════════════════════════
// One sprite being made: its name, frame size, frames and palette, plus undo.
// Saved as a small JSON file (*.pix4closer.json) so work can be reopened
// and passed around; the PNG strip is what gets exported.
// ═════════════════════════════════════════════════════════════════════════
(function (root) {
  "use strict";

  const FORMAT = "pix4closer";
  // Projects saved before the tool had its name.
  const OLD_FORMATS = ["becloser-sprite"];
  const VERSION = 1;

  function b64encode(u8) {
    if (typeof Buffer !== "undefined") return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString("base64");
    let s = "";
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function b64decode(str) {
    if (typeof Buffer !== "undefined") return new Uint8ClampedArray(Buffer.from(str, "base64"));
    const s = atob(str);
    const out = new Uint8ClampedArray(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function create({ px = 64, frames = 3, label = "", slug = "", profile = "generic" } = {}) {
    return {
      profile,
      label,
      slug,
      px,
      frames: Array.from({ length: frames }, () => new Uint8ClampedArray(px * px * 4)),
      palette: [],
    };
  }

  function serialize(p) {
    return JSON.stringify({
      format: FORMAT,
      version: VERSION,
      profile: p.profile,
      label: p.label,
      slug: p.slug,
      px: p.px,
      palette: p.palette,
      frames: p.frames.map(b64encode),
    });
  }

  // A saved project → a project, or throws with a reason a person can read.
  function parse(text) {
    let o;
    try { o = JSON.parse(text); } catch (e) { throw new Error("That file is not a sprite project"); }
    if (!o || (o.format !== FORMAT && !OLD_FORMATS.includes(o.format))) throw new Error("That file is not a sprite project");
    if (o.version > VERSION) throw new Error("This project was saved by a newer version of the tool");
    const px = Number(o.px);
    if (!Number.isInteger(px) || px < 1 || px > 256) throw new Error("The project's frame size is broken");
    const frames = (o.frames || []).map(b64decode);
    if (!frames.length || frames.some((f) => f.length !== px * px * 4))
      throw new Error("The project's frames are broken");
    return {
      // Old projects were all made for BeCloser.
      profile: typeof o.profile === "string" ? o.profile : o.format === FORMAT ? "generic" : "becloser",
      label: String(o.label || ""),
      slug: String(o.slug || ""),
      px,
      frames,
      palette: Array.isArray(o.palette) ? o.palette.filter((c) => /^#[0-9a-f]{6}$/i.test(c)) : [],
    };
  }

  // Undo keeps whole snapshots: a 64 px × 8 frame sprite is 128 KB, so
  // even a long history stays small.
  class History {
    constructor(limit = 80) { this.limit = limit; this.past = []; this.future = []; }
    static snap(p) { return { px: p.px, frames: p.frames.map((f) => f.slice()) }; }
    // Call before a change.
    record(p) {
      this.past.push(History.snap(p));
      if (this.past.length > this.limit) this.past.shift();
      this.future = [];
    }
    // Drop the last record (a stroke that changed nothing).
    discard() { this.past.pop(); }
    undo(p) {
      if (!this.past.length) return false;
      this.future.push(History.snap(p));
      Object.assign(p, this.past.pop());
      return true;
    }
    redo(p) {
      if (!this.future.length) return false;
      this.past.push(History.snap(p));
      Object.assign(p, this.future.pop());
      return true;
    }
    clear() { this.past = []; this.future = []; }
  }

  const api = { FORMAT, VERSION, create, serialize, parse, History, b64encode, b64decode };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else (root.P4C = root.P4C || {}).project = api;
})(typeof self !== "undefined" ? self : this);
