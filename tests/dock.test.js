"use strict";
// The edge dock (dock.js, built into _densha.js ahead of densha.js): the chip sits in the tray behind a tab on the
// screen's edge, shared with other card games; a paying card peeks it out and the bubble pops up next to the tab.
// data-dock="off" keeps the bottom-left chip.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const vm = require("node:vm");
const { Node, card, page, openGame, chipOf, at, KEY, DOCK, GAME } = require("./harness");
const { HEADER } = require("../scripts/bundle");

const now = at(2026, 10, 14, 19);
const ROOT = path.join(__dirname, "..");
const PLACE_KEY = "kd-dock-place";
const one = (w, c) => w.document.body.find(c)[0];
const docks = (w) => w.document.body.find("kd-dock");
const isOut = (w) => one(w, "kd-rail").classList.contains("kd-out");
const bubbleOf = (w) => w.slot.find("dt-bubble")[0];
const px = (v) => parseFloat(v);
/** A save that has already shown this card today: nothing pays, no bubble. */
function paidAlready() { const stored = {}; card(stored, 5, { now }); return stored; }
/** The tab placed on `side` with its middle at share y of the screen's height, for the next card. */
function placed(stored, side, y) { stored[PLACE_KEY] = JSON.stringify({ side, y }); return stored; }
/** Another game's copy of dock.js run on the page, and its chip attached as Kanpeki Garden attaches its own; like the
 *  garden, it peeks its chip out for 2.5 s when the card pays it (pays). */
function garden(win, pays = true) {
  const slot = new Node("div");
  slot.id = "kg";
  win.document.body.append(slot);
  vm.runInContext(DOCK, win);
  const chip = win.document.createElement("button");
  chip.className = "kg-chip";
  const handle = win.EdgeDock.attach({ id: "kanpeki-garden", chip, order: 0, label: "にわの タブ", slot });
  if (pays) handle.peek(2500);
  return handle;
}
/** The bubble's laid-out size w x h and the dock's rail's width (the tab and the tray side by side, as a peek lays
 *  them out), for the next pages (the fake DOM lays nothing out); undo() puts it back. */
function measured(w, h, rail) {
  const size = (b, r) => ({ configurable: true,
    get() { return this.classList.contains("dt-bubble") ? b : this.classList.contains("kd-rail") ? r : undefined; } });
  Object.defineProperty(Node.prototype, "offsetWidth", size(w, rail));
  Object.defineProperty(Node.prototype, "offsetHeight", size(h));
  return () => { delete Node.prototype.offsetWidth; delete Node.prototype.offsetHeight; };
}

test("the chip goes in the dock's tray, not the slot: one tab on the right edge, named for the train", () => {
  const w = card(paidAlready(), 5, { now });
  assert.equal(docks(w).length, 1);
  assert.equal(w.slot.find("dt-chip").length, 0);
  const tray = one(w, "kd-tray");
  assert.equal(tray.find("dt-chip").length, 1);
  assert.match(chipOf(w).textContent, /🚉 1|あと/);
  assert.equal(one(w, "kd-tab").attrs["aria-label"], "でんしゃの タブ");
  assert.ok(docks(w)[0].classList.contains("kd-right"));
  assert.ok(!isOut(w));
  assert.equal(w.EdgeDock.version, 1);
});

test("a tap on the chip opens the game and closes the tray; the dock hides while the game is open", () => {
  const w = card(paidAlready(), 5, { now });
  one(w, "kd-tab").click();
  assert.ok(isOut(w));
  const root = openGame(w);
  assert.ok(root);
  assert.ok(!isOut(w));
  assert.equal(docks(w)[0].hidden, true);
  root.find("dt-x")[0].click();
  assert.equal(w.document.body.find("dt-root").length, 0);
  assert.equal(docks(w)[0].hidden, false);
});

test("a paying card peeks the tray out with the train chip, as long as the bubble shows; a repeat shows nothing", () => {
  const stored = {};
  const w = card(stored, 5, { now });
  const rail = one(w, "kd-rail");
  assert.ok(isOut(w) && rail.classList.contains("kd-peek"));
  assert.ok(chipOf(w).parent.classList.contains("kd-peeking"));
  w.wait(3150);
  assert.equal(w.slot.find("dt-bubble").length, 0);              // shrunk into the chip, which bumps
  assert.ok(chipOf(w).classList.contains("dt-bump"));
  assert.ok(isOut(w));                                           // still out for the bump
  w.wait(600);
  assert.ok(!isOut(w));
  const w2 = card(stored, 5, { now });                           // the answer shown again
  assert.ok(!isOut(w2));
  assert.equal(w2.slot.find("dt-bubble").length, 0);
});

test("the bubble sits beside the tab on the right, its pointer at the tab, and shrinks into it", () => {
  const w = card({}, 5, { now });
  const b = bubbleOf(w);
  assert.ok(b.classList.contains("dt-bdock") && b.classList.contains("dt-bto-r"));
  // the tab's drawn part is x 332..360, y 670..728 (right edge, as low as it goes); the bubble 280 x 110 (unmeasured), kept 12 px inside the screen
  assert.equal(px(b.style.left), 332 - 12 - 280);
  assert.equal(px(b.style.top), 740 - 12 - 110);                  // kept on the screen
  assert.equal(b.style.right, "auto");
  assert.equal(b.style.getPropertyValue("--py"), (699 - 618) + "px");
  assert.equal(b.style.transformOrigin, (346 - 40) + "px " + (699 - 618) + "px");
});

