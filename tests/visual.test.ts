import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import {
  applyVisualRules,
  mergeRules,
  rulesCSS,
  visualRuleSchema,
  type VisualRule,
} from "../lib/domain/visual";
import { revisionSchema } from "../lib/domain/protocol";
import { planApp } from "../lib/agent/planner";
import { buildHTML, modules, type ModuleSource } from "../lib/renderer/build";
import { checkHTML } from "../lib/agent/code";
const target = "body>div#root>main.page.tasks>header>div>h1";
const heading: VisualRule = { path: target, props: { color: "#336699", fontSize: 32 } };
const second: VisualRule = {
  path: "body>section>button.primary:nth-of-type(2)",
  props: { borderRadius: 12, textAlign: "left", fontWeight: "600" },
};
test("the imported style format accepts only bounded local layout and color properties", () => {
  assert.equal(visualRuleSchema.safeParse(second).success, true);
  for (const invalid of [
    { ...heading, path: "*" },
    { ...heading, path: "body>input[value]" },
    { ...heading, path: "body>div::before" },
    { ...heading, path: "body>main>h1,body>div" },
    { ...heading, path: "body>div\nmain" },
    { ...heading, props: { fontSize: 0 } },
    { ...heading, props: { borderRadius: 1000 } },
    { ...heading, props: { background: "transparent" } },
    { ...heading, props: { color: "var(--other)" } },
  ])
    assert.equal(visualRuleSchema.safeParse(invalid).success, false);
  const css = rulesCSS([heading, second]);
  assert.match(css, /font-size:32px!important/);
  assert.match(css, /border-radius:12px!important/);
  assert.match(css, /font-weight:600!important/);
});
test("merging style edits is immutable, scoped, and capped", () => {
  const changes = mergeRules([heading, second], [{ path: target, props: { color: "#115533" } }]);
  assert.deepEqual(changes, [second, { path: target, props: { color: "#115533", fontSize: 32 } }]);
  assert.equal(heading.props.color, "#336699");
  assert.throws(
    () =>
      mergeRules(
        [],
        Array.from({ length: 101 }, (_, i) => ({
          path: "body>main>p:nth-of-type(" + (i + 1) + ")",
          props: heading.props,
        })),
      ),
    /100/,
  );
});
test("visual edits preserve the app mode after a follow-up, in the schema, and through compilation", () => {
  const original = planApp({ prompt: "今天的待办清单", style: "auto", scores: {} }).plan;
  const edited = applyVisualRules({ type: "app", plan: original }, [heading]);
  assert.equal(edited.type, "app");
  assert.equal(original.localStyles, undefined);
  const updated = planApp({
    prompt: "换成深色模式",
    style: "auto",
    scores: {},
    previous: edited.plan,
  }).plan;
  assert.deepEqual(updated.localStyles, [heading]);
  const parsed = revisionSchema.parse({
    id: crypto.randomUUID(),
    created: 2,
    request: "调整主标题",
    summary: "完成",
    engine: "design",
    output: { type: "app", plan: updated },
  });
  assert.deepEqual(parsed.output, { type: "app", plan: updated });
  const runtime = (name: string) =>
    readFileSync(new URL("../lib/renderer/runtime/" + name, import.meta.url), "utf8");
  const files = Object.fromEntries(
    modules.map((n) => [n, { js: runtime(n + ".js"), css: runtime(n + ".css") }]),
  ) as ModuleSource;
  const html = buildHTML(updated, files);
  assert.ok(html.includes(rulesCSS([heading])));
  assert.ok(!html.includes("Loaded into a disposable preview exclusively for visual editing"));
  assert.ok(!html.includes("data-kite-visual"));
  checkHTML(html);
});
test("a local edit changes the CSS in a custom document without replacing script, data or markup", () => {
  for (const head of ["<head><title>工具</title></head>", ""]) {
    const body =
      '<body><section><button>第一个</button><button class="primary">第二个</button></section><script>const value=1</script></body>';
    const html = "<!doctype html><html>" + head + body + "</html>";
    const output = applyVisualRules({ type: "code", html }, [second]);
    assert.equal(output.type, "code");
    assert.ok(output.html.includes(body));
    checkHTML(output.html);
    const doc = new JSDOM(output.html).window.document;
    assert.equal(doc.querySelector(second.path)?.textContent, "第二个");
    assert.equal(doc.querySelector("style")?.textContent?.trim(), rulesCSS([second]));
    doc.defaultView?.close();
  }
});

import { applyCopy, textResolver } from "../lib/domain/visualText";

test("copy edits use real HTML text positions, escape markup, and preserve similar script strings", () => {
  const html =
    '<html><head><title>Coffee</title><script>const s="<h1>Coffee</h1>"</script></head><body><main><h1>Coffee</h1><button>Test</button><button>Test</button></main></body></html>';
  const base = { type: "code" as const, html };
  const a = { path: "body>main>h1", tag: "h1", literal: "Coffee" };
  const b = { path: "body>main>button:nth-of-type(2)", tag: "button", literal: "Test" };
  const result = applyCopy(base, [
    { element: b, text: "继续" },
    { element: a, text: "晨光 & <咖啡>" },
  ]);
  assert.equal(result.type, "code");
  assert.ok(
    result.html.includes("<h1>晨光 &amp; &lt;咖啡&gt;</h1><button>Test</button><button>继续</button>"),
  );
  assert.ok(result.html.includes('const s="<h1>Coffee</h1>"'));
  assert.ok(!textResolver(base)({ ...b, path: "body>main>button" }));
  assert.ok(!textResolver(base)({ ...a, literal: "实时渲染文字" }));
  assert.throws(() => applyCopy(base, [{ element: b, text: "   " }]), /为空/);
  checkHTML(result.html);
});

test("editing a blueprint heading updates its title while keeping its structure and runtime keys", () => {
  const plan = planApp({ prompt: "生成一个待办清单", style: "auto", scores: {} }).plan;
  const page = plan.sections[0];
  const base = { type: "app" as const, plan };
  const change = { element: { path: target, tag: "h1", literal: page.title }, text: "假日计划" };
  const result = applyCopy(base, [change]);
  assert.equal(result.type, "app");
  assert.equal(result.plan.name, "假日计划");
  assert.equal(result.plan.sections[0].title, "假日计划");
  assert.equal(result.plan.sections[0].id, page.id);
  assert.notEqual(page.title, "假日计划");
  assert.ok(!textResolver(base)({ ...change.element, tag: "span" }));
});
