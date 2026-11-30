import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// Khánh Linh, 30/11: screens must not tell users to negotiate, agree or pay "in the messages";
// every step has its own screen. Wording only; system messages and chat pills are unaffected.
const ROOT = join(process.cwd(), 'src/app')
const BANNED = ['trong tin nhắn', 'qua tin nhắn', 'trong chat', 'qua chat']
// The Messages screen itself may talk about chat.
const ALLOWLIST = ['src/app/messages/']

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(ts|tsx)$/.test(name) ? [path] : []
  })
}

describe('no instructional wording that sends users to the messages', () => {
  it('finds none of the banned phrases in src/app outside the allowlist', () => {
    const hits: string[] = []
    for (const file of sourceFiles(ROOT)) {
      const rel = relative(process.cwd(), file)
      if (ALLOWLIST.some((prefix) => rel.startsWith(prefix))) continue
      readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return
        const lower = line.toLowerCase()
        for (const phrase of BANNED) if (lower.includes(phrase)) hits.push(`${rel}:${index + 1} "${phrase}"`)
      })
    }
    expect(hits).toEqual([])
  })
})
