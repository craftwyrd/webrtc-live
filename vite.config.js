import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, process.cwd(), '')
  const backendOrigin =
    process.env.VITE_BACKEND_ORIGIN ||
    environment.VITE_BACKEND_ORIGIN ||
    `http://127.0.0.1:${process.env.PORT || environment.PORT || 21080}`
  const remote = !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(backendOrigin)

  /**
   * 本地后端：保留浏览器的 Host / Origin，后端据此做同源会话与 CSRF 校验。
   * 远程后端（如线上站点）：把 Host 和 Origin 都改写成目标站点，让同源校验通过，
   * 登录 Cookie 由 Vite 转发后落在 localhost 上。
   */
  function target(options = {}) {
    if (!remote) return { target: backendOrigin, changeOrigin: false, ...options }
    return {
      target: backendOrigin,
      changeOrigin: true,
      secure: true,
      ...options,
      configure(proxy) {
        const rewriteOrigin = (proxyRequest) => {
          if (proxyRequest.getHeader('origin')) proxyRequest.setHeader('origin', backendOrigin)
          proxyRequest.removeHeader('referer')
        }
        proxy.on('proxyReq', rewriteOrigin)
        proxy.on('proxyReqWs', rewriteOrigin)
      },
    }
  }

  return {
    plugins: [vue(), tailwindcss()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 5173,
      proxy: {
        '/healthz': target(),
        '/internal': target(),
        '/api': target(),
        '/uploads': target(),
        '/ws/presence': target({ ws: true }),
        '/rtc/srs-natmap.json': target(),
        '/rtc/livekit-natmap.json': target(),
        '/rtc/v1': target(),
        '/srs/api': target(),
      },
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
    },
  }
})
