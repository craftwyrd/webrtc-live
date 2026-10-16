# WebRTC Live

一个基于 **Vue 3 + Node.js + SRS** 的直播教学项目。跟着教程，你可以先在本机完成推流和观看，再把它部署到自己的服务器。

已有功能：浏览器屏幕/摄像头推流、低延迟观看、直播间资料、在线人数、文字与图片聊天。LiveKit 语音房和 Windows 弹幕窗口是可选扩展。

支持主播登录、按房间申请推流、长期或临时审批、管理员查看在线直播和强制下播。观众免登录。首次运行请按[推流鉴权配置](docs/publishing-auth.md)设置管理员和 SRS 回调。

首页提供直播大厅，长期授权主播可编辑自己的固定房间。推、拉流可独立选择默认 / IPv6 媒体线路，页面可查看实际连接端点，见[房间与媒体线路说明](docs/rooms-and-media-routes.md)。

## 1. 先在本机跑通

准备好 **Docker 和 Docker Compose v2**。Windows 可以使用 Docker Desktop（Linux 容器模式）。下面命令都在项目根目录执行。

```sh
cp .env.example .env
cp deploy/srs/rtc.conf.example deploy/srs/rtc.conf
docker compose up -d --build
docker compose ps
```

启动前在 `.env` 填写 `ADMIN_USERNAME`、`ADMIN_PASSWORD` 和 `SRS_API_TOKEN`，将该 token 同步到 `deploy/srs/rtc.conf` 的 `http_api.auth.token`。首次启动会构建应用镜像并下载 SRS。本机演示不需要域名、NATMap 或 LiveKit。

1. 打开 [推流页](http://127.0.0.1:21080/publish)，注册或登录，申请 `live/livestream`；管理员在 `/admin` 批准后，选择房间和屏幕/摄像头开始推流。
2. 另开一个标签页，打开 [观看页](http://127.0.0.1:21080/watch)，点击开始播放。
3. 打开 [房间管理](http://127.0.0.1:21080/admin)，修改标题和主播名称并保存。

默认观看房间是 `live/livestream`。如果获批房间为 `live/camera`，观看时使用 `/watch?app=live&stream=camera`。**推流与观看的 app、stream 必须一致。**

检查服务：

```sh
curl http://127.0.0.1:21080/healthz
curl http://127.0.0.1:21080/rtc/srs-natmap.json
docker compose logs --tail=50 webrtc-live srs
```

前两个接口应返回 `{"status":"ok"}` 和包含 `"eip":"127.0.0.1:8003"` 的 JSON。第二个接口沿用 NATMap 的名字，也支持返回固定媒体地址。

## 2. 理解直播链路

| 名称 | 通俗解释 | 本项目里的作用 |
| --- | --- | --- |
| SRS | 收到直播并转发给观众的流媒体服务 | 处理视频和音频 |
| WHIP | 浏览器向服务器推流的 HTTP 协商接口 | `/rtc/v1/whip/` |
| WHEP | 浏览器观看直播的 HTTP 协商接口 | `/rtc/v1/whep/` |
| eip | 观众能连接到的媒体地址，格式为 `主机:端口` | 固定地址或 NATMap 动态地址 |
| NATMap | 在部分家庭网络中维持 UDP 公网映射的工具 | 仅家庭宽带进阶方案使用 |

```mermaid
flowchart LR
  P[主播浏览器] -->|HTTP 协商 WHIP| W[网站 / Node.js]
  V[观众浏览器] -->|HTTP 协商 WHEP| W
  W -->|转发协商| S[SRS]
  P -->|UDP 音视频| S
  S -->|UDP 音视频| V
```

**网页能打开，不等于媒体能连接。** HTTPS/Nginx 负责网页和协商；音视频通常直接走 SRS 的 UDP 端口，普通 HTTP 反向代理不会转发这部分数据。

## 3. 部署给其他人访问

第一次部署建议选 **一台有公网 IP 的 Linux 服务器 + 一个域名 + HTTPS**，按[服务器部署教程](deploy/README.md)操作。

通常只需要改 `.env` 中的这些值：

```dotenv
SITE_NAME=我的直播间
SRS_CANDIDATE=你的服务器公网IP
SRS_RTC_EIP=你的服务器公网IP:8003
```

上面的中文是说明文字，请替换为实际值。`SRS_CANDIDATE` 不带端口；`SRS_RTC_EIP` 带端口。需要公网服务器的安全组和系统防火墙同时允许 `8003/UDP`。

| 部署情况 | 阅读文档 |
| --- | --- |
| 公网服务器，最适合第一节部署课 | [服务器部署](deploy/README.md) |
| 家庭服务器、OpenWrt/ImmortalWrt、NATMap | [家庭宽带部署](docs/home-deployment.md) |
| 更换端口、媒体地址、数据目录、语音服务 | [配置说明](docs/configuration.md) |
| 录制教学视频、安排课程、后续改造 | [教学路线与代码建议](docs/teaching.md) |

## 4. 修改代码和本地开发

建议使用 **Node.js 22.22 或更新的 LTS 版本**，满足当前 LiveKit 依赖的要求。只使用 Docker 时无需在宿主机安装 Node.js。

已按第 1 节启动过 Docker 的话，先停止容器里的网站，保留 SRS：

```sh
docker compose stop webrtc-live
npm ci
npm run dev
```

访问 [开发观看页](http://127.0.0.1:5173/watch) 或 [开发推流页](http://127.0.0.1:5173/publish)。Node 自动读取根目录 `.env`，Vite 的 API 代理自动跟随 `PORT`；修改 `.env` 后重启开发服务。

只运行 `npm run dev` 不会启动 SRS。没有 Docker 时，需要自行安装并启动 SRS，再填写 `SRS_API_ORIGIN` 和 `SRS_HTTP_ORIGIN`。

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | Node API + Vite 实时开发 |
| `npm run build` | 构建网页到 `dist/` |
| `npm start` | Node 提供已构建的网站，使用前先 build |
| `npm test` | 构建并运行后端与配置测试 |
| `npm run check` | 后端语法检查 |

代码入口：`src/views/` 是页面，`src/composables/` 是推流/播放/聊天逻辑，`server/app.js` 是 HTTP/WebSocket 服务，`server/config.js` 是运行配置。

## 5. 常见问题

| 现象 | 先检查什么 |
| --- | --- |
| 无法调用摄像头或屏幕共享 | 使用 `localhost`/`127.0.0.1` 或有效 HTTPS；局域网裸 HTTP 通常不具备媒体权限 |
| 网站正常，但播放一直连接中 | 媒体地址是否能被观众访问，UDP 端口是否放行；远程观看不能填 `127.0.0.1` |
| WHIP/WHEP 返回 502/504 | SRS 是否启动、`SRS_API_ORIGIN` 是否正确、反向代理是否配置正确 |
| 映射接口返回 503 | NATMap 模式还没有回调；固定地址部署请填写 `SRS_RTC_EIP` |
| 聊天不能实时同步 | 浏览器开发工具中 `/ws/presence` 是否成功升级为 WebSocket，代理是否带 Upgrade 头 |
| 点击语音提示未配置 | LiveKit 是可选项，按[可选语音部署](deploy/README.md#可选livekit-语音房)配置 |
| 图片上传报 413 | 单张图片最多 5 MB；Nginx 请求上限设为 6 MB，预留 multipart 开销 |

更多部署步骤、备份和排查方法见[部署教程](deploy/README.md)。
