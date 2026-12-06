# dsh-webctl

> 非官方工具：用 tmux 管理 DeepSeek Harness（DSH）Web UI 的后台生命周期，并提供一个可收藏、不含 token 的稳定短链。

[English README](../README.md)

`dsh web` 默认是前台进程，只监听 loopback，每次启动都会打印一个新的 token URL，终端关掉就退出。`dsh-webctl` 把它放进一个 detach 的 tmux 会话，捕获 token URL，并提供一个短链；短链每次都 302 到当前 token URL。

DSH 本体也随项目一起存放：`vendor/` 里是安装好的运行树、npm 的 tarball 缓存，以及一份单文件快照。重装系统或清空 npm 缓存不再需要重新下载；`start` 不调用 npm、不访问网络，直接执行
`vendor/dsh/current/node_modules/@deepseek-ai/dsh/lib/bin.js`。

本项目与 DeepSeek 官方无关。

## 一眼看懂

| | 原生 `dsh web` | `dsh-webctl` |
| --- | --- | --- |
| 生命周期 | 跟着终端 | detach 的 tmux 会话 |
| URL | 每次启动一个新的 token URL | 捕获 token URL，并提供稳定短链 |
| 日志 | 终端滚动 | 日志文件、`logs`、`attach` |
| 控制 | 手动 | `start`、`stop`、`restart`、`status` |
| 运行时 | 每次启动由 npx 拉取 | 装在 `vendor/`，启动不经过 npm |

## 特性

- `start`、`stop`、`restart`、`status`、`url`、`short`、`logs`、`attach`
- 在 detach 的 tmux 会话里运行 DSH Web UI
- 从 DSH 日志里捕获 token URL
- 稳定短链：`http://<shortHost>:<shortPort>/`，URL 里不含 token
- 短链每次请求读取本地 state，302 到当前 token URL
- DSH 装在项目内的 `vendor/` 里，不落在用户的 npm 缓存
- `start` 直接运行 vendor 里的树：不调用 npm，也不访问 registry
- `vendor/dist/` 里的 224 MB 快照可以在约 2 秒内还原一整棵树
- 版本固定；只有 `update` 会移动这个 pin
- 彩色的 `start`/`status` 对齐输出，支持 `NO_COLOR`，并提供 `status --json`
- 拒绝启动第二个 `dsh web` 实例
- 运行时文件放在脚本旁边；脚本不写 `~/.dsh`
- 本地配置和运行时状态默认不进 git
- 不需要全局安装，启动也不经过 npm；样式层自带，不引入第三方库

## 使用场景

### 本机常驻
启动一次就可以关掉终端。tmux 会话和短链继续工作；需要原始输出就 `logs -f`，需要实时查看就 `attach`。

