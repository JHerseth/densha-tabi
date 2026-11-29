// Write media/_densha.js (or the path given), the installed file (run by build.sh): a one-line header, dock.js (the
// shared edge dock, a byte-for-byte copy of Kanpeki Garden's; see DESIGN.md), then densha.js. The dock comes first
// so that window.EdgeDock is there when the game mounts. The header repeats the DT_VERSION stamp: the desktop add-on
// and apkg_version.py look for it in the file's first 8 KB, and dock.js alone is bigger than that. Everything that
// stamps a release (release.sh, anki_setup.py) replaces both.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const HEADER =
  '/* でんしゃ たび (Train Trip): the edge dock (dock.js), then the game (densha.js). var DT_VERSION = "dev"; */\n';

/** _densha.js's text, from the files as they are now. */
function bundle() {
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
  return HEADER + read("dock.js") + "\n" + read("densha.js");
}
module.exports = { bundle, HEADER };

if (require.main === module) {
  const out = process.argv[2] || path.join(root, "media", "_densha.js");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, bundle());
}
