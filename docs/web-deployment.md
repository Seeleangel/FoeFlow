# FoeFlow 网页版部署

```sh
npm ci
npm run build:web
npm run preview:web -- --host 127.0.0.1
```

浏览终端给出的地址加上 `/foeflow/`。网页产物位于 `dist-web/`。网页版采用本地优先存储，文章、草稿和审核输入会同步到 Node.js 账号服务；静态托管需与该服务配合。

## HTTPS 托管

1. 将 `dist-web/` 的内容放入新的静态发布目录下的 `foeflow/` 文件夹，将 `/var/www/foeflow-web-current` 指向该发布目录。
2. 在现有 HTTPS server 中包含 [静态与代理路由](../deploy/foeflow-web.nginx.conf)，把 [模型代理片段](../deploy/foeflow-model-proxy.nginx.conf) 安装到其指定位置。确认服务器将 `.wasm` 作为 `application/wasm` 提供。
3. 运行 `nginx -t` 后重载。旧发布目录及旧配置留作回退。现有 `/api/v1/` 和 `/admin` 仍由桌面许可证服务负责。

网页以 SQLite WASM 和 IndexedDB 保存本机数据。部署的内容安全策略允许本地脚本编译 WASM。模型请求统一进入 Node 后端的 `/foeflow/model/chat/completions` 与 `/foeflow/model/images/generations`，经现有 httpOnly 会话和 Origin 校验后转发到固定校内上游；后端限制 body 大小及账号/IP 频率，浏览器不能指定上游 URL。`ECNU_API_KEY` 只由服务端环境变量注入，不进入浏览器存储或请求头。离线 `scripts/audit-eval/` 仍保留独立直连与环境变量 key，用于本地评估。

## 验证

```sh
npm test -- --run
npm run build
npm run build:web
python3 tests/web/smoke.py
```

浏览器验收脚本需安装 Python Playwright 与 Chromium。它覆盖启动、模板排版、Word 导出、刷新后的草稿读取、图片压缩、模型配置、文字审核与写作对话。模型回复用测试数据模拟；不会发送真实密钥、正文或消耗模型额度。可通过 `FOEFLOW_WEB_URL` 指向实际部署地址复验。

## 邮件箱

安装 Node.js 24，运行 `npm ci --prefix mail-server --omit=dev --ignore-scripts`。将 `mail-server/` 发布到独立服务目录，使用 [systemd 模板](../deploy/foeflow-mail.service) 和 [Nginx 路由模板](../deploy/foeflow-mail.nginx.conf)。后端仅监听回环地址，需能通过 TLS 访问 `imap.163.com:993`。使用独立服务用户与私有状态目录。

邮箱配置与账号分离：`accounts` 只保存账号和工作区，163 授权配置加密存放于 `mailboxes`，旧 `accounts.mailbox` 启动事务迁移后清空并仅留回滚版本。未连接邮箱也能使用审稿、写作和导出；邮箱页仅承担邮件连接与阅读。`mail_events` 仅为后续邮件触发任务预留唯一事件结构。

服务配置 `/etc/foeflow-mail/server.env` 包含 `FOEFLOW_MAIL_DB`（私有 SQLite 路径）、`FOEFLOW_MAIL_ORIGIN`（实际 HTTPS 来源，不带路径）、`FOEFLOW_MAIL_PORT`（空闲端口）及 `ECNU_API_KEY`（模型上游密钥）。邮箱加密密钥沿用既有私有文件，重部署不得重新生成覆盖；数据库与密钥分别备份并限制访问。

本地开发在仓库根目录执行 `npm run dev:full`，会同时启动 mail-server 与 Vite，并默认配置 `FOEFLOW_MAIL_DEV_TARGET`、本地数据库和 `~/.foeflow/mail-key`。需要真实模型时另设 `ECNU_API_KEY`；mock 评估无需该变量。

## 备份与恢复

**备份包含文章、草稿、审核输入及加密的邮箱授权配置，必须按私密数据限制访问和传输。** SQLite 与 `mail-key` 必须一起备份；重新生成 `mail-key` 会使历史邮箱配置无法解密。不要把备份放进 Web 发布目录。

服务运行期间也可执行一致性备份；输出目录必须不存在，脚本不会覆盖旧备份：

```sh
node /opt/foeflow-mail/current/backup.mjs \
  /var/lib/foeflow-mail/mail.sqlite \
  /etc/foeflow-mail/key \
  /var/backups/foeflow-manual-20261119
chmod 600 /var/backups/foeflow-manual-20261119/mail.sqlite \
  /var/backups/foeflow-manual-20261119/mail-key
```

恢复到干净目录并验证登录、邮件和云端数据：

```sh
systemctl stop foeflow-mail
install -d -m 700 /var/lib/foeflow-mail-restored
install -m 600 /var/backups/foeflow-manual-20261119/mail.sqlite /var/lib/foeflow-mail-restored/mail.sqlite
install -m 600 /var/backups/foeflow-manual-20261119/mail-key /var/lib/foeflow-mail-restored/mail-key
FOEFLOW_MAIL_DB=/var/lib/foeflow-mail-restored/mail.sqlite \
FOEFLOW_MAIL_KEY_FILE=/var/lib/foeflow-mail-restored/mail-key \
FOEFLOW_MAIL_ORIGIN=https://foeflow.example.edu.cn \
FOEFLOW_MAIL_PORT=3000 \
ECNU_API_KEY="$ECNU_API_KEY" \
node /opt/foeflow-mail/current/server.mjs
```

使用原账号登录，检查邮件及文章、草稿、审核记录。验证完成后恢复原 `FOEFLOW_MAIL_DB` 和 systemd 密钥配置，再执行 `systemctl start foeflow-mail`。本流程仅按需手动执行，不配置定时任务。

网页入口统一登录，用户名和密码自助注册，不使用邀请码。原邮件账号与邮箱配置可继续使用。网页登录会话保护邮件接口及固定校内模型转发，代理需启用 Nginx 的 `auth_request`。邮件按 30 封分页读取收件箱，已读样式以 163 的实际状态为准。

工作区按账号隔离浏览器数据。旧版未绑定账号的资料不自动分配；在设置中可主动导入到一个空工作区，原快照保留，模型密钥需重新填写。

本地 Web 开发使用 `FOEFLOW_MAIL_DEV_TARGET` 指向本地后端地址，`FOEFLOW_MAIL_ORIGIN` 需匹配浏览器实际来源。运行 `npm test --prefix mail-server` 验证注册、会话、账户隔离、授权加密、邮件与附件权限，以及 IMAP 的只读查询与单封已读操作；浏览器验收用 `tests/web/mail-fixture.mjs` 和 `tests/web/mail.py`，不使用真实授权码。
