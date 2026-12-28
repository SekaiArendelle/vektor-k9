import type { Frame } from '../types/protocol'
/** 单会话单连接；首个有效业务帧才算重连成功，防止被服务端立即关闭时反复快连。 */
export class RobotSocket {
  private ws?: WebSocket
  private retry = 0
  private timer?: number
  private beat?: number
  constructor(
    private token: string,
    private receive: (frame: Frame) => void,
    private offline: (seconds: number) => void,
    private expired: () => void,
  ) {
    this.connect()
  }
  private connect() {
    const url =
      import.meta.env.VITE_WS_URL ||
      (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'
    const ws = (this.ws = new WebSocket(url + '?token=' + encodeURIComponent(this.token)))
    let last = Date.now(),
      pong = last
    this.beat = window.setInterval(() => {
      const now = Date.now()
      if (now - last > 6000 || now - pong > 60000) ws.close()
      else if (ws.readyState === 1) ws.send('ping')
    }, 5000)
    ws.onmessage = (e) => {
      let frame: Frame
      try {
        frame = JSON.parse(e.data)
      } catch {
        return
      }
      if (frame.type === 'pong') {
        pong = Date.now()
        return
      }
      last = Date.now()
      this.retry = 0
      this.receive(frame)
    }
    ws.onclose = (e) => {
      clearInterval(this.beat)
      if (e.code === 4401 || e.code === 4001) {
        this.expired()
        return
      }
      const delay = Math.min(30, 2 ** this.retry++)
      this.offline(delay)
      this.timer = window.setTimeout(() => this.connect(), delay * 1000)
    }
  }
  close() {
    clearTimeout(this.timer)
    clearInterval(this.beat)
    if (this.ws) {
      this.ws.onclose = null
      this.ws.onmessage = null
      this.ws.close()
    }
  }
}
