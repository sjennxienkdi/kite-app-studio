import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lamp, composeScene, keyboard, rocket, simpleScene, wantsScene } from "../lib/agent/scene";
import { generateScene, sceneRoute } from "../lib/agent/modelScene";
import { sceneSchema, shapeTypes, type Vec3, type Part } from "../lib/domain/scene";
import { makeSection } from "../lib/agent/catalog";
import { buildHTML, modules, type ModuleSource } from "../lib/renderer/build";
import type { Blueprint } from "../lib/domain/blueprint";

const meshSource = readFileSync(new URL("../lib/renderer/runtime/mesh.js", import.meta.url), "utf8");

test("parameterized scenes validate joints and preserve local edits", () => {
  const original = lamp();
  const section = makeSection("scene3d");
  section.scene = original;
  const plan: Blueprint = {
    schema: 1,
    name: "弧光",
    accent: "#3b6eea",
    look: "dark",
    sections: [section],
  };
  const changed = composeScene(
    JSON.stringify({ edits: [{ id: "shade", color: "#4b80ed" }], title: "弧光蓝" }),
    "auto",
    plan,
  );
  assert.ok(changed);
  assert.equal(changed.plan.sections[0].scene?.objects.find((x) => x.id === "shade")?.color, "#4b80ed");
  assert.equal(changed.plan.sections[0].scene?.joints.length, 2);
  assert.doesNotThrow(() => sceneSchema.parse(changed.plan.sections[0].scene));
});

test("preview and exports share the same triangle mesh", () => {
  const getKit = new Function(meshSource + "\nreturn makeMeshKit;")() as () => {
    pose: Function;
    obj: Function;
    stl: Function;
    glb: Function;
  };
  const kit = getKit();
  const scene = lamp();
  const meshes = kit.pose(scene.objects, scene.joints, { 灯臂角度: 20, 灯罩俯仰: 10 });
  const obj = kit.obj(meshes) as string;
  const stl = kit.stl(meshes) as ArrayBuffer;
  const glb = kit.glb(meshes) as ArrayBuffer;
  const vertices = obj.split("\n").filter((line) => line.startsWith("v "));
  const faces = obj.split("\n").filter((line) => line.startsWith("f "));
  assert.ok(vertices.length > 100);
  assert.ok(faces.length > 100);
  assert.ok(
    faces.every((line) =>
      line
        .slice(2)
        .split(" ")
        .every((value) => Number(value) > 0 && Number(value) <= vertices.length),
    ),
  );
  assert.equal(stl.byteLength, 84 + faces.length * 50);
  const glbView = new DataView(glb);
  assert.equal(glbView.getUint32(0, true), 0x46546c67);
  assert.equal(glbView.getUint32(4, true), 2);
  assert.equal(glbView.getUint32(8, true), glb.byteLength);
  const jsonLength = glbView.getUint32(12, true);
  assert.equal(glbView.getUint32(16, true), 0x4e4f534a);
  const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, jsonLength)));
  assert.equal(gltf.asset.version, "2.0");
  assert.ok(gltf.meshes.length >= 1);
  assert.ok(gltf.materials.length >= 1);
  assert.ok(gltf.buffers[0].byteLength > 0);
  assert.ok(gltf.materials.some((m: { pbrMetallicRoughness?: unknown }) => m.pbrMetallicRoughness));
  for (const accessor of gltf.accessors) {
    const view = gltf.bufferViews[accessor.bufferView];
    assert.ok(view.byteOffset % 4 === 0);
    assert.ok(view.byteOffset + view.byteLength <= gltf.buffers[0].byteLength);
    assert.ok(accessor.count > 0);
  }
});

