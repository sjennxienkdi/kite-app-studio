# 运行、备份与交付验证

本文介绍本机完整版。该版本是单用户应用，请使用本地 Docker 引擎，保持端口只映射到 127.0.0.1。外网演示请使用[在线试玩版](online-demo.md)，可选择启用[受限推理中继](online-model.md)。本机项目服务与 SQLite 数据库始终留在本地。

## 选择启动方式

| 手里的文件 | 需要的环境 | 第一次启动 | 默认数据位置 |
| --- | --- | --- | --- |
| 源码 | Docker Desktop 使用 Linux 容器，或 Docker Engine 25+ 与带 `--wait` 的 Compose 插件 | Windows 双击 `start-docker.cmd`，也可使用下方命令。构建需联网 | `kite-studio_projects` 命名卷 |
| Docker 离线包 | Linux x64 容器环境 | 完整解压，Windows 双击 `start-docker.cmd`。已包含镜像，无需拉取依赖 | 同上 |
| 源码 | Node.js 24 与 npm | Windows 双击 `start-kite.cmd`，或依次执行 `npm ci`、`npm run build`、`npm start` | `.kite/studio.sqlite` |
| 本地运行包 | Node.js 24 | 解压，Windows 双击 `start-kite.cmd`，或执行 `node server/index.mjs` | 解压目录的 `.kite/studio.sqlite` |

原生 Node 默认打开 [5173](http://127.0.0.1:5173/)，Compose 默认打开 [5174](http://127.0.0.1:5174/)。正常运行不需要 Python。Windows 的 Docker 启动器可尝试启动已安装的 Docker Desktop。首次使用前请先完成 Docker Desktop 自身的设置。

### Docker 从源码启动

在含 `compose.yaml` 的源码根目录执行。启动成功后打开 [本机工作台](http://127.0.0.1:5174/)，首次构建会安装锁定依赖并执行类型检查、构建和自动测试。

```sh
docker compose up --build -d --wait
docker compose ps
```

停止服务时执行 `docker compose down` 或双击 `stop-docker.cmd`。下次从同一目录再次启动即可恢复项目。完整脚本可传入 `--no-open` 以跳过打开浏览器。源码和离线包默认使用同一个 Compose 项目名，同时运行多个副本时请分别设置 `COMPOSE_PROJECT_NAME` 和 `KITE_DOCKER_PORT`。

### Docker 离线启动

在离线包的解压目录中核对 SHA-256。Windows 启动脚本会自动核对 tar，Linux 可用 `sha256sum -c SHA256SUMS`。确认压缩包来源可信后再加载。

```sh
docker image load -i kite-studio-linux-amd64.tar
docker compose up --no-build -d --wait
```

预打包镜像仅面向 Linux x64。源码固定的 Node 基础镜像清单包含 amd64 和 arm64，其他环境请从源码构建并本地验证。

## 配置模型

无配置时可直接选端侧模式。要用智能生成、问应用、AI 审查或自定义编程，在解压目录内复制 `.env.example` 为 `.env.local`，填写 `OPENAI_BASE_URL`、`OPENAI_MODEL` 及服务要求的 `OPENAI_API_KEY`，可选 `KITE_MODELS`。根地址包含服务要求的版本路径，勿附加 `/chat/completions`。使用非敏感的测试需求，本机网关也可能转发请求并计费。

- 在 Windows 上双击启动脚本会自动选用同目录的 `.env.local`。容器仅读取四个模型配置项，不继承文件中的端口和路径。
- 直接用 Compose 时，默认挂载空的 `.env.example`。要传入模型文件，先在 PowerShell 执行 `$env:KITE_MODEL_FILE='./.env.local'` 或在 sh 中执行 `export KITE_MODEL_FILE=./.env.local`，再执行对应启动命令。配置更改后先 `docker compose down` 再启动。不要把凭据写进 Dockerfile 或镜像。
- 在 Docker Desktop 中，Kite 将回环模型地址的主机名改写为 `host.docker.internal`。原生 Linux 的模型地址须可从容器访问。若需映射宿主网关，执行下列命令。只有回环监听的宿主服务不一定能从该网关访问，不要为此将模型接口开放到公网。

```sh
KITE_MODEL_FILE=./.env.local docker compose -f compose.yaml -f compose.linux.yaml up --build -d --wait
```

离线包把上面的 `--build` 换成 `--no-build`。容器以 UID 1000 的普通用户运行。Linux 只读挂载仍受宿主文件权限限制，可用 `docker compose exec -T kite test -r /run/secrets/kite_model` 检查。请只授权容器用户读取专用模型配置，勿将密钥文件设为所有用户可读。配置不可读时，服务会给出不含配置值的日志并使用端侧模式。

## 数据、备份与排错

- Node 与 Docker 的数据库相互独立。迁移项目首选「我的项目」中下载 `.kite.json`，到另一实例中导入副本。备份含源码、全部成功版本和业务数据，请妥善保管。
- 容器根文件系统只读，项目卷挂载到 `/data`。停止服务后卷仍在。避免使用带 `-v` 的停止命令清理工作实例。端口更改后使用新的地址，浏览器内保存的偏好按来源隔离。
- 启动失败先看 `docker compose ps` 与 `docker compose logs --tail=40 kite`。端口占用时改用 `KITE_DOCKER_PORT`。使用 Node 时可在 `.env.local` 设置 `PORT`。如浏览器仍使用旧构建，重新加载标签页。
- 首次智能生成可能比端侧慢数分钟。首次输出、流式停顿和整次调用分别有时限。失败后先核对上一版和对话中的具体诊断，不需要删除项目或清空数据库。

## 在干净源码上复核

使用 Node.js 24、npm 和 uv。`.python-version` 与 `uv.lock` 固定 Python 版本范围和工具依赖。`uv sync --locked` 在项目内创建 `.venv`，无需全局安装 NumPy 或手动激活环境。

```sh
npm ci
uv lock --check
uv sync --locked
uv run --locked ruff check scripts
uv run --locked ruff format --check scripts
uv run --locked python scripts/check_delivery.py
uv run --locked python scripts/check_delivery.py --docker
```

第一项交付脚本执行格式检查、单元和集成测试、构建、运行包打包与启动。传 `--portable /path/to/Kite` 可直接检查未使用过的运行包。`--docker` 在随机项目、随机端口和新卷中测试，不会重置工作实例。检查包括页面与权重完整性、Host 与来源限制、私有路径拒绝、写入幂等、过期写入拒绝、重启恢复和独立备份导入。测试后仅清理当次的临时库和随机测试卷。

可选的 `--docker --live` 读取专用模型文件并发送一条虚构读书会需求，可能产生一次模型调用费用。`uv run --locked python scripts/package_docker.py` 构建离线包，要求本机支持导出 Linux x64 镜像的 Docker 版本。`npm run package:local` 只生成 Node 运行包。输出位于 `outputs/`，不包含项目数据库与模型密钥。
