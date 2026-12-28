import { createApp, h } from 'vue'
import { RouterView } from 'vue-router'
import { createPinia } from 'pinia'
import { isAxiosError } from 'axios'
import { router } from './router'
import { useAlarm } from './pinia'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import 'vant/es/popup/style'
import './assets/style.scss'
const app = createApp({ render: () => h(RouterView) })
app.use(createPinia()).use(router)
app.config.errorHandler = (e) => {
  if (!isAxiosError(e)) console.error(e)
}
window.addEventListener('command-error', (e) =>
  useAlarm().raise('请求失败：' + (e as CustomEvent).detail),
)
window.addEventListener('expired', () => {
  sessionStorage.removeItem('token')
  sessionStorage.removeItem('role')
  location.replace('#/login')
  location.reload()
})
app.mount('#app')