test("scene documents include the local mesh runtime and no CDN", () => {
  const files = Object.fromEntries(
    modules.map((name) => [
      name,
      {
        js: readFileSync(new URL("../lib/renderer/runtime/" + name + ".js", import.meta.url), "utf8"),
        css: readFileSync(new URL("../lib/renderer/runtime/" + name + ".css", import.meta.url), "utf8"),
      },
    ]),
  ) as ModuleSource;
  const plan: Blueprint = {
    schema: 1,
    name: "场景",
    accent: "#3b6eea",
    look: "dark",
    sections: [makeSection("scene3d")],
  };
  const html = buildHTML(plan, files);
  assert.match(html, /function makeMeshKit/);
  assert.doesNotMatch(html, /unpkg|jsdelivr|three\.js/i);
});

type Mesh = {
  object: Part;
  label?: string;
  print?: { center: Vec3; uv: (number[] | null)[] };
  vertices: Vec3[];
  faces: Vec3[];
  slot: number;
  center: Vec3;
  faceNormals: Vec3[];
};
const geometry = new Function(
  meshSource + "\nconst k=makeMeshKit();return {...k,frame:createViewport(k)}",
)() as {
  pose: (
    parts: Part[],
    joints?: ReturnType<typeof lamp>["joints"],
    angles?: Record<string, number>,
    brightness?: number,
  ) => Mesh[];
  bounds: (m: Mesh[]) => unknown;
  obj: (m: Mesh[]) => string;
  stl: (m: Mesh[]) => ArrayBuffer;
  glb: (m: Mesh[]) => ArrayBuffer;
  frame: (
    m: Mesh[],
    bounds: unknown,
    camera: { pitch: number; yaw: number; zoom: number },
    width: number,
    height: number,
    pixels: Uint8ClampedArray,
    selected: number,
    options: object,
  ) => { ids: Uint8Array; lightColors: Map<Mesh, number[]>; project: (v: Vec3) => Vec3 };
};

test("all eight solids have a closed, consistently oriented mesh and positive volume", () => {
  for (const type of shapeTypes) {
    const p: Part = {
      ...simpleScene().objects[0],
      type,
      size: [1.1, 1.2, 1.5],
      rotation: [12, 23, 50],
      position: [1, -1, 2],
      ratio: 0.95,
    };
    const m = geometry.pose([p])[0];
    const edges = new Map<string, number>();
    let volume = 0;
    for (const [a, b, c] of m.faces) {
      for (const [u, v] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        const key = u + "-" + v;
        assert.notEqual(u, v, type);
        assert.ok(!edges.has(key), "duplicate oriented edge " + key + " in " + type);
        edges.set(key, 1);
      }
      const [[x, y, z], [l, h, r], [u, v, w]] = [a, b, c].map((i) => m.vertices[i]);
      const cross = [
        (h - y) * (w - z) - (r - z) * (v - y),
        (r - z) * (u - x) - (l - x) * (w - z),
        (l - x) * (v - y) - (h - y) * (u - x),
      ];
      assert.ok(Math.hypot(...cross) > 1e-9, "degenerate face in " + type);
      volume += (x * cross[0] + y * cross[1] + z * cross[2]) / 6;
    }
    for (const key of edges.keys())
      assert.ok(edges.has(key.split("-").reverse().join("-")), type + " open seam");
    assert.ok(volume > 0, type + " wound inwards");
  }
});

