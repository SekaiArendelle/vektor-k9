import { createRouter, createWebHashHistory } from 'vue-router'
import { LayoutDashboard, Gamepad2, Map as MapIcon, History } from 'lucide-vue-next'
export const menu = [
  {
    path: '/',
    name: '实时监控',
    icon: LayoutDashboard,
    component: () => import('../views/Dashboard.vue'),
  },
  {
    path: '/control',
    name: '任务控制',
    icon: Gamepad2,
    component: () => import('../views/Control.vue'),
  },
  { path: '/map', name: '路径规划', icon: MapIcon, component: () => import('../views/Map.vue') },
  {
    path: '/history',
    name: '历史数据',
    icon: History,
    component: () => import('../views/History.vue'),
  },
]
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/login', component: () => import('../views/Login.vue') },
    { path: '/', component: () => import('../layouts/Main.vue'), children: menu },
    { path: '/:fallback(.*)*', redirect: '/' },
  ],
})
router.beforeEach((to) => {
  if (!sessionStorage.token) return to.path === '/login' || '/login'
  if (to.path === '/login' || (to.path === '/control' && sessionStorage.role === 'viewer'))
    return '/'
})
