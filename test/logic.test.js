// node --test: the parts that need no browser.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const PR = require("../js/profiles.js");
const I = require("../js/imaging.js");
const P = require("../js/project.js");

// A test sheet: background colour, with filled rectangles ("drawings").
function sheet(w, h, bg, rects) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(bg.length === 4 ? bg : [...bg, 255], i * 4);
  for (const r of rects)
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) data.set([...r.c, 255], (y * w + x) * 4);
  return { width: w, height: h, data };
}

// ── Profiles ──────────────────────────────────────────────────────────────
// Same order as index.html: generic first (the default), then the rest.
const files = fs.readdirSync(path.join(__dirname, "../profiles")).sort((a, b) => (a === "generic.js" ? -1 : b === "generic.js" ? 1 : a.localeCompare(b)));
for (const file of files) PR.register(require("../profiles/" + file));

test("profiles: every profile is complete and its own sizes pass its rules", () => {
  assert.ok(PR.list().length >= 2);
  for (const p of PR.list()) {
    PR.use(p.id);
    const C = PR.rules;
    assert.equal(typeof p.name, "string", p.id + " name");
    assert.ok(p.frames && p.px && p.file.pattern && p.timing, p.id);
    assert.ok(C.SIZES.every((n) => n >= C.MIN_PX && n <= C.MAX_PX), p.id + " sizes");
    assert.ok(C.SIZES.includes(C.DEFAULT_PX), p.id + " default size");
    const n = Math.max(C.MIN_FRAMES, C.IDLE_FRAMES + 1);
    assert.ok(PR.checkStrip({ width: n * C.DEFAULT_PX, height: C.DEFAULT_PX, bytes: 1000 }).every((r) => r.ok), p.id);
    assert.match(PR.slugify("Orange Cat!"), C.SLUG_RE);
  }
});

test("profiles: the checks say why a strip fails", () => {
  PR.use("becloser");
  assert.ok(PR.checkStrip({ width: 224, height: 32, bytes: 2000 }).every((r) => r.ok));
  const bad = PR.checkStrip({ width: 64, height: 32, bytes: 40000 });
  assert.equal(bad.filter((r) => !r.ok).length, 2); // 2 frames, too heavy
  assert.ok(!PR.checkStrip({ width: 100, height: 32 })[1].ok); // not square
  assert.ok(!PR.checkStrip({ width: 72, height: 12 })[0].ok); // too small
  PR.use("generic");
  assert.equal(PR.checkStrip({ width: 64, height: 32, bytes: 400000 }).length, 3); // no weight limit
});

test("profiles: unknown ids fall back to the first; rules is one live object", () => {
  const r = PR.rules;
  assert.equal(PR.use("nope").id, "generic");
  PR.use("becloser");
  assert.equal(r.MAX_FRAMES, 8);
  assert.strictEqual(PR.rules, r);
});

test("slugs", () => {
  PR.use("becloser");
  assert.equal(PR.slugify("Orange Cat!"), "orange-cat");
  assert.equal(PR.slugify("  Ñandú  Rojo "), "nandu-rojo");
  assert.equal(PR.slugify("a".repeat(40)).length, 24);
  PR.use("generic");
  assert.equal(PR.slugify("a".repeat(80)).length, 64);
});

test("sheet data for engines", () => {
  PR.use("generic");
  const d = PR.sheetData({ name: "cat", label: "Cat", px: 64, frames: 5 });
  assert.deepEqual(d.animations, { idle: { from: 0, to: 1, loopMs: 1200 }, talk: { from: 2, to: 4, loopMs: 500 } });
  assert.equal(d.image, "cat.png");
  assert.equal(PR.sheetData({ name: "x", px: 16, frames: 1 }).animations.talk, undefined);
});

// ── Background ────────────────────────────────────────────────────────────
test("background: white, black, gray and transparent sheets are recognised", () => {
  assert.equal(I.detectBackground(sheet(20, 20, [255, 255, 255], [])).name, "white");
  assert.equal(I.detectBackground(sheet(20, 20, [5, 5, 5], [])).name, "black");
  assert.equal(I.detectBackground(sheet(20, 20, [128, 128, 128], [])).name, "gray");
  assert.equal(I.detectBackground(sheet(20, 20, [0, 0, 0, 0], [])).kind, "transparent");
  assert.equal(I.detectBackground(sheet(20, 20, [40, 90, 200], [])).name, "color");
});

test("background: edges-only keeps a white belly inside a dark body", () => {
  const img = sheet(30, 30, [255, 255, 255], [
    { x: 5, y: 5, w: 20, h: 20, c: [20, 20, 20] },
    { x: 10, y: 10, w: 10, h: 10, c: [255, 255, 255] },
  ]);
  const bg = I.detectBackground(img);
  const kept = I.foregroundMask(img, bg, { edgesOnly: true });
  const keyed = I.foregroundMask(img, bg, { edgesOnly: false });
  assert.equal(kept[15 * 30 + 15], 1);
  assert.equal(keyed[15 * 30 + 15], 0);
  assert.equal(kept[0], 0);
});

