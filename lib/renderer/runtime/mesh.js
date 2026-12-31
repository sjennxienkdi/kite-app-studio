// All coordinates are Y-up. The preview, picking buffer and exporters share
// one indexed triangle mesh for each part, after applying joints and poses.
function makeMeshKit() {
  const rad = Math.PI / 180;
  const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const plus = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const times = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const unit = (v) => times(v, 1 / (Math.hypot(...v) || 1));
  function rotate(angles) {
    const [a, b, c] = angles.map((t) => t * rad),
      sx = Math.sin(a),
      sy = Math.sin(b),
      sz = Math.sin(c),
      cx = Math.cos(a),
      cy = Math.cos(b),
      cz = Math.cos(c);
    return ([x, y, z]) => {
      const u = y * cx - z * sx,
        v = y * sx + z * cx,
        w = x * cy + v * sy;
      return [w * cz - u * sz, w * sz + u * cz, v * cy - x * sy];
    };
  }
  const shapes = new Map();
  function geometry(type, ratio) {
    const key = type + ":" + ratio;
    if (shapes.has(key)) return shapes.get(key);
    const vertices = [],
      faces = [];
    const point = (x, y, z) => vertices.push([x, y, z]) - 1;
    const face = (a, b, c) => {
      if (a !== b && a !== c && b !== c) faces.push([a, b, c]);
    };
    if (type === "keycap") {
      // A tapered skirt, softly bevelled shoulder and flat printable crown.
      const ring = (r, y, k) => {
        const ids = [];
        for (let q = 0; q < 4; q++) {
          const sx = q === 0 || q === 3 ? 1 : -1,
            sz = q < 2 ? 1 : -1;
          for (let step = 0; step <= 2; step++) {
            const a = ((q + step / 2) * Math.PI) / 2;
            ids.push(point((r - k) * sx + k * Math.cos(a), y, (r - k) * sz + k * Math.sin(a)));
          }
        }
        return ids;
      };
      const r = (ratio ?? 0.8) / 2;
      const levels = [
        ring(0.5, -0.5, 0.08),
        ring(r + (0.5 - r) * 0.12, 0.37, 0.17 * r),
        ring(0.983 * r, 0.467, 0.16 * r),
        ring(0.92 * r, 0.5, 0.13 * r),
      ];
      const low = point(0, -0.5, 0),
        top = point(0, 0.5, 0);
      for (let i = 0; i < 12; i++) {
        const j = (i + 1) % 12;
        for (let t = 1; t < levels.length; t++) {
          const a = levels[t - 1],
            b = levels[t];
          face(a[i], b[i], a[j]);
          face(a[j], b[i], b[j]);
        }
        face(low, levels[0][i], levels[0][j]);
        face(top, levels[3][j], levels[3][i]);
      }
    } else if (type === "cube") {
      for (const z of [-0.5, 0.5])
        for (const y of [-0.5, 0.5])
          for (const x of [-0.5, 0.5]) {
            point(x, y, z);
          }
      for (const [a, b, c, d] of [
        [0, 2, 3, 1],
        [4, 5, 7, 6],
        [0, 4, 6, 2],
        [1, 3, 7, 5],
        [0, 1, 5, 4],
        [2, 6, 7, 3],
      ]) {
        face(a, b, c);
        face(a, c, d);
      }
    } else {
      const n = type === "prism" ? 3 : 24;
      const ring = (y, r) => {
        if (Math.abs(r) < 1e-8) return Array(n).fill(point(0, y, 0));
        return Array.from({ length: n }, (_, i) => {
          const a = (i * 2 * Math.PI) / n;
          return point(r * Math.cos(a), y, r * Math.sin(a));
        });
      };
      function join(lo, hi) {
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          face(lo[i], hi[i], lo[j]);
          face(lo[j], hi[i], hi[j]);
        }
      }
      if (type === "sphere" || type === "torus") {
        const ball = type === "sphere",
          count = ball ? 14 : 10;
        const rings = Array.from({ length: ball ? count + 1 : count }, (_, i) => {
          const a = ball ? (i / count - 0.5) * Math.PI : (i / count) * 2 * Math.PI;
          return ring(
            0.5 * Math.sin(a),
            ball ? 0.5 * Math.cos(a) : 0.5 - (ratio ?? 0.2) * 0.245 * (1 - Math.cos(a)),
          );
        });
        for (let i = 0; i < count; i++) join(rings[i], rings[(i + 1) % rings.length]);
      } else {
        const low = ring(-0.5, 0.5),
          high = ring(0.5, type === "cone" ? 0 : type === "frustum" ? (ratio ?? 0.45) / 2 : 0.5);
        join(low, high);
        join(ring(-0.5, 0), low);
        if (type !== "cone") join(high, ring(0.5, 0));
      }
    }
    const result = { vertices, faces };
    if (shapes.size > 80) shapes.clear();
    shapes.set(key, result);
    return result;
  }
  function pose(objects, joints = [], angles = {}, brightness = 100) {
    const moves = joints.map((j) => {
      const rot = [0, 0, 0];
      const angle =
        j.driver === "brightness"
          ? j.max - ((brightness - 25) / 135) * (j.max - j.min)
          : Number(angles[j.name]) || 0;
      rot["xyz".indexOf(j.axis)] = Math.min(j.max, Math.max(j.min, angle));
      const spin = rotate(rot);
      return { ids: new Set(j.parts), apply: (p) => plus(j.pivot, spin(minus(p, j.pivot))) };
    });
    return objects.flatMap((part, slot) =>
      Array.from({ length: part.repeat?.count ?? 1 }, (_, copy) => {
        const object = part.repeat
          ? {
              ...part,
              id: part.id + "_" + (copy + 1),
              position: plus(part.position, times(part.repeat.step, copy)),
            }
          : part;
        const { type, position, size, rotation, color } = object;
        const g = geometry(type, object.ratio),
          turn = rotate(rotation);
        const jointMoves = moves.filter((m) => m.ids.has(part.id));
        const transform = (p) => jointMoves.reduce((v, m) => m.apply(v), plus(position, turn(p)));
        const vertices = g.vertices.map((v) => transform(v.map((x, i) => x * size[i])));
        const normals = vertices.map(() => [0, 0, 0]);
        const faceNormals = g.faces.map((ids) => {
          const [a, b, c] = ids.map((i) => vertices[i]);
          const normal = unit(cross(minus(b, a), minus(c, a)));
          // Keep hard edges along the caps, while smoothing lathed surfaces.
          if (
            type === "sphere" ||
            type === "torus" ||
            !ids.every((i) => g.vertices[i][1] === g.vertices[ids[0]][1])
          )
            for (const i of ids) normals[i] = plus(normals[i], normal);
          return normal;
        });
        const label = type === "keycap" && part.legends?.[copy];
        const top = (object.ratio ?? 0.8) * 0.92;
        return {
          label,
          print: label
            ? {
                center: transform([0, size[1] / 2, 0]),
                x: transform([top * size[0], size[1] / 2, 0]),
                z: transform([0, size[1] / 2, top * size[2]]),
                aspect: size[0] / size[2],
                uv: g.vertices.map(([u, y, v]) => (y === 0.5 ? [u / top + 0.5, v / top + 0.5] : null)),
              }
            : null,
          object,
          slot,
          vertices,
          faces: g.faces,
          faceNormals,
          normals: normals.map(unit),
          center: transform([0, 0, 0]),
          rgb: [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)),
        };
      }),
    );
  }
  function bounds(meshes) {
    if (!meshes.length) return { center: [0, 1, 0], floor: 0, span: 4 };
    const lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity];
    for (const m of meshes)
      for (const v of m.vertices)
        for (let i = 0; i < 3; i++) {
          lo[i] = Math.min(lo[i], v[i]);
          hi[i] = Math.max(hi[i], v[i]);
        }
    const center = times(plus(lo, hi), 0.5);
    let span = 0.01;
    for (const m of meshes)
      for (const v of m.vertices) span = Math.max(span, 2 * Math.hypot(...minus(v, center)));
    return { center, span, floor: lo[1], extent: minus(hi, lo) };
  }
  const fmt = (n) => String(+n.toFixed(7));
  function obj(meshes) {
    const lines = ["# Kite Studio | Y up | triangle mesh | RGB vertex color"];
    let start = 1;
    for (const m of meshes) {
      lines.push("o " + m.object.id.replace(/[^\w-]/g, "_"));
      const color = m.rgb.map((c) => fmt(c / 255)).join(" ");
      for (const v of m.vertices) lines.push("v " + v.map(fmt).join(" ") + " " + color);
      for (const ids of m.faces) lines.push("f " + ids.map((i) => start + i).join(" "));
      start += m.vertices.length;
    }
    return lines.join("\n") + "\n";
  }
  // Rotate Y up to the Z-up convention in slicers. Unit scale stays 1:1.
  function stl(meshes) {
    const count = meshes.reduce((t, m) => t + m.faces.length, 0);
    const bytes = new ArrayBuffer(84 + count * 50),
      dv = new DataView(bytes);
    dv.setUint32(80, count, true);
    let at = 84;
    function put([x, y, z]) {
      for (const v of [x, -z, y]) {
        dv.setFloat32(at, v, true);
        at += 4;
      }
    }
    for (const m of meshes)
      m.faces.forEach((ids, k) => {
        put(m.faceNormals[k]);
        for (const id of ids) put(m.vertices[id]);
        at += 2;
      });
    return bytes;
  }
  // Render a shared, embedded texture from the same letter layout as the canvas.
  // No external fonts, URLs or images are required by the exported file.
  function stamp(ctx, m) {
    const value = m.label;
    const [r, g, b] = m.rgb;
    ctx.save();
    ctx.scale(1 / m.print.aspect, 1);
    ctx.fillStyle = r * 0.24 + g * 0.68 + b * 0.08 > 145 ? "#203149" : "#fcfaff";
    ctx.font = "bold " + (value.length === 1 ? 57 : 45) + "px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(value, 0, 3, 89 * m.print.aspect);
    ctx.restore();
  }
  function makeAtlas(meshes) {
    const marked = meshes.filter((m) => m.print);
    if (!marked.length || typeof document === "undefined") return null;
    const canvas = document.createElement("canvas"),
      cols = marked.length <= 64 ? 8 : 16;
    canvas.width = canvas.height = 128 * cols;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx?.fillText || !ctx.save) return null;
    const tiles = new Map();
    marked.forEach((m, i) => {
      const x = (i % cols) * 128,
        y = Math.floor(i / cols) * 128;
      ctx.fillStyle = m.object.color;
      ctx.fillRect(x, y, 128, 128);
      ctx.save();
      ctx.translate(x + 64, y + 64);
      stamp(ctx, m);
      ctx.restore();
      tiles.set(m, [x + 64, y + 64]);
    });
    const bytes = Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (c) =>
      c.charCodeAt(0),
    );
    return { bytes, tiles, width: canvas.width };
  }
  function glb(meshes) {
    const atlas = makeAtlas(meshes);
    const binary = [];
    let offset = 0;
    const addBytes = (bytes) => {
      binary.push(bytes);
      const start = offset;
      offset += bytes.byteLength;
      return start;
    };
    const materials = [];
    const materialMap = new Map();
    const srgb = (n) => {
      const v = n / 255;
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    const material = (m) => {
      const textured = !!atlas?.tiles.has(m);
      const key = (textured ? "printed" : m.rgb.join(",")) + ":" + m.object.finish;
      if (materialMap.has(key)) return materialMap.get(key);
      const base = m.rgb.map(srgb).concat(1);
      const value = {
        name: m.object.finish === "metal" ? "金属" : m.object.finish === "light" ? "发光" : "哑光",
        pbrMetallicRoughness: {
          ...(textured ? { baseColorTexture: { index: 0 } } : { baseColorFactor: base }),
          metallicFactor: m.object.finish === "metal" ? 0.82 : 0.05,
          roughnessFactor: m.object.finish === "metal" ? 0.24 : 0.58,
        },
      };
      if (m.object.finish === "light") {
        value.emissiveFactor = m.rgb.map(srgb);
      }
      const index = materials.push(value) - 1;
      materialMap.set(key, index);
      return index;
    };
    const nodes = [];
    const meshesJson = [];
    const accessors = [];
    const bufferViews = [];
    const align4 = () => {
      while (offset % 4) addBytes(new Uint8Array([0]));
    };
    for (const m of meshes) {
      const values = [],
        tile = atlas?.tiles.get(m);
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (let faceIndex = 0; faceIndex < m.faces.length; faceIndex++) {
        const face = m.faces[faceIndex];
        const normal = m.faceNormals[faceIndex];
        for (const index of face) {
          const p = m.vertices[index];
          const n = m.object.type === "torus" || m.object.type === "sphere" ? m.normals[index] : normal;
          values.push(p[0], p[1], p[2], n[0], n[1], n[2]);
          if (tile) {
            const uv = face.every((i) => m.print.uv[i]) ? m.print.uv[index] : [0, 0];
            values.push(
              (tile[0] + (uv[0] - 0.5) * 100) / atlas.width,
              (tile[1] + (uv[1] - 0.5) * 100) / atlas.width,
            );
          }
          for (let axis = 0; axis < 3; axis++) {
            const value = Math.fround(p[axis]);
            lo[axis] = Math.min(lo[axis], value);
            hi[axis] = Math.max(hi[axis], value);
          }
        }
      }
      const data = new Float32Array(values);
      align4();
      const viewOffset = addBytes(new Uint8Array(data.buffer));
      const view =
        bufferViews.push({
          buffer: 0,
          byteOffset: viewOffset,
          byteLength: data.byteLength,
          byteStride: tile ? 32 : 24,
          target: 34962,
        }) - 1;
      const pos =
        accessors.push({
          bufferView: view,
          byteOffset: 0,
          componentType: 5126,
          count: m.faces.length * 3,
          type: "VEC3",
          min: lo,
          max: hi,
        }) - 1;
      const normal =
        accessors.push({
          bufferView: view,
          byteOffset: 12,
          componentType: 5126,
          count: m.faces.length * 3,
          type: "VEC3",
        }) - 1;
      const attributes = { POSITION: pos, NORMAL: normal };
      if (tile)
        attributes.TEXCOORD_0 =
          accessors.push({
            bufferView: view,
            byteOffset: 24,
            componentType: 5126,
            count: m.faces.length * 3,
            type: "VEC2",
          }) - 1;
      const meshIndex =
        meshesJson.push({
          name: m.object.name || m.object.id,
          primitives: [{ attributes, material: material(m), mode: 4 }],
        }) - 1;
      nodes.push({ name: m.object.name || m.object.id, mesh: meshIndex });
    }
    if (atlas) {
      align4();
      bufferViews.push({
        buffer: 0,
        byteOffset: addBytes(atlas.bytes),
        byteLength: atlas.bytes.byteLength,
      });
    }
    align4();
    const bin = new Uint8Array(offset);
    let at = 0;
    for (const chunk of binary) {
      bin.set(chunk, at);
      at += chunk.byteLength;
    }
    const json = JSON.stringify({
      asset: { version: "2.0", generator: "Kite Studio" },
      scene: 0,
      scenes: [{ nodes: nodes.map((_, i) => i) }],
      nodes,
      meshes: meshesJson,
      materials,
      ...(atlas
        ? {
            textures: [{ source: 0 }],
            images: [{ mimeType: "image/png", bufferView: bufferViews.length - 1 }],
          }
        : {}),
      accessors,
      bufferViews,
      buffers: [{ byteLength: bin.byteLength }],
    });
    const encoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
    const encode = (text) => {
      if (encoder) return encoder.encode(text);
      const raw = unescape(encodeURIComponent(text));
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      return bytes;
    };
    const jsonBytes = encode(json);
    const jsonPadded = new Uint8Array((jsonBytes.length + 3) & ~3);
    jsonPadded.set(jsonBytes);
    jsonPadded.fill(0x20, jsonBytes.length);
    const binPadded = new Uint8Array((bin.length + 3) & ~3);
    binPadded.set(bin);
    const total = 12 + 8 + jsonPadded.length + 8 + binPadded.length;
    const out = new Uint8Array(total);
    const view = new DataView(out.buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, total, true);
    let cursor = 12;
    view.setUint32(cursor, jsonPadded.length, true);
    view.setUint32(cursor + 4, 0x4e4f534a, true);
    cursor += 8;
    out.set(jsonPadded, cursor);
    cursor += jsonPadded.length;
    view.setUint32(cursor, binPadded.length, true);
    view.setUint32(cursor + 4, 0x004e4942, true);
    cursor += 8;
    out.set(binPadded, cursor);
    return out.buffer;
  }
  return { pose, bounds, obj, stl, glb, unit, dot, plus, minus, times, rad, stamp };
}

