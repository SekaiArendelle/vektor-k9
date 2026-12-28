import test from 'node:test'
import assert from 'node:assert/strict'
import { empty, validate } from '../src/utils/validate.js'
import { Simulator } from '../mock-server/world/simulator.js'
import type { Frame } from '../src/types/protocol.js'

test('channel-level fallback and genuine battery alarm', () => {
  const prev = { ...empty, ts: 1000, battery: 90, temp: 24, acc: [0.1, -0.5, 9.8], pressure: 1013 }
  const next = validate({ ...prev, ts: 2000, battery: 10, acc: [NaN, 0.3, 9999], temp: 40 }, prev)
  assert.deepEqual(next.acc, [0.1, 0.3, 9.8])
  assert.equal(next.temp, 24)
  assert.equal(next.battery, 10)
  assert.deepEqual(next.bad, ['acc.X', 'acc.Z', 'temp'])
  const missing = validate({ ...prev, mag: [] }, prev)
  assert.equal(missing.bad?.length, 3)
})
test('30 minutes of simulated ticks: cadence, ranges, valid samples', () => {
  const frames: Frame[] = []
  const robot = new Simulator((f) => frames.push(f))
  frames.length = 0
  const t = robot.samples[0].ts
  for (let n = 1; n <= 18000; n++) robot.tick(t + n * 100)
  assert.equal(frames.filter((f) => f.type === 'pose').length, 18000)
  const samples = robot.samples
  assert.equal(samples.length, 1801)
  for (let i = 1; i < samples.length; i++) {
    const s = samples[i],
      p = samples[i - 1]
    assert.equal(s.ts - p.ts, 1000)
    assert.deepEqual(validate(s, p).bad, [])
  }
})
