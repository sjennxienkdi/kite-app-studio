// Rebuild the gallery thumbnail with the same geometry, shading and joints
// used by the exported HTML. No browser, CDN or model call is involved.
import { deflateSync, crc32 } from "node:zlib";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { keyboard, lamp, rocket, simpleScene } from "../lib/agent/scene";
import type { Scene } from "../lib/domain/scene";
const mesh = readFileSync(new URL("../lib/renderer/runtime/mesh.js", import.meta.url), "utf8");
const { kit, frame } = new Function(
  mesh + "\nconst kit=makeMeshKit();return {kit,frame:createViewport(kit)}",
)();
const u32 = (v: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(v);
  return b;
};
function chunk(name: string, data: Buffer) {
  const bytes = Buffer.concat([Buffer.from(name), data]);
  return Buffer.concat([u32(data.length), bytes, u32(crc32(bytes))]);
}
export function render(
  scene: Scene,
  yaw: number,
  pitch: number,
  zoom: number,
  width = 900,
  height = 570,
) {
  const parts = kit.pose(scene.objects, scene.joints, {});
  const pixels = new Uint8ClampedArray(width * height * 16);
  frame(parts, kit.bounds(parts), { yaw, pitch, zoom }, width * 2, height * 2, pixels, -1, {
    light: true,
    brightness: 97,
  });
  const rows = Buffer.alloc(height * (width * 4 + 1));
  // Downsample 2x2 using premultiplied alpha to avoid fringes at the edges.
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const offset = y * (width * 4 + 1) + x * 4 + 1;
      let covered = 0;
      const sums = [0, 0, 0];
      for (const i of [0, 1, width * 2, width * 2 + 1]) {
        const index = ((y * 2 * width + x) * 2 + i) * 4;
        if (!pixels[index + 3]) continue;
        covered++;
        for (let c = 0; c < 3; c++) sums[c] += pixels[index + c];
      }
      if (!covered) continue;
      for (let c = 0; c < 3; c++) rows[offset + c] = Math.round(sums[c] / covered);
      rows[offset + 3] = Math.round((255 * covered) / 4);
    }
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", Buffer.concat([u32(width), u32(height), Buffer.from([8, 6, 0, 0, 0])])),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
writeFileSync("public/art/keyset.png", render(keyboard(), -22, 48, 1.72));
if (process.argv.includes("--examples")) {
  mkdirSync("outputs/models", { recursive: true });
  writeFileSync("outputs/models/lamp.png", render(lamp(), 24, 16, 1.13, 520, 520));
  writeFileSync("outputs/models/rocket.png", render(rocket(), 29, 13, 1, 520, 520));
  writeFileSync("outputs/models/basic.png", render(simpleScene(), 24, 16, 1, 520, 520));
  writeFileSync("outputs/models/keyboard.png", render(keyboard(), 18, 51, 1.12, 520, 520));
}