test("the depth buffer selects the nearest object independently of draw order and orientation", () => {
  const part = simpleScene().objects[0],
    pair: Part[] = [
      { ...part, position: [0, 0, -0.5] },
      { ...part, id: "other", position: [0, 0, 0.5] },
    ];
  for (const [order, yaw, want] of [
    [pair, 0, 2],
    [[...pair].reverse(), 0, 1],
    [pair, 180, 1],
  ] as const) {
    const meshes = geometry.pose([...order]);
    const pixels = new Uint8ClampedArray(200 * 160 * 4);
    const result = geometry.frame(
      meshes,
      geometry.bounds(meshes),
      { yaw, pitch: 0, zoom: 1 },
      200,
      160,
      pixels,
      -1,
      {},
    );
    assert.equal(result.ids[80 * 200 + 100], want);
    assert.equal(result.ids[0], 0);
    assert.equal(pixels[(80 * 200 + 100) * 4 + 3], 255);
  }
});
test("mechanical keyboard contains 61 physical caps, all follow the hinge; STL and OBJ transform the same points", () => {
  const scene = sceneSchema.parse(keyboard());
  const flat = geometry.pose(scene.objects, scene.joints);
  assert.equal(flat.length, 79);
  assert.equal(flat.filter((m) => m.object.type === "keycap").length, 61);
  const tilted = geometry.pose(scene.objects, scene.joints, { 键盘倾角: 15 });
  const indices = tilted.filter((m) => m.object.id.startsWith("digits_"));
  assert.equal(indices.length, 12);
  assert.equal(new Set(indices.map((m) => m.slot)).size, 1);
  assert.ok(tilted[0].center[1] > flat[0].center[1]);
  const obj = geometry
    .obj(tilted)
    .split("\n")
    .filter((line) => line.startsWith("v "));
  const stl = new DataView(geometry.stl(tilted));
  assert.equal(
    stl.getUint32(80, true),
    tilted.reduce((n, m) => n + m.faces.length, 0),
  );
  const first = tilted[0].faces[0][0],
    [x, y, z] = obj[first].split(" ").slice(1, 4).map(Number);
  [x, -z, y].forEach((n, i) => assert.ok(Math.abs(n - stl.getFloat32(96 + 4 * i, true)) < 1e-5));
  assert.notEqual(geometry.obj(flat), geometry.obj(tilted));
});
test("joint references, linear-array limits and partial edit invariants are checked before preview", () => {
  const original = keyboard();
  const section = { ...makeSection("scene3d"), scene: original };
  const plan: Blueprint = {
    schema: 1,
    name: "键盘",
    look: "dark",
    accent: "#354688",
    sections: [section],
  };
  assert.throws(
    () => composeScene(JSON.stringify({ objects: original.objects }), "auto", plan),
    /不能覆盖/,
  );
  assert.throws(
    () => composeScene('{"edits":[{"id":"unknown","color":"#223344"}]}', "auto", plan),
    /已有对象/,
  );
  assert.throws(() => composeScene('{"edits":[]}', "auto", plan), /没有输出/);
  const edited = composeScene(
    '{"remove":["strip"],"edits":[{"id":"digits","repeat":null}]}',
    "auto",
    plan,
  )!;
  assert.ok(!edited.plan.sections[0].scene?.joints[0].parts.includes("strip"));
  assert.equal(edited.plan.sections[0].scene?.objects.find((p) => p.id === "digits")?.repeat, undefined);
  assert.equal(original.objects.find((p) => p.id === "digits")?.repeat?.count, 12);
  const bad = structuredClone(original);
  bad.joints[0].parts.push("foo");
  assert.throws(() => sceneSchema.parse(bad), /不存在/);
  for (const count of [0, 25, 2.5])
    assert.throws(() =>
      sceneSchema.parse({ objects: [{ ...original.objects[0], repeat: { count, step: [1, 0, 0] } }] }),
    );
  const objects = Array.from({ length: 9 }, (_, i) => ({
    ...original.objects[0],
    id: "row" + i,
    repeat: { count: 24, step: [1, 0, 0] },
  }));
  assert.throws(() => sceneSchema.parse({ objects }), /192/);
  assert.throws(() => sceneSchema.parse({ objects: [{ ...objects[0], type: "sphere" }] }), /直线阵列/);
  assert.throws(
    () => sceneSchema.parse({ objects: [{ ...objects[0], repeat: { count: 5, step: [0, 0, 0] } }] }),
    /间距/,
  );
  for (const make of [keyboard, lamp, simpleScene, rocket])
    assert.doesNotThrow(() => sceneSchema.parse(make()));
});

