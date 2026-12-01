# Dudu Air · 肥嘟嘟飞行俱乐部

让肥嘟嘟驾驶红白小飞机，飞过海港、环礁、峡湾和岩拱。可以自由飞行、挑战四条六环航线，也可以中途跳伞，到水面上划救生圈。

**[立即试玩](https://si-ye.github.io/dudu-air/)**　·　**[下载 V11.1 离线 HTML](https://github.com/Si-Ye/dudu-air/releases/download/v11.1.0/dudu-flight-v11.html)**

在线版用支持 WebGL 2 的浏览器打开。桌面离线游玩时，下载 HTML 后直接双击。手机可用试玩链接进入，支持横屏和竖屏。

## 怎么玩

| 操作 | 电脑 | 手机 |
| --- | --- | --- |
| 接管驾驶 | WASD 控杆，S 抬头，W 低头，A/D 滚转 | 左下摇杆，向下拉抬头，向上推低头 |
| 加速、特技 | 按住 Shift 加速，数字 1–6 做特技 | 加速键和特技轮盘 |
| 看风景 | 拖动环视，C 切镜头，F 切座舱 | 拖动画面，点镜头或座舱键 |
| 跳伞 | E 离机，落地后 WASD 移动 | 点降落伞，落地后用摇杆移动 |
| 拍照 | P 定格，选择机位和滤镜，按快门保存 PNG | 点相机，可拖动取景、双指缩放 |

点顶栏地图可以选择航区，罗盘会标出目的地。点「飞行菜单 → 穿环挑战」可选一条航线，顺着金色光环依次通过六环。扬声器开启后，成功穿环会有提示音。

## 本地开发

使用 Node.js 22.12 或更高版本。在仓库根目录运行：

```sh
npm ci
npm run dev
```

`npm run build` 将 Three.js、程序模型、环境贴图及界面打包到 `dist/dudu-flight-v11.html`。运行 `npm test` 可用本机 Chrome 验证断网启动和驾驶流程。其他回归入口见 [package.json](package.json)。如需指定 Chrome 可执行文件，可设置环境变量 `CHROME_PATH`。

## 许可

本项目采用 [Apache-2.0](LICENSE)。Three.js 使用 MIT 许可证，离线 HTML 中包含其许可文本。飞机、角色和航区景物在运行时由 Three.js 生成，环境颜色图集随游戏内嵌。
