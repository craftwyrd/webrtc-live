# 部署到公网服务器

本教程先部署视频和聊天，再按需增加语音。以下命令以 Ubuntu/Debian 为例；除特别说明外，都在**项目根目录**执行，使用根目录的 `docker-compose.yaml`。

## 1. 准备环境

- 一台有公网 IP 的 Linux 服务器，安装 Docker Engine 和 Docker Compose v2。
- 一个域名，A 记录指向服务器公网 IPv4。只有 IPv6 链路也已经部署并验证时才添加 AAAA 记录。
- 主播和观众使用较新的 Chrome/Edge；手机可以观看，屏幕共享能力取决于浏览器。
- 在云安全组和系统防火墙放行 `80/TCP`、`443/TCP`、`8003/UDP`。`1935/TCP` 仅在 OBS RTMP 推流时需要；不要对公网开放 `1985`、`8080`。

先确认工具可用：

```sh
docker --version
docker compose version
```

将仓库下载到服务器并进入项目根目录。后续示例的 `example.com`、公网 IP 和密钥都需要换成自己的实际值。

## 2. 配置并启动应用

```sh
cp .env.example .env
cp deploy/srs/rtc.conf.example deploy/srs/rtc.conf
nano .env
```

至少修改：

```dotenv
SITE_NAME=我的直播间
SRS_CANDIDATE=203.0.113.10
SRS_RTC_EIP=203.0.113.10:8003
```

`203.0.113.10` 是文档示例地址，必须换成服务器真实公网 IP。`SRS_API_ORIGIN` 和 `SRS_HTTP_ORIGIN` 留空即可，Compose 会把 Node 连接到 `srs` 容器。

编辑 `deploy/srs/rtc.conf`，把 `replace-with-a-long-random-srs-token` 替换为自己生成的随机值：

```sh
openssl rand -hex 32
nano deploy/srs/rtc.conf
docker compose config --quiet
docker compose up -d --build
docker compose ps
curl http://127.0.0.1:21080/healthz
curl http://127.0.0.1:21080/rtc/srs-natmap.json
```

应看到服务处于运行状态，健康接口返回 `ok`，映射接口的 `eip` 与 `.env` 一致。该健康检查只证明 Node 在运行，**没有验证 SRS 和 UDP 链路**。

填写 `ADMIN_USERNAME`、`ADMIN_PASSWORD` 初始化管理员，并把 SRS API token 同步到 `.env` 的 `SRS_API_TOKEN`。`rtc_bearer_enabled on` 拒绝无 token 的直连请求；Node 认证上游，公开房间仍保持免登录观看。推流通过 Node 和 SRS `on_publish` 双重校验；观看通过 `on_play` 校验一次性票据，私密房间仅受邀用户和房主、管理员可看。模板已关闭静态 HLS / HTTP-FLV 旁路。旧配置需要启用 RTC bearer、补上 hook 并重启 SRS，详见[推流鉴权部署说明](../docs/publishing-auth.md)。

## 3. 配置域名和 HTTPS

示例使用 Nginx 和 Let's Encrypt。先确认域名解析正确，80 端口可以从公网访问。

在没有其他服务占用 80 端口的新服务器上，可先申请证书：

```sh
sudo apt update
sudo apt install -y nginx certbot
sudo systemctl stop nginx
sudo certbot certonly --standalone -d example.com
sudo systemctl start nginx
sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/webrtc-live
sudo nano /etc/nginx/sites-available/webrtc-live
```

已有网站时用自己的证书或 Certbot webroot 方式，避免中断现有网站。模板中需要替换域名和证书路径；如果改过 `PORT`，也要修改 Node 的两处 `proxy_pass` 端口。

```sh
sudo ln -s /etc/nginx/sites-available/webrtc-live /etc/nginx/sites-enabled/webrtc-live
sudo nginx -t
sudo systemctl reload nginx
curl https://example.com/healthz
```

网站应通过 HTTPS 打开，不能只转发 `/watch`。模板同时支持页面、API、WHIP/WHEP 和聊天 WebSocket，并禁止公网访问 `/internal/`。

`certonly --standalone` 的续期仍需要释放 80 端口。安排自动续期前选择合适的 webroot 或停启钩子，并用 `certbot renew --dry-run` 验证；不要把首次申请成功当成续期已经配置好。

## 4. 实际验证一次直播

