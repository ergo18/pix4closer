// Generic: a PNG strip plus a JSON file that says where each loop is.
// For games (Phaser, Godot, Unity), stream overlays and your own pages.
//
// A profile is plain data. To add a target, copy this file, change the id
// and the rules, and add a <script> tag for it in index.html.
(function (def) {
  if (typeof module !== "undefined" && module.exports) module.exports = def;
  else self.P4C.profiles.register(def);
})({
  id: "generic",
  name: "Generic sprite strip",
  description: "Square frames side by side in one PNG, plus a JSON file with the idle and talking loops.",
  frames: { min: 1, max: 16, idle: 2 },
  px: { min: 8, max: 256, sizes: [16, 24, 32, 48, 64, 96, 128, 256], default: 64 },
  maxBytes: null,
  file: { label: "File name", pattern: "^[a-z0-9][a-z0-9_-]{0,63}$", max: 64, hint: "lowercase letters, digits, - and _" },
  labelMax: 64,
  timing: { idleLoopMs: 1200, talkLoopMs: 500 },
  // "plain": the sprite at a few sizes over different backgrounds.
  preview: { kind: "plain", sizes: [32, 64] },
  export: { sheetJson: true },
});
