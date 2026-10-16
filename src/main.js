import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { loadAppConfig } from './composables/useAppConfig'
import './styles.css'

loadAppConfig().finally(() => createApp(App).use(router).mount('#app'))
