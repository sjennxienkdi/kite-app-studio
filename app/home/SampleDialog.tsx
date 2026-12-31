import { useMemo, useState } from "react";
import { CopyPlus, Monitor, Smartphone, X } from "lucide-react";
import { Preview } from "../ui/Preview";
import { IconButton, Modal, Spinner } from "../ui/common";
import { type Sample, samplePlan, sceneSamples } from "./samples";
import { compile } from "../../lib/renderer";
import { api } from "../api";

export function SampleDialog({
  sample,
  onScene,
  onClose,
  onOpen,
}: {
  sample: Sample;
  onScene: (s: (typeof sceneSamples)[number]) => void;
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  const [mobile, setMobile] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const plan = useMemo(() => samplePlan(sample), [sample]);
  const html = useMemo(() => compile({ type: "app", plan }), [plan]);
  async function create() {
    if (busy) return;
    setBusy(true);
    setError("");
    const id = crypto.randomUUID();
    try {
      await api.commit({
        id,
        base: null,
        name: plan.name,
        revision: {
          id: crypto.randomUUID(),
          engine: "template",
          request: sample.prompt,
          created: Date.now(),
          summary:
            "已从「" + sample.name + "」创建项目。" + sample.description + "，可以在这里继续修改。",
          output: { type: "app", plan },
        },
      });
      onOpen(id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title={sample.name} onClose={onClose} noHeading className="sample-dialog">
      <header className="sample-head">
        <div>
          <h2>{sample.name}</h2>
          <p>试用数据不会写入新项目</p>
        </div>
        <div className="device-tabs">
          <IconButton label="桌面预览" aria-pressed={!mobile} onClick={() => setMobile(false)}>
            <Monitor />
          </IconButton>
          <IconButton label="手机预览" aria-pressed={mobile} onClick={() => setMobile(true)}>
            <Smartphone />
          </IconButton>
        </div>
        <button className="primary" onClick={create} disabled={busy}>
          {busy ? <Spinner /> : <CopyPlus size={17} />}用此模板
        </button>
        <IconButton label="关闭预览" onClick={onClose}>
          <X />
        </IconButton>
      </header>
      {sample.kind === "scene3d" && (
        <nav className="choose-scene" aria-label="选择三维示例">
          {sceneSamples.map((entry) => (
            <button
              key={entry.key}
              type="button"
              disabled={busy}
              aria-pressed={entry === sample}
              onClick={() => {
                setError("");
                onScene(entry);
              }}
            >
              {entry.label}
            </button>
          ))}
          <span>切换示例会重置试用中的修改</span>
        </nav>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <div className={"sample-screen" + (mobile ? " narrow" : "")}>
        <Preview
          key={sample.name}
          label={sample.name}
          html={html}
          onProblem={setError}
          onToast={setError}
        />
      </div>
    </Modal>
  );
}
