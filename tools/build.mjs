/**
 * Builds the page into frontend/dist: one HTML file that holds its styles and its script, so one
 * answer brings everything the first screen needs, and a deploy can never mix two versions.
 * Pictures go into a folder named after their content, so browsers may keep them for good.
 */

import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { build } from "esbuild";
import { stage } from "../frontend/js/stage.js";

const source = new URL("../frontend/", import.meta.url);
const target = new URL("dist/", source);
const read = (name) => readFileSync(new URL(name, source));

const pictures = readdirSync(new URL("img/", source)).sort();
const content = createHash("sha256");
for (const name of pictures) content.update(name).update(read(`img/${name}`));
const folder = `img/${content.digest("hex").slice(0, 8)}/`;

/** Leaves out the indents of the markup in stage.js, which is within strings, where nothing else would. */
const unindented = {
  name: "unindented",
  setup({ onLoad }) {
    onLoad({ filter: /stage\.js$/ }, ({ path }) => ({
      contents: readFileSync(path, "utf8").replace(/\n\s+/g, "\n"),
    }));
  },
};

async function bundle(name) {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL(name, source))],
    bundle: true,
    minify: true,
    write: false,
    charset: "utf8",
    format: "iife",
    target: ["chrome111", "safari16.4", "firefox114"],
    external: ["/img/*"],
    jsx: "automatic",
    jsxImportSource: "preact",
    plugins: [unindented],
  });
  return outputFiles[0].text.trim();
}

/** Leaves out comments, and the line breaks and indents between elements. */
const tight = (html) =>
  html.replace(/<!--[^]*?-->/g, "").replace(/\s*\n\s*/g, " ").replaceAll("> <", "><").trim();

const parts = {
  styles: await bundle("styles.css"),
  early: await bundle("early.js"),
  script: await bundle("app.jsx"),
};
/** Pictures are named by what they contain wherever they are used. */
const named = (text) => text.replaceAll("/img/", `/${folder}`);

const page = named(tight(read("index.html").toString().replace("<!-- stage -->", () => stage()))
  .replace(/\/\* (\w+) \*\//g, (_slot, name) => parts[name]));

rmSync(target, { recursive: true, force: true });
mkdirSync(new URL(folder, target), { recursive: true });
for (const name of pictures) cpSync(new URL(`img/${name}`, source), new URL(folder + name, target));

const data = Buffer.from(page);
const packed = brotliCompressSync(data, {
  params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length },
});
writeFileSync(new URL("sw.js", target), named(await bundle("sw.js")));
writeFileSync(new URL("manifest.webmanifest", target), named(read("manifest.webmanifest").toString()));
writeFileSync(new URL("index.html", target), data);
writeFileSync(new URL("index.html.br", target), packed);
writeFileSync(new URL("index.html.gz", target), gzipSync(data, { level: 9 }));
console.log(`index.html  ${(data.length / 1024).toFixed(1)} KB, sent as ${(packed.length / 1024).toFixed(1)} KB`);
