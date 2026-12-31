// jade 1/1/2027: a weather question is answered with a real forecast and always leads to suggestions that suit it; every
// answer serves building a tour. The forecast source is replaced here: ordinary tests never use the network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import * as sessionsRoute from '@/app/api/ait/sessions/route'
import * as messagesRoute from '@/app/api/ait/sessions/[id]/messages/route'
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { resetAiRateLimiter } from '@/lib/ai/ai-rate-limit'
import { loadConversationState } from '@/lib/ai/conversation-store'
import { restoreRealClients } from '../helpers/ait-fake-clients'
import { setForecastSourceForTest, weatherAsk, type DayForecast } from '@/lib/ait/weather'
import { messageOutcome } from '@/app/ai-matching/matching-view'

type Handler = (request: never, context?: never) => Promise<Response>
const POST_SESSIONS = (sessionsRoute as unknown as { POST: Handler }).POST
const POST_MESSAGES = (messagesRoute as unknown as { POST: Handler }).POST
async function call(handler: Handler, path: string, body: unknown, params?: Record<string, string>) {
  const request = new Request(`http://localhost:3000${path}`, { method: 'POST', headers: { cookie: 'hab_demo_account=agency', 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return (await handler(request as never, (params ? { params } : undefined) as never)).json() as Promise<Record<string, any>>
}
async function chat(...texts: string[]) {
  const id = (await call(POST_SESSIONS, '/api/ait/sessions', {})).session_id as string
  let last: Record<string, any> = {}
  for (const text of texts) last = await call(POST_MESSAGES, `/api/ait/sessions/${id}/messages`, { sender: 'Agency', text }, { id })
  const soft = last.tour_preference_profile?.ranking_preferences?.soft
  return { id, last, weather: String(last.extraction?.weather ?? ''), reply: String(last.extraction?.conversational_reply ?? ''), searched: Boolean(last.tour_preference_profile), first: soft?.categories?.[0], avoided: soft?.avoid_categories ?? [] }
}
const day = (date: string, more: Partial<DayForecast> = {}): DayForecast => ({ date, code: 1, max: 25, min: 18, rainChance: 5, rain: 0, ...more })
const WET = { code: 63, rainChance: 80, rain: 9 }
const week = (wet: string[] = []) => Array.from({ length: 16 }, (_, i) => `2026-12-${14 + i}`).map(date => day(date, wet.includes(date) ? WET : {}))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-14T03:00:00Z') }) // a Monday
  resetAiRateLimiter(); demoRepository().reset()
  ConversationalAiService.setClients({ isConfigured: () => true, runChat: async () => ({ success: false }), fallbackModel: 'x' } as any, { isConfigured: () => false } as any)
  setForecastSourceForTest(async () => week())
})
afterEach(() => { setForecastSourceForTest(null); restoreRealClients(); vi.useRealTimers() })

describe('a weather question', () => {
  it('"cuối tuần thời tiết như nào" gives both days and suggests at once', async () => {
    const result = await chat('cuối tuần thời tiết như nào')
    expect(result.weather).toMatch(/Thứ Bảy 19\/12.*Chủ nhật 20\/12/)
    expect(result.weather).toContain('18–25°C')
    expect(result.weather).toContain('Open-Meteo')
    expect(result.searched).toBe(true)
    // jade 1/1/2027: the day asked about is not taken as the tour date.
    expect((await loadConversationState(result.id)).date).toBeUndefined()
    expect(result.last.tour_preference_profile.hard_constraints?.target_date_or_range).toBeUndefined()
  })
  it('rain puts hands-on workshops first; a dry day puts visits first', async () => {
    setForecastSourceForTest(async () => week(['2026-12-19', '2026-12-20']))
    const wet = await chat('thời tiết cuối tuần này thế nào')
    expect(wet.first).toBe('Workshop/Hands-on')
    expect(wet.avoided).toContain('Sightseeing')
    expect(wet.weather).toMatch(/mưa.*tự tay làm/)
    setForecastSourceForTest(async () => week())
    expect((await chat('thời tiết cuối tuần này thế nào')).first).not.toBe('Workshop/Hands-on')
  })
  it('a wet Saturday and a dry Sunday: says Sunday suits better, and pins neither', async () => {
    setForecastSourceForTest(async () => week(['2026-12-19']))
    const result = await chat('cuối tuần trời có mưa không')
    expect((await loadConversationState(result.id)).date).toBeUndefined()
    expect(result.weather).toMatch(/Chủ nhật ít mưa hơn/)
    expect(result.weather).not.toMatch(/tìm theo ngày/)
  })
  it('keeps the request already given and what the group said it wants', async () => {
    setForecastSourceForTest(async () => week(['2026-12-19', '2026-12-20']))
    const result = await chat('đoàn 12 người muốn làm gốm', 'cuối tuần thời tiết sao')
    const state = await loadConversationState(result.id)
    expect([state.group_size, state.crafts]).toEqual([12, ['pottery']])
    expect(result.searched).toBe(true)
  })
  it('a tour date already given is kept when another day is asked about', async () => {
    const result = await chat('đoàn 12 người làm gốm ngày 22/12/2026', 'thời tiết cuối tuần này sao')
    expect(result.weather).toContain('19/12')
    expect((await loadConversationState(result.id)).date).toBe('2026-12-22')
  })
  it('a new request that gives its group and its date, and also asks about the weather, keeps that date', async () => {
    const result = await chat('đoàn 12 người làm gốm ngày 22/12/2026, thời tiết hôm đó thế nào')
    expect(result.weather).toContain('22/12')
    expect((await loadConversationState(result.id)).date).toBe('2026-12-22')
  })
  it('with no day in the question it uses the date of the tour, else today, and today is never taken as the tour date', async () => {
    expect((await chat('đoàn 12 người làm gốm ngày 22/12/2026', 'thời tiết hôm đó sao')).weather).toContain('22/12')
    const today = await chat('Thời tiết Hà Nội hôm nay thế nào?')
    expect(today.weather).toContain('14/12')
    expect(today.searched).toBe(true)
    expect((await loadConversationState(today.id)).date).toBeUndefined()
  })
  it('says so when there is no forecast, never invents one, and still suggests', async () => {
    const far = await chat('thời tiết ngày 25/1/2027 thế nào')
    expect(far.weather).toMatch(/chưa có dự báo/i)
    setForecastSourceForTest(async () => null)
    const down = await chat('cuối tuần thời tiết như nào')
    for (const result of [far, down]) { expect(result.weather).not.toMatch(/°C|%/); expect(result.searched).toBe(true) }
    expect(down.weather).toMatch(/chưa lấy được dự báo/)
  })
  it('a low chance beside a clear amount of rain is given as the amount', async () => {
    setForecastSourceForTest(async () => [day('2026-12-19', { code: 80, rainChance: 10, rain: 14.2 })])
    const result = await chat('thời tiết ngày 19/12/2026 thế nào')
    expect(result.weather).toContain('lượng mưa khoảng 14 mm')
    expect(result.weather).not.toContain('%')
  })
  it('"trời mưa thì nên đi đâu" needs no forecast: hands-on first', async () => {
    const source = vi.fn(async () => week())
    setForecastSourceForTest(source)
    const result = await chat('trời mưa thì nên đi đâu')
    expect(source).not.toHaveBeenCalled()
    expect([result.searched, result.first]).toEqual([true, 'Workshop/Hands-on'])
  })
  it('the page gets the forecast apart from the reply, so the rewritten reply cannot lose or change it', async () => {
    const result = await chat('cuối tuần thời tiết như nào')
    const outcome = messageOutcome({ ok: true, status: 201, body: result.last } as never)
    expect(outcome).toMatchObject({ kind: 'match', weather: result.weather })
    expect(result.reply).not.toContain('°C')
  })
})

describe('what is not a weather question', () => {
  it.each(['trời mưa có diễn ra không', 'mưa có được hoàn tiền không', 'tìm chỗ làm gốm cuối tuần', 'đoàn 20 người từ Nam Định', 'viết bài thơ về mùa thu'])('"%s"', text => {
    expect(weatherAsk(text)).toBeNull()
  })
  it('other topics are still turned back to building a tour', async () => {
    const result = await chat('viết giúp tôi bài thơ về mùa thu')
    expect(result.reply).toMatch(/ghép tour/)
    expect(result.weather).toBe('')
  })
})
