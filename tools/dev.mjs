/** Builds the page, and again whenever a source changes. What a build writes is no source. */

import { spawnSync } from "node:child_process";
import { watch } from "node:fs";
import { fileURLToPath } from "node:url";

const pathOf = (name) => fileURLToPath(new URL(name, import.meta.url));
const build = () => spawnSync(process.execPath, [pathOf("build.mjs")], { stdio: "inherit" });

let timer;
/** Saving a file tells of several changes at once. */
const buildSoon = () => {
  clearTimeout(timer);
  timer = setTimeout(build, 100);
};

build();
watch(pathOf("../frontend"), { recursive: true }, (_change, name) => {
  // Replacing `dist` also counts as a change of the folder it is in, which goes by its own name.
  if (name && !/^(frontend$|dist($|[\\/]))/.test(name)) buildSoon();
});
watch(pathOf("build.mjs"), buildSoon);
