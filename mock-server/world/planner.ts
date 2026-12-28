import type { Plan, Point, Rect, World } from '../../src/types/protocol.js'

export const radius = 0.3
const grid = 0.5
export const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
export const lengthOf = (path: Point[]) =>
  path.reduce((s, p, i) => (i ? s + distance(path[i - 1], p) : s), 0)

// Slab intersection. For a unit direction t is metres; for a segment t is a fraction.
export function hit([x, y]: Point, dx: number, dy: number, r: Rect, pad = 0) {
  let lo = 0,
    hi = Infinity
  for (const [p, d, min, max] of [
    [x, dx, r.x - pad, r.x + r.w + pad],
    [y, dy, r.y - pad, r.y + r.h + pad],
  ]) {
    if (Math.abs(d) < 1e-12) {
      if (p < min || p > max) return Infinity
    } else {
      const a = (min - p) / d,
        b = (max - p) / d
      lo = Math.max(lo, Math.min(a, b))
      hi = Math.min(hi, Math.max(a, b))
    }
  }
  return lo <= hi ? lo : Infinity
}

export function clear(world: World, a: Point, b: Point = a, dynamic = true) {
  if (![...a, ...b].every((n) => n >= radius && n <= world.size - radius)) return false
  const free = (r: Rect) => hit(a, b[0] - a[0], b[1] - a[1], r, radius) > 1
  return (!dynamic || free(world.dynamic)) && world.obstacles.every(free)
}

export function range(world: World, a: Point, dx: number, dy: number) {
  const edge = (n: number, d: number) =>
    Math.abs(d) < 1e-12 ? Infinity : ((d > 0 ? world.size : 0) - n) / d
  return Math.min(
    edge(a[0], dx),
    edge(a[1], dy),
    ...[...world.obstacles, world.dynamic].map((r) => hit(a, dx, dy, r)),
  )
}

// Eight-connected A*. Connect exact off-grid endpoints by visible edges, never
// round them into a shelf. Continuous edge checks also prevent corner cutting.
export function plan(world: World, start: Point, goal: Point): Plan | null {
  if (!clear(world, start) || !clear(world, goal)) return null
  if (clear(world, start, goal)) return { path: [start, goal], length: distance(start, goal) }
  const n = Math.floor(world.size / grid) + 1
  const nodes: Point[] = Array.from({ length: n * n }, (_, i) => [
    (i % n) * grid,
    Math.floor(i / n) * grid,
  ])
  const source = nodes.push(start) - 1
  const open = new Set([source])
  const cost = new Float64Array(nodes.length).fill(Infinity)
  const score = cost.slice(),
    parent = new Int32Array(nodes.length)
  cost[source] = score[source] = 0
  while (open.size) {
    let i = open.values().next().value!
    for (const k of open) if (score[k] < score[i]) i = k
    open.delete(i)
    const p = nodes[i]
    if (clear(world, p, goal)) {
      const raw = [goal]
      for (let j = i; j !== source; j = parent[j]) raw.push(nodes[j])
      // Greedy line-of-sight pruning subsumes collinear merging.
      const path = [start]
      for (let j = raw.length - 1; j >= 0;) {
        let k = 0
        while (k < j && !clear(world, path[path.length - 1], raw[k])) k++
        path.push(raw[k])
        j = k - 1
      }
      return { path, length: lengthOf(path) }
    }
    const x = Math.round(p[0] / grid),
      y = Math.round(p[1] / grid)
    const reach = i === source ? 2 : 1
    for (let u = x - reach; u <= x + reach; u++)
      for (let v = y - reach; v <= y + reach; v++) {
        if (u < 0 || v < 0 || u >= n || v >= n) continue
        const k = v * n + u,
          q = nodes[k],
          g = cost[i] + distance(p, q)
        if (g >= cost[k] || !clear(world, p, q)) continue
        parent[k] = i
        cost[k] = g
        score[k] = g + distance(q, goal)
        open.add(k)
      }
  }
  return null
}
