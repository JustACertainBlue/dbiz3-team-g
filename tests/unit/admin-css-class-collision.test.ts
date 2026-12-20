/**
 * Next keeps a page's stylesheet loaded after a client navigation, so after signing in on /login the rules of auth-v3.css
 * still apply on /admin. A class name used by both files let the login card's max-width (538px) shrink the admin cards.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const classes = (file: string) => new Set(readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').match(/\.(?:av3|adm)[-_a-z0-9]*/g))

describe('admin and login stylesheets', () => {
  it('share no class name', () => {
    const login = classes('src/app/auth-v3/auth-v3.css')
    const admin = classes('src/app/admin/_v3/admin-v3.css')
    expect(login.size).toBeGreaterThan(0)
    expect([...admin].filter(name => login.has(name))).toEqual([])
  })
})