test("3D agent retries malformed geometry once with a bounded diagnosis; requests contain design only", async () => {
  const previous: Blueprint = {
    schema: 1,
    name: "草案",
    accent: "#124A87",
    look: "clean",
    sections: [{ ...makeSection("scene3d"), scene: lamp(), rows: [{ title: "PRIVATE_STATE" }] }],
  };
  const settings = {
    model: "fake",
    prompt: "把灯罩换成蓝色",
    previous,
    style: "auto" as const,
    signal: new AbortController().signal,
  };
  const response = '{"edits":[{"id":"shade","color":"#124A87"}]}';
  let requests = 0,
    inspections = 0;
  const result = await generateScene({
    ...settings,
    request: async (req) => {
      assert.equal(req.task, "scene");
      assert.ok(!req.previous?.includes("PRIVATE_STATE"));
      if (!requests++) return '{"edits":[{"id":"shade","size":[0,1,2]}]}';
      assert.match(req.diagnostic!, /size/);
      return response;
    },
    inspect: async () => {
      inspections++;
    },
  });
  assert.equal(result?.repaired, true);
  assert.equal(inspections, 1);
  assert.equal(requests, 2);
  assert.equal(result?.plan.sections[0].scene?.objects[0].color, "#124A87");
  requests = 0;
  await assert.rejects(
    generateScene({
      ...settings,
      request: async () => {
        requests++;
        return response;
      },
      inspect: async () => {
        throw Error("初始化异常");
      },
    }),
    /原版本.*初始化异常/,
  );
  assert.equal(requests, 2);
  requests = 0;
  await assert.rejects(
    generateScene({
      ...settings,
      request: async () => {
        requests++;
        throw Error("断开连接");
      },
      inspect: async () => {},
    }),
    /断开连接/,
  );
  assert.equal(requests, 1);
  assert.equal(
    await generateScene({
      ...settings,
      request: async () => '{"tool":"code"}',
      inspect: async () => {
        assert.fail();
      },
    }),
    null,
  );
  assert.equal(sceneRoute("把灯罩换成蓝色", previous), "scene");
  assert.equal(sceneRoute("在底部添加一个按钮", previous), "code");
  assert.equal(sceneRoute("带光照的 3D 太空跑酷游戏"), "code");
  assert.equal(sceneRoute("三维机械键盘外壳和倾角"), "scene");
});

import { planApp } from "../lib/agent/planner";
import { localGap } from "../lib/agent/coverage";
import { checkHTML } from "../lib/agent/code";
import { sampleFromHash, samplePlan, sceneSamples } from "../app/home/samples";
import { editGroup, readGroups } from "../app/studio/data";
import { captureDesign } from "../lib/agent/checkpoint";
test("sample routes are read-only plans and compile all four real assemblies", () => {
  assert.equal(sampleFromHash("#/sample/scene3d"), sceneSamples[0]);
  assert.equal(sampleFromHash("#/sample/scene3d/other"), null);
  assert.equal(sampleFromHash("#/sample/__proto__"), null);
  assert.equal(sampleFromHash("#/sample/ledger")?.kind, "ledger");
  for (const [i, s] of sceneSamples.entries()) {
    assert.equal(sampleFromHash("#/sample/scene3d/" + s.key), s);
    const plan = samplePlan(s);
    const scene = plan.sections[0].scene!;
    const source = Object.fromEntries(
      modules.map((name) => [
        name,
        {
          js: readFileSync(new URL("../lib/renderer/runtime/" + name + ".js", import.meta.url), "utf8"),
          css: readFileSync(new URL("../lib/renderer/runtime/" + name + ".css", import.meta.url), "utf8"),
        },
      ]),
    ) as ModuleSource;
    assert.doesNotThrow(() => checkHTML(buildHTML(plan, source)));
    assert.equal(scene.objects.length, [23, 15, 11, 3][i]);
    assert.ok(!localGap(s.prompt));
  }
});
test("device scenes apply targeted edits without changing the host accent; unsupported 3D is flagged", () => {
  const make = (prompt: string, previous?: Blueprint) =>
    planApp({ style: "auto", prompt, previous, scores: {} }).plan;
  const p = make("做一个三维桌灯");
  const r = make("把灯罩改成蓝色，底座换成金属材质，增加一个红色圆柱", p);
  const objects = r.sections[0].scene!.objects;
  assert.equal(r.accent, p.accent);
  assert.equal(r.look, p.look);
  assert.equal(objects.find((o) => o.id === "shade")?.color, "#2862e4");
  assert.equal(objects.find((o) => o.id === "base")?.finish, "metal");
  assert.equal(objects.at(-1)?.type, "cylinder");
  assert.equal(objects.at(-1)?.color, "#d2384b");
  assert.equal(p.sections[0].scene!.objects.length, 15);
  const board = make("做一个机械键盘定制器，空格键换成紫色");
  assert.equal(board.sections[0].scene?.objects.find((p) => p.id === "space")?.color, "#8251cb");
  assert.throws(() => make("把不存在的脚轮改成蓝色", p), /找不到/);
  assert.match(localGap("三维反射式天文望远镜"), /智能/);
  assert.match(localGap("做一个3D跑酷游戏"), /离线/);
  assert.notEqual(make("做一个3D跑酷游戏").sections[0].kind, "scene3d");
});

