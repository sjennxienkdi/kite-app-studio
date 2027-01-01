# 在线智能模式的运行与停用

普通用户直接打开[在线试玩](online-demo.md)，也可以使用[本机版](deployment.md)。本页供希望自行搭建限量演示的维护者使用。源代码、镜像和发行包都不含现有站点的授权。只运行 `docker compose up` 不会开放模型。

## 数据流与授权

站点由静态文件组成。浏览器将项目写入 IndexedDB，端侧模型在 Web Worker 中运行。打包时可以额外指定一个固定的 Railway HTTPS 中继。启用前只检查在线状态，不上传需求。访客确认后会获得绑定网络地址的 30 分钟临时凭证，只保存在当前页面内存。刷新、新开标签、主动结束授权后，都需要重新确认。

1. 浏览器把本次任务通过 HTTPS 交给中继。任务分为方案、功能规划、源码生成与续改、三维建模、只读审查、问应用。请求可能带有选中的表格、相关源码、追问记录或诊断信息。
2. 中继只接受约定的站点来源、任务结构和公开模型名。演示电脑上的独立 Docker 连接器主动建立 WSS 连接，使用私钥响应挑战。中继只持有公钥。中继在内存中处理传输内容，应用代码不将正文写入日志或数据库。
3. 连接器再次检查任务、模型名单和本机配额，只向固定的 Magpie 兼容接口发送服务端构造的模型请求。连接器不监听入站端口，不转发自定义地址、密钥、工具或任意请求头。它不挂载工作台项目数据库。
4. 模型输出流式返回浏览器。工作台在预览沙盒里检查结果，通过后再保存版本。中断时不把部分输出保存为成功版本。软件不会在重连后重放推理请求。

**只用虚构资料演示。** 源码和选中的文件里可能有业务数据。托管平台可以观察请求元数据，模型服务可以处理用户发送的内容。该方案不能替代账号认证。站点来源和临时凭证只能限制部分误用，实际用量由连接器限制。

## 用量上限

| 范围 | 当前限制 |
| --- | --- |
| 单一网络 | IPv4 地址或 IPv6 /64 网段共享 8 次调用，每次只运行 1 个任务 |
| 全站 | 滚动 24 小时内 30 次，同时最多 2 个任务 |
| 本次授权 | 初始化后 28 天内累计 80 次，任一上限达到即停止连接 |
| 单次 | 128 KiB 请求，96 KiB 输出，最多 6 分钟，另按任务约束输出 token |

按开始推理计次。先看方案、自动规划、编程和修复可能各占一次。已开始的任务即使随后失败或停止也会计数。本机 Docker 命名卷 `kite-demo-ai_quota` 保存时间戳、随机盐和经加钥处理的网络标识。重启不会重置配额。**请保留这个卷**，不要运行带 `--volumes` 的清理命令。调用次数不等于费用上限，请独立核对模型供应商及 Railway 的可用余额。

## 维护已有连接

演示电脑需要保持开机、联网，运行本机 Magpie、Docker Desktop 和连接器。普通的 Kite 界面和本机项目服务可以关闭。Windows 源码目录内提供以下入口。

| 操作 | 脚本 | 效果 |
| --- | --- | --- |
| 查看 | [status-model-link.cmd](../status-model-link.cmd) | 只读统计累计次数和最近 24 小时用量，查询公网是否有模型可用，不触发生成 |
| 暂停 | [stop-model-link.cmd](../stop-model-link.cmd) | 停止连接器，进行中的推理可能中断。已有项目、端侧试玩和本机模型服务不受影响 |
| 启动 | [start-model-link.cmd](../start-model-link.cmd) | 检查本机 Docker，按原有授权构建连接器，启动并检查可用状态，不延长授权 |

Docker 重启时按 `unless-stopped` 恢复仍在运行的连接器。手动暂停后再用启动脚本恢复。授权期满或累计用完后，进程停止建立连接。可再使用暂停脚本停止容器。

## 在自己的环境复现

1. 准备 Node.js 24、Docker Desktop 的 Linux 容器、Railway CLI 和两个自有 HTTPS 服务域名。一个是静态网站，另一个是只运行中继的服务，内部端口 8080，健康路径 `/healthz`。先核对托管和模型预算。
2. 在仓库根执行 `npm ci`。依照 [.env.example](../.env.example) 建立私有的 `.env.local`。此演示连接器只接受本机 3425 端口上的 OpenAI 兼容接口，填写回环地址、专用密钥和允许共享的模型。Docker Desktop 通过 `host.docker.internal` 访问宿主机。确认网关的 `/models` 返回可用的完整模型 ID，参见[对外名称与限制](../server/link/policy.ts)。只配置授权给匿名访客的模型。
3. 以下为 PowerShell 配置示例，须换成自己的域名。首次执行 `--init` 生成本地连接密钥，一旦存在就拒绝覆盖。

```powershell
$env:KITE_SITE_ORIGIN = 'https://your-site.up.railway.app'
$env:KITE_DEMO_RELAY = 'https://your-relay.up.railway.app'
npm run build:link -- --init
$env:VITE_KITE_RELAY = $env:KITE_DEMO_RELAY
npm run build:demo
```

4. 限制 `.kite-link/` 和 `.env.local` 的读取权限。不要把私钥、模型配置、项目记录或用量卷上传到托管平台。只将下面两份产物**分别复制到仓库外的空目录**后部署，核对目标项目及服务。中继的 `site.json` 只含站点来源、公钥和到期时间，不需要任何供应商密钥。

| 本机构建目录 | 部署目标 | 应包含 |
| --- | --- | --- |
| `outputs/link/cloud` | 中继服务，用 Railway CLI 针对该服务执行 `railway up . --path-as-root` | `Dockerfile`、`index.cjs`、`site.json`、`NOTICES.txt` |
| `outputs/railway/site` | 网站服务，用[静态部署步骤](online-demo.md) | 白名单静态资源与 `_headers` |

5. 留在所有者电脑上的 `outputs/link/connector` 仅供本机 Compose 构建。确认授权与配额后运行 `start-model-link.cmd`。修改连接器代码后按原授权重建即可，不重新初始化。中继监听地址不应映射到演示电脑。
6. 用 `uv run --locked python scripts/check_demo.py --relay https://your-site.up.railway.app` 校验线上文件、响应头、模型就绪状态和预检请求。此步骤不创建访客会话，不调用模型。最后用新浏览器标签页确认取消、启用、生成、修改和刷新后的数据。需要停止演示时先暂停本机连接器；如需撤下在线模型入口，清除 `VITE_KITE_RELAY` 后重新构建并部署端侧网站。
