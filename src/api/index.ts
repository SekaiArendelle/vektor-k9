import axios from 'axios'
import { ElMessage } from 'element-plus'
/** REST 统一认证、错误通知；网络失败保留本地失败记录供告警抽屉查看。 */
export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api', timeout: 6500 })
api.interceptors.request.use((c) => {
  const token = sessionStorage.token
  if (token) c.headers.Authorization = 'Bearer ' + token
  return c
})
api.interceptors.response.use(
  (r) => r,
  (e) => {
    const msg = e.response?.data?.message || e.message || '请求失败'
    ElMessage.error({ message: msg, grouping: true })
    const url = e.config?.url || ''
    if (url != '/auth/login') {
      window.dispatchEvent(
        new CustomEvent('command-error', { detail: [url, e.config?.data, msg].join(' ') }),
      )
      if (e.response?.status === 401) window.dispatchEvent(new Event('expired'))
    }
    return Promise.reject(e)
  },
)
