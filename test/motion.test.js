// node --test: generated motion frames.
const test = require("node:test");
const assert = require("node:assert/strict");
const I = require("../js/imaging.js");
const M = require("../js/motion.js");

const RED = [220, 30, 30, 255], BLUE = [30, 30, 220, 255], DARK = [10, 10, 10];
const at = (f, px, x, y) => I.getPx(f, px, x, y);

// A 16 px "body" (blue block) with a red "arm" sticking out to the right.
function figure() {
  const px = 16, f = I.blank(px);
  for (let y = 4; y < 14; y++) for (let x = 4; x < 9; x++) I.setPx(f, px, x, y, BLUE);
  for (let x = 9; x < 14; x++) I.setPx(f, px, x, 8, RED);
  return { px, f };
}

test("rhythms", () => {
  assert.deepEqual(M.amplitudes(4, "openclose"), [0, 0.5, 1, 0.5]);
  assert.deepEqual(M.amplitudes(2, "openclose"), [0, 1]);
  assert.deepEqual(M.amplitudes(4, "swing"), [0, 1, 0, -1]);
  assert.deepEqual(M.amplitudes(2, "swing"), [1, -1]);
  assert.deepEqual(M.amplitudes(3, "oneway"), [0.333, 0.667, 1]);
  assert.deepEqual(M.amplitudes(1, "swing"), [1]);
});

test("selection helpers", () => {
  const { px, f } = figure();
  const arm = M.wandMask(f, px, 10, 8);
  assert.equal(arm.reduce((a, b) => a + b), 5);
  const sel = M.combine(new Uint8Array(px * px), M.rectMask(px, 0, 0, 3, 3), "set");
  M.combine(sel, M.rectMask(px, 0, 0, 1, 1), "sub");
  assert.equal(sel.reduce((a, b) => a + b), 12);
  assert.deepEqual(M.bounds(arm, px), { x0: 9, y0: 8, x1: 13, y1: 8 });
  assert.equal(M.solidMask(f, px).reduce((a, b) => a + b), 55);
});

test("move: the part moves, the rest stays, the hole follows 'behind'", () => {
  const { px, f } = figure();
  const arm = M.wandMask(f, px, 10, 8);
  const up = M.transform(f, px, arm, { dy: -2 });
  assert.deepEqual(at(up, px, 10, 6), RED);
  assert.equal(at(up, px, 10, 8)[3], 0); // empty where it was
  assert.deepEqual(at(up, px, 5, 8), BLUE);
  assert.deepEqual(f, figure().f, "the source frame is untouched");

  // A jaw dropping 2 px opens a dark mouth.
  const jaw = M.rectMask(px, 4, 10, 8, 13);
  const open = M.transform(f, px, jaw, { dy: 2, behind: "color", color: DARK });
  assert.deepEqual(at(open, px, 6, 10), [...DARK, 255]);
  assert.deepEqual(at(open, px, 6, 12), BLUE);
  // "nearest" fills the hole from the body around it.
  const near = M.transform(f, px, M.rectMask(px, 5, 6, 6, 7), { dx: 4, behind: "nearest" });
  assert.deepEqual(at(near, px, 5, 6), BLUE);
});

test("turn: a 90° turn around the shoulder points the arm down, smooth or not", () => {
  const { px, f } = figure();
  const arm = M.wandMask(f, px, 10, 8);
  for (const smooth of [false, true]) {
    const down = M.transform(f, px, arm, { angle: 90, pivot: [9, 8], smooth });
    for (let y = 9; y <= 12; y++) assert.deepEqual(at(down, px, 9, y), RED, `y ${y}, smooth ${smooth}`);
    assert.equal(at(down, px, 12, 8)[3], 0);
  }
});

test("stretch grows away from the pivot", () => {
  const { px, f } = figure();
  const body = M.solidMask(f, px);
  const tall = M.transform(f, px, body, { stretch: 0.2, pivot: [6, 13], smooth: false });
  assert.deepEqual(at(tall, px, 6, 13), BLUE); // feet stay
  assert.deepEqual(at(tall, px, 6, 2), BLUE); // head higher: 10 rows → 12
  assert.equal(at(f, px, 6, 2)[3], 0);
});

test("generate: rest frames are copies, others move by their share", () => {
  const { px, f } = figure();
  const arm = M.wandMask(f, px, 10, 8);
  const frames = M.generate(f, px, arm, { dy: -4 }, M.amplitudes(4, "openclose"));
  assert.equal(frames.length, 4);
  assert.deepEqual(frames[0], f);
  assert.deepEqual(at(frames[1], px, 10, 6), RED);
  assert.deepEqual(at(frames[2], px, 10, 4), RED);
  assert.deepEqual(frames[1], frames[3]);
  for (const g of frames) for (let o = 3; o < g.length; o += 4) assert.ok(g[o] === 0 || g[o] === 255);
});
