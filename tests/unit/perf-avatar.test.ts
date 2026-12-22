// Grafana findings 21/12, item 5: /account asked for the avatar of users who have none (404).
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { demoSessionContextFor } from '@/lib/auth/session'
import { ownAccount } from '@/lib/auth/account-service'

beforeEach(() => { demoRepository().reset() })
describe('own account | avatar', () => {
  it('has_avatar is there only when the account has an avatar file', async () => {
    const session = await demoSessionContextFor('agency')
    demoRepository().update('user_accounts', row => row.user_id === session.userId, { avatar_file_id: '' })
    expect(await ownAccount(session)).not.toHaveProperty('has_avatar')
    demoRepository().update('user_accounts', row => row.user_id === session.userId, { avatar_file_id: '11111111-2222-4333-8444-555555555555' })
    expect(await ownAccount(session)).toMatchObject({ has_avatar: true })
  })
  it('the account page shows the initials at once when there is none', () => {
    expect(readFileSync('src/app/account/page.tsx', 'utf8')).toMatch(/setAvatarFailed\(![^)]*has_avatar\)/)
  })
})
