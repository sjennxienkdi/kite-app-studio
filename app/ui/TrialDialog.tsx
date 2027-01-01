import { useEffect, useRef, useState } from "react";
import { Modal, Spinner } from "./common";
import { trial } from "../trial";
export function TrialDialog({
  onEnable,
  close,
}: {
  onEnable: (models: string[]) => void;
  close: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cancel = useRef<AbortController | null>(null);
  useEffect(() => () => cancel.current?.abort(), []);
  async function connect() {
    if (!trial || cancel.current) return;
    const ctrl = new AbortController();
    cancel.current = ctrl;
    setBusy(true);
    setError("");
    try {
      const names = await trial.enable(ctrl.signal);
      if (!ctrl.signal.aborted) onEnable(names);
    } catch (e) {
      if (!ctrl.signal.aborted) setError((e as Error).message);
    } finally {
      cancel.current = null;
      if (!ctrl.signal.aborted) setBusy(false);
    }
  }
  return (
    <Modal title="启用智能模式" className="trial-dialog" onClose={close}>
      <div className="modal-body">
        <p>让大模型按需求编写应用、继续修改代码，或回答关于源码的问题。项目仍保存在当前浏览器。</p>
        <p>
          <strong>请只使用虚构数据。</strong>发送时，相关需求、表格、源码和必要的错误信息会经 Railway
          和演示者的 Magpie 网关传给所选模型服务。请勿提交密码、个人信息或未公开的资料。
        </p>
        <p className="trial-limit">
          每个网络地址 24 小时内最多 8 次模型调用，全站共享 30
          次。规划、编程、自动修复会分别计数。服务离线或额度用完时仍可用端侧模式。
        </p>
        <p>授权仅在当前页面有效，最长 30 分钟。启用本身不会发送需求。</p>
        {error && (
          <p role="alert" className="trial-error">
            {error}
          </p>
        )}
      </div>
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={close}>
          继续用端侧
        </button>
        <button type="button" className="primary" onClick={connect} disabled={busy}>
          {busy ? (
            <>
              <Spinner size={15} />
              连接中
            </>
          ) : (
            "同意并启用"
          )}
        </button>
      </div>
    </Modal>
  );
}
