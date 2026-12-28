# CraftWyrd 弹幕助手

主播用的 Windows 桌面浮窗：半透明置顶显示直播间弹幕和在线人数，可以进语音房连麦、单独调节每位成员的音量、给成员禁麦。

技术栈：Tauri 2（Rust 外壳）+ Vue 3 + Tailwind CSS v4，界面跑在系统自带的 WebView2 里，便携版 exe 约 10MB 以内。

## 使用

1. 运行一次 `CraftWyrdOverlay.exe`（便携版）或安装包。启动时会在当前用户下注册 `craftwyrd-overlay://` 链接，不需要管理员权限。
2. 打开网页推流页 →「桌面弹幕助手」→ 生成导入链接 →「打开弹幕助手」，确认后自动连接。
3. 浏览器没有唤起程序时，复制链接粘贴到弹幕助手的「导入链接」里。

导入的房主令牌只对当时的服务器和房间有效：可以进入私密直播间，也可以在观众列表里禁麦。令牌在网页同一个对话框里吊销。

- **Ctrl+Shift+F10**：锁定 / 解锁浮窗（游戏里也能用）。锁定后不能拖动和缩放，工具栏只在鼠标悬停时出现；左上角改为显示自己的麦克风开关、谁在说话，断线时也写在这里。
- **Ctrl+Shift+F9**：开 / 关麦克风，锁定和没锁定都能用，要先进入语音房。断线重连途中按也算数，连上后按最后一次的选择来。浮窗藏到托盘时用声音告诉你结果：升调是已开麦，降调是已闭麦，两声低音是没成功，打开浮窗能看到原因。
- 设置里打开「锁定后鼠标穿透」时，锁定状态下点击会落到下面的游戏上，只能用快捷键或托盘菜单解锁。
- 快捷键被其他软件占用时，启动时会提示，设置的「快捷键」里会标出来，关掉占用它的软件后点「重试」。这时开着鼠标穿透锁定，只能右键托盘图标选「锁定 / 解锁浮窗」来解锁。
- 关闭窗口会隐藏到托盘；从托盘菜单退出。再次运行程序或点导入链接会唤出已经打开的窗口。
- 设置保存在 `%APPDATA%\top.drivod.craftwyrd.overlay\`，窗口位置和大小自动记住。

### 麦克风打不开

语音条下面会写明原因，处理后点「重试」。程序启动时会直接允许自己使用麦克风，不再弹出 WebView2 的询问，以前点过「阻止」的也会恢复。只有 WebView2 太旧时仍会询问；这时点了「阻止」，要从托盘退出，删掉 `%LOCALAPPDATA%\top.drivod.craftwyrd.overlay\EBWebView` 后重新打开，开麦时选「允许」。上面的设置存在另一个文件夹，不会丢。

## 运行环境

只需要 WebView2 运行时：Windows 11 和更新过的 Windows 10 都自带。不需要 .NET 或 VC++ 运行库。安装包在缺少 WebView2 时会自动下载安装。

## 开发

需要 Node.js 20.19+、Rust（MSVC 工具链）和 Visual Studio C++ 生成工具（含 Windows SDK）。

```powershell
npm ci
npm run dev             # 开发模式，前端热重载
npm run build           # 安装包：src-tauri/target/release/bundle/nsis/
npm run build:portable  # 只生成便携 exe：src-tauri/target/release/CraftWyrdOverlay.exe
npm run lint
npm run format
npm run icons           # 修改 app-icon.svg 后重新生成图标（只保留 Windows 用的几个）
```

目录：

- `src/composables/usePresence.js`：以只读身份（observer）连接 `/ws/presence`。浏览器 WebSocket 不能带 `Authorization` 头，所以走 Tauri 的 WebSocket 插件。
- `src/composables/useVoice.js`：LiveKit 语音，进房、自动重进和禁麦与网页端 `useLiveKitVoice` 一致，麦克风的开关和出错处理是这里单独做的。开麦失败的说明在 `src/lib/microphone.js`。
- `src/composables/useWindowControls.js`：置顶、锁定、鼠标穿透和两个全局快捷键。
- `src/lib/server.js`：HTTP 请求走 Tauri 的 HTTP 插件，不受 CORS 限制。
- `src/lib/importLink.js`：解析导入链接，格式与主项目 `src/lib/overlayLink.js` 一致。
- `src-tauri/src/lib.rs`：托盘、关闭隐藏到托盘、单实例、链接协议注册、窗口位置记忆、允许使用麦克风。

## 发布

GitHub Actions 工作流 `.github/workflows/overlay-release.yml` 在 Windows 机器上编译，并把便携版和安装版发布到 GitHub Release：

1. 同步修改三处版本号：`package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`（工作流会检查是否一致）。
2. 提交后打标签并推送：`git tag overlay-v2.0.1 && git push origin overlay-v2.0.1`。
3. Release 里的文件名固定为 `CraftWyrdOverlay.exe`、`CraftWyrdOverlay-setup.exe`，所以
   `https://github.com/craftwyrd/webrtc-live/releases/latest/download/CraftWyrdOverlay.exe` 永远指向最新版。

在 Actions 页面手动运行工作流只编译、上传构建产物，不发布 Release，可以用来试打包。

网页推流页「桌面弹幕助手」里的下载按钮默认指向 Release 页面；国内访问 GitHub 慢时，把文件放到自己的 CDN 或对象存储，再在服务端设置 `OVERLAY_DOWNLOAD_URL`。

国内本地编译时 crates.io 很慢，可以临时走镜像（不改全局配置）：

```powershell
npx tauri build -- --config "source.crates-io.replace-with='rsproxy'" --config "source.rsproxy.registry='sparse+https://rsproxy.cn/index/'"
```
