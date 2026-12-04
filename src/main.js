import { createApp } from 'vue'
import '@fontsource/zcool-kuaile'
import './styles/main.css'
import App from './App.vue'
import router from './router'
import { loadAppConfig } from './composables/useAppConfig'

loadAppConfig().finally(() => {
  createApp(App).use(router).mount('#app')
})
