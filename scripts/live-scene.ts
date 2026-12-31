// Explicit live test. Only synthetic data is sent to the configured service.
// The resulting scene is structured data, never evaluated as a script.
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { loadEnvironment, providerFromEnv } from "../server/config";
import { askProvider } from "../server/agent/provider";
import { generateScene } from "../lib/agent/modelScene";
import { parseReview } from "../lib/agent/review";
import { checkHTML } from "../lib/agent/code";
import { buildHTML, modules, type ModuleSource } from "../lib/renderer/build";
import type { Blueprint } from "../lib/domain/blueprint";
import type { ModelRequest } from "../lib/domain/protocol";
const files = Object.fromEntries(
  modules.map((name) => [
    name,
    {
      js: readFileSync(new URL("../lib/renderer/runtime/" + name + ".js", import.meta.url), "utf8"),
      css: readFileSync(new URL("../lib/renderer/runtime/" + name + ".css", import.meta.url), "utf8"),
    },
  ]),
) as ModuleSource;
loadEnvironment();
const provider = providerFromEnv();
if (!provider) throw Error("请先在本机配置模型服务。");
const model = provider.model;
const signal = AbortSignal.timeout(260000);
async function request(req: ModelRequest) {
  let text = "";
  const start = Date.now();
  for await (const delta of askProvider(provider!, req, signal)) text += delta;
  console.log(
    req.task,
    req.diagnostic ? "retry" : req.previous ? "followup" : "initial",
    Date.now() - start,
    "ms",
    text.length,
    "characters",
  );
  return text;
}
async function create(prompt: string, previous?: Blueprint) {
  const result = await generateScene({
    prompt,
    previous,
    style: "auto",
    signal,
    model,
    request,
    async inspect(scene) {
      checkHTML(buildHTML(scene.plan, files));
    },
  });
  assert.ok(result?.plan.sections[0].scene, "需要返回参数化几何体。");
  const { objects, joints } = result.plan.sections[0].scene;
  console.log("parts", objects.length, "joints", joints.length);
  return result.plan;
}
if (process.argv.includes("--review")) {
  const source =
    '<!doctype html><html><body><button id="save">保存</button><span id="amount"></span><script>const total=0; document.getElementById("save").onclick=()=>{total+=1;document.getElementById("amount").textContent=total};</script></body></html>';
  const raw = await request({
    model,
    task: "review",
    prompt: "检查按钮点击后为什么没有更新计数，只读分析。",
    style: "auto",
    previous: source,
  });
  const report = parseReview(raw, source);
  assert.ok(report.findings.some((f) => f.evidence.includes("total")));
  console.log("verified findings", report.findings.length);
} else {
  const first = await create(
    "做一个参数化 3D 桌面望远镜，有底座、支架、镜筒、镜片、调焦环。镜筒有可调的俯仰关节，蓝灰配色，导出 OBJ。",
  );
  const origin = first.sections[0].scene!;
  assert.ok(origin.joints.length > 0 && origin.objects.length >= 5);
  const next = await create(
    "只把镜筒外壳改为 #124A87，并增加一圈新的金色调焦环，保留其余部件编号、尺寸与关节。",
    first,
  );
  const changed = next.sections[0].scene!;
  assert.ok(changed.objects.some((o) => o.color.toLowerCase() === "#124a87"));
  assert.ok(
    changed.objects.length > origin.objects.length &&
      origin.objects.every((o) => changed.objects.some((n) => n.id === o.id)),
  );
  assert.equal(changed.joints.length, origin.joints.length);
  console.log("verified localized updates");
}
