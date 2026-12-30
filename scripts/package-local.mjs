import { build } from "esbuild";
import { copyFile, cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Each build gets a fresh directory so that an older launcher's database
// and local configuration are never overwritten or included in a release.
const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "outputs");
await mkdir(output, { recursive: true });
const folder = join(await mkdtemp(join(output, "portable-")), "Kite");
await mkdir(join(folder, "server"), { recursive: true });
await build({
  absWorkingDir: root,
  entryPoints: ["server/index.ts"],
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  external: ["vite"], // Vite is dynamically imported only by the source dev server.
  outfile: join(folder, "server/index.mjs"),
  legalComments: "inline",
});
await cp(join(root, "dist"), join(folder, "dist"), { recursive: true });
await copyFile(join(root, ".env.example"), join(folder, ".env.example"));
await copyFile(join(root, "scripts/portable.md"), join(folder, "README.md"));
await copyFile(join(root, "examples/reading.csv"), join(folder, "reading.csv"));
const launcher = await readFile(join(root, "scripts/portable.cmd"), "utf8");
await writeFile(join(folder, "start-kite.cmd"), launcher.replace(/\r?\n/g, "\r\n"));
console.log("Portable Kite:", relative(root, folder));
