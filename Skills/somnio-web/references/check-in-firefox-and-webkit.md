**Check in Firefox and WebKit.** `agent-browser` drives Chrome alone. For a feature another engine may draw or parse differently (a mask, a `backdrop-filter`, an `image-set()` cursor, a font), drive the client with Playwright's own builds of Firefox and WebKit, headless.

Install `playwright-core` in a scratch folder outside the checkout, in the version whose `browsers.json` names the revisions that `~/Library/Caches/ms-playwright` already holds (`firefox-<revision>`, `webkit-<revision>`, and `ffmpeg-<revision>`, which records the video). Where no version matches, download the two builds with `npx playwright-core install firefox webkit` there. Run with the command sandbox off. Give each engine an account of its own with a dreamer, made over the wire as in Step 3.

```js
// node check.mjs <firefox|webkit>
import { firefox, webkit } from 'playwright-core';
const engine = { firefox, webkit }[process.argv[2]];
const browser = await engine.launch({ headless: true });
const size = { width: 1440, height: 900 };
const context = await browser.newContext({ viewport: size, recordVideo: { dir: 'video', size } });
const page = await context.newPage();
page.on('pageerror', (error) => console.log('PAGE', error.message));
// Errors alone: Firefox warns once a shader program.
page.on('console', (message) => message.type() === 'error' && console.log(message.text()));
await page.goto('http://localhost:17669/');
await page.waitForFunction(() => document.querySelector('.blocking-notice:not(.hidden)') === null && window.somnio?.overlay() === 'login');
await page.locator('input:visible').nth(0).fill('<email>');
await page.locator('input:visible').nth(1).fill('<password>');
await page.keyboard.press('Enter');
await page.waitForFunction(() => window.somnio.overlay() === 'characters');
await page.locator('button:visible', { hasText: /^Play$/ }).click();
await page.waitForFunction(() => window.somnio.player() !== undefined && document.querySelector('.loading-cover:not(.hidden)') === null);
// Stage and look here.
await context.close(); // writes the video
console.log(await page.video().path());
await browser.close();
```

Judge a frosted band, a fall's gray, or anything else a `backdrop-filter` draws from the video, taking a frame with `ffmpeg -sseof -1 -i <video> -frames:v 1 frame.png`. `page.screenshot()` leaves every `backdrop-filter` out in both engines, so a still shows a working filter as missing. `CSS.supports` tells only that the engine parses a declaration.
