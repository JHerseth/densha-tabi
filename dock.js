/* Edge dock: a pull-out tab on the screen's edge that holds the chips of the card games on a card.
 *
 * It knows nothing about any game. A game makes its own chip (a button that opens the game) and hands it to the dock;
 * the dock shows a slim tab on the edge, and a tap on the tab slides a tray out with every game's chip in it. The
 * same file goes into each game's script byte for byte, so a card with two games runs it twice: the first copy to run
 * puts the API on window.EdgeDock, and every later copy finds it there and leaves it be. A game works the same alone
 * on a card or with others, whichever script runs first.
 *
 * API (window.EdgeDock):
 *   version: 1. The API only grows: a later version keeps every call of an earlier one as it is. A copy that finds
 *     a dock already there uses it, whatever its version, so a game that needs a call added after version 1 checks
 *     `version` first.
 *   attach({ id, chip, order, label, slot }) -> handle
 *     id: the game's name, e.g. "kanpeki-garden"; required (attach throws without a non-empty string). Attaching
 *       again with the same id (the next card) replaces the earlier attachment, whose chip goes.
 *     chip: the game's chip, an element; the dock moves it into the tray. It keeps its own look, but its position,
 *       inset and margin are the dock's (a chip made for a corner of the screen, position:fixed, sits in the tray).
 *       A tap on it does what the game made it do, and closes the tray.
 *     order: a number; the lower, the nearer the tab (ties: the one attached first). Optional, 0.
 *     label: the tab's accessible name, in the game's language; the tab (and the tray) take the one of the chip
 *       nearest it.
 *     slot: optional, an element of the game's on the card: when it leaves the page (the card is swapped for the
 *       next), the attachment detaches by itself.
 *   reset(): the tab back to its first place (the right edge, near the bottom), and that place remembered.
 *
 *   The handle:
 *     peek(ms): slide the tray out just far enough to show this chip, for ms (2500 if not given), then tuck it back
 *       in. Only peeking chips show in a peek: a peek while another game's is out joins it (both chips show, in
 *       their order, the ones not peeking left out), and the tray stays out until the later of their ends; a peek
 *       again from the same game keeps it out until the later end too. Nothing while the tray is open, the dock is
 *       covered or the tab is being dragged.
 *     notify(on): a small dot on the tab while on, "something is waiting"; shown while any attachment has it on.
 *     close(): close the tray (and end a peek).
 *     cover(on): this game's full-screen view is open (true) or closed again (false). The dock hides while any
 *       attachment covers it, and its tray closes.
 *     detach(): take the chip out of the dock. The dock leaves the page when it holds no chip.
 *     el: this chip's box in the tray (.kd-item). tab: the tab, a button.
 *     where(): { side: "left" or "right", top: the tab's top in px, rect, open: the tray is out (opened or
 *       peeking), shown: the dock is on the screen }: what a game needs to put something of its own (a speech
 *       bubble) next to the tab. rect: {left, top, right, bottom, width, height} in viewport px, the drawn part of
 *       the tab (28 x 58) where it is once the tray's slide is done, not where the slide has got to: worked out from
 *       the place and the rail's offsetWidth, so it is right as soon as an event says the state changed. Closed, it
 *       is flush with its edge; open or peeking, it sits beside the tray. null while the dock isn't on the page.
 *     on(fn): call fn(type, where()) after each change: "open", "peek", "close" (the tray going back in, from
 *       either), "move" (dragged, snapped to the other side, put back by reset(), or moved on a resized screen),
 *       "hide" and "show" (covered or uncovered), and "settled" after each open, peek, close and move once its
 *       slide is done (SLIDE_MS later, at once when nothing slides or with reduced motion): the time to show
 *       something next to the tab. Returns a function that stops it.
 *     A detached handle's calls do nothing; where() still answers.
 *
 * On the page: one <div class="kd-dock tappable"> at the end of <body> (tappable: AnkiDroid's mark for an element
 * whose taps aren't taps on the card). The tab and tray are position:fixed at z-index 9000, and while the tray is
 * open a clear veil under them (8999) covers the page: a tap on it closes the tray and goes no further.
 *
 * Behaviour: closed, about 28 px of the tab shows on the edge (its touch target is 44 x 58 px, reaching a little way
 * in over the card), a little see-through. A tap opens the tray, holding the chips in `order`, the first next to the
 * tab; a tap on a chip or anywhere else closes it (that tap lands on the veil, never on the card), and it closes by
 * itself after CLOSE_MS. A press that moves more
 * than DRAG_PX drags the tab instead, up and down its edge, kept MARGIN px inside the screen; dragged past the
 * screen's middle a bar pulses on the other edge, and let go there it snaps over. On the left edge the tray opens
 * to the right and the chips' order mirrors. The tab has touch-action:none and captures its pointer, and the dock
 * keeps its touches to itself, so dragging it doesn't set off the page's own swipe gestures.
 * The place (side, and the tab's middle as a share of the screen's height) is kept in localStorage under PLACE_KEY,
 * shared by every game that uses the dock, so the tab is in the same place on every card; on a screen of another
 * size (turned, a keyboard) it's kept inside it again, and the stored share stays as it was.
 * With prefers-reduced-motion nothing slides, pulses or snaps: every change happens in place.
 * Class names start with kd-; the dock's CSS goes in a <style id="kd-style">, once.
 */
