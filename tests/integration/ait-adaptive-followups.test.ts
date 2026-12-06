import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import { restoreRealClients, installFakeModel } from '../helpers/ait-fake-clients'

type Handler = (request: never, context?: never) => Promise<Response>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MESSAGES = (messagesRoute as unknown as { POST: Handler }).POST

async function post(handler: Handler, path: string, body: unknown, params?: Record<string, string>) {
  const request = new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const response = await handler(request as never, (params ? { params } : undefined) as never)
  return { status: response.status, json: await response.json() as Record<string, any> }
}

async function openSession() {
  return (await post(POST_SESSIONS, '/api/ait/sessions', {})).json.session_id as string
}

async function send(sessionId: string, text: string) {
  return post(POST_MESSAGES, `/api/ait/sessions/${sessionId}/messages`, { sender: 'Agency', text }, { id: sessionId })
}

const future = (() => {
  const d = new Date(Date.now() + 30 * 86_400_000)
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
})()

describe('AIT adaptive follow-up chips (fake LLM)', () => {
  beforeEach(() => demoRepository().reset())
  afterEach(() => restoreRealClients())

  it('does not ask for group size when the conversation already has it', async () => {
    const id = await openSession()
    installFakeModel({
      extracted_context: { group_size: 12 },
      follow_up_questions: ['Đoàn dự kiến có bao nhiêu khách?', 'Bạn muốn chọn nghề hoặc trải nghiệm nào?'],
    })

    const result = await send(id, 'Tour làng nghề cho đoàn 12 khách')

    expect(result.status).toBe(201)
    expect(result.json.extraction.follow_up_questions).toEqual(['Bạn muốn chọn nghề hoặc trải nghiệm nào?'])
  })

  it('shows no chips when all relevant details are already known', async () => {
    const id = await openSession()
    installFakeModel({
      extracted_context: { group_size: 12, craft_preference: 'pottery', target_date: future },
      follow_up_questions: ['Bạn có thể chia sẻ số khách dự kiến không?', 'Ngân sách mỗi khách là bao nhiêu?'],
    })

    const result = await send(id, `Đoàn 12 khách làm gốm ngày ${future} ngân sách 500k`)

    expect(result.status).toBe(201)
    expect(result.json.extraction.follow_up_questions).toEqual([])
  })

  it('filters known fields before limiting the LLM output to three questions', async () => {
    const id = await openSession()
    installFakeModel({
      extracted_context: { group_size: 12, target_date: future },
      follow_up_questions: [
        'Đoàn dự kiến có bao nhiêu khách?',
        'Ngày nào đoàn muốn khởi hành?',
        'Bạn quan tâm đến nghề hoặc trải nghiệm nào?',
        'Ngân sách dự kiến cho mỗi khách là bao nhiêu?',
        'Đoàn muốn đón khách ở khu vực nào?',
      ],
    })

    const result = await send(id, `Tour làng nghề cho đoàn 12 khách ngày ${future}`)
    const questions = result.json.extraction.follow_up_questions as string[]

    expect(questions).toHaveLength(3)
    expect(questions.join(' ')).not.toMatch(/bao nhiêu khách|ngày nào/i)
    expect(questions).toEqual([
      'Bạn quan tâm đến nghề hoặc trải nghiệm nào?',
      'Ngân sách dự kiến cho mỗi khách là bao nhiêu?',
      'Đoàn muốn đón khách ở khu vực nào?',
    ])
  })

  it('does not repeat a previous chip and supplies chip history to the next LLM call', async () => {
    const id = await openSession()
    let turn = 0
    const model = installFakeModel(() => {
      turn += 1
      return turn === 1
        ? { follow_up_questions: ['Bạn dự kiến đi vào ngày nào?', 'Ngân sách mỗi khách dự kiến bao nhiêu?'] }
        : {
          extracted_context: { group_size: 12 },
          follow_up_questions: ['Bạn muốn chia sẻ ngày đi dự kiến nào?', 'Ngân sách cho mỗi khách khoảng bao nhiêu?'],
        }
    })

    const first = await send(id, 'Tour làng nghề cho đoàn học sinh')
    const second = await send(id, 'Đoàn 12 khách')
    const questions = second.json.extraction.follow_up_questions as string[]
    const secondMessages = model.mock.calls[1]?.[0] as Array<{ content?: string }> | undefined

    expect(first.json.extraction.follow_up_questions).toEqual([
      'Bạn dự kiến đi vào ngày nào?',
      'Ngân sách mỗi khách dự kiến bao nhiêu?',
    ])
    expect(questions).toEqual([])
    expect(JSON.stringify(secondMessages)).toContain('Bạn dự kiến đi vào ngày nào?')
    expect(JSON.stringify(secondMessages)).toContain('Ngân sách mỗi khách dự kiến bao nhiêu?')
  })
})
