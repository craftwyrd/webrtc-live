# 家庭宽带部署：NATMap + 公网 HTTPS 入口

建议先完成 [README 的本机演示](../README.md)，再做这一节。没有 OpenWrt/ImmortalWrt 路由器、可用 UDP 映射或可信私网连接时，先选择[公网服务器部署](../deploy/README.md)。

## 1. 看懂三台设备的分工

| 设备 | 运行内容 | 负责什么 |
| --- | --- | --- |
| 公网服务器 | 域名、证书、公网 Nginx | 提供 HTTPS 网站入口 |
| 家庭服务器 | Node、SRS、内网 Nginx | 网站业务与直播媒体 |
| 家庭路由器 | NATMap、回调脚本 | 维护 UDP 映射并通知 Node |

公网和家庭服务器之间可以用 Tailscale，也可以使用已有的可信私网。Tailscale 在本方案中转发的是网页、聊天和 HTTP 协商，音视频由观众直接连接家庭路由器的映射地址。

```mermaid
flowchart LR
  B[观众浏览器] -->|HTTPS / WSS| E[公网 Nginx]
  E -->|可信私网 HTTP| H[家庭 Nginx :20080]
  H -->|网站 / 聊天| N[Node :21080]
  N -->|鉴权后 WHIP / 匿名 WHEP| S[SRS :1985]
  R[路由器 NATMap] -->|内网 POST 回调| H
  B <-->|UDP 音视频| R
  R <-->|转发到 :8003| S
```

NATMap 的成功回调不保证所有网络都能建立 WebRTC 连接。不同 NAT 类型、防火墙、IPv6 和运营商策略会影响结果，本项目没有内置通用 TURN 兜底。

## 2. 启动家庭服务器

下载完整仓库，在项目根目录复制配置：

```sh
cp .env.example .env
cp deploy/srs/rtc.conf.example deploy/srs/rtc.conf
openssl rand -hex 32
```

在 `.env` 中设置：

```dotenv
SITE_NAME=我的直播间
SRS_CANDIDATE=家庭服务器局域网IP
SRS_RTC_EIP=
NATMAP_SYNC_TOKEN=替换成刚生成的随机值
```

替换中文说明；固定媒体地址必须留空，Node 才会使用路由器同步的动态映射。`SRS_CANDIDATE` 是 SRS 的默认候选地址，浏览器请求中的最新 `eip` 会选择公网映射地址。不要把公网 Nginx 的云服务器 IP 填作家庭媒体端点。

另外生成随机值，替换 SRS 配置中的 API token，然后启动：

```sh
docker compose config --quiet
docker compose up -d --build
curl http://127.0.0.1:21080/healthz
```

没有 NATMap 回调时 `/rtc/srs-natmap.json` 返回 503 是预期状态。

## 3. 安装两层 Nginx

家庭服务器安装 `deploy/home-nginx-20080.conf.example`，替换：

| 占位内容 | 填什么 |
| --- | --- |
| `YOUR_ROUTER_IP` | 路由器局域网 IP，如 `192.168.1.1` |
| `YOUR_TAILSCALE_CIDR` | 公网代理的可信私网 IP/网段，单台机器可用其 Tailscale IP 加 `/32` |
| `21080` | 如果修改了 `PORT`，将 Node 上游端口一起修改 |

