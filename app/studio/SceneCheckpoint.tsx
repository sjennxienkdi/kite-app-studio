import { useState, useEffect } from "react";
import { Box } from "lucide-react";
import type { Blueprint } from "../../lib/domain/blueprint";
import { captureDesign } from "../../lib/agent/checkpoint";
import { loadSnapshot } from "../state";
import { Modal, Spinner } from "../ui/common";

export function SceneCheckpoint({
  plan,
  id,
  onSave,
  onClose,
}: {
  plan: Blueprint;
  id: string;
  onSave: (next: Blueprint, version: number) => Promise<void>;
  onClose: () => void;
}) {
  const [data, setData] = useState<{ plan: Blueprint; version: number }>();
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    let alive = true;
    loadSnapshot(id)
      .then((snapshot) => {
        if (alive) setData({ plan: captureDesign(plan, snapshot.state), version: snapshot.version });
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [plan, id]);
  const scene = data?.plan.sections[0].scene;
  const unchanged = JSON.stringify(scene) === JSON.stringify(plan.sections[0].scene);
  const save = async () => {
    if (!data || submitting) return;
    setSubmitting(true);
    try {
      await onSave(data.plan, data.version);
    } catch (e) {
      setError((e as Error).message);
      setSubmitting(false);
    }
  };
  const close = () => {
    if (!submitting) onClose();
  };
  return (
    <Modal title="将当前造型存为新版本" onClose={close} className="capture-dialog">
      <div className="modal-body">
        {scene ? (
          <>
            <div className="model-count">
              <Box size={20} />
              {scene.objects.length} 组部件 · {scene.joints.length} 个关节 · {scene.pose?.brightness}%
              亮度
            </div>
            <p>
              把预览中调整的部件、材质、角度、灯光和视角设为新版本的初始造型。方案 A、B 仍只保存在本机。
            </p>
            <p>保存时不调用模型。之后使用智能模式续改或导出 HTML 时，新造型和部件名称会包含在源码中。</p>
            {unchanged && <p role="status">当前造型与初始版本相同，无需再次保存。</p>}
          </>
        ) : (
          !error && <Spinner />
        )}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer className="modal-actions">
        <button className="secondary" disabled={submitting} onClick={close}>
          取消
        </button>
        <button className="primary" disabled={!data || submitting || unchanged || !!error} onClick={save}>
          {submitting && <Spinner />}保存造型
        </button>
      </footer>
    </Modal>
  );
}
