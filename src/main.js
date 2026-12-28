import { createApp } from 'vue'
import '@fontsource/zcool-kuaile'
import './styles/main.css'
import App from './App.vue'
import router from './router'
import { loadAppConfig } from './composables/useAppConfig'

/** 正常情况下几十毫秒就能拿到配置，稍等一下可以避免站名先显示成默认值 */
const CONFIG_WAIT = 800

// 页面代码和站点配置同时加载；配置接口很慢时先显示页面，配置到了会自动更新
const app = createApp(App).use(router)
Promise.race([loadAppConfig(), new Promise((resolve) => setTimeout(resolve, CONFIG_WAIT))]).then(() => {
  app.mount('#app')
})
