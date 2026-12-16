# WebRTC Live

基于 Vue 3 + Node.js + SRS 的 WebRTC 直播站：浏览器 WHIP 推流、WHEP 低延迟观看、房间与权限管理、聊天弹幕，可选 LiveKit 语音房与 Windows 弹幕窗口。

> 文档正在重写中。

## 快速开始

```sh
cp .env.example .env
cp deploy/srs/rtc.conf.example deploy/srs/rtc.conf
docker compose up -d --build
```

本地开发：`npm ci && npm run dev`（API 21080 端口，Vite 5173 端口）。测试：`npm test`。

## 目录

| 路径 | 内容 |
| --- | --- |
| `src/` | Vue 前端 |
| `server/` | Express + WebSocket 后端 |
| `test/` | 后端测试 |
| `deploy/` | 部署包：compose、SRS / LiveKit / Nginx 配置模板、NATMap 回调脚本 |
| `desktop/overlay/` | 主播桌面弹幕助手（Tauri 2 + Vue 3，Windows） |
| `docs/` | 文档、预览页等资料 |
