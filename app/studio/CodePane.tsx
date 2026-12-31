import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, CodeXml, Copy, FileCode2, Save, Search, X, Pencil, Sparkles } from "lucide-react";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
} from "@codemirror/view";
import { EditorState, Compartment, Transaction } from "@codemirror/state";
import { html as htmlLanguage } from "@codemirror/lang-html";
import { foldGutter, foldKeymap, bracketMatching, indentOnInput } from "@codemirror/language";
import { search, searchKeymap, openSearchPanel, highlightSelectionMatches } from "@codemirror/search";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { oneDark } from "@codemirror/theme-one-dark";
import { IconButton, Spinner } from "../ui/common";
import { LIMITS } from "../../lib/domain/blueprint";

interface Props {
  html: string;
  pending?: boolean;
  draft: string | null;
  onDraft: (v: string | null) => void;
  onSave: () => void;
  onCopy: () => Promise<void>;
  saving?: boolean;
  onAsk?: () => void;
  citation?: { line: number };
  onLocated?: () => void;
}

const phrases = EditorState.phrases.of({
  Find: "查找",
  Replace: "替换内容",
  next: "下一个",
  previous: "上一个",
  all: "全部",
  "match case": "区分大小写",
  regexp: "正则",
  "by word": "整词",
  replace: "替换",
  "replace all": "全部替换",
  close: "关闭",
  "Go to line": "跳转到行",
  go: "跳转",
  "Fold line": "折叠行",
  "Unfold line": "展开行",
});
const theme = EditorView.theme(
  {
    "&": { height: "100%", width: "100%", backgroundColor: "#141e2e", fontSize: "14px" },
    "&.cm-focused": { outline: "none" },
    ".cm-gutters": {
      backgroundColor: "#141e2e",
      color: "#7c93b3",
      paddingRight: "5px",
      borderRight: "1px solid #233450",
    },
    ".cm-scroller": {
      lineHeight: "1.7",
      fontFamily: "Consolas,Menlo,monospace",
      scrollbarColor: "#425776 #141e2e",
      overscrollBehavior: "contain",
    },
    ".cm-content": { padding: "14px 0 42px", caretColor: "#9fd4ff" },
    ".cm-line": { padding: "0 16px" },
    ".cm-activeLine,.cm-activeLineGutter": { backgroundColor: "#23354fa8" },
    ".cm-panels": { backgroundColor: "#223451", color: "#eaf2ff", fontSize: "13px" },
    ".cm-panel.cm-search": { padding: "8px 26px 8px 10px" },
    ".cm-textfield,.cm-button": {
      backgroundImage: "none",
      backgroundColor: "#162338",
      color: "#eaf2ff",
      padding: "4px 8px",
      border: "1px solid #486588",
      borderRadius: "5px",
      fontSize: "13px",
      maxWidth: "145px",
    },
    ".cm-button:hover": { backgroundColor: "#375477", color: "white" },
    ".cm-panel label": { display: "inline-flex", alignItems: "center", gap: "3px" },
    ".cm-panel input": { accentColor: "#659dfd" },
    "@media(max-width:600px)": {
      ".cm-line": { paddingInline: "8px" },
      ".cm-scroller": { fontSize: "13px" },
    },
  },
  { dark: true },
);

