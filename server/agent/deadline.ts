// A large document can stream for several minutes on a local gateway. Treat
// lack of *visible output* as a stall, independently of the overall budget.
export const generationLimits = { first: 150_000, idle: 80_000, total: 600_000 };
export function generationDeadline(parent: AbortSignal, limits = generationLimits) {
  const ctrl = new AbortController();
  const signal = AbortSignal.any([parent, ctrl.signal]);
  let reason = "";
  const expire = (message: string) => {
    if (signal.aborted) return;
    reason = message;
    ctrl.abort(new DOMException(message, "TimeoutError"));
  };
  const total = setTimeout(() => expire("本次生成达到时间上限，请将改动拆成几步。"), limits.total);
  let timer = setTimeout(() => expire("等待模型首次输出超时，请检查模型服务或切换模型。"), limits.first);
  function dispose() {
    clearTimeout(total);
    clearTimeout(timer);
  }
  function progress() {
    if (signal.aborted) return;
    clearTimeout(timer);
    timer = setTimeout(() => expire("模型输出中断时间过长，未保存不完整的版本。"), limits.idle);
  }
  signal.addEventListener("abort", dispose, { once: true });
  if (signal.aborted) dispose();
  return {
    signal,
    progress,
    dispose,
    get message() {
      return reason;
    },
  };
}
