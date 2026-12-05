# Dudu Air 联机服务

V14 客户端与服务端使用房间协议 13、地图版本 2。创建、加入和恢复房间要求两项版本匹配。同一房间的玩家应打开主机给出的同一个游戏地址。历史 V13 页面和服务由原部署独立提供。

## 启动 V14 局域网游戏

使用 Node.js 22.12 或更高版本，从项目根目录首次安装和构建。

```powershell
npm ci
npm ci --prefix server
npm run build
```

| 场景 | 入口 | 页面目录 | 默认监听 |
| --- | --- | --- | --- |
| 本机双浏览器试玩 | `npm run lan:local` | `dist/pages-v14/` | `127.0.0.1:8787` |
| 同一局域网设备 | `npm run lan`，或在 Windows 双击[启动局域网.cmd](../启动局域网.cmd) | `dist/pages-v14/` | 所有 IPv4 接口的 `8787` 端口 |

双击脚本最终调用 `npm run lan`：缺少服务依赖时先执行 `npm ci --prefix server --omit=dev`，缺少 `dist/pages-v14/index.html` 时先执行 `npm ci` 和 `npm run build`，随后启动服务。终端会列出访问地址。同一局域网的设备打开主机打印的同一个局域网地址；`127.0.0.1` 只在本机有效。从该地址进入多人联机后建房或输入房间号。若改用 V14 离线单文件加入，则在多人联机中填写主机打印的“主机游戏地址”，再打开主机游戏页。创建者把六位房间号或邀请链接发给其他设备，私密房另行提供密码。

如果另一台设备打不开页面，检查两台设备能否互通、接入点是否开启客户端隔离，以及主机的入站防火墙是否允许当前网络访问配置的 TCP 端口。默认端口为 8787。浏览器可从这个 HTTP 游戏入口连接同源 WebSocket。若设备要求安全上下文，用设备信任的证书提供 HTTPS 和 WSS。

## 独立服务端

部署目录保持 `server/`、`src/club/shared/`、`src/club/personal/catalog.js` 和根 `package.json` 的相对路径。一起分发 `server/package-lock.json`。同时托管前端时，将 V14 放入 `dist/pages-v14/`。在部署根目录安装服务依赖。

```sh
npm ci --omit=dev --prefix server
```

在部署根目录运行 `node server/index.mjs` 或 `npm start --prefix server`。服务默认托管 `dist/pages-v14/`。`npm run lan` 和 `npm run lan:local` 也使用同一目录。

服务默认监听 `127.0.0.1:8787`。通过环境变量配置，或复制 [环境变量示例](.env.example) 为 `server/.env` 后运行 `node --env-file=server/.env server/index.mjs`。环境变量中的 `DUDU_HOST` 优先于 `--lan`，同网访问使用 `0.0.0.0`。如需修改页面目录，设置 `DUDU_STATIC_DIR`。相对路径按启动时的工作目录解析。空字符串会关闭静态托管，WebSocket 和健康检查仍可使用。

局域网默认使用 `/ws`。公网将新版服务的 `DUDU_SOCKET_PATH` 设为 `/v14/ws`，在 HTTPS 反向代理中将该路径的 Upgrade 和长连接转发至新版服务。`DUDU_ORIGINS` 填写允许的前端协议与主机。健康检查使用 `GET /healthz`，其中 `worldVersion` 是地图版本，`bytesPerSecond` 是压缩前的应用消息字节数，`wireBytesPerSecond` 是写入 WebSocket TCP 连接的字节数。若所有连接均由同一个代理 IP 转发，按实际容量配置 `DUDU_MAX_CLIENTS_PER_IP`。

房间和续接令牌保存在运行中的服务。停止进程会结束当前房间。升级时应安排在空闲时段，并保留上一个版本的整个部署目录及其依赖锁。恢复旧目录和代理指向后重新运行健康检查与双端入房测试。

## 规则与检验

- 服务每秒模拟 30 步，每秒发送 15 个快照。玩家位置、输入冷却、碰撞和结算由服务维护。短时间离线保留 30 秒席位，以中立输入继续飞行，游戏继续处理伤害和复活。续接成功后更新令牌。
- 对决每队至少一人，开局人数差最多一人。战斗中仅允许补入人数较少的队伍。空队持续 12 秒结束，现有分数用于判定结果。自由联飞可在飞行中补入，武器可关闭或仅展示效果，房主可返回等候室。
- 对决越界给予 8 秒返回时间。撞击、落水或超时后，最近 8 秒攻击过该玩家的敌方按最后命中优先判定击杀，其余近期敌方攻击者记助攻。同一模拟步产生的双方死亡合并计入最终分数。
- `npm test --prefix server` 运行权威模拟和真实 WebSocket 客户端测试。设置 `DUDU_LAN_E2E=1` 可加测局域网 HTTP 入口，该用例读取默认静态目录 `dist/pages-v14/`。压力用例通过本地 TCP 代理加入 50、100、200 毫秒往返时延和抖动。
- `npm run build` 生成 `dist/pages-v14/` 和离线单文件。准备好页面和依赖后，可用下列配置复跑局域网与 2、4、8 客户端测试，约两分钟。2、4 客户端各跑 12 秒，8 客户端持续发送 90 秒输入。

```powershell
$env:DUDU_LAN_E2E = '1'
$env:DUDU_STRESS_SECONDS = '90'
$env:DUDU_STRESS_CLIENTS = '2,4,8'
npm test --prefix server
```