(function () {
  "use strict";
  var g = typeof globalThis !== "undefined" ? globalThis : window;
  if (g.EdgeDock) return;               // another copy got here first: every game uses that one

  var PLACE_KEY = "kd-dock-place";      // {side: "left" | "right", y: the tab's middle / the screen's height}
  var FIRST = { side: "right", y: 1 };  // y 1: as low as MARGIN lets it go, about where a corner chip sits
  var TAB_W = 44, TAB_H = 58;           // the tab's touch target
  var PILL_W = 28;                      // the part of it that's drawn (.kd-pill), on the edge's side
  var MARGIN = 12;                      // kept this far inside the screen's top and bottom
  var DRAG_PX = 8;                      // a press that moves further drags the tab
  var CLOSE_MS = 5000;                  // an open tray closes by itself after this
  var PEEK_MS = 2500;
  var SLIDE_MS = 300;                   // the tray's slide (the CSS's .3s)

  var items = [];                       // the attachments, in tray order
  var seq = 0;
  var listeners = [];
  var ui = null;                        // the dock on the page: {root, veil, rail, tab, pill, tray, hint, dot}, or null
  var place = null;                     // {side, y}: as stored, or FIRST
  var top = 0;                          // the tab's top in px, place.y kept inside the screen
  var state = "closed";                 // "closed", "open" or "peek"
  var peeking = [];                     // the attachments a peek shows
  var peekTimers = [];                  // one per peek() call while the peek is out: it goes in when the last ends
  var timer = 0, tuck = 0;              // the tray's close or peek timer, and the peek's tuck after its slide
  var settling = 0;                     // the timer for "settled", once a slide is done
  var veilHeld = false, veilDrop = 0;   // a tap on the veil is still going: the veil stays until it ends
  var press = null;                     // a finger on the tab: {id, x, y, top, moved, to}
  var dragged = false;                  // a drag just ended: its click is not a tap
  var watch = null;                     // the MutationObserver that notices a slot leaving

  function stillMotion() {
    return !!(g.matchMedia && g.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  function screenH() { return g.innerHeight || document.documentElement.clientHeight || 0; }
  function screenW() { return g.innerWidth || document.documentElement.clientWidth || 0; }
  function el(tag, cls) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    return n;
  }

  // ---- the place ---------------------------------------------------------------------------------
  /** The stored place, or FIRST for none or one that isn't a place. */
  function loadPlace() {
    try {
      var p = JSON.parse(g.localStorage.getItem(PLACE_KEY));
      if (p && (p.side === "left" || p.side === "right") && typeof p.y === "number" && p.y >= 0 && p.y <= 1) {
        return { side: p.side, y: p.y };
      }
    } catch (e) { /* none, damaged, or storage blocked: the first place */ }
    return { side: FIRST.side, y: FIRST.y };
  }
  function savePlace() {
    try { g.localStorage.setItem(PLACE_KEY, JSON.stringify(place)); } catch (e) { /* storage blocked: this page only */ }
  }
  /** Top t kept MARGIN px inside the screen. */
  function clampTop(t) { return Math.max(MARGIN, Math.min(screenH() - MARGIN - TAB_H, t)); }
  /** Put the tab where `place` says, kept inside the screen. */
  function show() {
    top = clampTop(place.y * screenH() - TAB_H / 2);
    ui.rail.style.top = top + "px";
    ui.root.classList.toggle("kd-left", place.side === "left");
    ui.root.classList.toggle("kd-right", place.side !== "left");
  }

  // ---- the dock on the page ------------------------------------------------------------------------
  function build() {
    injectStyle();
    var root = el("div", "kd-dock tappable");
    var rail = el("div", "kd-rail");
    var tab = el("button", "kd-tab");
    tab.type = "button";
    tab.setAttribute("aria-expanded", "false");
    var pill = el("span", "kd-pill"), dot = el("span", "kd-dot");
    dot.hidden = true;
    pill.append(el("span", "kd-coin"), el("span", "kd-grip"), el("span", "kd-grip"), el("span", "kd-grip"), dot);
    tab.append(pill);
    var tray = el("div", "kd-tray");
    tray.setAttribute("role", "group");
    var hint = el("div", "kd-hint");
    hint.hidden = true;
    var veil = el("div", "kd-veil");
    veil.hidden = true;
    rail.append(tab, tray);
    root.append(veil, hint, rail);
    ui = { root: root, veil: veil, rail: rail, tab: tab, pill: pill, tray: tray, hint: hint, dot: dot };
    place = loadPlace();
    show();
    tab.addEventListener("pointerdown", down);
    tab.addEventListener("pointermove", move);
    tab.addEventListener("pointerup", up);
    tab.addEventListener("pointercancel", up);
    tab.addEventListener("click", tap);
    // a tap on the veil closes the tray and is swallowed whole: the veil stays until it ends (its click, or a while
    // after the finger is up), so none of it falls through to the card below
    veil.addEventListener("pointerdown", function (e) {
      e.stopPropagation();
      if (e.cancelable && e.preventDefault) e.preventDefault();
      veilHeld = true;
      clearTimeout(veilDrop);
      close();
    });
    ["pointerup", "pointercancel"].forEach(function (t) {
      veil.addEventListener(t, function (e) {
        e.stopPropagation();
        clearTimeout(veilDrop);
        veilDrop = setTimeout(dropVeil, 500);
      });
    });
    ["mousedown", "mouseup"].forEach(function (t) {
      veil.addEventListener(t, function (e) { e.stopPropagation(); });
    });
    veil.addEventListener("click", function (e) { e.stopPropagation(); dropVeil(); });
    // the page's own gestures (a swipe, a tap on the card) never see a touch on the dock
    ["touchstart", "touchmove", "touchend", "click"].forEach(function (t) {
      root.addEventListener(t, function (e) { e.stopPropagation(); }, { passive: true });
    });
    g.addEventListener("resize", resized);
    if (g.MutationObserver) {
      watch = new g.MutationObserver(function () { prune(); });
      watch.observe(document.body, { childList: true, subtree: true });
    }
    document.body.append(root);
  }
  function teardown() {
    endTray();
    endPress();
    clearTimeout(settling);
    veilHeld = false;
    clearTimeout(veilDrop);
    g.removeEventListener("resize", resized);
    if (watch) watch.disconnect();
    watch = null;
    ui.root.remove();
    ui = null;
  }
  function resized() {
    if (!ui) return;
    var was = top;
    show();
    if (top !== was) changed("move", false);
  }
  /** Detach every attachment whose slot has left the page; `keep`: leave the dock up, even empty (one is coming). */
  function prune(keep) {
    items.slice().forEach(function (a) { if (a.slot && !a.slot.isConnected) detach(a, keep); });
  }
  /** The tray's chips in order, the tab's name from the first, its dot, and hidden while covered. */
  function refresh() {
    items.sort(function (a, b) { return a.order - b.order || a.n - b.n; });
    items.forEach(function (a) { ui.tray.append(a.box); });
    if (items[0].label) {
      ui.tab.setAttribute("aria-label", items[0].label);
      ui.tray.setAttribute("aria-label", items[0].label);
    }
    ui.dot.hidden = !items.some(function (a) { return a.dot; });
    var hide = items.some(function (a) { return a.cover; });
    if (hide !== ui.root.hidden) {
      if (hide) { endTray(); endPress(); }
      ui.root.hidden = hide;
      emit(hide ? "hide" : "show");
    }
  }

  // ---- the tray ----------------------------------------------------------------------------------
  function open() {
    if (!ui || ui.root.hidden) return;
    clearTimeout(timer);
    clearTimeout(tuck);
    peekTimers.forEach(clearTimeout);
    peekTimers = [];
    unpeek();
    state = "open";
    ui.rail.classList.add("kd-out");
    ui.tab.setAttribute("aria-expanded", "true");
    ui.veil.hidden = false;
    timer = setTimeout(close, CLOSE_MS);
    changed("open", true);
  }
  /** The tray back in, from open or a peek; a peek's other chips come back once it's in. */
  function close() {
    if (!ui || state === "closed") return;
    var was = state;
    endTray(true);
    if (was === "peek") {
      var after = stillMotion() ? 0 : SLIDE_MS;
      if (after) tuck = setTimeout(unpeek, after); else unpeek();
    }
    changed("close", true);
  }
  /** Stop the tray's timers and put it in at once; `slide` leaves a peek's look for close() to end. */
  function endTray(slide) {
    clearTimeout(timer);
    clearTimeout(tuck);
    timer = tuck = 0;
    peekTimers.forEach(clearTimeout);
    peekTimers = [];
    if (!ui) return;
    if (!veilHeld) ui.veil.hidden = true;
    state = "closed";
    ui.rail.classList.remove("kd-out");
    ui.tab.setAttribute("aria-expanded", "false");
    if (!slide) unpeek();
  }
  function unpeek() {
    if (!ui) return;
    ui.rail.classList.remove("kd-peek");
    peeking.forEach(function (p) { p.box.classList.remove("kd-peeking"); });
    peeking = [];
  }
  /** Show attachment a's chip in a peek for ms: a new peek, or one already out joined (and kept out at least that
   *  long: each call has its own timer, and the tray goes in when the last of them is up). */
  function peek(a, ms) {
    if (!ui || ui.root.hidden || state === "open" || press) return;
    if (state !== "peek") {
      clearTimeout(tuck);                 // a peek still sliding in: its look ends now, and this one starts
      unpeek();
    }
    if (peeking.indexOf(a) < 0) {
      peeking.push(a);
      a.box.classList.add("kd-peeking");
    }
    var id = setTimeout(function () {
      peekTimers = peekTimers.filter(function (t) { return t !== id; });
      if (!peekTimers.length && state === "peek") close();
    }, ms > 0 ? ms : PEEK_MS);
    peekTimers.push(id);
    if (state !== "peek") {
      ui.rail.classList.add("kd-peek");
      void ui.rail.offsetWidth;           // laid out closed first, so a dock just put on the page still slides
      ui.rail.classList.add("kd-out");
      state = "peek";
    }
    changed("peek", true);
  }
  /** The tap on the veil is over: the veil goes, unless the tray was opened again meanwhile. */
  function dropVeil() {
    veilHeld = false;
    clearTimeout(veilDrop);
    if (ui && state !== "open") ui.veil.hidden = true;
  }

  // ---- the tab: a tap, or a drag -------------------------------------------------------------------
  function tap() {
    if (dragged) { dragged = false; return; }
    if (state === "open") close(); else open();
  }
  function down(e) {
    if (press) endPress();                // a press whose end never came (its capture lost): this one replaces it
    dragged = false;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, top: top, moved: false, to: place.side };
    try { ui.tab.setPointerCapture(e.pointerId); } catch (x) { /* no capture: the drag still works on the tab */ }
  }
  function move(e) {
    if (!press || e.pointerId !== press.id) return;
    var dx = e.clientX - press.x, dy = e.clientY - press.y;
    if (!press.moved) {
      if (Math.sqrt(dx * dx + dy * dy) <= DRAG_PX) return;
      press.moved = true;
      if (state !== "closed") endTray();
      ui.root.classList.add("kd-drag");
    }
    top = clampTop(press.top + dy);
    ui.rail.style.top = top + "px";
    press.to = e.clientX < screenW() / 2 ? "left" : "right";
    // the edge it would snap to, if not its own
    ui.hint.hidden = press.to === place.side;
    ui.hint.className = "kd-hint kd-hint-" + press.to;
    ui.hint.style.top = top + "px";
  }
  /** A finger up (or the page taking it, pointercancel: then the tab stays on its side). */
  function up(e) {
    if (!press || e.pointerId !== press.id) return;
    var p = press;
    endPress();
    if (!p.moved) return;                 // a tap: its click opens or closes the tray
    dragged = true;                       // its click, if one comes, isn't a tap
    setTimeout(function () { dragged = false; }, 400);
    var side = e.type === "pointercancel" ? place.side : p.to;
    var snap = side !== place.side;
    place = { side: side, y: (top + TAB_H / 2) / (screenH() || 1) };
    place.y = Math.max(0, Math.min(1, place.y));
    savePlace();
    show();
    if (snap && !stillMotion()) {
      var cls = "kd-snap-" + side;
      ui.rail.classList.add(cls);
      setTimeout(function () { if (ui) ui.rail.classList.remove(cls); }, SLIDE_MS + 50);
    }
    changed("move", snap);
  }
  function endPress() {
    press = null;
    if (!ui) return;
    ui.root.classList.remove("kd-drag");
    ui.hint.hidden = true;
  }

  // ---- attachments ---------------------------------------------------------------------------------
  /** Take attachment a out, and its listeners; the dock goes once it's empty, unless `keep`. */
  function detach(a, keep) {
    var i = items.indexOf(a);
    if (i < 0) return;
    items.splice(i, 1);
    listeners = listeners.filter(function (l) { return l.a !== a; });
    var p = peeking.indexOf(a);
    if (p >= 0) {
      peeking.splice(p, 1);               // its timers stay: the peek's end doesn't move
      if (!peeking.length) close();
    }
    a.box.remove();
    a.dead = true;
    if (items.length) refresh(); else if (!keep) teardown();
    // the others still out, the tray narrower (not once the peek has closed and is only sliding in)
    if (p >= 0 && peeking.length && ui && state === "peek") changed("peek", true);
  }
  /** The drawn part of the tab where it will be once the tray's slide is done (see where()). The rail is the tab and
   *  the tray side by side, against the edge: closed, only the tab is on the screen; out, all of it, offsetWidth
   *  wide (offsetWidth leaves the slide's transform out). The pill is the tab's edge side. */
  function pillRect() {
    if (!ui) return null;
    var w = state !== "closed" ? ui.rail.offsetWidth || TAB_W : TAB_W, left;
    if (place.side === "left") left = w - TAB_W;                  // the tab at the rail's inner end, pill first
    else left = screenW() - w + TAB_W - PILL_W;                   // the tab at the rail's inner end, pill last
    return { left: left, top: top, right: left + PILL_W, bottom: top + TAB_H, width: PILL_W, height: TAB_H };
  }
  function where() {
    return { side: place ? place.side : FIRST.side, top: top, open: !!ui && state !== "closed",
      shown: !!ui && !ui.root.hidden, rect: pillRect() };
  }
  /** Tell the listeners about change `type`, then "settled" once its slide (if `slides`) is done. */
  function changed(type, slides) {
    emit(type);
    clearTimeout(settling);
    if (slides && !stillMotion()) settling = setTimeout(function () { emit("settled"); }, SLIDE_MS);
    else emit("settled");
  }
  function emit(type) {
    var w = where();
    listeners.slice().forEach(function (l) {
      try { l.fn(type, w); } catch (e) { /* one game's listener never stops the others' */ }
    });
  }
  function attach(o) {
    o = o || {};
    if (typeof o.id !== "string" || !o.id) throw new TypeError("EdgeDock.attach: an id is required");
    prune(true);
    items.slice().forEach(function (a) { if (a.id === o.id) detach(a, true); });
    if (ui && !ui.root.isConnected) teardown();    // the page took the dock away (its body rewritten): a new one
    if (!ui) build();
    var a = { id: o.id, order: typeof o.order === "number" ? o.order : 0, n: seq++, label: o.label || "",
      slot: o.slot || null, dot: false, cover: false, dead: false, box: el("div", "kd-item") };
    if (o.chip) {
      a.box.append(o.chip);
      // a tap on the chip opens its game (the game's own listener) and closes the tray; on the chip itself, so a
      // listener of the game's that stops the click going on doesn't stop this
      o.chip.addEventListener("click", function () { if (!a.dead) close(); });
    }
    items.push(a);
    refresh();
    return {
      el: a.box,
      get tab() { return ui ? ui.tab : null; },
      peek: function (ms) { if (!a.dead) peek(a, ms); },
      notify: function (on) { if (a.dead) return; a.dot = !!on; refresh(); },
      close: function () { if (!a.dead) close(); },
      cover: function (on) { if (a.dead) return; a.cover = !!on; refresh(); },
      detach: function () { detach(a); },
      where: where,
      on: function (fn) {
        var l = { a: a, fn: fn };
        if (!a.dead) listeners.push(l);
        return function () { listeners = listeners.filter(function (x) { return x !== l; }); };
      }
    };
  }
  function reset() {
    place = { side: FIRST.side, y: FIRST.y };
    savePlace();
    if (!ui) return;
    show();
    changed("move", false);
  }

  // ---- style -------------------------------------------------------------------------------------
  function injectStyle() {
    if (document.getElementById("kd-style")) return;
    var st = el("style");
    st.id = "kd-style";
    st.textContent = CSS;
    document.head.append(st);
  }
  var CSS = [
    ".kd-dock{--kd-line:#d6d3ce;--kd-accent:#e8a317;font-size:16px;line-height:1.2}",
    ".kd-dock[hidden],.kd-dock [hidden]{display:none!important}",
    // while the tray is open: clear, over the whole page and under the tab and tray, to catch the tap that closes it
    ".kd-veil{position:fixed;left:0;top:0;right:0;bottom:0;z-index:8999;background:transparent;touch-action:none;",
    "-webkit-tap-highlight-color:transparent}",
    // the tab and the tray side by side, on the edge; closed, only the tab is on the screen. Open, they are one
    // shape: one shadow around what's drawn of both (drop-shadow, not box-shadow: the tab's clear part casts none)
    ".kd-rail{position:fixed;z-index:9000;display:flex;align-items:center;height:58px;",
    "filter:drop-shadow(0 2px 4px rgba(0,0,0,.16));transition:transform .3s cubic-bezier(.2,.9,.3,1.08)}",
    ".kd-right .kd-rail{right:0;flex-direction:row;transform:translateX(calc(100% - 44px))}",
    ".kd-left .kd-rail{left:0;flex-direction:row-reverse;transform:translateX(calc(-100% + 44px))}",
    ".kd-rail.kd-out{transform:none}",
    ".kd-drag .kd-rail{transition:none}",
    // AnkiDroid styles a <button> of its own: every part of the box pinned
    ".kd-tab{flex:none;display:flex;align-items:stretch;width:44px;height:58px;margin:0;padding:0;border:0;",
    "box-sizing:border-box;-webkit-appearance:none;appearance:none;background:none;box-shadow:none;min-width:0;",
    "min-height:0;font:inherit;color:inherit;cursor:grab;touch-action:none;-webkit-user-select:none;user-select:none;",
    "-webkit-tap-highlight-color:transparent}",
    ".kd-right .kd-tab{justify-content:flex-end}.kd-left .kd-tab{justify-content:flex-start}",
    ".kd-drag .kd-tab{cursor:grabbing}",
    ".kd-tab:focus-visible{outline:none}.kd-tab:focus-visible .kd-pill{outline:3px solid var(--kd-accent);outline-offset:-3px}",
    // the drawn part: 28 px, white with a thin line and a soft shadow, a coin and three grip lines; a little
    // see-through while it waits
    ".kd-pill{position:relative;box-sizing:border-box;width:28px;height:58px;display:flex;flex-direction:column;",
    "align-items:center;justify-content:center;gap:3px;background:#fff;border:1px solid var(--kd-line);",
    "opacity:.8;transition:opacity .2s}",
    ".kd-right .kd-pill{border-right:0;border-radius:10px 0 0 10px}",
    ".kd-left .kd-pill{border-left:0;border-radius:0 10px 10px 0}",
    ".kd-out .kd-pill,.kd-drag .kd-pill,.kd-tab:active .kd-pill{opacity:1}",
    ".kd-coin{width:12px;height:12px;margin-bottom:3px;border-radius:50%;",
    "background:radial-gradient(circle at 35% 30%,#fff3b8 0 18%,#f3b72f 19% 62%,#a86c0c 63%)}",
    ".kd-grip{width:12px;height:2px;border-radius:1px;background:#b9b5ae}",
    ".kd-dot{position:absolute;top:3px;width:8px;height:8px;border-radius:50%;background:#e5533d;",
    "box-shadow:0 0 0 2px #fff}",
    ".kd-right .kd-dot{left:4px}.kd-left .kd-dot{right:4px}",
    // the tray: the chips in their own looks, the first next to the tab; mirrored on the left edge. It carries on
    // from the tab, as tall, lined above and below only (open at the edge, and where it meets the tab)
    // closed, off the screen and out of reach (focus, screen readers) too, once its slide in is done
    ".kd-tray{display:flex;align-items:center;gap:8px;box-sizing:border-box;height:58px;padding:0 10px;",
    "background:#fff;border:1px solid var(--kd-line);border-left:0;border-right:0;border-radius:0;",
    "visibility:hidden;transition:visibility 0s linear .3s}",
    ".kd-out .kd-tray{visibility:visible;transition-delay:0s}",
    ".kd-right .kd-tray{flex-direction:row}",
    ".kd-left .kd-tray{flex-direction:row-reverse}",
    ".kd-item{flex:none;display:flex}",
    ".kd-item>*{position:relative!important;left:auto!important;right:auto!important;top:auto!important;",
    "bottom:auto!important;margin:0!important;z-index:auto!important}",
    ".kd-peek .kd-item:not(.kd-peeking){display:none}",            // a peek shows the peeking chips only
    // dragged past the middle: a bar pulses on the edge the tab will snap to
    ".kd-hint{position:fixed;z-index:9000;width:6px;height:58px;background:var(--kd-accent);",
    "box-shadow:0 0 10px var(--kd-accent);animation:kd-pulse .8s ease-in-out infinite alternate}",
    ".kd-hint-left{left:0;border-radius:0 3px 3px 0}.kd-hint-right{right:0;border-radius:3px 0 0 3px}",
    "@keyframes kd-pulse{from{opacity:.35}to{opacity:1}}",
    // snapped over: in from beyond the new edge
    ".kd-snap-right{animation:kd-in-right .3s cubic-bezier(.2,.9,.3,1.08)}",
    ".kd-snap-left{animation:kd-in-left .3s cubic-bezier(.2,.9,.3,1.08)}",
    "@keyframes kd-in-right{from{transform:translateX(100%)}}",
    "@keyframes kd-in-left{from{transform:translateX(-100%)}}",
    "@media (prefers-reduced-motion:reduce){.kd-rail,.kd-pill,.kd-tray{transition:none}",
    ".kd-hint,.kd-snap-right,.kd-snap-left{animation:none}}"
  ].join("");

  g.EdgeDock = { version: 1, attach: attach, reset: reset };
})();
