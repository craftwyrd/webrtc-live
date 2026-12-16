import { createApp } from 'vue'
import App from './App.vue'
import { loadSettings } from './composables/useSettings'
import './styles.css'

// 发布版屏蔽浏览器右键菜单，输入框除外
if (!import.meta.env.DEV) {
  window.addEventListener('contextmenu', (event) => {
    if (!event.target.closest('input, textarea')) event.preventDefault()
  })
}

loadSettings()
  .catch(() => {})
  .finally(() => createApp(App).mount('#app'))
