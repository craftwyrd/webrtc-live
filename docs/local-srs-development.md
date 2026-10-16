# 本地开发连接局域网 SRS

本机运行 Vue / Node，音视频使用局域网内现有 SRS，无需在开发机再启动一套 SRS。当前示例中开发机是 `192.168.100.100`，SRS 是 `192.168.100.101`。

## 本地配置

根目录 `.env`：

```dotenv
HOST=0.0.0.0
PORT=21080
AUTH_COOKIE_SECURE=false
SRS_API_ORIGIN=http://192.168.100.101:1985
SRS_HTTP_ORIGIN=http://192.168.100.101:8080
SRS_RTC_EIP=192.168.100.101:8003
SRS_IPV6_EIP=
SRS_API_TOKEN=填写这台SRS现有的http_api.auth.token
```

保留已有的管理员账号和密码。`SRS_API_TOKEN` 必须与远程 SRS 的管理凭证一致，本地随机生成的值不能直接访问已有服务。不要把网站管理员密码或主播的 OBS Bearer 令牌填到这里。

启动：

```sh
npm run dev
```

浏览器访问 `http://localhost:5173`，使用 `/login` 登录，管理入口为 `/admin`，推流入口为 `/publish`。`localhost` 允许浏览器使用屏幕 / 摄像头采集；从其他设备访问开发机的普通 HTTP 局域网地址通常无法使用这些采集能力，需要 HTTPS。

修改 `.env` 后重新启动 `npm run dev`。Vite 的 API 代理继续指向本机 Node，WHIP / WHEP 再由 Node 转发到 SRS。音视频直接走 `192.168.100.101:8003/UDP`，不经过 Vite，也不依赖 NATMap。`SRS_CANDIDATE` 和 `SRS_RTC_PORT` 用于启动本项目的 SRS 容器，不会修改远程现有 SRS 的监听配置。

## 测试本地推流审批

要验证本地注册、审批及开播，远程 SRS 的 `vhost __defaultVhost__` 中 `on_publish` 必须指向本地 Node：

```nginx
http_hooks {
    enabled on;
    on_publish http://192.168.100.100:21080/internal/srs/on-publish;
    on_play http://192.168.100.100:21080/internal/srs/on-play;
}
```

SRS 的 `http_api.auth` 中保留现有管理 token，并启用 RTC bearer：

```nginx
auth {
    enabled on;
    type bearer;
    token "保留现有值，与本地SRS_API_TOKEN一致";
    rtc_bearer_enabled on;
}
```

Node 校验房间推流凭证后，再给 SRS 请求加上服务 token；观众通过本站观看时由 Node 自动携带该 token，公开房间仍无需登录，私密房间须使用受邀账号。只配置管理 token 并不会自动保护 WHIP 推流入口。RTMP 不使用 HTTP bearer，必须保留上述 `on_publish` 业务鉴权回调。

私密直播还需关闭默认 vhost 的 `hls` 和 `http_remux`，限制 8080 仅允许 Node 访问，防止旧静态媒体文件绕过权限；详见[私密房间部署要求](publishing-auth.md#用户管理与私密房间)。

SRS 必须能访问开发机 TCP 21080；浏览器必须能访问 SRS UDP 8003。开发机 IP 改变时需要同步更新回调地址。修改 SRS 配置后重启服务并验证直连无 token 被拒绝。

回调仍指向已部署的 Node 时，本地签发的推流凭证不会被那台 Node 认可。共享 SRS 的回调与房间状态属于同一套业务系统；完整审批测试建议使用独立测试实例，避免修改正在服务其他主播的鉴权目标。

## Docker Compose 配置没有生效时

以下命令假设 Compose 服务名是 `srs`，在远程服务器的 Compose 文件所在目录执行：

```sh
docker inspect "$(docker compose ps -q srs)" --format '{{json .Config.Cmd}}'
docker inspect "$(docker compose ps -q srs)" --format '{{json .Mounts}}'
docker compose exec srs sh -c 'env | grep -E "^(CANDIDATE|SRS_CONFIG_FILE|SRS_ENV_ONLY|SRS_HTTP_API_AUTH_RTC_BEARER_ENABLED|SRS_RTC_SERVER_PROTOCOL)="'
```

检查启动参数 `-c` 所指向的容器内路径，是否由正在编辑的宿主机 `rtc.conf` 挂载而来。SRS 8.0.48 还需注意：

- `SRS_CONFIG_FILE` 可以覆盖 `-c` 指定的配置路径。
- 存在 `SRS_ENV_ONLY` 时会忽略配置文件；不使用该模式就移除这个环境变量，不能设成 `off` 来关闭。
- 非空的 `SRS_HTTP_API_AUTH_RTC_BEARER_ENABLED` 优先于文件；开启必须填写字符串 `on`，不能用 `true` 或 `1`。在 Compose YAML 中写成 `SRS_HTTP_API_AUTH_RTC_BEARER_ENABLED: "on"`。

修改挂载、环境变量或启动参数后，重新创建容器以应用配置：

```sh
docker compose config --quiet
docker compose up -d --force-recreate srs
docker compose logs --tail=80 srs
```

本地直连测试的 `CANDIDATE` 可设为 `192.168.100.101`。桥接网络需映射 `1985:1985` 和 `8003:8003/udp`；`8080:8080` 用于 SRS 静态播放器。使用 host 网络时则检查宿主监听和防火墙。服务 token 校验生效后，不带 token 的有效 WHIP 请求应被拒绝；只有文件里写了 `on`，不足以证明运行中的鉴权已经启用。

## 判断配置是否生效

- `http://localhost:5173/rtc/srs-natmap.json` 返回的 `eip` 应为 `192.168.100.101:8003`，`static` 为 `true`。
- 管理后台能读取在线直播列表，说明 Node 到 SRS 的地址及管理 token 匹配。`401` 表示管理凭证不匹配；连接超时则先检查 IP、路由和防火墙。
- 本地审批通过仍无法推流时，检查 SRS 的 `on_publish` 地址和回调日志，确认命中本地 Node。
- SRS 8.0.48 不会对 RTC 查询参数 `eip` 做 URL 解码。Node 转发 WHIP/WHEP 时会保留地址中的冒号和 IPv6 方括号；SDP 候选地址若出现 `192.168.100.101%3A8003`，说明转发链路错误地编码了媒体地址，即使信令返回 201，媒体仍可能无法连接。修复后需重新发起推流。
- 信令成功但没有画面时，在“连接线路”中检查实际连接地址，再检查 SRS 的 UDP 监听、端口映射及客户端防火墙。HTTP 1985 可达不能证明 UDP 8003 已连通。

线上 NATMap / IPv6 的地址与本机开发环境分别管理，不要将局域网媒体地址复制到外网生产配置。