1. 打开 `https://example.com/publish` 注册或登录，申请 `live/livestream`；管理员登录 `/admin` 审批后，主播选择该房间并共享屏幕推流。
2. 在另一个浏览器打开 `https://example.com/watch`，点击播放。
3. 用手机移动网络再观看一次，验证公网 UDP 链路。仅在服务器或同一局域网测试不能证明公网可用。
4. 在两个浏览器互发文字和小于 5 MB 的 PNG/JPEG/WebP 图片，验证 WebSocket 和上传。
5. 打开 `/admin` 修改标题，再刷新观看页检查保存结果。

OBS 推荐选择 WHIP，使用 `/publish` 的“OBS 凭证”给出的服务器地址和 Bearer 令牌。RTMP 则在串流密钥后增加 `?publish_token=推流凭证`，详见[推流鉴权](../docs/publishing-auth.md)。观看页使用相同 app / stream，不要让 OBS 和浏览器同时发布同一条流。

## 常用维护命令

```sh
docker compose logs --tail=100 webrtc-live srs
docker compose restart srs
docker compose up -d --build webrtc-live
docker compose stop
```

改 `.env` 后用 `docker compose up -d` 重建受影响的容器；仅 `restart` 不会更新容器环境变量。修改 SRS 挂载配置文件后，重启 SRS 即可。

数据保存在 `app-data` 命名卷：房间资料、映射记录、语音禁麦记录和聊天图片。聊天文字与在线状态仅保存在进程内存，重启后会清空。

备份时停止 Node 以避免写入中途复制：

```sh
mkdir -p backup/app-data
docker compose stop webrtc-live
docker compose cp webrtc-live:/var/lib/webrtc-live/. backup/app-data/
docker compose start webrtc-live
```

妥善另行保存 `.env`、SRS/LiveKit 私有配置和证书。`docker compose down` 默认保留卷；**`down -v` 会删除数据卷，不要把它作为普通重启命令。**

旧版使用绑定目录 `webrtc-live/` 或 `deploy/webrtc-live/data/`。升级到命名卷前备份原目录，将内容导入新卷并确认文件属于容器的 `node` 用户（UID 1000）；否则会看到空房间或写入权限错误。已有自定义 `VOICE_MODERATION_STATE_FILE` 的部署也要一并迁移该文件。

## 可选：LiveKit 语音房

先确认视频已经正常。本节以 LiveKit 和网站在同一台公网服务器为例。

```sh
cp deploy/livekit/livekit.yaml.example deploy/livekit/livekit.yaml
openssl rand -hex 32
```

生成独立的 LiveKit API secret 和禁麦管理 token，修改 `.env`：

```dotenv
LIVEKIT_PUBLIC_URL=wss://example.com/livekit/
LIVEKIT_API_URL=http://livekit:7880
LIVEKIT_API_KEY=your-livekit-key
LIVEKIT_API_SECRET=替换成随机密钥
VOICE_MODERATOR_TOKEN=替换成另一个随机密钥
```

在 `deploy/livekit/livekit.yaml` 的 `keys` 中填写同一个 API key/secret。放行 `7881/TCP` 和 `7882/UDP`，然后启动：

```sh
docker compose --profile voice config --quiet
docker compose --profile voice up -d
docker compose logs --tail=50 livekit livekit-redis
```

在两个观看页加入语音房，开麦并验证相互能听到。离开时检查麦克风确实关闭。API secret 只配置在后端；禁麦管理 token 只交给主播端。

家庭 NATMap 的状态 JSON 只用于记录 LiveKit 映射，**不会改写 LiveKit 发给浏览器的 ICE 候选地址**。语音仍需独立解决可达的 UDP/TCP/TURN 链路。

## 仅复制部署包的情况

通常直接在项目根目录构建最简单。若目标服务器只存放 `deploy/`，需要先把**包含本次代码的镜像**发布到自己的仓库，或在构建机器打包：

```sh
docker compose build webrtc-live
docker image save -o webrtc-live.tar webrtc-live:local
```

把 `webrtc-live.tar` 和 `deploy/` 传到目标服务器；该文件可能很大，无需提交到 Git。在目标服务器执行：

```sh
docker image load -i webrtc-live.tar
cd deploy
cp .env.example .env
cp srs/rtc.conf.example srs/rtc.conf
```

然后按上文修改部署包自己的 `.env` 与 `srs/rtc.conf`，执行 `docker compose up -d`。此模式使用 `deploy/docker-compose.yaml`，没有源码构建步骤。使用自己的镜像仓库时，将 `APP_IMAGE` 改为对应地址。

模板文件的名字始终带 `.example`；包含真实配置的 `.env`、`rtc.conf`、`livekit.yaml` 已被 Git 忽略。
