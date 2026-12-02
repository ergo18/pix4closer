# Changelog

## 0.4.0 — 2026-11-30

- **Recolour** (`R`): choose colours (each click takes in that colour's shades of a
  similar lightness) and a new colour, a team colour or any colour. Every frame changes
  the same way and keeps its shading. **Export every team colour** saves one PNG per team
  colour without changing the sprite.

## 0.3.0 — 2026-11-30

First public version, under the Apache License 2.0.

- **Profiles:** the export rules and the preview now come from a profile
  (`profiles/*.js`), chosen in the **For** menu or with `?profile=` in the
  address.
  - *Generic sprite strip* (8–256 px, 1–16 frames, PNG + JSON with the idle
    and talking loops) is the default.
  - *BeCloser avatar* is the other built-in profile.
- **Export JSON** for engines and web pages (Generic profile).
- New name, pix4closer, with its own look. Project files are now
  `*.pix4closer.json`. Older project files and work saved in the browser
  still open.

## 0.2.0

- **Add motion:** select a part, set its pivot, and turn, move or stretch it
  over 1–6 frames.
  - Rhythms: out and back, both ways, build up.
  - Presets: mouth, head tilt, arm/prop, bounce, breathe.
  - The gap the part leaves can stay empty, be filled from around it, or be
    filled with a colour.
  - Smooth turning (Scale2x ×8) keeps lines joined.
  - The frames go in as the talking loop, on top of the current talking
    frames, as Idle 2, or after the current frame.
- New sprites start at 64 px.

## 0.1.0

- Import a drawing on a white, black, gray or transparent background.
  Frames are found automatically or by a grid, and share one palette, scale
  and baseline.
- Pixel editor with frames, palette, undo/redo and keyboard shortcuts.
- Animated preview, export check, PNG export, project files.
