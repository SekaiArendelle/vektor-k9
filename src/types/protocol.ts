import type { Alarm, Thresholds } from './alarm'

export type Role = 'admin' | 'operator' | 'viewer'
export type Point = [number, number]
export type Rect = { x: number; y: number; w: number; h: number }
export type World = { size: number; obstacles: Rect[]; dynamic: Rect }
export type Pose = {
  x: number
  y: number
  yaw: number
  pitch: number
  roll: number
  v: number
  w: number
  dynamic: Rect
} // degrees, +x right, +y up, yaw CCW from +x
export type Sample = {
  ts: number
  battery: number
  mode: string
  acc: number[]
  gyro: number[]
  mag: number[]
  temp: number
  humidity: number
  pressure: number
  ultrasonic: number
  odom: number
  bad?: string[]
}
export type Step = { action: 'move' | 'turn' | 'wait' | 'avoid_check' | 'stop'; value: number }
export type Template = { id: string; name: string; steps: Step[] }
export type Task = {
  id: string
  ts: number
  name: string
  progress: number
  status: 'running' | 'paused' | 'success' | 'failed' | 'stopped'
  message: string
  path?: Point[]
}
export type Command = { ts: number; user: string; type: string; params: string; result: string }
export type Plan = { path: Point[]; length: number }
export type Frame = { ts: number } & (
  | { type: 'pose'; payload: Pose }
  | { type: 'telemetry'; payload: Sample }
  | { type: 'task_progress'; payload: Task | null }
  | { type: 'alarm'; payload: { message: string; alarm?: Alarm } }
  | { type: 'thresholds'; payload: Thresholds }
  | { type: 'pong' }
)