// An orthographic software rasterizer. A shared depth and object-ID buffer
// keeps selection and line visibility exact even when parts intersect.
// No graphics driver, WebGL extension or network fetch is required.
function createViewport(kit) {
  const { rad, unit, dot, minus, plus, times } = kit;
  let depths, ids;
  const sun = unit([-0.58, 0.9, 0.56]),
    rim = unit([0.38, 0.4, -0.85]);
  function frame(meshes, bounds, camera, width, height, pixels, selected, options) {
    const count = width * height;
    if (!ids || ids.length !== count) {
      depths = new Float32Array(count);
      ids = new Uint8Array(count);
    }
    ids.fill(0);
    depths.fill(-Infinity);
    pixels.fill(0);
    const { span, center } = bounds,
      yaw = camera.yaw * rad,
      pitch = camera.pitch * rad;
    const sy = Math.sin(yaw),
      cy = Math.cos(yaw),
      sp = Math.sin(pitch),
      cp = Math.cos(pitch);
    const right = [cy, 0, -sy],
      up = [-sy * sp, cp, -cy * sp],
      eye = [sy * cp, sp, cy * cp];
    const half = unit(plus(sun, eye));
    // Use the width of a landscape viewport for wide objects. Only contract
    // the framing when the projected height would clip during a large orbit.
    const ex = bounds.extent;
    const wide = ex && ex[0] > Math.max(ex[1], ex[2]) * 1.65;
    const fit = wide
      ? Math.min((0.84 * width) / span, (0.79 * height) / Math.max(0.01, dot(ex, up.map(Math.abs))))
      : (Math.min(width, height) * 0.85) / span;
    const scale = fit * camera.zoom;
    function project(v) {
      const delta = minus(v, center);
      return [
        width * 0.5 + dot(delta, right) * scale,
        height * 0.51 - dot(delta, up) * scale,
        dot(delta, eye),
      ];
    }
    const phase = options.phase ?? 0;
    const brightness =
      ((options.brightness ?? 100) / 100) *
      (options.effect === "pulse" ? 0.7 + 0.3 * Math.cos(phase * 2) : 1);
    const colored = meshes.filter((m) => m.object.finish === "light");
    const lamps = options.light ? colored.slice(0, 3) : [];
    const lightColors = new Map();
    for (const m of colored) {
      const theta = phase + ((m.center[0] + m.center[2] * 2) / span) * 5.2;
      lightColors.set(
        m,
        options.effect === "spectrum"
          ? [0, -2.094, 2.094].map((k) => Math.round(144 + 110 * Math.cos(theta + k)))
          : m.rgb,
      );
    }
    function shade(m, n, pos) {
      if (m.object.finish === "light")
        return options.light
          ? lightColors.get(m).map((v) => (v * 0.94 + 16) * brightness)
          : m.rgb.map((c) => c * 0.24);
      const metal = m.object.finish === "metal";
      const edge = 1 - Math.max(0, dot(n, eye));
      const direct = Math.max(0, dot(n, sun)),
        kicker = Math.max(0, dot(n, rim));
      const spec = Math.max(0, dot(n, half));
      const level = 0.64 + 0.19 * n[1] + direct * 0.28 + 0.14 * kicker;
      const specular =
        (metal ? 130 : 55) * Math.pow(spec, metal ? 28 : 18) +
        Math.pow(edge, 4) * 30 +
        Math.pow(kicker, 8) * 55;
      const reflection = metal ? Math.pow(Math.max(0, Math.cos(n[1] * 10 + 0.2)), 8) * 48 : 0;
      const ao = Math.min(1, 0.73 + (Math.max(0, pos[1] - bounds.floor) * 4) / span);
      const glow = [0, 0, 0];
      for (const light of lamps) {
        const d = minus(light.center, pos);
        const weight = (Math.max(0, dot(unit(d), n)) * 0.35) / (1 + (dot(d, d) * 28) / span ** 2);
        for (let i = 0; i < 3; i++) glow[i] += lightColors.get(light)[i] * weight;
      }
      const floorLight = colored.length ? 1 : 0.6 + 0.4 * brightness;
      return m.rgb.map(
        (c, i) => ((c * level + specular + reflection) * floorLight + glow[i] * brightness) * ao,
      );
    }
    for (const m of meshes) {
      const projected = m.vertices.map(project);
      const flatOnly = ["cube", "keycap", "prism", "cone"].includes(m.object.type);
      const smooth = flatOnly ? null : m.normals.map((normal, i) => shade(m, normal, m.vertices[i]));
      for (let f = 0; f < m.faces.length; f++) {
        const normal = m.faceNormals[f];
        if (dot(normal, eye) < 0.00001) continue;
        const [a, b, c] = m.faces[f],
          A = projected[a],
          B = projected[b],
          C = projected[c];
        const left = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))),
          right = Math.min(width - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
        const top = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))),
          bottom = Math.min(height - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
        if (left > right || top > bottom) continue;
        const bx = B[0] - A[0],
          by = B[1] - A[1],
          cx = C[0] - A[0],
          cy = C[1] - A[1],
          det = bx * cy - by * cx;
        if (Math.abs(det) < 0.0001) continue;
        const type = m.object.type;
        const flat =
          flatOnly ||
          (type !== "sphere" &&
            type !== "torus" &&
            [a, b, c].some((i) => dot(m.normals[i], normal) < 0.5));
        const ca = flat ? shade(m, normal, m.center) : smooth[a],
          cb = flat ? ca : smooth[b],
          cc = flat ? ca : smooth[c];
        const wire = options.wire;
        const tw = 0.7 / Math.abs(det),
          thin1 = tw * Math.hypot(cx, cy),
          thin2 = tw * Math.hypot(bx, by),
          thin3 = tw * Math.hypot(bx - cx, by - cy);
        for (let y = top; y <= bottom; y++) {
          const dy = y + 0.5 - A[1];
          let i = y * width + left,
            dx = left + 0.5 - A[0];
          for (let x = left; x <= right; x++, i++, dx++) {
            const u = (dx * cy - dy * cx) / det;
            if (u < -0.0000001 || u > 1.0000001) continue;
            const v = (dy * bx - dx * by) / det,
              w = 1 - u - v;
            if (v < -0.0000001 || w < -0.0000001) continue;
            const z = A[2] * w + B[2] * u + C[2] * v;
            if (z < depths[i]) continue;
            depths[i] = z;
            ids[i] = m.slot + 1;
            const k = i * 4;
            const d = wire && (u < thin1 || v < thin2 || w < thin3) ? 0.35 : 1;
            pixels[k] = (ca[0] * w + cb[0] * u + cc[0] * v) * d;
            pixels[k + 1] = (ca[1] * w + cb[1] * u + cc[1] * v) * d;
            pixels[k + 2] = (ca[2] * w + cb[2] * u + cc[2] * v) * d;
            pixels[k + 3] = 255;
          }
        }
      }
    }
    if (selected >= 0) {
      const key = selected + 1;
      for (let i = width + 1; i < count - width - 1; i++) {
        if (
          ids[i] === key &&
          (ids[i - 1] !== key || ids[i + 1] !== key || ids[i - width] !== key || ids[i + width] !== key)
        ) {
          const k = i * 4;
          pixels[k] = 120;
          pixels[k + 1] = 214;
          pixels[k + 2] = 255;
        }
      }
    }
    return { ids, project, scale, ground: bounds.floor, up, right, eye, brightness, lightColors };
  }
  return frame;
}

