# 配置说明

## 配置改在哪里

源码开发和根目录 Compose 都使用项目根目录 `.env`。独立部署包使用 `deploy/.env`。从对应的 `.env.example` 复制，不要把两种运行方式的配置混用。

Node 启动时读取 `.env`，已有的进程环境变量优先。前端从 `/api/config` 读取站点名称和媒体线路，密钥不下发；更换域名或媒体地址无需重新构建网页，但要重新启动 Node / 重建容器。

本机开发复用局域网现有 SRS 时，参照[本地开发连接局域网 SRS](local-srs-development.md)，同时配置 SRS 上游地址、媒体地址和返回本机的推流鉴权回调。

## 视频与网站

| 配置 | 默认行为 | 何时修改 |
| --- | --- | --- |
| `SITE_NAME` | `WebRTC Live` | 网站名称，建议使用简短名称 |
| `HOST` | Node 监听 `0.0.0.0` | 限制原生 Node 监听地址；容器内固定 `0.0.0.0` |
| `PORT` | `21080` | 原生 Node 端口或 Docker 宿主端口；容器内仍为 21080 |
| `APP_BIND` | `127.0.0.1` | Docker 宿主绑定地址；本机 Nginx 代理无需开放 Node 公网端口 |
| `APP_IMAGE` | `webrtc-live:local` | 使用自己构建或发布的镜像 |
| `SRS_IMAGE` | `ossrs/srs:v8` | SRS 镜像版本；录制课程前应固定已验证的版本/摘要 |
| `SRS_CANDIDATE` | 示例为 `127.0.0.1` | SRS 默认候选主机，仅 IP/域名，不含端口 |
| `SRS_RTC_PORT` | `8003` | Docker 宿主媒体端口，转发到 SRS 容器的 8003 |
| `SRS_RTC_EIP` | 示例为 `127.0.0.1:8003`，后端未配置时为空 | 浏览器可达的固定媒体地址；留空才使用 NATMap |
| `SRS_IPV6_EIP` | 空 | 可选 IPv6 备用媒体地址，如 `[2001:db8::10]:8003` 或 AAAA 域名与端口 |
| `SRS_API_ORIGIN` | Node 为 `http://127.0.0.1:1985`，Compose 为 `http://srs:1985` | WHIP/WHEP 与 SRS API 上游，空值自动选择对应运行方式 |
| `SRS_HTTP_ORIGIN` | Node 为 `http://127.0.0.1:8080`，Compose 为 `http://srs:8080` | SRS 播放器静态资源上游 |
| `VITE_BACKEND_ORIGIN` | `http://127.0.0.1:PORT` | 只用于 Vite 开发代理，远程后端开发时覆盖 |

`SRS_API_ORIGIN`、`SRS_HTTP_ORIGIN` 必须是 HTTP(S) origin，不包含用户名、密码、路径或查询参数。媒体 eip 支持 IPv4、域名和 `[IPv6]:端口`。

例如，把宿主媒体端口改为 9000：

```dotenv
SRS_CANDIDATE=media.example.com
SRS_RTC_PORT=9000
SRS_RTC_EIP=media.example.com:9000
```

放行 `9000/UDP`，然后 `docker compose up -d`。SRS 容器内仍监听 8003，无需修改 `rtc.conf`。域名必须指向媒体服务器并使用直连解析，普通 HTTP CDN 不转发 WebRTC UDP。

页面、信令和媒体可以使用不同地址。家庭部署尤其不能把公网网站的云端 HTTPS 地址直接当成家庭 SRS 的媒体地址。

## 推流账号与审批

| 配置 | 用途 |
| --- | --- |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | 仅首次初始化管理员，已有管理员不被覆盖；必须同时填写 |
| `AUTH_COOKIE_SECURE` | HTTPS 用 `true`，本机 HTTP 用 `false`；未设置时 production 默认 true |
| `TRUST_PROXY` | 默认不信任转发头；示例信任受控本机/内网代理，用真实客户端 IP 限流；Node 端口须限制访问 |
| `SRS_API_TOKEN` | Node 调用 SRS 管理 API 和 RTC 信令的 bearer token，与 SRS 配置相同，仅供后端使用 |
| `AUTH_STATE_FILE` | 默认 `.data/auth.json`，Docker 为 `/var/lib/webrtc-live/auth.json` |

临时与长期授权由管理员按房间审批。SRS hook 和 Nginx 路由调整见[推流鉴权部署说明](publishing-auth.md)。

## NATMap 回调

| 配置 | 用途 |
| --- | --- |
| `NATMAP_SYNC_TOKEN` | Node 校验 `X-NATMap-Token`，回调脚本必须使用相同值；为空时兼容旧回调 |
| `SRS_NATMAP_SYNC_URL` | 路由器环境变量，回调到家庭服务器 `/internal/srs-natmap` |
| `LIVEKIT_NATMAP_SYNC_URL` | 路由器环境变量，可选 `/internal/livekit-natmap` |

