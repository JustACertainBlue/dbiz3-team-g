import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import rawConfig from '../../next.config.mjs'

const nextConfig = rawConfig as { experimental: { instrumentationHook?: boolean; serverComponentsExternalPackages?: string[] } }

// Merge guard: M1 (prom-client) and M2 (bcryptjs) both set `experimental`. A second `experimental:` key silently
// wins in JavaScript and git reports no conflict, which dropped 'bcryptjs' and made every login answer 503.
describe('next.config.mjs experimental block', () => {
  it('keeps instrumentationHook on', () => {
    expect(nextConfig.experimental.instrumentationHook).toBe(true)
  })

  it('keeps both prom-client and bcryptjs external', () => {
    expect(nextConfig.experimental.serverComponentsExternalPackages).toEqual(
      expect.arrayContaining(['prom-client', 'bcryptjs']),
    )
  })

  it('declares the experimental key exactly once', () => {
    const text = readFileSync('next.config.mjs', 'utf8')
    expect(text.match(/experimental:/g)).toHaveLength(1)
  })
})
