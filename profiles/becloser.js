// BeCloser: avatars for live audio events (becloser.live). Upload the PNG
// where your BeCloser account manages its avatars.
//
// The preview shows the avatar the way the event overlay does: on a round
// badge whose ring shows the guest's state, tilting back and forth while
// they talk.
(function (def) {
  if (typeof module !== "undefined" && module.exports) module.exports = def;
  else self.P4C.profiles.register(def);
})({
  id: "becloser",
  name: "BeCloser avatar",
  description: "For BeCloser events. Upload the PNG with your BeCloser account.",
  url: "https://becloser.live",
  frames: { min: 3, max: 8, idle: 2 },
  px: { min: 16, max: 64, sizes: [16, 24, 32, 48, 64], default: 64 },
  maxBytes: 32 * 1024,
  file: { label: "Id", pattern: "^[a-z0-9][a-z0-9-]{0,23}$", max: 24, hint: "lowercase letters, digits and dashes" },
  labelMax: 32,
  timing: { idleLoopMs: 1200, talkLoopMs: 500 },
  // "badge": the sprite on a round disc, in each guest state.
  preview: {
    kind: "badge",
    displayPx: 22,
    discPx: 28,
    pickerPx: 28,
    wiggle: { deg: 14, ms: 420 },
    states: [
      { label: "Seat sold", ring: "rgba(255, 255, 255, 0.7)" },
      { label: "Mic on", ring: "rgba(210, 253, 95, 0.7)" },
      { label: "Talking", ring: "#d2fd5f", glow: true, talking: true },
    ],
  },
  export: { sheetJson: false },
});
