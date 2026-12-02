# pix4closer

**An avatar creator for animated pixel-art sprites.** Turn a drawing into
pixel art, fix it pixel by pixel, make it talk, wave or bob, and export a
sprite strip ready for a game, a stream overlay or a web page.

- **Import a drawing** (a sketch, a scan, an AI concept sheet) on a white,
  black, gray or transparent background. Each drawing on the sheet becomes a
  frame, with one shared palette, scale and baseline.
- **Pixel editor:** pencil, eraser, fill, colour pick, mirror drawing, onion
  skin, palette, undo/redo and frame tools.
- **Add motion:** select a part (a jaw, a head, an arm, a sword), set its
  pivot, and generate the frames: a mouth that opens, a head tilt, a swing,
  a bounce, a breath.
- **Recolour** one colour across every frame with its shading kept, such as team colours
  for a character, and export one PNG per team colour in a click.
- **Preview** both loops as they will play, on dark, bright, busy and
  green-screen backgrounds.
- **Export** a PNG strip, and for engines a JSON file that says where each
  loop starts and ends.

It's a single web page with no install, no server and no account, and it runs
offline. Download or clone the repo and open `index.html` in Chrome, Edge or
Firefox. Your work in progress stays in that browser; use **Save project**
to keep a file.

## The sprite format

One PNG, square frames side by side:

```
┌──────┬──────┬──────┬──────┬──────┐
│ idle │ idle │ talk │ talk │ talk │   frame size × frame size each
└──────┴──────┴──────┴──────┴──────┘
```

The first two frames are the **idle loop**, played while nothing happens.
The rest are the **talking loop**, played while the character speaks or acts.

## Profiles: where the sprite is going

The **For** menu chooses a profile. A profile sets the rules the export is
checked against (frame sizes, frame count, file size, file name) and how the
preview looks.

| Profile | Rules | Export |
|---|---|---|
| **Generic sprite strip** (default) | 8–256 px frames, 1–16 frames | PNG + JSON |
| **BeCloser avatar** | 16–64 px frames, 3–8 frames, ≤ 32 KB, id `a-z 0-9 -` up to 24 | PNG, previewed on the event badge |

A link can open the tool with a profile already chosen:
`index.html?profile=becloser`.

### The JSON file (Generic)

```json
{
  "generator": "pix4closer",
  "image": "orange-cat.png",
  "name": "Orange cat",
  "frameWidth": 64,
  "frameHeight": 64,
  "frames": 5,
  "animations": {
    "idle": { "from": 0, "to": 1, "loopMs": 1200 },
    "talk": { "from": 2, "to": 4, "loopMs": 500 }
  }
}
```

In Phaser, for example, load the strip with
`this.load.spritesheet(key, "orange-cat.png", { frameWidth: 64, frameHeight: 64 })`,
then make one animation per entry, with `frameRate = frames / (loopMs / 1000)`.

### Adding a profile

A profile is one small file. Copy [profiles/generic.js](profiles/generic.js),
change the `id`, the rules and the preview, and add a `<script>` tag for it
in `index.html`, after the others. Pull requests for well-known targets are
welcome.

## Using it

### Import a drawing

1. **Import drawing…**, or drop an image on the window.
2. **Background:** found from the image's edges, or chosen, or clicked. If
   bits of the background remain, raise *How close to the background*. Keep
   *Only background touching the edges* on to keep white or black inside the
   character, such as eyes or a belly.
3. **Frames:** click the drawings in the order you want them (the first two
   are idle), or use a rows × columns grid.
4. **Pixel art:** frame size, number of colours, margin, outline, and *Keep
   dark details* to save thin lines and eyes.
5. **Replace all frames**, or **Add after this frame** to mix several sheets.

A strip that already follows the format opens as-is with **Open as a strip**.

### Add motion (`A`)

| Preset | What moves |
|---|---|
| 👄 Mouth | the lower jaw drops; the gap fills with the darkest colour |
| 🙂 Head tilt | the head turns both ways around the neck |
| 🗡 Arm / prop | an arm or a sword swings out and back around a pivot |
| ⤒ Bounce | the whole character hops (good for characters without a mouth) |
| 🫁 Breathe | the body grows a little taller, for the idle loop |

1. Select the part with *Box*, *Brush* or *Same colour*. Shift adds and Alt
   removes.
2. Set the **pivot**: the joint the part turns around.
3. Tune the peak (turn, move, stretch), the rhythm and the number of frames.
4. Choose what fills the spot the part left: empty, the colours around it,
   or a colour.
5. Put the frames:
   - as the talking loop;
   - on top of the current talking frames, to combine motions (mouth, then a
     head tilt);
   - as Idle 2;
   - after the current frame.

*Smooth turning* keeps turned lines joined. It scales the part up 8× with
Scale2x before turning it, as RotSprite does.

### Recolour (`R`)

Click the colours to change, on the drawing or in the list. Each click also takes in
the shades of that colour (*Take in similar shades* sets how far, in degrees of hue),
but not a much lighter or darker colour of the same hue, so a cream muzzle stays put when
an orange coat changes. Then pick a team colour (blue, red, green, yellow, cyan,
magenta, grey, orange) or any colour. Shading is kept: each shade stays as much darker
or lighter as it was.

**Apply** changes every frame (Undo brings it back). **Export every team colour**
saves `<name>-<colour>.png` for each team colour and leaves the sprite as it is. Your
browser may ask once to allow several downloads.

### Keys

| Key | Action |
|---|---|
| `B` / `E` / `G` / `I` | pencil, eraser, fill, pick colour |
| right-click / Alt+click | erase / pick colour |
| `M` | mirror left/right |
| `O` | show the previous frame faintly |
| `←` `→` | previous / next frame |
| Shift+arrows | move the whole frame by 1 px |
| `D` | duplicate frame |
| `A` | add motion |
| `R` | recolour |
| Ctrl+Z / Ctrl+Y | undo / redo |
| Ctrl+S | save project |

## Development

Plain HTML, CSS and JavaScript with no build step and no dependencies. The
scripts are classic scripts on a `window.P4C` namespace, so the page works
from `file://`.

| File | What it does |
|---|---|
| `js/imaging.js` | background removal, finding frames, palette, pixel art, pixel operations |
| `js/motion.js` | selections, turning, moving and stretching a part, rhythms |
| `js/profiles.js`, `profiles/*.js` | export rules and previews |
| `js/project.js` | the project file (`*.pix4closer.json`) and undo |
| `js/importer.js`, `js/motion-ui.js`, `js/app.js` | the dialogs and the editor |

The first four files run in Node as well as the browser, so they have tests:

```sh
npm test               # Node 22+
npm run test:browser   # drives headless Chrome or Edge through the app, saves screenshots
```

## License

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE).

pix4closer comes from the team behind [BeCloser](https://becloser.live), but
it's a separate, independent project. "BeCloser" is a trademark of BeCloser
LLC; the license doesn't cover the name.
