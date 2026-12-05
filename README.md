# Dudu Air · 肥嘟嘟飞行俱乐部

[在线试玩](https://si-ye.github.io/dudu-air/)

V14「星岬天文港」可自由飞行、穿环、拍照和多人联机。五个航区包含海港、环礁、峡湾、岩拱和天文港。游戏使用 WebGL 2，支持键盘、触屏和手柄。

按 G 或点击飞行模式按钮，在自由飞行、自动驾驶和自动航展之间切换。点海图可设目的地。设置支持自定义画质、按键和触控布局。完整操作见[飞行指南](docs/FLIGHT-GUIDE.md)。

## 构建与验证

使用 Node.js 22.12 或更高版本。

```sh
npm ci
npm ci --prefix server
npm run build
```

- 离线试玩时，用支持 WebGL 2 的浏览器打开 `dist/dudu-flight-v14.html`。
- `npm run dev` 启动开发服务器，`npm run build:pages` 生成 `dist/pages-v14-public/`。
- `npm test` 运行离线浏览器测试，`npm run test:v14` 验证 V14 主流程，`npm test --prefix server` 运行联机服务测试。浏览器测试默认使用已安装的 Chrome，也可设置 `CHROME_PATH`。
- `npm run lan:local` 用于本机测试，`npm run lan` 用于同一局域网内的设备。配置见[联机说明](server/README.md)。

## 许可

项目源码采用 [Apache-2.0](LICENSE)。Three.js 采用 MIT 许可。游戏音频的来源及许可见[音频清单](assets/audio/manifest.json)，其中四个用户提供的音效可随本游戏网页再分发。各音效按清单所列条款使用。
