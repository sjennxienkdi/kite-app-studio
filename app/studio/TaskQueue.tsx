import { useState, type Dispatch } from "react";
import { ArrowUp, ArrowDown, ChevronDown, ListOrdered, Pause, Play, Pencil, X } from "lucide-react";
import { LIMITS } from "../../lib/domain/blueprint";
import { modelName } from "../ui/Composer";
import { IconButton, Modal } from "../ui/common";
import type { Job, Queue, QueueAction } from "./queue";

function EditJob({
  job,
  models,
  dispatch,
}: {
  job: Job;
  models: string[];
  dispatch: Dispatch<QueueAction>;
}) {
  const [text, setText] = useState(job.input.prompt);
  const valid = [...models, "local"];
  const [model, setModel] = useState(valid.includes(job.input.model) ? job.input.model : valid[0]);
  const close = () => dispatch({ type: "cancelEdit" });
  return (
    <Modal title="编辑排队需求" className="edit-job" onClose={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          dispatch({ type: "saveEdit", id: job.id, prompt: text, model });
        }}
      >
        <div className="modal-body">
          <textarea
            aria-label="排队需求内容"
            autoFocus
            value={text}
            maxLength={LIMITS.prompt}
            onChange={(e) => setText(e.target.value)}
          />
          <label>
            生成方式
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              {valid.map((v) => (
                <option value={v} key={v}>
                  {modelName(v)}
                </option>
              ))}
            </select>
          </label>
          <p>编辑期间不会启动下一条任务。保存后仍按原先的位置排队。</p>
        </div>
        <div className="modal-actions">
          <button type="button" className="plain" onClick={close}>
            取消
          </button>
          <button className="primary" disabled={!text.trim()}>
            保存需求
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function TaskQueue({
  state,
  dispatch,
  models,
  resume,
  reason,
  canResume,
  failed,
}: {
  state: Queue;
  dispatch: Dispatch<QueueAction>;
  models: string[];
  resume: () => void;
  reason?: string;
  canResume: boolean;
  failed: boolean;
}) {
  const [open, setOpen] = useState(true);
  const { paused, items } = state;
  if (!items.length) return null;
  const editing = items.find((job) => job.id === state.editing);
  return (
    <section className={"task-queue" + (paused ? " paused" : "")} aria-label="需求队列">
      <header>
        <button className="task-toggle" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
          <ListOrdered size={16} />
          <span>
            {items.length} 条待执行{paused ? " · 已暂停" : ""}
          </span>
          <ChevronDown size={14} />
        </button>
        {paused ? (
          <button className="task-resume" onClick={resume} disabled={!canResume}>
            <Play size={13} />
            {failed ? "跳过并继续" : "继续队列"}
          </button>
        ) : (
          <button onClick={() => dispatch({ type: "pause" })}>
            <Pause size={13} />
            暂停队列
          </button>
        )}
      </header>
      {reason && <p role="status">{reason}</p>}
      {open && (
        <ol>
          {items.map(({ id, input }, i) => (
            <li key={id}>
              <span className="task-order">{i + 1}</span>
              <button
                className="task-body"
                aria-label={"编辑第 " + (i + 1) + " 条需求"}
                onClick={() => dispatch({ type: "edit", id })}
                title={input.prompt}
              >
                <span>{input.prompt}</span>
                <small>{modelName(input.model)}</small>
              </button>
              <div>
                <IconButton
                  label={"上移第 " + (i + 1) + " 条需求"}
                  disabled={!i}
                  onClick={() => dispatch({ type: "move", id, direction: -1 })}
                >
                  <ArrowUp />
                </IconButton>
                <IconButton
                  label={"下移第 " + (i + 1) + " 条需求"}
                  disabled={i === items.length - 1}
                  onClick={() => dispatch({ type: "move", id, direction: 1 })}
                >
                  <ArrowDown />
                </IconButton>
                <IconButton
                  label={"修改第 " + (i + 1) + " 条需求"}
                  onClick={() => dispatch({ type: "edit", id })}
                >
                  <Pencil />
                </IconButton>
                <IconButton
                  label={"移除第 " + (i + 1) + " 条需求"}
                  onClick={() => dispatch({ type: "remove", id })}
                >
                  <X />
                </IconButton>
              </div>
            </li>
          ))}
        </ol>
      )}
      {editing && <EditJob key={editing.id} job={editing} dispatch={dispatch} models={models} />}
    </section>
  );
}