### 从虚拟机访问
VMware NAT 或 host-only 网络下，把 `host` 绑到 guest 能访问的宿主机地址，例如 `192.168.8.1`，`shortHost` 留空，然后在 guest 里打开 `http://192.168.8.1:8000/`。不用复制 token，也不用每次追新 URL。详见[从虚拟机或其他机器访问](#从虚拟机或其他机器访问)。

### 收藏一个 URL
token 每次启动都会变，短链不变。保持 `shortHost`/`shortPort` 稳定并收藏即可；短链每次请求都会从本地 state 读取当前 token URL。

### 重装系统或清缓存后仍然可用
运行时就在 checkout 里。把项目放在一块会保留的数据盘上，重装系统、或执行 `npm cache clean --force`，都不会再触发下载。`start` 优先复用 `vendor/`，其次用快照还原，最后才考虑网络。

### 可信局域网共享
把 `host` 绑到宿主机的局域网地址，手机或同网段的另一台电脑打开短链。短链不是认证层：只适合可信局域网，或放在 VPN/防火墙后面；不要把 3080/8000 暴露到公网。

### 远程访问
用现有的 VPN 或 SSH 隧道。`dsh-webctl` 不是隧道、反向代理或认证层；它只负责把监听地址绑到具体网卡，并公告短链。

## 这个工具不做什么

- 不是 VPN、反向代理或隧道；不提供 TLS 或认证。
- 不是开机自启服务。宿主机重启后 tmux 会话会停；需要持久化就用 systemd user unit。
- 不是 DSH 插件。它只是从 vendor 里启动 DSH，不修改 DSH 本身。

## 要求

- Linux（脚本使用 `/proc` 和 tmux）
- Node.js >= 24.9.0（DSH 自身的 engine 要求）
- tmux
- npm（只给 `install`/`update` 用；`start` 不会调用）
- `tar`（生成和还原快照）

## 快速开始

```bash
git clone https://github.com/Talyra42/dsh-webctl.git
cd dsh-webctl
cp dsh-web.config.example.json dsh-web.config.json

# 需要的话编辑 dsh-web.config.json；示例监听 127.0.0.1
node dsh-web.js start
```

第一次 `start` 会把 DSH 下载并解压到 `vendor/`（约 280 MB，一到两分钟），同时在 `vendor/dist/` 留一份快照；之后的启动都离线。如果希望下载和启动分开，可以先执行 `node dsh-web.js install`。

典型输出：

```text
  ✔ started tmux session "dsh-web"

  ✔ session    dsh-web · pane %0
  ✔ runtime    0.2.2-rc.5 · vendor/dsh/0.2.2-rc.5
  ✔ endpoint   127.0.0.1:3080 · open
  ✔ short      http://127.0.0.1:8000/ · open
    logs       node dsh-web.js logs -f
    attach     node dsh-web.js attach

  token URL
  http://127.0.0.1:3080/?token=...

  • Bookmark the short link; it always redirects to the current token URL.
```

输出被管道接走时会自动去掉颜色，`node dsh-web.js start | grep http` 依然可用。

打开短链。它会跳转到 token URL，DSH 用 token 换到签名 cookie，之后直接访问 `http://127.0.0.1:3080/` 即可。

如果已经有一个手动启动的 `dsh web`，先停掉它；脚本会拒绝启动第二个实例。

本项目只以源码分发，不发布 npm 包。`npm link` 是可选的，只把当前 checkout 软链到全局 bin：

```bash
npm link
dsh-webctl start
```

取消链接：`npm unlink -g dsh-webctl`。如果连全局命令都不想要，就继续用 `node dsh-web.js ...`。

## 命令

| 命令 | 说明 |
| --- | --- |
| `node dsh-web.js start` | 在 detach 的 tmux 会话里启动 DSH，并启动短链。如果会话已在运行，则补建短链并打印 URL。 |
| `node dsh-web.js stop` | 向会话发送 Ctrl+C，必要时 `kill-session`，停掉短链，清理 state。 |
| `node dsh-web.js restart` | 先 stop，再 start。 |
| `node dsh-web.js status` | 显示会话、pane、运行时、端口、token URL 和短链状态。 |
| `node dsh-web.js install [--offline] [--force] [--no-archive]` | 在 `vendor/` 里构建固定版本的 DSH；可重复执行，`--offline` 只用 `vendor/cache`。 |
| `node dsh-web.js update [version]` | 安装最新版（或指定版本）、切换过去，并改写配置里的 pin。 |
| `node dsh-web.js runtime [--json]` | 显示当前版本、运行树路径、快照、缓存和已安装版本。 |
| `node dsh-web.js prune [--keep n] [--cache] [--all]` | 删除旧运行树和孤立快照；`--cache` 连 npm 缓存一起删。 |
| `node dsh-web.js url` | 打印当前 token URL；把它当密码。 |
| `node dsh-web.js short` | 打印短链。 |
| `node dsh-web.js logs [-f] [lines]` | 查看 DSH 日志；`-f` 跟随。默认 `logTailLines` 行（120）。 |
| `node dsh-web.js attach` | 进入 tmux 会话。按 `Ctrl+B` 再按 `D` 退出。 |

`url` 和 `short` 只打印裸 URL（无颜色、无标签），方便 `$(...)`：

```bash
xdg-open "$(node dsh-web.js short)"
```

## 输出与颜色

只有在 stdout 是终端时才输出颜色，并按 truecolor → 256 色 → 16 色逐级降级。
输出被管道接走或重定向时不输出任何转义序列。

| 控制方式 | 效果 |
| --- | --- |
| `--no-color` | 关闭颜色 |
| `--color` | 强制颜色（即使被管道接走） |
| `NO_COLOR=1` | 关闭颜色（非空即可） |
| `FORCE_COLOR=1` / `2` / `3` | 强制 16 / 256 / truecolor |
| `--ascii` | 用 ASCII 符号代替 `✔ ● ·` |
| `DSH_WEBCTL_ASCII=1` | 等同 `--ascii` |
| `status --json` | 机器可读状态（路径、端口、pid、健康状态） |

`--color`/`--no-color` 优先于环境变量；`FORCE_COLOR` 优先于 `NO_COLOR`。

`status` 会给出 `running`、`degraded`、`stale`、`unmanaged`、`stopped` 之一，
需要处理时还会给出下一步命令。

## 配置

复制示例，并且不要把本地配置提交到 git：

```bash
cp dsh-web.config.example.json dsh-web.config.json
```

`dsh-web.config.json` 默认被 gitignore。脚本从自己所在目录读取配置，所以从哪个目录运行都可以。

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `host` | `127.0.0.1` | 传给 `dsh web --host` 的地址。必须是具体的本机 IP；DSH 拒绝通配地址。 |
| `port` | `3080` | DSH Web UI 端口。 |
| `package` | `@deepseek-ai/dsh` | 包名。设置了 `version` 时不能再带版本号。 |
| `version` | `0.2.2-rc.5` | 要运行的 DSH 精确版本。范围和 tag 都会被拒绝；`update` 负责移动这个 pin。 |
| `registry` | `https://registry.npmjs.org` | `install`/`update` 使用的 registry。 |
| `profile` | `web` | DSH profile。 |
| `cwd` | `~` | `dsh web` 进程的工作目录，也是新会话的默认工作区。 |
| `session` | `dsh-web` | tmux 会话名。 |
| `npmPath` | 空 | 安装时用的 npm 路径；`start` 不会调用 npm。相对路径相对于本 checkout 解析。 |
| `shortHost` | 空 | 短链监听地址。留空表示跟 `host` 一样。 |
| `shortPort` | `8000` | 短链端口，必须和 `port` 不同。 |
| `autoInstall` | `true` | `start` 发现 `vendor/` 为空时，是否自动安装固定版本。 |
| `archive` | `true` | 是否在 `vendor/dist/` 保留单文件快照。 |
| `startTimeoutMs` | `120000` | 等待 DSH URL 的最长时间。 |
| `stopTimeoutMs` | `15000` | 发 Ctrl+C 后等待多久再 kill tmux 会话。 |
| `installTimeoutMs` | `600000` | 一次 npm install 最长允许多久。 |
| `logTailLines` | `120` | `logs` 默认显示的行数。 |
| `extraArgs` | `[]` | 追加给 `dsh web` 的参数。 |

仅本机访问的示例：

```json
{
  "package": "@deepseek-ai/dsh",
  "version": "0.2.2-rc.5",
  "host": "127.0.0.1",
  "port": 3080,
  "shortPort": 8000
}
```

## 工作原理

1. `start` 检查是否已有 `dsh web`、DSH 和短链端口是否被占用、`cwd` 是否存在。
2. 解析固定版本的运行时，从最省事、最不依赖网络的来源开始：`vendor/dsh/current` 指向的树 → 已安装的同版本树 → `vendor/dist/` 里的快照 → 最后才是 `npm install` 到 `vendor/`（仅当 `autoInstall` 打开）。npm 缓存放在 `vendor/cache`，所以最后一步也可以用 `--offline`。
3. 创建 detach 的 tmux 会话，执行：

   ```text
   node vendor/dsh/current/node_modules/@deepseek-ai/dsh/lib/bin.js \
     <profile> --host <host> --port <port> --no-open
   ```

   输出通过 `tee` 追加到 `.dsh-web/dsh-web.log`。
4. 脚本监听日志里的 `dsh web: <url>`，写入 `.dsh-web/state.json`，并记录实际启动的运行时版本。
5. 启动一个小重定向进程（`node dsh-web.js redirect`），绑定 `shortHost:shortPort`。每次请求读取 `state.json`，返回 `302` 到当前 token URL。
6. `stop` 向 pane 发 Ctrl+C，必要时 kill 会话，停掉重定向进程，清理 state。运行树和日志保留。

短链不是代理。302 之后浏览器直接连 DSH 服务器，重定向进程不再参与请求。

## 从虚拟机或其他机器访问

把 `host` 设成对方能访问到的本机地址。例如 VMware NAT 下，宿主机通常是 VMnet 网段的 `.1` 地址：

```json
{
  "host": "192.168.8.1",
  "port": 3080,
  "shortHost": "",
  "shortPort": 8000
}
```

`192.168.8.2` 是 NAT 设备，不是宿主机。短链会变成 `http://192.168.8.1:8000/`，宿主机和 guest 都能用。

不要绑 `0.0.0.0`：DSH 会拒绝通配地址，而且 token 和短链应该只留在可信网络上。如果宿主机还有别的网络，用防火墙限制端口来源。

## 安全

- token URL 是凭证，不要贴到聊天、提交或可分享的日志里。
- 短链是**无认证**的。任何能访问 `shortHost:shortPort` 的人都能拿到当前 token URL；只绑私有网络。
- state 和日志含 token URL。脚本创建 `.dsh-web/` 时权限为 `0700`，`state.json`/`dsh-web.log` 为 `0600`。
- `.dsh-web/` 和 `dsh-web.config.json` 已在 gitignore 里，不要提交。
- `vendor/` 同样被 gitignore。里面是第三方代码和 npm 缓存，不是你的数据；体积不小（每个版本约 1.2 GB，外加 224 MB 快照），除非就是想留一份离线副本，否则不要提交或备份它。
- DSH agent 能执行你用户权限下的命令；浏览器或 VM 被控应视为宿主机安全问题。
- 本工具不迁移 DSH 的 profile/session。DSH 自己仍然使用 `~/.dsh`，只有本工具的运行时文件放在脚本旁边。

## 项目结构与文件

```text
dsh-web.js                 # 入口：解析参数、分派命令
src/
  cli.js                   # 全局选项、命令分派、错误输出
  config.js                # dsh-web.config.json 读取与校验
  paths.js                 # 配置/状态/日志/vendor 路径
  state.js                 # state 原子读写，0700/0600 权限
  tmux.js                  # tmux 封装（会话名精确匹配）
  system.js                # /proc 扫描、pid/boot 探测、端口检查
  logfile.js               # token URL 识别、日志 tail
  shortlink.js             # 短链生命周期与 302 服务
  runtime.js               # 运行时：安装、激活、快照、清理
  launcher.js              # `dsh web` 命令行拼装
  commands/
    lifecycle.js           # start、stop、restart
    inspect.js             # status（--json）、url、short、logs、attach
    runtime.js             # install、update、runtime、prune
    redirect.js            # 内部 `redirect` 服务命令
    help.js                # --help 文本
  ui/
    style.js               # 色深探测、调色板、ANSI 包装
    theme.js               # 语义化样式
    symbols.js             # Unicode/ASCII 状态符号
    render.js              # 对齐的 label/value 输出与消息
test/                      # node:test 测试（npm test）
dsh-web.config.example.json
dsh-web.config.json        # 本地，gitignored
docs/README.zh-CN.md
.dsh-web/state.json        # 0600
.dsh-web/dsh-web.log       # 0600
vendor/                    # gitignored 运行时负载
  dsh/<version>/           # 解压后的树（node_modules、lockfile、manifest）
  dsh/current -> <version> # 相对软链，start 实际运行的目标
  cache/                   # npm tarball 缓存，供 --offline 安装
  dist/*.tar.gz            # 单文件快照
  install.log              # 最近一次安装的 npm 输出
```

`state.json` 记录 tmux 会话/pane、当前 token URL、实际运行的运行时版本、boot ID 和短链进程。`dsh-web.log` 包含 DSH 和短链输出，也包含 token URL。

`dsh-webctl` 自身依然零依赖：所有模块都是普通 ESM，没有构建步骤，`bin` 仍指向根目录的 `dsh-web.js`，所以 `npm link` 仍然只是把当前 checkout 软链到全局 bin。唯一的重量级负载是 vendor 里的 DSH 树，它只由 `install`/`update` 安装，运行时完全不碰。`src/ui/style.js` 是刻意手写的小型 ANSI 层，而不是 chalk 这类依赖，因为新 clone 必须能直接 `node dsh-web.js start` 而无需安装任何东西；如果以后想换库，只需要改这一层。

开发时的检查命令，同样不需要安装依赖：

```bash
npm test        # node:test 测试
npm run check   # 语法检查入口和所有模块
```

## 故障排查

- **提示已有 `dsh web`**：先停掉手动启动的实例；脚本只管理自己的 tmux 会话。
- **短链端口被占用**：停掉占用进程，或改 `shortPort`。
- **第一次启动很慢**：它要把 DSH 下载并解压进 `vendor/`（约 280 MB，一到两分钟）。想避开启动路径就先跑 `install`；之后的启动都离线。
- **`npm not found`**：配置 `npmPath`。npm 只被 `install`/`update` 使用。
- **`vendor/` 被删了**：`start` 会先用 `vendor/dist/*.tar.gz` 在约 2 秒内还原；快照也没了才会重新下载。
- **占用磁盘太多**：一棵树约 1.2 GB。`prune --keep 1` 清掉旧版本，`prune --keep 1 --cache` 连 280 MB 的 npm 缓存一起清。
- **`update` 改了 pin，但运行中的会话还是旧版本**：执行 `restart`；运行版本和 pin 不一致时 `status` 会给出警告。
- **短链 closed**：再执行一次 `start`，它会为已运行的 DSH 会话补建短链。
- **DSH 启动中退出**：执行 `logs`；启动失败时脚本也会打印日志尾部。

## 限制

- 仅 Linux；需要 tmux。
- 每个已安装运行时约占 1.2 GB，外加 224 MB 快照；用 `prune` 控制占用。
- 不随开机自启。需要的话，在图形会话启动后用 systemd user unit 执行同样的命令。
- 短链按设计没有认证，只适合 loopback 或可信的 VM 网络。
- 非 DeepSeek 官方项目。

## 许可证

MIT，见 [LICENSE](../LICENSE)。