回调 URL 只在路由器脚本环境设置，不是 Node 的 SRS 连接地址。NATMap 模式设置 `SRS_RTC_EIP=`；非空固定地址始终优先于磁盘保存的 NATMap 状态。

## 数据保存位置

| 配置 | 原生 Node 默认文件 |
| --- | --- |
| `SRS_NATMAP_STATE_FILE` | `.data/srs-natmap.json` |
| `LIVEKIT_NATMAP_STATE_FILE` | `.data/livekit-natmap.json` |
| `ROOMS_STATE_FILE` | `.data/rooms.json` |
| `VOICE_MODERATION_STATE_FILE` | `.data/voice-moderation.json` |
| `UPLOAD_DIR` | `.data/uploads/`，按日期保存图片 |

Docker 默认都位于 `/var/lib/webrtc-live/`，由 `app-data` 命名卷持久化。如覆盖为其他容器路径，必须自行增加对应的持久化挂载并保证 `node` 用户可写。原生 Node 的相对自定义路径以进程工作目录为基准，建议填写绝对路径。

聊天单条文字上限为 50 字符，图片上限 5 MB，接受 PNG/JPEG/WebP；这些是目前的代码约束，不是 `.env` 配置。直播间的 `capacity: 8` 目前是展示元数据，不是实际限流或人数上限。

## 可选语音

| 配置 | 用途 |
| --- | --- |
| `LIVEKIT_PUBLIC_URL` | 浏览器连接的 `wss://` 地址，如 `wss://example.com/livekit/` |
| `LIVEKIT_API_URL` | Node 连接的 HTTP API，容器内通常是 `http://livekit:7880` |
| `LIVEKIT_API_KEY` | 与 LiveKit 配置里的 key 一致 |
| `LIVEKIT_API_SECRET` | 与 LiveKit 配置里的 secret 一致，只供后端使用 |
| `VOICE_MODERATOR_TOKEN` | 主播端调用禁麦接口的管理凭证 |

不使用语音时全部留空。缺少语音配置时 token 或禁麦接口返回 503，但视频和聊天可以独立使用。

## 端口速查

| 端口 | 协议 | 用途与访问范围 |
| --- | --- | --- |
| 5173 | HTTP | Vite 开发页面，不用于生产 |
| 21080 | HTTP / WS | Node 网站/API/聊天；Docker 默认仅宿主回环可访问 |
| 80 / 443 | HTTP / HTTPS / WSS | 公网 Nginx 网站入口 |
| 1935 | TCP | OBS 等工具的 RTMP 推流，按需开放 |
| 1985 | HTTP | SRS 协商和管理 API，默认仅宿主回环与容器网络访问 |
| 8080 | HTTP | SRS 静态播放器，默认仅宿主回环访问 |
| 8003 | UDP | SRS 主要音视频端口；宿主映射可用 `SRS_RTC_PORT` 改动 |
| 8003 | TCP | SRS 模板启用的备用传输监听；默认协议仍是 UDP，未验证 TCP 回退能力 |
| 20080 | HTTP / WS | 家庭部署的内网 Nginx，仅路由器与可信私网代理访问 |
| 7880 / 7881 / 7882 | HTTP / TCP / UDP | 可选 LiveKit 信令 / TCP 媒体 / UDP 媒体 |

## 常用接口

| 接口 | 说明 |
| --- | --- |
| `GET /healthz` | Node 进程健康，不包含 SRS 连通性 |
| `GET /api/config` | 站点名称和公开媒体线路 |
| `GET /api/rooms` | 已保存的房间列表 |
| `GET /api/directory` | 免登录直播大厅：固定房间和正在直播的临时房间，含实际直播状态 |
| `GET /api/rooms/:app/:stream` | 房间资料，无配置时返回通用默认资料 |
| `PUT /api/rooms/:app/:stream` | 保存房间资料，需管理员或该房间的有效长期授权房主登录与 CSRF 校验 |
| `POST /internal/srs-natmap` | 更新 SRS IPv4 UDP 映射，配置 token 时需鉴权 |
| `GET /rtc/srs-natmap.json` | 当前固定媒体地址或 NATMap 地址 |
| `POST /api/chat/images` | multipart 字段 `image`，上传聊天图片 |
| `/ws/presence` | 房间在线状态和聊天 WebSocket |

旧 `/internal/natmap`、`/rtc/natmap.json` 仍作为 SRS 映射兼容接口，使用相同回调 token。Nginx 必须阻止公网访问所有 `/internal/` 路由，不能只阻止新路径。