test("on the left edge the bubble is beside the tab on the left, its pointer facing left", () => {
  const w = card(placed({}, "left", 0.5), 5, { now });
  const b = bubbleOf(w);
  assert.ok(b.classList.contains("dt-bto-l") && !b.classList.contains("dt-bto-r"));
  assert.equal(px(b.style.left), 28 + 12);
  assert.equal(px(b.style.top), 370 - 55);                       // centred on the tab
  assert.equal(b.style.getPropertyValue("--py"), "55px");
});

test("a bubble too wide to sit beside the tab goes above it, or below it near the top, on the tab's side", () => {
  const undo = measured(330, 110);
  try {
    let b = bubbleOf(card({}, 5, { now }));
    assert.ok(b.classList.contains("dt-bto-d"));
    assert.equal(px(b.style.left), 360 - 12 - 330);
    assert.equal(px(b.style.top), 670 - 12 - 110);
    b = bubbleOf(card(placed({}, "right", 0), 6, { now }));
    assert.ok(b.classList.contains("dt-bto-u"));
    assert.equal(px(b.style.top), 12 + 58 + 12);
    b = bubbleOf(card(placed({}, "left", 0), 7, { now }));
    assert.ok(b.classList.contains("dt-bto-u"));
    assert.equal(px(b.style.left), 12);
    const p = px(b.style.getPropertyValue("--px"));
    assert.ok(p >= 24 && p <= 330 - 24);
  } finally { undo(); }
});

test("with the tray peeking (the tab pushed in) the bubble goes above it; the tray's changes keep it there", () => {
  const undo = measured(280, 110, 167);                            // the rail: the tab 44 + the tray with one chip
  try {
    const w = card({}, 5, { now, before(x) { x.g = garden(x, false); } });
    const b = bubbleOf(w);
    // the tab's drawn part, beside the peeking tray: x 360 - 167 + 16 = 209 .. 237; no room left of it for 280
    assert.ok(b.classList.contains("dt-bto-d"));
    assert.equal(px(b.style.left), 360 - 12 - 280);
    assert.equal(px(b.style.top), 670 - 12 - 110);
    assert.equal(b.style.getPropertyValue("--px"), (223 - 68) + "px");
    // the tray goes in (the garden closes it): there'd be room beside the tab now, but the bubble stays put and
    // only its pointer follows the tab
    w.g.close();
    assert.ok(!isOut(w));
    assert.ok(b.classList.contains("dt-bto-d"));
    assert.equal(px(b.style.left), 68);
    assert.equal(px(b.style.top), 548);
    assert.equal(b.style.getPropertyValue("--px"), (280 - 24) + "px");
    // the tab itself moving places it afresh
    w.EdgeDock.reset();
    assert.ok(b.classList.contains("dt-bto-r"));
  } finally { undo(); }
});

test("the bubble follows the tab: dragged over to the left edge, it moves there too", () => {
  const w = card({}, 5, { now });
  const tab = one(w, "kd-tab");
  tab.fire("pointerdown", { pointerId: 1, clientX: 350, clientY: 699 });
  tab.fire("pointermove", { pointerId: 1, clientX: 20, clientY: 400 });
  tab.fire("pointerup", { pointerId: 1, clientX: 20, clientY: 400 });
  assert.ok(docks(w)[0].classList.contains("kd-left"));
  const b = bubbleOf(w);
  assert.ok(b.classList.contains("dt-bto-l"));
  assert.equal(px(b.style.left), 40);
  assert.equal(px(b.style.top), 400 - 55);
  w.wait(3150);
  assert.equal(w.slot.find("dt-bubble").length, 0);
});

test("stamps waiting put the dot on the tab; once they're stamped it goes", () => {
  const stored = {};
  const w = card(stored, 5, { now });                            // 北海道's welcome stamp waits
  assert.match(chipOf(w).textContent, /🚉 1/);
  assert.equal(one(w, "kd-dot").hidden, false);
  w.wait(4000);
  const root = openGame(w);
  w.wait(10000);
  root.find("dt-go")[0].click();
  w.wait(2000);
  assert.equal(JSON.parse(stored[KEY]).queue.length, 0);
  root.find("dt-x")[0].click();
  assert.equal(one(w, "kd-dot").hidden, true);
  assert.match(chipOf(w).textContent, /あと/);
});