function drawStage(canvas, kit) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("当前设备无法创建三维画布。");
  const frame = createViewport(kit);
  const layer = el("canvas"),
    paint = layer.getContext("2d");
  let image, ids;
  const point = (ctx, p) => ctx.lineTo(p[0], p[1]);
  const dark = APP.look === "dark";
  function render(meshes, bounds, state, active, fast) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (w < 2 || h < 2) return;
    const scale = Math.min(
      fast ? 1 : Math.max(1.3, window.devicePixelRatio || 1),
      Math.sqrt((fast ? 370000 : 1450000) / (w * h)),
    );
    const width = Math.floor(w * scale),
      height = Math.floor(h * scale);
    if (!image || width !== canvas.width || height !== canvas.height) {
      canvas.width = layer.width = width;
      canvas.height = layer.height = height;
      image = paint.createImageData(width, height);
    }
    const result = frame(meshes, bounds, state.camera, width, height, image.data, active, {
      ...state,
      phase: performance.now() * 0.0015,
    });
    const { project, ground, eye } = result;
    ids = result.ids;
    ctx.clearRect(0, 0, width, height);
    // The grid is anchored to the model's floor, independent of camera orbit.
    const [x, , z] = bounds.center;
    if (state.grid) {
      const step = bounds.span / 12;
      ctx.lineWidth = Math.max(0.6, scale * 0.72);
      ctx.strokeStyle = dark ? "#bfdeff19" : "#54748b24";
      ctx.beginPath();
      for (let i = -30; i <= 30; i++) {
        ctx.moveTo(...project([x + step * i, ground, z - step * 30]).slice(0, 2));
        point(ctx, project([x + step * i, ground, z + step * 30]));
        ctx.moveTo(...project([x - step * 30, ground, z + step * i]).slice(0, 2));
        point(ctx, project([x + step * 30, ground, z + step * i]));
      }
      ctx.stroke();
    }
    if (eye[1] > 0.02) {
      ctx.save();
      const r = result.scale * bounds.span;
      function spot(at, sx, sy, glow) {
        const [u, v] = project(at);
        ctx.save();
        ctx.translate(u, v);
        ctx.scale(sx, sy * Math.max(0.08, eye[1]));
        const g = ctx.createRadialGradient(0, 0, 0.02, 0, 0, 1);
        g.addColorStop(0, glow ? "rgba(" + glow.join(",") + ",0.67)" : dark ? "#060b1ac7" : "#34465f50");
        g.addColorStop(1, glow ? "rgba(" + glow.join(",") + ",0)" : dark ? "#060b1a00" : "#34465f00");
        ctx.fillStyle = g;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
      }
      spot([x + 0.06 * bounds.span, ground, z], r * 0.6, r * 0.36, false);
      for (const m of meshes) {
        const [a, b, c] = m.center;
        if (b - ground < bounds.span * 0.07 && !m.object.repeat && m.object.type !== "keycap")
          spot([a, ground, c], r * 0.24, r * 0.18, false);
        if (m.object.finish === "light" && state.light) {
          ctx.globalAlpha = Math.min(1, result.brightness * 0.83);
          const size = m.object.repeat?.count ? 0.069 : 0.38;
          spot([a, ground, c], r * size, r * size * 0.65, result.lightColors.get(m));
          ctx.globalAlpha = 1;
        }
      }
      ctx.restore();
    }
    paint.putImageData(image, 0, 0);
    ctx.drawImage(layer, 0, 0);
    // Project the printed crown into screen coordinates and use the picking
    // buffer to suppress labels hidden behind other parts or facing away.
    for (const m of meshes) {
      if (!m.print) continue;
      const [x, y] = project(m.print.center),
        u = project(m.print.x),
        v = project(m.print.z);
      const ax = u[0] - x,
        ay = u[1] - y,
        bx = v[0] - x,
        by = v[1] - y;
      if (
        ax * by - ay * bx < 22 ||
        x < 0 ||
        y < 0 ||
        x >= width ||
        y >= height ||
        ids[Math.floor(y) * width + Math.floor(x)] !== m.slot + 1
      )
        continue;
      ctx.save();
      ctx.transform(ax / 100, ay / 100, bx / 100, by / 100, x, y);
      kit.stamp(ctx, m);
      ctx.restore();
    }
    // A small axis tripod makes the coordinate system legible in every view.
    ctx.save();
    ctx.translate(34 * scale, height - 38 * scale);
    ctx.lineCap = "round";
    ctx.lineWidth = 1.8 * scale;
    ctx.font = "600 " + Math.max(9, 10 * scale) + "px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < 3; i++) {
      const u = result.right[i] * scale,
        v = -result.up[i] * scale;
      if (Math.hypot(u, v) < scale * 0.23) continue;
      ctx.strokeStyle = ctx.fillStyle = ["#e77776", "#36ac92", "#458ded"][i];
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(18 * u, 18 * v);
      ctx.stroke();
      ctx.fillText("XYZ"[i], 25 * u, 25 * v);
    }
    ctx.restore();
  }
  function pick(event) {
    const b = canvas.getBoundingClientRect();
    if (!ids || !b.width || !b.height) return -1;
    const x = Math.floor(((event.clientX - b.left) / b.width) * canvas.width),
      y = Math.floor(((event.clientY - b.top) / b.height) * canvas.height);
    return x >= 0 && x < canvas.width && y >= 0 && y < canvas.height
      ? (ids[y * canvas.width + x] || 0) - 1
      : -1;
  }
  return { render, pick };
}
