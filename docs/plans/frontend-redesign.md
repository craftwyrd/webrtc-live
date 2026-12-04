# 前端改版与项目规范化计划

设计稿：`docs/previews/frontend-redesign-pink/`（淡粉少女风，已确认）。

## 技术选型

| 项 | 选择 | 说明 |
| --- | --- | --- |
| 样式 | Tailwind CSS v4（`@tailwindcss/vite`） | 设计变量集中在 `src/styles/main.css` 的 `@theme` 中 |
| 无样式组件 | Reka UI | Dialog / DropdownMenu / Tabs / Switch / Tooltip 等交互与无障碍 |
| 标题字体 | `@fontsource/zcool-kuaile` | 按 unicode-range 分片，按需加载 |
| 图标 | `@lucide/vue`（保留） | |
| 代码规范 | ESLint（flat config + eslint-plugin-vue）+ Prettier | `npm run lint` / `npm run format` |
| 语言 | 保持 JavaScript | TypeScript 迁移可作为后续单独任务 |

## 前端目录结构

```
src/
  main.js / App.vue / router.js
  styles/main.css          设计变量、基础样式、装饰工具类
  api/                     所有 fetch 调用（http 封装、auth、rooms、publish、admin、voice）
  lib/                     纯函数：eip 校验、URL 构造、格式化、WebRTC 工具、连接统计
  composables/             有状态逻辑：useAuth、useAppConfig、useNatMap、useWhipPublisher、
                           useWhepPlayer、useWatchRoom、useLiveKitVoice、useToast、useClipboard
  components/ui/           基础组件：Button、Card、Dialog、Field、Input、Select、Switch、
                           Tabs、Badge、Avatar、SegmentedControl、Toast、EmptyState …
  components/layout/       AppHeader、AccountMenu、ChangePasswordDialog、PetalRain
  features/watch/          观看页拆分组件
  features/publish/        开播页拆分组件
  features/admin/          管理后台拆分组件
  views/                   路由页面，只做组装
```

## 后端

`server/app.js` 按职责拆分为 `server/routes/*`（rooms、voice、chat、natmap、rtc 代理、静态资源）
与 `server/presence.js`（WebSocket 房间与聊天）、`server/lib/*`（校验、工具），`createApp` /
`createServer` 对外接口与行为保持不变，用现有 53 个测试兜底。

## 阶段

1. 工具链与基础：依赖、Vite 别名、Tailwind 主题、ESLint/Prettier、基础 UI 组件、布局组件
2. 观看页（交互改进：独立弹幕框、统一播放器控制、连接诊断、聊天/观众标签、语音条）
3. 开播页（三步流程、画质预设、开播前检查、高级设置折叠、OBS / 房间资料 / 观看权限弹窗）
4. 大厅、登录页
5. 管理后台
6. 后端模块拆分
7. 清理旧样式与旧组件，更新 AGENTS.md、CI 加入 lint

每个阶段结束运行 `npm run lint`、`npm test`。

## 进度（2026-12-04）

1–7 阶段代码全部完成：`npm run build`、`npm run lint`（0 问题）、`npm run format:check`、`npm test`（53/53）通过。

待办：

- 在浏览器里逐页手动走查（推流 / 观看 / 语音 / 管理操作需要真实 SRS 与 LiveKit 环境）
- 前端尚无自动化测试，可考虑为 `lib/` 与 `api/http.js` 补单元测试
- 文档（README、deploy 说明）由用户重写