// ── Frames ────────────────────────────────────────────────────────────────
test("blobs: three drawings in reading order, dust dropped, a floating eye joined", () => {
  const img = sheet(120, 50, [255, 255, 255], [
    { x: 70, y: 10, w: 20, h: 30, c: [200, 100, 0] },
    { x: 10, y: 10, w: 20, h: 30, c: [200, 100, 0] },
    { x: 40, y: 10, w: 20, h: 30, c: [200, 100, 0] },
    { x: 33, y: 5, w: 2, h: 2, c: [0, 0, 0] }, // close to the first: joins it
    { x: 110, y: 45, w: 1, h: 1, c: [0, 0, 0] }, // dust
  ]);
  const mask = I.foregroundMask(img, I.detectBackground(img));
  const boxes = I.findBlobs(mask, 120, 50, { gap: 4 });
  assert.deepEqual(boxes.map((b) => b.x), [10, 40, 70]);
  assert.equal(boxes[0].w, 25); // 10..34 with the eye
});

test("grid: every cell gets the same window", () => {
  const img = sheet(60, 20, [0, 0, 0], [
    { x: 5, y: 5, w: 10, h: 10, c: [255, 0, 0] },
    { x: 22, y: 3, w: 10, h: 12, c: [255, 0, 0] },
    { x: 45, y: 5, w: 10, h: 10, c: [255, 0, 0] },
  ]);
  const mask = I.foregroundMask(img, I.detectBackground(img));
  const boxes = I.gridBoxes(mask, 60, 20, 1, 3);
  assert.equal(boxes.length, 3);
  assert.ok(boxes.every((b) => b.w === boxes[0].w && b.h === boxes[0].h));
  assert.deepEqual(boxes.map((b) => b.x - boxes[0].x), [0, 20, 40]);
});

test("pixelate: same-size drawings give identical, bottom-anchored frames", () => {
  const img = sheet(200, 100, [255, 255, 255], [
    { x: 10, y: 10, w: 80, h: 80, c: [230, 120, 30] },
    { x: 110, y: 10, w: 80, h: 80, c: [230, 120, 30] },
  ]);
  const mask = I.foregroundMask(img, I.detectBackground(img));
  const boxes = I.findBlobs(mask, 200, 100);
  const { frames, palette } = I.pixelate(img, mask, boxes, { px: 32, padding: 1, colors: 4 });
  assert.equal(frames.length, 2);
  assert.deepEqual(frames[0], frames[1]);
  assert.deepEqual(palette, [[230, 120, 30]]);
  const alpha = (x, y) => frames[0][(y * 32 + x) * 4 + 3];
  assert.equal(alpha(16, 30), 255); // bottom row of content (padding 1)
  assert.equal(alpha(16, 31), 0);
  assert.equal(alpha(0, 16), 0);
  for (let o = 3; o < frames[0].length; o += 4) assert.ok(frames[0][o] === 0 || frames[0][o] === 255);
});

test("pixelate: a shorter frame keeps the same scale (no zoom between frames)", () => {
  const img = sheet(200, 100, [255, 255, 255], [
    { x: 10, y: 10, w: 80, h: 80, c: [0, 0, 255] },
    { x: 110, y: 50, w: 80, h: 40, c: [0, 0, 255] },
  ]);
  const mask = I.foregroundMask(img, I.detectBackground(img));
  const { frames } = I.pixelate(img, mask, I.findBlobs(mask, 200, 100), { px: 32, padding: 1 });
  const rows = (f) => {
    let n = 0;
    for (let y = 0; y < 32; y++) if (f[(y * 32 + 16) * 4 + 3]) n++;
    return n;
  };
  assert.equal(rows(frames[0]), 30);
  assert.equal(rows(frames[1]), 15);
});

test("cleanup and outline", () => {
  const f = I.blank(8);
  I.setPx(f, 8, 1, 1, [255, 0, 0, 255]); // lone
  for (let y = 4; y < 6; y++) for (let x = 3; x < 5; x++) I.setPx(f, 8, x, y, [255, 0, 0, 255]);
  assert.equal(I.removeStrays(f, 8), 1);
  assert.equal(I.addOutline(f, 8, [0, 0, 0]), 8);
  assert.deepEqual(I.getPx(f, 8, 3, 3), [0, 0, 0, 255]);
  assert.deepEqual(I.getPx(f, 8, 2, 3), [0, 0, 0, 0]); // corners stay open
});

