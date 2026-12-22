// Render log 20/12 (version 3c2ab33a): deleting an experience answered 500, `explore_interactions_experience_id_fkey`. Since PR #418 a
// referenced experience is archived. The tables come from data/schema.sql, so a new ON DELETE RESTRICT table that is not handled fails here.
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { DELETE } from '@/app/api/prf/experience/[experienceId]/route'
import { demoCookie, providerSession } from '../helpers/mockSession'

const schema = readFileSync('data/schema.sql', 'utf8')
const restricting = [...schema.matchAll(/CREATE TABLE (?:public\.)?(\w+) \(([\s\S]*?)\n\);/g)]
  .filter(([, , body]) => /REFERENCES (?:public\.)?experiences\([^)]*\) ON DELETE RESTRICT/.test(body)).map(([, name]) => name)
const repo = demoRepository()
beforeEach(() => repo.reset())

describe('DELETE /api/prf/experience/[experienceId]: rows that reference the experience', () => {
  it('reads the restricting tables from the schema', () => expect(restricting).toEqual(expect.arrayContaining(['explore_interactions', 'bookings', 'quote_requests'])))
  it.each(restricting)('%s: archived with 200, the referencing row is kept', async table => {
    const id = repo.all('experiences').find(row => row.provider_id === providerSession().providerId && !row.archived_at)!.experience_id
    for (const name of restricting) repo.remove(name, row => row.experience_id === id)
    repo.insert(table, { experience_id: id, status: 'Completed' })
    const response = await DELETE(new Request(`http://localhost/api/prf/experience/${id}`, { method: 'DELETE', headers: { cookie: demoCookie(providerSession()) } }), { params: { experienceId: id } })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ action: 'archived' })
    expect(repo.find('experiences', row => row.experience_id === id)?.archived_at).toBeTruthy()
    expect(repo.all(table).filter(row => row.experience_id === id)).toHaveLength(1)
  })
})