test("lighting language stays in the scene editor while real games route to code", () => {
  assert.equal(wantsScene("做一个机械键盘，支持游戏模式流光灯效和旋钮调亮度"), true);
  const board = planApp({ style: "auto", prompt: "做一个机械键盘定制器", scores: {} }).plan;
  assert.equal(sceneRoute("增加游戏模式流光灯效和旋钮调光", board), "scene");
  assert.equal(sceneRoute("把它改成一个 3D 跑酷游戏", board), "code");
  const changed = composeScene(
    JSON.stringify({ pose: { effect: "spectrum", brightness: 82, angles: { 键盘倾角: 10 } } }),
    "auto",
    board,
  );
  assert.equal(changed?.plan.sections[0].scene?.pose?.effect, "spectrum");
  assert.equal(changed?.plan.sections[0].scene?.pose?.brightness, 82);
});
test("promoting a saved scene into a version includes pose but never bookmarks or unrelated state", () => {
  const plan = samplePlan(sceneSamples[0]);
  const state = {
    "kite:scene3d:scene3d": JSON.stringify({
      objects: plan.sections[0].scene!.objects,
      joints: plan.sections[0].scene!.joints,
      angles: { 键盘倾角: 11 },
      camera: { yaw: 42, pitch: 30, zoom: 1.4 },
      brightness: 88,
      wire: true,
      light: false,
      grid: true,
      auto: false,
      bookmarks: { A: { objects: [] } },
      source: { secret: "discard" },
    }),
    "kite:records:private": JSON.stringify([{ token: "discard" }]),
  };
  const next = captureDesign(plan, state);
  const scene = next.sections[0].scene!;
  assert.equal(scene.pose?.angles["键盘倾角"], 11);
  assert.equal(scene.pose?.camera.yaw, 42);
  assert.equal(scene.pose?.brightness, 88);
  assert.equal("bookmarks" in scene, false);
  assert.equal("source" in scene, false);
  assert.equal(state["kite:records:private"].includes("discard"), true);
});
test("data inspector never exposes uncoordinated deletes of parts, joints, or poses", () => {
  const plan = samplePlan(sceneSamples[1]),
    scene = plan.sections[0].scene!;
  const saved = {
    "kite:scene3d:scene3d": JSON.stringify({
      ...scene,
      camera: { pitch: 23 },
      bookmarks: { A: scene },
      source: scene,
    }),
  };
  const groups = readGroups(saved, { type: "app", plan });
  assert.deepEqual(
    groups.map((g) => g.label),
    ["模型部件", "可调关节", "保存的方案", "当前视角与灯光"],
  );
  for (const group of groups) {
    assert.equal(group.protected, true);
    assert.throws(() => editGroup(saved, group, 0), /关联数据/);
    assert.throws(() => editGroup(saved, group), /关联数据/);
  }
});