test("with Kanpeki Garden on the card: one dock, the garden's chip first, in either load order", () => {
  // the train's script first, the garden's after
  const w = card({}, 5, { now });
  garden(w);
  const order = (x) => one(x, "kd-tray").children.map((n) => n.children[0].className.split(" ")[0]);
  assert.equal(docks(w).length, 1);
  assert.deepEqual(order(w), ["kg-chip", "dt-chip"]);
  assert.equal(one(w, "kd-tab").attrs["aria-label"], "にわの タブ");
  // the garden's first: its copy of dock.js puts the dock up, the train's copy finds it and uses it
  let g = null;
  const w2 = card({}, 6, { now, before(x) { g = garden(x); } });
  assert.equal(docks(w2).length, 1);
  assert.deepEqual(order(w2), ["kg-chip", "dt-chip"]);
  assert.ok(bubbleOf(w2).classList.contains("dt-bdock"));
  // the garden opening its view covers the dock, the bubble too
  g.cover(true);
  assert.equal(docks(w2)[0].hidden, true);
  assert.equal(bubbleOf(w2).hidden, true);
  g.cover(false);
  assert.equal(bubbleOf(w2).hidden, false);
});

test("both games paying on one card: their peeks join, both chips show until the later end, in either load order", () => {
  const peeking = (x) => one(x, "kd-tray").children.filter((n) => n.classList.contains("kd-peeking"))
    .map((n) => n.children[0].className.split(" ")[0]);
  for (const trainFirst of [true, false]) {
    const w = trainFirst ? card({}, 5, { now }) : card({}, 5, { now, before(x) { garden(x); } });
    if (trainFirst) garden(w);
    assert.ok(isOut(w) && one(w, "kd-rail").classList.contains("kd-peek"));
    assert.deepEqual(peeking(w), ["kg-chip", "dt-chip"]);          // the garden's +1 and the train, side by side
    w.wait(2600);                                                  // past the garden's 2.5 s
    assert.ok(isOut(w));
    assert.deepEqual(peeking(w), ["kg-chip", "dt-chip"]);
    assert.ok(bubbleOf(w).classList.contains("dt-bto-r"));
    w.wait(1200);                                                  // past the train's 3.7 s
    assert.ok(!isOut(w));
  }
});

test("the next card: the old slot's chip leaves the dock with it, the new one takes its place", () => {
  const stored = {};
  const w = card(stored, 5, { now });
  w.slot.remove();
  w.mutated();
  assert.equal(docks(w).length, 0);
  const slot = new Node("div");
  slot.id = "densha";
  slot.dataset.card = "6";
  w.document.body.append(slot);
  w.DenshaTabi.mount(slot);
  assert.equal(docks(w).length, 1);
  assert.equal(w.document.body.find("dt-chip").length, 1);
});

test("data-dock=\"off\": the chip bottom-left in the slot and its bubble above it, as before; no dock", () => {
  const w = card({}, 5, { now, data: { dock: "off" } });
  assert.equal(docks(w).length, 0);
  assert.equal(w.slot.find("dt-chip").length, 1);
  const b = bubbleOf(w);
  assert.ok(!b.classList.contains("dt-bdock"));
  assert.equal(b.style.left, undefined);
  w.wait(3150);
  assert.equal(w.slot.find("dt-bubble").length, 0);
  // and the same without the dock at all (densha.js on its own)
  const w2 = page({}, { now, slot: { card: "6" }, dock: false });
  assert.equal(w2.EdgeDock, undefined);
  assert.equal(w2.slot.find("dt-chip").length, 1);
});

test("reduced motion: the peek and the bubble by the tab still come, placed at once", () => {
  const w = card({}, 5, { now, reduceMotion: true });
  assert.ok(isOut(w));
  assert.ok(bubbleOf(w).classList.contains("dt-bto-r"));
});

test("the docked bubble is over the dock's tray and under Kanpeki Garden's view", () => {
  const w = card({}, 5, { now });
  const css = w.document.head.children.find((n) => n.id === "dt-style").textContent;
  const z = +css.match(/\.dt-bdock\{z-index:(\d+)\}/)[1];
  assert.ok(z > 9000 && z < 9500);
});

// ---- the build -----------------------------------------------------------------------------------
test("the build: _densha.js is the header, dock.js byte for byte, then densha.js; the version stamp in its first 8 KB", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "densha-build-"));
  try {
    const out = path.join(dir, "_densha.js");
    const r = spawnSync(process.execPath, [path.join(ROOT, "scripts", "bundle.js"), out], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const built = fs.readFileSync(out, "utf8");
    assert.equal(built, HEADER + DOCK + "\n" + GAME);
    // what the desktop add-on and apkg_version.py read: DT_VERSION within the first 8192 characters
    assert.equal(/DT_VERSION\s*=\s*"([^"]*)"/.exec(built.slice(0, 8192))[1], "dev");
    // a release stamps every one of them (the header's and the game's own)
    assert.equal(built.split('var DT_VERSION = "dev";').length - 1, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("dock.js is the copy DESIGN.md records (update both together when taking a newer one)", () => {
  const sum = crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, "dock.js"))).digest("hex");
  const design = fs.readFileSync(path.join(ROOT, "DESIGN.md"), "utf8");
  assert.ok(design.includes(sum), "DESIGN.md doesn't name dock.js's sha256 " + sum);
  assert.match(DOCK, /^\/\* Edge dock: /);
  assert.match(DOCK, /g\.EdgeDock = \{ version: 1, attach: attach, reset: reset \};/);
});
