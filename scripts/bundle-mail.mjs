import { mkdir, rm, cp } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const outDir = path.join(root, "mail-build");

if (existsSync(outDir)) {
  await rm(outDir, { recursive: true, force: true });
}
await mkdir(outDir, { recursive: true });

const toCopy = [
  "index.html",
  "styles.css",
  "game.js",
  "game-config.js",
  "mailru-bridge.js",
  "mailru-ads-entry.js",
];

for (const file of toCopy) {
  await cp(path.join(root, file), path.join(outDir, file));
}

console.log(`\nMail.ru: mail-build prepared\n- ${outDir}\n`);
