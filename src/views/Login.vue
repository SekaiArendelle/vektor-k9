<script setup lang="ts">
import { ref } from 'vue'
import { ArrowRight, LockKeyhole, ScanLine } from 'lucide-vue-next'
import { useRouter } from 'vue-router'
import { useUser } from '../pinia'
import type { Role } from '../types/protocol'
const router = useRouter(),
  u = useUser(),
  role = ref<Role>('admin'),
  password = ref('123456'),
  busy = ref(false)
const roles = { admin: '管理员', operator: '操作员', viewer: '查看员' }
async function submit() {
  busy.value = true
  try {
    await u.login(role.value, password.value)
    await router.replace('/')
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <main class="login">
    <div class="shell panel">
      <aside class="grid-bg">
        <div class="brand"><img src="/mark.svg" />VECTOR <b>K9</b></div>
        <img class="bot" src="../assets/k9.svg" alt="K9 四足机器人" />
        <div class="mono muted row"><ScanLine :size="17" /> K9-01 &nbsp; / &nbsp; SIMULATOR</div>
      </aside>
      <form @submit.prevent="submit">
        <small class="accent mono">VECTOR &nbsp; / &nbsp; CONSOLE</small>
        <h1>机器狗控制台</h1>
        <p class="muted">选择身份，登录仿真系统</p>
        <div class="tabs">
          <button
            v-for="(label, key) in roles"
            :key="key"
            type="button"
            :class="{ selected: role === key }"
            @click="role = key"
          >
            {{ label }}
          </button>
        </div>
        <label class="row"
          ><LockKeyhole :size="17" /><input
            v-model="password"
            type="password"
            required
            aria-label="密码"
            autocomplete="current-password"
        /></label>
        <p class="muted">演示账号 {{ role }} · 密码 123456</p>
        <button :disabled="busy" class="btn primary">
          {{ busy ? '正在连接' : '登录控制台' }}<ArrowRight :size="18" />
        </button>
      </form>
    </div>
  </main>
</template>
<style scoped lang="scss">
.login {
  min-height: 100dvh;
  display: grid;
  place-items: center;
  padding: 18px;
  background: radial-gradient(ellipse at 25% 50%, #23292a, transparent 63%);
}
.shell {
  display: grid;
  grid-template-columns: 1.25fr 1fr;
  width: min(960px, 100%);
  overflow: hidden;
}
aside,
form {
  padding: clamp(22px, 4vw, 64px);
}
aside {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  border-right: 1px solid var(--line);
}
.bot {
  width: 100%;
  margin: 25px 0;
}
h1 {
  margin: 15px 0 4px;
  font-size: 29px;
}
p {
  font-size: 13px;
  margin: 9px 0 30px;
}
label {
  border: 1px solid var(--line);
  padding: 14px;
  color: var(--muted);
  border-radius: 8px;
  background: var(--bg);
  margin-top: 18px;
}
input {
  background: none;
  color: white;
  outline: none;
  border: 0;
  width: 100%;
}
.tabs button {
  flex: 1;
  padding: 10px 2px;
}
.btn {
  width: 100%;
  height: 46px;
}
@media (max-width: 760px) {
  .shell {
    grid-template-columns: 100%;
    max-width: 440px;
  }
  .bot {
    width: 220px;
    align-self: center;
    margin: 5px 0;
  }
  aside {
    padding: 20px 24px 0;
  }
  aside .mono,
  small {
    display: none;
  }
  h1 {
    margin: 0;
    font-size: 23px;
  }
  p {
    margin-bottom: 18px;
  }
}
</style>
