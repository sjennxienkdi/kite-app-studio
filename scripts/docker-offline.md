# Kite 离线 Docker 运行包

适用 Windows x64 的 Docker Desktop（Linux 容器）或 Linux x64 的 Docker Engine 和 Compose v2。镜像内含网页、API 服务和端侧模型，无需安装 Node、Python 或联网拉取基础镜像。其他架构请从源码包运行 Docker Compose 构建。

1. 将压缩包完整解压到本机目录。只加载来自可信来源的镜像。可用 `Get-FileHash .\kite-studio-linux-amd64.tar` 与 `SHA256SUMS` 核对文件完整性。
2. Windows 双击 `start-docker.cmd`，脚本会校验镜像文件的 SHA-256，加载镜像并等待健康检查。启动后会自动打开 [本机工作台](http://127.0.0.1:5174/)。先在「端侧模式」输入“做一个团队周报与任务看板”，添加任务、移动到已完成，刷新后打开本周周报。
3. 双击 `stop-docker.cmd` 可停止并保留项目，重新运行启动脚本即可找回。解压目录的文件和容器内的项目数据分开保存。

也可在此目录执行下列命令。

```sh
# Linux 可先执行 sha256sum -c SHA256SUMS
docker image load -i kite-studio-linux-amd64.tar
docker compose up --no-build -d --wait
docker compose ps
docker compose down
```

### 接入自己的模型

先复制 `.env.example` 为 `.env.local`，填写兼容接口根地址、模型 ID 和所需的密钥。Windows 启动脚本会自动挂载该文件。命令行启动需先设置环境变量 `KITE_MODEL_FILE=./.env.local`，PowerShell 使用 `$env:KITE_MODEL_FILE='./.env.local'`。配置变更后先停服再启动。大模型会收到需求和相关源码，可能产生服务费用。勿将自己的配置随压缩包转发。

Kite 在容器里会将配置中的回环模型主机改写为 `host.docker.internal`。Docker Desktop 提供该域名。原生 Linux 上建议使用容器可达的服务地址。需要将该名称指向宿主网关时，执行以下命令。

```sh
KITE_MODEL_FILE=./.env.local docker compose -f compose.yaml -f compose.linux.yaml up --no-build -d --wait
```

仅监听宿主机 `127.0.0.1` 的模型服务在原生 Linux 网桥上可能无法访问。请勿为此把模型接口暴露到公网。容器以 UID 1000 运行，需有权读取独立的模型配置。若没有权限，Kite 会说明原因并以端侧模式启动。可用 `docker compose exec -T kite test -r /run/secrets/kite_model` 检查权限。端口占用时设置 `KITE_DOCKER_PORT` 为其他空闲端口。

### 数据范围

本包和同名 Compose 源码部署共用 `kite-studio` 项目以及 `kite-studio_projects` 卷。已有同名服务时请先保存工作并停止旧服务。原生 Node 版的数据库独立，可通过「我的项目」备份与导入。不要用 `down -v` 清除需要保留的卷。仅限本机单用户体验，不提供公开托管。