// ── Editor operations ─────────────────────────────────────────────────────
test("fill, line, shift, flip, resize", () => {
  const f = I.blank(4);
  assert.equal(I.floodFill(f, 4, 0, 0, [1, 2, 3, 255]), 16);
  assert.equal(I.floodFill(f, 4, 0, 0, [1, 2, 3, 255]), 0);
  assert.deepEqual(I.line(0, 0, 3, 1).length, 4);
  const g = I.blank(4);
  I.setPx(g, 4, 0, 0, [9, 9, 9, 255]);
  assert.deepEqual(I.getPx(I.shift(g, 4, 1, 2), 4, 1, 2), [9, 9, 9, 255]);
  assert.deepEqual(I.getPx(I.flipX(g, 4), 4, 3, 0), [9, 9, 9, 255]);
  const big = I.resizeCanvas(g, 4, 8); // bottom-centre anchor: (0,0) → (2,4)
  assert.deepEqual(I.getPx(big, 8, 2, 4), [9, 9, 9, 255]);
});

test("strip round trip", () => {
  const a = I.blank(4), b = I.blank(4), c = I.blank(4);
  I.setPx(a, 4, 0, 0, [255, 0, 0, 255]);
  I.setPx(c, 4, 3, 3, [0, 255, 0, 255]);
  const strip = I.joinStrip([a, b, c], 4);
  assert.equal(strip.width, 12);
  const back = I.splitStrip(strip);
  assert.equal(back.px, 4);
  assert.deepEqual(back.frames, [a, b, c]);
});

// ── Project ───────────────────────────────────────────────────────────────
test("project: save and reopen, undo and redo", () => {
  const p = P.create({ px: 16, frames: 3, label: "Cat", slug: "cat" });
  const h = new P.History();
  h.record(p);
  I.setPx(p.frames[0], 16, 5, 5, [10, 20, 30, 255]);
  const back = P.parse(P.serialize(p));
  assert.equal(back.label, "Cat");
  assert.equal(back.profile, "generic");
  // Projects saved before the rename open as BeCloser projects.
  const old = JSON.parse(P.serialize(p));
  old.format = "becloser-sprite";
  delete old.profile;
  assert.equal(P.parse(JSON.stringify(old)).profile, "becloser");
  assert.deepEqual(back.frames[0], p.frames[0]);
  assert.throws(() => P.parse("{}"), /not a sprite project/);
  assert.ok(h.undo(p));
  assert.equal(I.getPx(p.frames[0], 16, 5, 5)[3], 0);
  assert.ok(h.redo(p));
  assert.equal(I.getPx(p.frames[0], 16, 5, 5)[3], 255);
});

// ── Recolour ──────────────────────────────────────────────────────────────
test("recolour: HSL round trip", () => {
  for (const c of [[0, 0, 0], [255, 255, 255], [47, 95, 224], [242, 207, 31], [140, 140, 140], [12, 200, 90]])
    assert.deepEqual(I.toRgb(...I.toHsl(...c)), c);
});

test("recolour: picking a blue finds its shades, not the skin or the greys", () => {
  const colours = ["#1f3f9a", "#2f5fe0", "#6f8ff0", "#e0a070", "#ffffff", "#8c8c8c", "#6a6a6a", "#1e1a24"];
  assert.deepEqual(I.similarColours(colours, "#2f5fe0", 20), ["#1f3f9a", "#2f5fe0", "#6f8ff0"]);
  assert.deepEqual(I.similarColours(colours, "#8c8c8c"), ["#8c8c8c", "#6a6a6a"]); // not white, not the outline
  // An orange coat, not the cream muzzle of the same hue.
  assert.deepEqual(I.similarColours(["#e8862a", "#c4621a", "#fde9d2"], "#e8862a"), ["#e8862a", "#c4621a"]);
});

test("recolour: only the chosen colours change, shading is kept, every frame alike", () => {
  const px = 4, dark = [31, 63, 154, 255], light = [111, 143, 240, 255], skin = [224, 160, 112, 255];
  const a = I.blank(px), b = I.blank(px);
  for (const f of [a, b]) { I.setPx(f, px, 0, 0, dark); I.setPx(f, px, 1, 0, light); I.setPx(f, px, 2, 0, skin); }
  const [ra, rb] = I.recolour([a, b], ["#1f3f9a", "#6f8ff0"], "#e02424");
  assert.deepEqual(ra, rb);
  assert.deepEqual(I.getPx(ra, px, 2, 0), skin);
  const [hd, , ld] = I.toHsl(...I.getPx(ra, px, 0, 0).slice(0, 3));
  const [hl, , ll] = I.toHsl(...I.getPx(ra, px, 1, 0).slice(0, 3));
  assert.ok(Math.abs(hd) < 2 || Math.abs(hd - 360) < 2, "red hue " + hd);
  assert.ok(Math.abs(hl) < 2 || Math.abs(hl - 360) < 2, "red hue " + hl);
  assert.ok(ll > ld, "the light shade stays lighter");
  const grey = I.recolour([a], ["#1f3f9a"], "#8c8c8c")[0];
  assert.equal(I.toHsl(...I.getPx(grey, px, 0, 0).slice(0, 3))[1], 0);
  assert.equal(I.TEAM_COLOURS.length, 8);
});
