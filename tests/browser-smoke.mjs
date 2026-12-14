import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";

const root = resolve("plugins/ascii-portraitator/skills/ascii-portraitator");
const temp = await mkdtemp(join(tmpdir(), "ascii-portraitator-browser-"));
const artifacts = process.env.PORTRAITATOR_TEST_ARTIFACTS;
const realPhoto = process.env.PORTRAITATOR_TEST_PHOTO;
const chrome = process.env.CHROME_BIN || (process.platform === "darwin"
  ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
const browser = spawn(chrome, [
  "--headless=new", "--remote-debugging-pipe", "--no-first-run", "--no-default-browser-check",
  "--disable-background-networking", "--disable-component-update", "--lang=en-US",
  "--user-data-dir=" + join(temp, "profile"), "about:blank",
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
let sequence = 0;
const waiting = new Map();
let stream = "";
let sessionId;
const errors = [];
browser.stdio[4].setEncoding("utf8");
browser.stdio[4].on("data", chunk => {
  stream += chunk;
  for (let end; (end = stream.indexOf("\0")) !== -1;) {
    const message = JSON.parse(stream.slice(0, end));
    stream = stream.slice(end + 1);
    const pending = waiting.get(message.id);
    if (pending) {
      waiting.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    }
    if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
  }
});
browser.on("exit", () => {
  for (const { reject } of waiting.values()) reject(new Error("Chrome exited"));
});
const timeout = setTimeout(() => browser.kill(), 130000);

function cdp(method, params = {}, rootCommand = false) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    const envelope = { id, method, params };
    if (sessionId && !rootCommand) envelope.sessionId = sessionId;
    browser.stdio[3].write(JSON.stringify(envelope) + "\0");
  });
}

async function js(fn, ...args) {
  const evalResult = await cdp("Runtime.evaluate", {
    expression: `(${fn.toString()})(...${JSON.stringify(args)})`,
    returnByValue: true,
    awaitPromise: true,
  });
  if (evalResult.exceptionDetails) throw new Error(evalResult.exceptionDetails.exception?.description ?? evalResult.exceptionDetails.text);
  return evalResult.result.value;
}

async function until(fn, ...args) {
  for (let i = 0; i !== 300; i++) {
    if (await js(fn, ...args)) return;
    await delay(50);
  }
  throw new Error(`Browser timed out: ${fn}`);
}

async function setFiles(selector, path) {
  const { root } = await cdp("DOM.getDocument");
  const { nodeId } = await cdp("DOM.querySelector", { nodeId: root.nodeId, selector });
  await cdp("DOM.setFileInputFiles", { nodeId, files: [path] });
}

async function change(id, value, event = "input") {
  await js((id, value, event) => {
    const field = document.getElementById(id);
    field.value = value;
    field.dispatchEvent(new Event(event, { bubbles: true }));
  }, id, value, event);
}

async function click(selector) {
  await js(selector => document.querySelector(selector).click(), selector);
}

const url = process.env.PORTRAITATOR_TEST_URL || "http://127.0.0.1:8765/";
const scene = join(temp, "ascii-portraitator-scene.png");
const invalidImage = join(temp, "invalid.txt");
const find = (selector) => js(selector => Boolean(document.querySelector(selector)), selector);
const text = (selector) => js(selector => document.querySelector(selector)?.textContent, selector);
const shot = async name => {
  if (!artifacts) return;
  await mkdir(artifacts, { recursive: true });
  const { data } = await cdp("Page.captureScreenshot", { format: "png" });
  await writeFile(join(artifacts, name), Buffer.from(data, "base64"));
};
const toast = (kind, title) => until((kind,title) => [...document.querySelectorAll(`.toast[data-kind=${kind}] strong`)].some(el => el.textContent === title), kind, title);
async function visible(selector) {
  await until(selector => document.querySelector(selector)?.getClientRects().length > 0, selector);
}
async function download(name) {
  for (let i = 0; i !== 400; i++) {
    if ((await readdir(temp)).includes(name)) return join(temp, name);
    await delay(50);
  }
  throw new Error("Missing browser download " + name);
}
async function pngSize(file) {
  const bytes = await readFile(file);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}
