// Grafana findings 21/12, item 6: the latency panels count user routes only, a panel ranks routes by total server time, and the histogram has a 30 s bucket.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { getMetrics, observeHttp } from '@/lib/observability/metrics'

type Panel = { id: number; title: string; gridPos: { x: number; y: number; w: number; h: number }; targets: Array<{ expr: string }> }
const panels = (JSON.parse(readFileSync('tools/observability/grafana-dashboard.json', 'utf8')) as { panels: Panel[] }).panels
const FILTER = 'route!~"static|/livez|/readyz|/api/metrics"'
describe('observability | dashboard and buckets', () => {
  it('panels 3, 5 and 6 leave out static files, probes and the metrics route', () => {
    for (const id of [3, 5, 6]) for (const target of panels.find(panel => panel.id === id)!.targets) expect(target.expr, String(id)).toContain(FILTER)
  })
  it('has "Top routes by total server time"; ids are unique and no two panels overlap', () => {
    expect(panels.find(panel => panel.title === 'Top routes by total server time')?.targets[0].expr)
      .toBe(`topk(10, sum by (route) (increase(http_request_duration_seconds_sum{${FILTER}}[$__range])))`)
    expect(new Set(panels.map(panel => panel.id)).size).toBe(panels.length)
    for (const a of panels) for (const b of panels) if (a.id < b.id) {
      const p = a.gridPos, q = b.gridPos
      expect(p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h, `${a.id}/${b.id}`).toBe(false)
    }
  })
  it('the duration histogram has a 30 s bucket after 10 s', async () => {
    observeHttp('GET', '/login', 200, 12)
    const text = await getMetrics().registry.metrics()
    for (const le of ['10', '30', '+Inf']) expect(text).toContain(`le="${le}"`)
  })
})