export default function CodePane(props: Props) {
  const { html, pending, draft, onDraft, onSave, onCopy, saving, onAsk } = props;
  const mount = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const callbacks = useRef(props);
  const [copied, setCopied] = useState(false);
  const [mode] = useState(() => new Compartment());
  const editing = draft !== null;
  // CodeMirror indexes its document with a single character per newline.
  // Streaming providers can split CRLF across chunks.
  const code = (draft ?? html).replace(/\r\n?/g, "\n");
  const n = code.split("\n").length;
  const tooLong = code.length > LIMITS.html;
  useLayoutEffect(() => {
    callbacks.current = props;
  });
  useLayoutEffect(() => {
    const editor = new EditorView({
      parent: mount.current!,
      doc: code,
      extensions: [
        oneDark,
        theme,
        phrases,
        htmlLanguage(),
        lineNumbers(),
        foldGutter(),
        bracketMatching(),
        drawSelection(),
        search({ top: true }),
        highlightSelectionMatches(),
        mode.of([]),
        keymap.of([
          {
            key: "Mod-s",
            run: () => {
              const { draft, html, saving, onSave } = callbacks.current;
              if (
                !saving &&
                draft !== null &&
                draft.replace(/\r\n?/g, "\n") !== html.replace(/\r\n?/g, "\n") &&
                draft.length <= LIMITS.html
              )
                onSave();
              return true;
            },
          },
          ...searchKeymap,
          ...foldKeymap,
          ...closeBracketsKeymap,
          ...historyKeymap,
          ...defaultKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((v) => {
          if (v.docChanged && !v.transactions.some((t) => t.annotation(Transaction.remote))) {
            callbacks.current.onDraft(v.state.doc.toString());
          }
        }),
      ],
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, [mode]);
  useLayoutEffect(() => {
    const enable = editing && !saving;
    const editor = view.current!;
    editor.dispatch({
      effects: mode.reconfigure([
        EditorState.readOnly.of(!enable),
        EditorView.editable.of(enable),
        EditorView.contentAttributes.of({
          "aria-label": editing ? "编辑源码" : "应用源码",
          "aria-readonly": String(!enable),
          "aria-multiline": "true",
          tabindex: "0",
          spellcheck: "false",
        }),
        ...(enable
          ? [
              history(),
              indentOnInput(),
              closeBrackets(),
              highlightActiveLine(),
              highlightActiveLineGutter(),
            ]
          : []),
      ]),
    });
    if (enable) editor.focus();
  }, [mode, editing, saving]);
  useLayoutEffect(() => {
    const editor = view.current!;
    const current = editor.state.doc.toString();
    if (code === current) return;
    const prefix = code.startsWith(current) ? current.length : 0;
    editor.dispatch({
      changes: { from: prefix, to: current.length, insert: code.slice(prefix) },
      annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
      effects: EditorView.scrollIntoView(pending ? code.length : 0, { y: pending ? "end" : "start" }),
    });
  }, [code, pending]);
  useLayoutEffect(() => {
    const editor = view.current;
    if (!editor || !props.citation || pending || editing) return;
    const doc = editor.state.doc;
    const { from, to } = doc.line(Math.min(doc.lines, Math.max(1, props.citation.line)));
    editor.dispatch({
      selection: { anchor: from, head: to },
      effects: EditorView.scrollIntoView(from, { y: "center" }),
    });
    editor.focus();
    callbacks.current.onLocated?.();
  }, [props.citation, pending, editing]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="code-view">
      <div className="file-tabs">
        <span>
          <FileCode2 size={16} />
          index.html
        </span>
        {pending ? (
          <span className="live-code">
            <Spinner size={15} />
            生成中
          </span>
        ) : (
          <div>
            {onAsk && (
              <button
                className="code-review-action"
                aria-label="让 AI 检查代码"
                title="代码审查与只读问答"
                onClick={onAsk}
              >
                <Sparkles size={15} />
                AI 审查
              </button>
            )}
            <IconButton
              label="查找代码"
              onClick={() => {
                if (view.current) openSearchPanel(view.current);
              }}
            >
              <Search />
            </IconButton>
            {editing ? (
              <>
                <button onClick={() => onDraft(null)} disabled={saving}>
                  <X size={15} />
                  取消
                </button>
                <button
                  onClick={onSave}
                  disabled={saving || code === html.replace(/\r\n?/g, "\n") || tooLong}
                >
                  {saving ? <Spinner size={14} /> : <Save size={15} />}保存版本
                </button>
              </>
            ) : (
              <>
                <IconButton
                  label="复制完整代码"
                  onClick={() =>
                    void onCopy()
                      .then(() => setCopied(true))
                      .catch(() => setCopied(false))
                  }
                >
                  {copied ? <Check /> : <Copy />}
                </IconButton>
                <button onClick={() => onDraft(html)}>
                  <Pencil size={15} />
                  编辑
                </button>
              </>
            )}
          </div>
        )}
      </div>
      <div className="code-body" ref={mount} />
      <footer>
        <CodeXml size={14} />
        HTML　·　{n} 行　·　{code.length.toLocaleString()} 字符
        <span>
          {tooLong ? "超出 22 万字符上限" : editing ? "Ctrl + S 保存" : pending ? "实时输出" : "UTF-8"}
        </span>
      </footer>
    </div>
  );
}
