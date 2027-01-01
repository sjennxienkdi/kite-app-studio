import { build } from "esbuild";
import { fileURLToPath } from "node:url";

export function bundleServer(outfile) {
  return build({
    absWorkingDir: fileURLToPath(new URL("../", import.meta.url)),
    entryPoints: ["server/index.ts"],
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    // Only the source dev server imports Vite.
    external: ["vite"],
    outfile,
    legalComments: "inline",
  });
}
