# Tenon Panel · Server

This branch adds a single-account HTTPS entry point for a personal Tenon workspace. The panel stays on loopback. A separate service handles sign-in and sign-out. Registration is disabled. Server builds pair the panel with the corresponding Tenon core. The gateway does not store the panel's model credentials.

## 工作方式

浏览器打开站点时，Caddy 把登录页面交给独立服务。登录成功后，服务端签发仅用于这个站点的会话 Cookie。访问面板资源和 API 时，Caddy 先通过 Unix 套接字核对会话，再转发给本机面板。网站 Cookie 和认证头不会传给面板。登录帮助、语言、外观、密码显隐和校验提示都在单张卡片所在的页面内完成。

- 只支持单人工作区。登录用户拥有本机面板的全部能力。未提供注册、多人权限或租户隔离。
- 默认会话空闲两小时或累计十二小时到期。选择保持登录时，会话最长七天。在一个标签页退出会撤销同一浏览器中的这份会话。
- 重新登录可以在新标签页完成。原页面保持打开，未提交的操作需要用户自行确认。退出网页不会停止已有任务。
- 服务端仅存 Argon2id 密码校验值、会话标识摘要和有效期等元数据。登录限流在单个登录服务进程内生效。主机、本机端口和面板工作区本身需要受信任。

## 部署结构