try {
  const { targetId } = await cdp("Target.createTarget", { url: "about:blank" }, true);
  ({ sessionId } = await cdp("Target.attachToTarget", { targetId, flatten: true }, true));
  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 980, deviceScaleFactor: 1, mobile: false });
  await cdp("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: temp }, true);
  await cdp("Page.navigate", { url });
  await until(() => document.getElementById("preset")?.value === "white-on-purple");
  assert.equal(await js(() => location.hostname), new URL(url).hostname);
  assert.equal(await js(() => getComputedStyle(document.querySelector("aside")).position), "sticky");
  assert.equal(await js(() => document.querySelectorAll("h1").length), 1);
  await shot("workspace-empty-desktop.png");

  const fixture = await js(() => {
    const canvas = PortraitUI.makeCanvas(640, 360);
    const context = canvas.getContext("2d");
    context.fillStyle = "#F4CE3E";
    context.fillRect(0, 0, 640, 360);
    context.fillStyle = "#DA1E33";
    context.fillRect(0, 0, 291, 360);
    context.fillStyle = "#814188";
    context.beginPath();
    context.ellipse(325, 190, 95, 100, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#E8A183";
    context.fillRect(280, 150, 80, 90);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await writeFile(scene, Buffer.from(fixture, "base64"));
  await writeFile(invalidImage, "invalid image");
  await setFiles("#photo", scene);
  await visible("#source-preview");
  await toast("success","Photo opened");
  assert.equal(await js(() => document.querySelector("#mask-editor").hidden), true);
  assert.equal(await js(() => performance.getEntriesByName(location.origin + "/api/person-mask").length), 0);
  assert.deepEqual(await js(() => {
    const toast = document.querySelector(".toast[data-kind=success]");
    return [getComputedStyle(toast).backgroundColor, getComputedStyle(toast.firstElementChild).color];
  }), ["rgb(24, 24, 27)","rgb(74, 222, 128)"]);

  await change("color-mode", "photo");
  await change("style", "full-block");
  await click("#render-single");
  await toast("success","Preview ready");
  assert.deepEqual(await js(() => {
    const canvas = document.getElementById("portrait");
    const context = canvas.getContext("2d");
    return [canvas.width,canvas.height,[...context.getImageData(200, 200, 1, 1).data].slice(0,3),
      [...context.getImageData(1200, 200, 1, 1).data].slice(0,3)];
  }), [1400,788,[218,30,51],[244,206,62]]);

  await change("export-resolution", "original", "change");
  await click("#download");
  assert.deepEqual(await pngSize(await download("ascii-portraitator-scene-full-block.png")), [640,360]);
  await change("aspect", "4:5", "change");
  await click("#render-single");
  await until(() => !document.getElementById("portrait").hidden && document.getElementById("portrait").width === 512);
  assert.equal(await js(() => document.getElementById("portrait").height), 640);
  for (const [ratio, width, height] of [["1:1",640,640],["3:2",640,427],["16:9",640,360],["9:16",360,640]]) {
    await change("aspect", ratio, "change");
    await click("#render-single");
    await until((w,h) => {
      const canvas = document.getElementById("portrait");
      return canvas.width === w && canvas.height === h;
    }, width, height);
  }

  await change("aspect", "original", "change");
  await change("color-mode", "photo-palette");
  await until(() => document.querySelectorAll("#palette-swatches span").length >= 2);
  await click("#edit-crop");
  await visible("#mask-editor");
  assert.equal(await find("#mask-preview[data-tool=frame]"), true);
  await change("crop-zoom","130");
  assert.equal(await js(() => document.getElementById("crop-lock").checked), true);
  await click("#mask-done");
  await click("#mode-grid");
  await click("#grid-all");
  assert.equal(await text("#grid-count"),"12 selected");
  await click("#grid-preview");
  await toast("success","Grid preview ready");
  await visible("#grid-image");
  assert.equal(await js(() => {
    const c = document.getElementById("grid-image");
    return Math.max(c.width,c.height);
  }),640);
  await shot("workspace-grid-desktop.png");
  await click("#grid-clear");
  assert.equal(await js(() => document.getElementById("grid-preview").disabled), true);
  await click("#grid-styles input[value=ascii]");
  await click("#grid-styles input[value=voxel]");
  await click("#grid-separate");
  await toast("success","Individual PNGs ready");
  assert.equal(await js(() => document.querySelectorAll("#grid-separate-results a").length), 2);
  await click("#grid-separate-results a");
  assert.deepEqual(await pngSize(await download("ascii-portraitator-scene-ascii.png")), [640,360]);

  await click("#grid-all");
  await click("#grid-preview");
  await until(() => !document.querySelector("#grid-image").hidden);
  await change("export-resolution", "4096", "change");
  await click("#download");
  const grid = await download("ascii-portraitator-scene-style-grid.png");
  assert.equal(Math.max(...await pngSize(grid)), 4096);
  if (artifacts) await writeFile(join(artifacts, "workspace-12-style-grid-4k.png"), await readFile(grid));
  await click("#density-auto");
  await change("density", "94");
  await click("#save-project");
  const project = await download("ascii-portraitator-scene.portraitator");
  await click("#mode-single");
  await setFiles("#open-project", project);
  await toast("success","Project opened");
  assert.deepEqual(await js(() => ["color-mode", "aspect", "export-resolution", "density"].map(id => document.getElementById(id).value)),["photo-palette","original","4096","94"]);
  assert.equal(await text("#grid-count"),"12 selected");
  await click("#edit-crop");
  assert.equal(await js(() => document.getElementById("crop-lock").checked),true);

  await click("#mask-done");
  await setFiles("#photo", invalidImage);
  await toast("error", "Could not open photo");
  assert.deepEqual(await js(() => {
    const toast = document.querySelector(".toast[data-kind=error]");
    return [getComputedStyle(toast).backgroundColor, getComputedStyle(toast.firstElementChild).color];
  }), ["rgb(24, 24, 27)","rgb(248, 113, 113)"]);
  await click(".toast[data-kind=error] button");
  assert.equal(await find(".toast[data-kind=error]"), false);
  if (realPhoto) {
    await setFiles("#photo", realPhoto);
    await until(() => !document.getElementById("source-preview").hidden && !document.getElementById("remove-background").disabled);
    await click("#remove-background");
    await toast("success","Cutout ready");
    await visible("#mask-preview");
    assert.equal(await js(() => performance.getEntriesByName(location.origin + "/api/person-mask").length), 1);
    await shot("workspace-cutout-desktop.png");
    async function maskPixel() {
      return js(() => {
        const canvas = document.getElementById("mask-preview");
        const x = Math.floor(canvas.width/2);
        const y = Math.floor(canvas.height/2);
        return [...canvas.getContext("2d").getImageData(x,y,1,1).data];
      });
    }
    const before = await maskPixel();
    const { x, y } = await js(() => {
      const el = document.getElementById("mask-preview");
      el.scrollIntoView({ block: "center" });
      const box = el.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    await cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    await delay(100);
    assert.notDeepEqual(await maskPixel(), before);
    await click("#mask-undo");
    await delay(100);
    assert.deepEqual(await maskPixel(), before);
    await click("#remove-background");
    assert.equal(await js(() => document.getElementById("mask-editor").hidden), true);
    await click("#remove-background");
    await visible("#mask-preview");
    assert.equal(await js(() => performance.getEntriesByName(location.origin + "/api/person-mask").length), 1);

  }

  await cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 820, deviceScaleFactor: 1, mobile: true });
  await click("#mask-done");
  await click("#mode-single");
  await change("export-resolution", "2000", "change");
  await click("#render-single");
  await visible("#portrait");
  assert.equal(await js(() => document.documentElement.scrollWidth <= innerWidth), true);
  await shot("workspace-mobile-result.png");
  await js(() => window.scrollTo(0, 0));
  await shot("workspace-mobile-controls.png");
  await cdp("Page.navigate", { url: pathToFileURL(join(root, "assets/renderer.html")).href });
  await until(() => typeof PortraitUI === "object" && document.querySelectorAll(".icon").length > 0);
  await change("color-mode", "photo");
  await setFiles("#photo", scene);
  await visible("#source-preview");
  await click("#render-single");
  await visible("#portrait");
  assert.deepEqual(errors, []);
  console.log("Chrome workspace passed, including standalone file mode." + (realPhoto ? " Person masking and undo also passed." : ""));
} finally {
  clearTimeout(timeout);
  if (browser.exitCode === null && browser.signalCode === null) {
    await new Promise(resolve => {
      browser.once("close", resolve);
      browser.kill();
    });
  }
  await rm(temp, { recursive: true, force: true, maxRetries: 3 });
}