公网服务器安装 `deploy/public-nginx.conf.example`，替换 `example.com`、证书路径和 `YOUR_HOME_TAILSCALE_IP`。证书申请参照[公网部署教程](../deploy/README.md#3-配置域名和-https)。

在两台服务器分别执行：

```sh
sudo nginx -t
sudo systemctl reload nginx
```

先从公网服务器确认私网能访问 `http://家庭服务器私网IP:20080/healthz`，再验证 `https://自己的域名/healthz`。家庭防火墙也需允许可信私网访问 20080，允许路由器访问回调，并允许路由器转发 UDP 到 SRS 宿主 8003。

`/rtc/v1/`、其他 `/rtc/` 页面和 JSON 接口全部交给 Node 21080，由 Node 校验后代理协商；不能直接转发到 SRS 1985。公网模板禁止所有 `/internal/` 请求；路由器使用**家庭服务器局域网地址**回调，SRS 推流 hook 使用直达 Node 的内网地址，不能使用公网域名。首次部署还需完成[管理员和推流鉴权配置](publishing-auth.md)。

## 4. 给路由器安装回调

在路由器终端执行：

```sh
opkg update
opkg install curl
mkdir -p /etc/webrtc-live /etc/natmap/scripts
chmod 700 /etc/webrtc-live
```

从电脑的项目根目录复制脚本到路由器，替换示例 IP：

```sh
scp scripts/srs-natmap-notify.sh root@192.168.1.1:/etc/natmap/scripts/
```

在路由器上用 `vi /etc/webrtc-live/natmap.env` 创建文件，内容为：

```sh
SRS_NATMAP_SYNC_URL='http://192.168.1.100:20080/internal/srs-natmap'
NATMAP_SYNC_TOKEN='与家庭服务器.env中的值相同'
```

将 `192.168.1.100` 换成家庭服务器局域网地址，并填写真实 token。再用 `vi /etc/natmap/scripts/srs-callback.sh` 创建包装脚本：

```sh
#!/bin/sh
set -eu
. /etc/webrtc-live/natmap.env
export SRS_NATMAP_SYNC_URL NATMAP_SYNC_TOKEN
exec /etc/natmap/scripts/srs-natmap-notify.sh "$@"
```

在路由器上设置权限：

```sh
chmod 600 /etc/webrtc-live/natmap.env
chmod 700 /etc/natmap/scripts/srs-callback.sh
chmod 755 /etc/natmap/scripts/srs-natmap-notify.sh
```

包装脚本确保路由器服务重启后仍能读取环境变量。只在 SSH 会话中 `export` 不会自动传给 NATMap 后台服务。

## 5. 配置 NATMap 并检查回调

NATMap 不同版本的 LuCI 字段可能不同，核心要求如下：

| 设置 | 要求 |
| --- | --- |
| 映射协议 | UDP |
| 映射流量转发目标 | 家庭服务器局域网 IP，宿主媒体端口默认 8003 |
| 通知/回调脚本 | `/etc/natmap/scripts/srs-callback.sh` |
| 回调参数 | 公网 IP 在第 1 参数，公网端口在第 2 参数，协议在第 5 参数 |

同时按路由器固件的 NATMap 配置方式设置可用的 STUN 服务与保持映射规则。本项目脚本只负责接收映射结果，不安装 NATMap，也不替你创建路由器转发规则。

保存配置并重启 NATMap 后，在路由器查看日志：

```sh
/etc/init.d/natmap restart
logread -e srs-natmap-sync
```

在家庭服务器和公网访问入口分别验证：

```sh
curl http://127.0.0.1:21080/rtc/srs-natmap.json
curl https://example.com/rtc/srs-natmap.json
```

两边应看到 NATMap 实际报告的相同公网 IP/端口和 `updatedAt` 时间。回调脚本失败会最多重试 3 次。403 先检查家庭 Nginx 的路由器 IP 白名单与回调 token；503 表示尚无可读取的映射。

把 `/etc/natmap/` 和 `/etc/webrtc-live/` 两个目录加入路由器 `/etc/sysupgrade.conf`，确保系统升级备份包含脚本与私有配置。

## 6. 从外网验证

主播通过 HTTPS 入口推流，观众通过手机移动网络观看；应用会读取映射 JSON，把 `eip` 加到 WHIP/WHEP 请求。改动房间时确认 app/stream 一致。

若公网可用而同一局域网不可用，检查路由器是否支持 NAT 回环；可以通过页面自定义媒体端点测试家庭服务器的局域网 IP/端口。不能直接用局域网 HTTP 地址替代 HTTPS 推流页。

如果添加 IPv6 备用线路，设置 `SRS_IPV6_EIP` 并重新创建 Node 容器。需要确认 IPv6 地址、Docker/宿主监听、防火墙和观众的 IPv6 网络都可用；前端显示备用选项并不代表网络已经打通。

LiveKit 语音请先按[独立语音部署](../deploy/README.md#可选livekit-语音房)验证。`livekit-natmap-notify.sh` 可记录映射，但不会修正 LiveKit 的 ICE 候选，不能仅靠复制脚本就实现语音穿透。