| 组件 | 入口 | 作用 |
|---|---|---|
| `tenon-gateway` | HTTPS | 使用 [Caddy](https://caddyserver.com/docs/caddyfile/directives/forward_auth) 提供 TLS、来源检查和前置认证 |
| `tenon-access` | `/run/tenon-access/site.sock` | 提供独立登录页、会话、退出和内部核验 |
| `tenon-panel` | `127.0.0.1:7450` | 提供本机工作区和模型配置 |

以下示例适用于独立的 Linux 主机、systemd、Python 3.12 和 Caddy 2.11。示例使用 Tenon Panel 0.23.1。面板服务文件中的内存和 CPU 上限适合较大的机器，部署前按主机资源调整。使用已有面板时，保留工作区、启动参数和原有部署，核对本机监听地址即可。

### 1. 准备服务

从本分支的 `server/` 目录执行命令。为面板、登录服务和 Caddy 分别创建无管理员权限的服务用户 `tenon`、`tenon-access`、`tenon-gateway`。给后两者使用的套接字配置共享组 `tenon-gateway`。面板用户的主目录为 `/home/tenon`。将经过验证的 Caddy 可执行文件放到 `/usr/local/bin/tenon-caddy`，或修改对应的 systemd 服务路径。仅向外开放实际需要的管理、HTTPS 和证书验证入口。保持面板端口仅本机可达。

新主机可用以下命令按示例路径准备程序。部署目录由管理员管理，服务账号只需能读取代码和运行虚拟环境。每次更新填写新的发布目录名，保留旧目录。

```sh
set -eu
umask 022
panel=/opt/tenon/releases/panel-0.23.1
python3.12 -m venv "$panel"
"$panel/bin/python" -m pip install 'tenon-panel[core]==0.23.1'
"$panel/bin/python" -m pip check

release=/opt/tenon-access/releases/first
install -d -m 755 /opt/tenon-access/releases
mkdir "$release"
cp -R app tests tools requirements.lock deploy "$release/"
python3.12 -m venv "$release/venv"
py="$release/venv/bin/python"
"$py" -m pip install --require-hashes --only-binary=:all: -r "$release/requirements.lock"
"$py" -m pip check
(cd "$release" && "$py" -B -m unittest discover -s tests)
```

#### 分支版运行时与 Linux 审计

上面的 PyPI 安装命令取得公开正式版。要部署分支修复，请在构建机分别检出 Tenon 和 Tenon-Panel 两个仓库的 `server` 分支，记录提交号。使用本仓库的 `scripts/build_packages.py --core <内核源码目录> --output <空目录>` 同时构建两个 wheel。在新目录中核对 `wheels/SHA256SUMS`，从同一批产物离线安装，并按 `tenon_panel/installers.json` 核对内核摘要。使用托管内核时，还需按面板的安装流程解出并校验相同内核，确认服务实际加载的目录与清单一致。相同版本号可能对应不同构建。

公理清单来自交付时的 Lean 记录。路径追踪会先校验已保存的路径。需要现场提取时，分支版在 Linux x86-64 上要求普通服务账号、锁定的 Lean 工具链、可用的无特权用户命名空间，以及系统提供的 [bubblewrap](https://github.com/containers/bubblewrap)、`prlimit` 和 `libseccomp.so.2`。部署前用相同账号和隔离设置在内核仓库执行 `TENON_TEST_ISOLATION=1 python3 -B -m unittest tests.test_server_trace`，核对 Linux 用例有实际执行。保持 `NoNewPrivileges=yes`。若系统禁止相应隔离操作，保留已验证的清单与 JSON 导出，停止现场提取。此功能仅用于按需追踪公理路径。

自动并发会读取 [cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html) 的内存、进程可用的 CPU 和[压力信号](https://docs.kernel.org/accounting/psi.html)。信号缺失时保持保守额度。资源详情中的排队分位数只覆盖最近 128 次以内的本地 Lean 名额申请，内存值来自采样。二者都不能用来推算累计核验耗时。

### 2. 生成站点配置

把域名解析到主机，选择主机实际持有的 IPv4 地址。使用专用域名并确认同意所用证书颁发机构的条款后再启动网关。以下两个地址为文档示例，需要替换。输出目录必须尚未创建，且应位于仓库之外。账号工具在终端隐藏输入密码，只创建新的校验文件。

```sh
umask 077
site=/etc/tenon-gateway
"$py" -IB tools/render_gateway.py --host panel.example.org --bind 192.0.2.10 --out "$site"
"$py" -IB tools/create_account.py --username owner --out "$site/account.caddy"
chown root:tenon-gateway "$site" "$site/Caddyfile" "$site/public-host" "$site/account.caddy"
chmod 0750 "$site"
chmod 0640 "$site/Caddyfile" "$site/public-host" "$site/account.caddy"
install -d -o tenon-gateway -g tenon-gateway -m 0700 /var/lib/tenon-gateway
ln -sT "$release" /opt/tenon-access/current
```

`public-host` 与 Caddyfile 必须使用同一域名。程序不接受 URL、路径、通配符和端口作为域名。替换密码时先生成新校验文件，确认权限后原子替换原文件并重启登录服务。旧会话会在校验值变更后失效。请将账号、会话库、证书和真实站点配置保存在仓库之外。

### 3. 仅在新主机启用

核对三个 [systemd 服务文件](deploy/)，确认路径、用户、资源限制和监听端口符合实际环境。以下步骤用于首次安装。已有面板时无需重复安装或重启它。

```sh
install -m 0644 deploy/tenon-*.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now tenon-panel tenon-access
runuser -u tenon-gateway -- /usr/local/bin/tenon-caddy validate --config "$site/Caddyfile" --adapter caddyfile
systemctl enable --now tenon-gateway
systemctl is-active tenon-panel tenon-access tenon-gateway
```

用新的浏览器会话核对登录页。匿名访问 `/api/capabilities` 应返回 401，外部访问 `/_tenon_internal/check` 应返回 404。登录后再核对面板和退出操作。退出后原会话访问受保护资源应返回 401。网站登录与工作区里的模型供应商登录互相独立。

### 更新和回退

只更新登录服务时，先在新目录完成依赖、测试和配置检查，记录 `readlink -f /opt/tenon-access/current`。保留现用网关、账号文件和 `/var/lib/tenon-access/`。确认新旧会话库格式兼容后，在同一文件系统上建立临时符号链接，以 `mv -Tf` 替换 `current`，再执行 `systemctl restart tenon-access`。若检查失败，可按同样方法换回原目录。工作区及研究数据使用独立的备份流程。

## 本地验证

测试使用临时账号、临时数据库和模拟的面板。浏览器测试另需 Playwright、Chromium、WebKit 及 OpenSSL。可设置 `TENON_TEST_WEBKIT` 指定 WebKit 启动程序。

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install --require-hashes --only-binary=:all: -r requirements.lock
.venv/bin/python -B -m unittest discover -s tests
.venv/bin/python -m pip install playwright
.venv/bin/python -m playwright install chromium webkit
.venv/bin/python -IB tools/browsers.py
.venv/bin/python -IB tools/review.py
```

`tools/review.py` 将不同视口的截图写入已忽略的 `artifacts/`。这些检查不会连接线上工作区或提交真实模型请求。
