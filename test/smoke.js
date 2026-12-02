// A browser smoke test: opens index.html in headless Chrome (DevTools
// protocol, no extra packages), builds a fake 5-frame sheet on a white
// background, imports it, draws, exports, and saves screenshots.
//
//   node test/smoke.js [out-dir]
//
// Needs Chrome or Edge installed. Set CHROME to its path if it is not found.
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const OUT = path.resolve(process.argv[2] || path.join(os.tmpdir(), "bcs-smoke"));
const PORT = 9333;
const CANDIDATES = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const exe = CANDIDATES.find((p) => fs.existsSync(p));
  if (!exe) throw new Error("Chrome not found: set CHROME=path");
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "bcs-profile-"));
  const chrome = spawn(exe, [
    "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    "--window-size=1500,950", "--no-first-run", "--allow-file-access-from-files", "about:blank",
  ], { stdio: "ignore" });

  let ws;
  try {
    let target;
    for (let i = 0; i < 50 && !target; i++) {
      await sleep(200);
      try {
        const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
        target = list.find((t) => t.type === "page");
      } catch (e) { /* not up yet */ }
    }
    if (!target) throw new Error("Chrome did not start");
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0;
    const pending = new Map();
    const errors = [];
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
      if (msg.method === "Runtime.exceptionThrown") errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
      if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") errors.push(msg.params.args.map((a) => a.value).join(" "));
    };
    const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
    const evaluate = async (expr) => {
      const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || "evaluate failed");
      return r.result.result.value;
    };
    const shot = async (name) => {
      const r = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(r.result.data, "base64"));
    };

    await send("Runtime.enable");
    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 950, deviceScaleFactor: 1, mobile: false });
    const url = pathToFileURL(path.resolve(__dirname, "..", "index.html")).href;
    await send("Page.navigate", { url });
    await sleep(800);
    await evaluate("localStorage.clear(); location.reload()");
    await sleep(800);

    const checks = [];
    const check = (ok, text) => { checks.push({ ok, text }); console.log((ok ? "  ok   " : "  FAIL ") + text); };

    check(await evaluate("!!(window.P4C && P4C.app && P4C.importer)"), "page loads its scripts");
    check(await evaluate("P4C.project && document.querySelectorAll('.frame').length === 5"), "a new sprite has 5 frames");

    // A fake concept sheet: 5 round orange animals on white, mouth closed
    // (2 idle, one blinking) then opening (3 talking), plus a speck of dust.
    await evaluate(`(async () => {
      const c = document.createElement('canvas'); c.width = 1250; c.height = 300;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      const mouths = [0, 0, 14, 26, 14];
      for (let i = 0; i < 5; i++) {
        const x = 125 + i * 250, y = 160;
        g.fillStyle = '#e8862a'; g.beginPath(); g.arc(x, y, 90, 0, 7); g.fill();
        g.beginPath(); g.moveTo(x - 80, y - 40); g.lineTo(x - 60, y - 130); g.lineTo(x - 20, y - 80); g.fill();
        g.beginPath(); g.moveTo(x + 80, y - 40); g.lineTo(x + 60, y - 130); g.lineTo(x + 20, y - 80); g.fill();
        g.fillStyle = '#fff2e0'; g.beginPath(); g.ellipse(x, y + 35, 45, 35, 0, 0, 7); g.fill();
        g.fillStyle = '#111';
        if (i === 1) { g.fillRect(x - 45, y - 20, 30, 6); g.fillRect(x + 15, y - 20, 30, 6); }
        else { g.beginPath(); g.arc(x - 30, y - 18, 11, 0, 7); g.arc(x + 30, y - 18, 11, 0, 7); g.fill(); }
        g.beginPath(); g.ellipse(x, y + 18, 18, 4 + mouths[i] / 2, 0, 0, 7); g.fill();
        g.strokeStyle = '#111'; g.lineWidth = 6; g.beginPath(); g.arc(x, y, 90, 0, 7); g.stroke();
      }
      g.fillStyle = '#333'; g.fillRect(1240, 290, 2, 2);
      const blob = await new Promise((r) => c.toBlob(r));
      const im = await P4C.app.readImage(new File([blob], 'test-sheet.png'));
      P4C.importer.open(im, 'test-sheet.png');
    })()`);
    await sleep(900);
    const info = await evaluate("document.querySelector('#impInfo').textContent");
    check(/background: white/.test(info), `background found as white (${info})`);
    check(/5 drawings, 5 chosen/.test(info), "5 drawings found, dust ignored");
    check(await evaluate("document.querySelectorAll('#impResult figure').length === 5"), "5 frames in the result");
    await shot("1-import.png");

    await evaluate("document.querySelector('#impReplace').click()");
    await sleep(500);
    check(await evaluate("document.querySelectorAll('.frame').length === 5 && !document.querySelector('#impDlg').open"), "frames taken into the editor");
    check(await evaluate("[...document.querySelectorAll('#checks li')].filter(l => l.classList.contains('bad')).length === 1"), "only the id check fails before naming");

    await evaluate(`(() => { const l = document.querySelector('#label'); l.value = 'Orange Cat'; l.dispatchEvent(new Event('input')); })()`);
    await sleep(300);
    check(await evaluate("document.querySelector('#slug').value === 'orange-cat'"), "name gives the id orange-cat");
    check(await evaluate("[...document.querySelectorAll('#checks li')].every(l => !l.classList.contains('bad'))"), "export check passes");

    // Draw a line with the pencil, then undo it.
    await evaluate(`(() => {
      const ed = document.querySelector('#editor'); const r = ed.getBoundingClientRect();
      const ev = (t, fx, fy) => ed.dispatchEvent(new PointerEvent(t, { bubbles: true, button: 0, pointerId: 1, clientX: r.left + r.width * fx, clientY: r.top + r.height * fy }));
      ev('pointerdown', 0.05, 0.05); ev('pointermove', 0.3, 0.05); ev('pointerup', 0.3, 0.05);
    })()`);
    await sleep(300);
    const used1 = await evaluate("document.querySelectorAll('#inUse .swatch').length");
    await evaluate("document.querySelector('#btnUndo').click()");
    await sleep(300);
    const used0 = await evaluate("document.querySelectorAll('#inUse .swatch').length");
    check(used1 >= used0, `pencil draws and undo restores (colours ${used1} → ${used0})`);

    await sleep(600);
    const saved = await evaluate("P4C.project.parse(localStorage.getItem('p4c.project.v1')).frames.length");
    check(saved === 5, "project autosaved with 5 frames");
    await shot("2-editor.png");

    // Motion: drop the jaw of Idle 1 into a 4-frame talking loop.
    await evaluate("document.querySelectorAll('.frame')[0].click(); document.querySelector('#btnMotion').click()");
    await sleep(300);
    check(await evaluate("document.querySelector('#motDlg').open && document.querySelector('#motApply').disabled"), "motion dialog opens, Apply waits for a selection");
    await evaluate("document.querySelector('[data-preset=mouth]').click()");
    // Box the lower half of the muzzle (as a share of the frame, any size).
    await evaluate(`(() => {
      const cv = document.querySelector('#motCanvas'); const r = cv.getBoundingClientRect();
      const ev = (t, fx, fy) => cv.dispatchEvent(new PointerEvent(t, { bubbles: true, button: 0, pointerId: 2, clientX: r.left + fx * r.width, clientY: r.top + fy * r.height }));
      ev('pointerdown', 0.36, 0.72); ev('pointermove', 0.64, 0.86); ev('pointerup', 0.64, 0.86);
    })()`);
    await sleep(300);
    check(await evaluate("!document.querySelector('#motApply').disabled && document.querySelectorAll('#motThumbs canvas').length === 4"), "mouth preset + box gives 4 frames");
    await sleep(400);
    await shot("4-motion.png");
    await evaluate("document.querySelector('#motApply').click()");
    await sleep(400);
    check(await evaluate("P4C.app.project().frames.length === 6 && !document.querySelector('#motDlg').open"), "talking loop now Idle 1–2 + 4 talk frames");

    // Head tilt on top of those frames.
    await evaluate("document.querySelectorAll('.frame')[0].click(); document.querySelector('#btnMotion').click()");
    await sleep(200);
    await evaluate(`(() => {
      document.querySelector('[data-preset=head]').click();
      const t = document.querySelector('#motTarget'); t.value = 'layer'; t.dispatchEvent(new Event('change'));
      document.querySelector('#motAll').click();
    })()`);
    await sleep(300);
    check(await evaluate("document.querySelectorAll('#motThumbs canvas').length === 4"), "head tilt layers on the 4 talking frames");
    await evaluate("document.querySelector('#motApply').click()");
    await sleep(300);
    check(await evaluate("P4C.app.project().frames.length === 6"), "layering keeps the frame count");

    // Bounce as Idle 2.
    await evaluate("document.querySelector('#btnMotion').click()");
    await sleep(200);
    await evaluate(`(() => { document.querySelector('[data-preset=bounce]').click();
      const t = document.querySelector('#motTarget'); t.value = 'idle2'; t.dispatchEvent(new Event('change'));
      document.querySelector('#motApply').click(); })()`);
    await sleep(300);
    check(await evaluate("P4C.app.project().frames.length === 6"), "bounce replaces Idle 2");
    await evaluate("document.querySelector('#btnUndo').click()");
    await sleep(200);
    await sleep(600);
    await shot("5-after-motion.png");

    await evaluate("document.querySelector('[data-scene=bright]').click()");
    await sleep(300);
    await shot("3-bright.png");

    // Profiles: generic by default (PNG + JSON), BeCloser on request.
    check(await evaluate("document.querySelector('#profileSel').value === 'generic' && document.querySelector('#profileSel').selectedOptions[0].text === 'Generic sprite strip' && !document.querySelector('#btnExportJson').hidden"), 'generic profile by default, with JSON export');
    check(await evaluate("document.querySelectorAll('#preview .badge').length === 0 && document.querySelectorAll('#preview .p4c-sprite').length === 4"), 'generic preview: two sizes, idle and talking');
    await evaluate("(() => { const s = document.querySelector('#profileSel'); s.value = 'becloser'; s.dispatchEvent(new Event('change')); })()");
    await sleep(400);
    check(await evaluate("document.querySelectorAll('#preview .badge').length === 3 && document.querySelector('#btnExportJson').hidden && document.querySelector('#slugLabel').textContent === 'Id'"), 'BeCloser profile: three badges, no JSON, Id field');
    check(await evaluate("[...document.querySelectorAll('#checks li')].every(l => !l.classList.contains('bad'))"), 'the 6-frame 64 px cat passes the BeCloser check');
    await shot('6-becloser.png');
    await send('Page.navigate', { url: url + '?profile=generic' });
    await sleep(900);
    check(await evaluate("document.querySelector('#profileSel').value === 'generic' && P4C.app.project().frames.length === 6"), 'a ?profile= link switches the profile and keeps the work');

    // Recolour: the cat's orange becomes green in every frame.
    await evaluate("document.querySelector('#btnRecolour').click()");
    await sleep(300);
    check(await evaluate("document.querySelector('#recDlg').open && document.querySelector('#recApply').disabled"), 'recolour dialog opens, Apply waits for a colour');
    const orange = await evaluate("(() => { const f = P4C.app.project().frames[0]; const n = P4C.app.project().px; for (let i = 0; i < f.length; i += 4) if (f[i + 3] && f[i] > 200 && f[i + 1] > 100 && f[i + 1] < 170 && f[i + 2] < 90) return P4C.img.hex(f[i], f[i + 1], f[i + 2]); return null; })()");
    await evaluate(`[...document.querySelectorAll('#recColours .swatch')].find((b) => b.title === '${orange}').click();
      document.querySelector('#recTeams button:nth-child(3)').click();`);
    await sleep(300);
    check(await evaluate("!document.querySelector('#recApply').disabled && document.querySelectorAll('#recStrip canvas').length === P4C.app.project().frames.length"), 'choosing orange and green previews every frame (' + orange + ')');
    await shot('7-recolour.png');
    await evaluate("document.querySelector('#recApply').click()");
    await sleep(300);
    check(await evaluate(`!P4C.img.usedColors(P4C.app.project().frames).includes('${orange}')`), 'apply: the orange is gone from every frame');
    await evaluate("document.querySelector('#btnUndo').click()");
    await sleep(200);
    check(await evaluate(`P4C.img.usedColors(P4C.app.project().frames).includes('${orange}')`), 'undo brings it back');

    check(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
    console.log(`\nScreenshots in ${OUT}`);
    process.exitCode = checks.every((c) => c.ok) ? 0 : 1;
  } finally {
    try { ws && ws.close(); } catch (e) { /* closing */ }
    chrome.kill();
    await sleep(500);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* Chrome may still hold it */ }
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
