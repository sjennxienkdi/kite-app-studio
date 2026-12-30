import { useEffect, useState, type RefObject } from "react";
import { ExternalLink } from "lucide-react";
import { api } from "../api";
import { latest, type Project } from "../../lib/domain/blueprint";
import { compile } from "../../lib/renderer";
import { Logo, Spinner, type Notify } from "../ui/common";
import { Preview, type SaveStatus } from "../ui/Preview";

export default function Run({
  id,
  notify,
  leaveGuard,
}: {
  id: string;
  notify: Notify;
  leaveGuard: RefObject<(() => boolean) | null>;
}) {
  const [project, setProject] = useState<Project>();
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api
      .project(id)
      .then((p) => {
        if (live) {
          setProject(p);
          document.title = p.name + " · Kite";
        }
      })
      .catch((e: Error) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [id]);
  useEffect(() => {
    leaveGuard.current = () =>
      !(status === "saving" || status === "error") ||
      window.confirm("应用数据尚未保存，离开可能丢失本次操作。确认离开吗？");
    return () => {
      leaveGuard.current = null;
    };
  }, [status, leaveGuard]);
  if (!project)
    return (
      <div className="waiting">
        {error ? (
          <>
            {error}
            <a href="#/">回到首页</a>
          </>
        ) : (
          <Spinner />
        )}
      </div>
    );
  return (
    <main className="standalone">
      <header>
        <Logo small />
        <strong>{project.name}</strong>
        <a href={"#/p/" + id}>
          打开工作台
          <ExternalLink size={15} />
        </a>
      </header>
      <Preview
        label={project.name}
        projectId={id}
        html={compile(latest(project).output)}
        onStatus={setStatus}
        onToast={notify}
        onProblem={(s) => notify(s, { error: true })}
      />
    </main>
  );
}
