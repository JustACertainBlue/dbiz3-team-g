import { afterEach, describe, expect, it, vi } from 'vitest'
import { raceTextStream, sseContent, type StreamSource, type TextStream } from '@/lib/ai/llm-stream'
import { streamIntro, streamReasons, takeSentences, writeStreamed, type WriterEvent } from '@/lib/ait/v2/writer-stream'
import { writerStreamEvent } from '@/app/ai-matching/matching-view'
import type { ReasonJob } from '@/lib/matching/recommendation-service'
import { installUnavailableModel, restoreRealClients } from '../helpers/ait-fake-clients'

// jade 18/12, "stream thật, kiểm từng câu": the reply and the reasons are streamed, each sentence / card checked.

function body(lines: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream({ start(controller) { lines.forEach(line => controller.enqueue(encoder.encode(line))); controller.close() } })
}
async function* pieces(list: string[]) { for (const piece of list) yield piece }
const stream = (list: string[]): TextStream => ({ provider: 'fake', model: 'fake', chunks: pieces(list) })
const sse = (texts: string[]) => texts.map(text => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`).concat('data: [DONE]\n\n')

const JOB: ReasonJob = {
  crafts: ['silk'],
  requirements: { group_size: 20 },
  criteria: [],
  experiences: [
    { experience_id: 'e1', facts: { experience_name: 'Dệt lụa Vạn Phúc', price_vnd: 200000 } },
    { experience_id: 'e2', facts: { experience_name: 'Nhuộm lụa thủ công', price_vnd: 180000 } },
  ],
}

describe('streamed writing', () => {
  afterEach(() => restoreRealClients())

  it('reads the content pieces of a server-sent events body, also when a line is cut across chunks', async () => {
    const lines = sse(['Đây là ', 'các xưởng. '])
    const joined = lines.join('')
    const cut = [joined.slice(0, 17), joined.slice(17)]
    const out: string[] = []
    for await (const piece of sseContent(body(cut))) out.push(piece)
    expect(out.join('')).toBe('Đây là các xưởng. ')
  })

  it('keeps the provider whose first words come first and cancels the other', async () => {
    const sources: StreamSource[] = [
      { name: 'slow', model: 'a', url: 'https://slow.test', key: 'k', body: {} },
      { name: 'fast', model: 'b', url: 'https://fast.test', key: 'k', body: {} },
    ]
    let slowAborted = false
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      if (url.includes('slow')) {
        return new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => { slowAborted = true; reject(new Error('aborted')) }))
      }
      return new Response(body(sse(['Xin ', 'chào.'])), { status: 200 })
    }) as unknown as typeof fetch
    const result = await raceTextStream([{ role: 'user', content: 'x' }], { maxTokens: 100, deadlineMs: 5000, sources, fetchImpl })
    expect(result?.provider).toBe('fast')
    const out: string[] = []
    for await (const piece of result!.chunks) out.push(piece)
    expect(out.join('')).toBe('Xin chào.')
    expect(slowAborted).toBe(true)
  })

  it('gives no stream when every provider refuses', async () => {
    const sources: StreamSource[] = [{ name: 'x', model: 'a', url: 'https://x.test', key: 'k', body: {} }]
    const fetchImpl = vi.fn(async () => new Response('no', { status: 429 })) as unknown as typeof fetch
    expect(await raceTextStream([{ role: 'user', content: 'x' }], { maxTokens: 100, deadlineMs: 5000, sources, fetchImpl })).toBeNull()
  })

  it('cuts finished sentences and keeps the unfinished rest', () => {
    expect(takeSentences('Câu một. Câu hai! Câu ba')).toEqual({ sentences: ['Câu một.', 'Câu hai!'], rest: ' Câu ba' })
    expect(takeSentences('Giá 150.000 ₫ mỗi')).toEqual({ sentences: [], rest: 'Giá 150.000 ₫ mỗi' })
    expect(takeSentences('Dòng một\nGỢI Ý: x').sentences).toEqual(['Dòng một'])
  })

  it('sends each checked sentence at once, drops one with an invented price, and keeps the note for after the cards', async () => {
    const events: WriterEvent[] = []
    await streamIntro(stream([
      'Đây là các xưởng dệt lụa ', 'mình thấy hợp với đoàn. ',
      'Có xưởng chỉ 99.000 ₫/người. ',
      'Các xưởng đều có phần tự tay làm.\n', 'GỢI Ý: Bạn nên hỏi xưởng về chỗ ngồi cho các cụ.',
    ]), JOB, {}, false, event => events.push(event))
    expect(events).toEqual([
      { type: 'intro', text: 'Đây là các xưởng dệt lụa mình thấy hợp với đoàn.' },
      { type: 'intro', text: 'Các xưởng đều có phần tự tay làm.' },
      { type: 'intro_done', written: true },
      { type: 'note', text: 'Bạn nên hỏi xưởng về chỗ ngồi cho các cụ.' },
    ])
  })

  it('never sends a question in the reply, nor in the note while the machine still asks', async () => {
    const events: WriterEvent[] = []
    await streamIntro(stream(['Đoàn mình thích lụa không? ', '\nGỢI Ý: Đoàn có muốn thêm buổi khác không?']), JOB, {}, false, event => events.push(event))
    expect(events).toEqual([{ type: 'intro_done', written: false }])
  })

  it('fills each card when its line is written and checked; a line about another card or with no grounded claim is dropped', async () => {
    const events: WriterEvent[] = []
    const line = (id: string, name: string) => `${JSON.stringify({ experience_id: id, claims: [{ text: `${name} có dệt lụa.`, fact_id: `${id}#experience_name` }], criteria: [] })}\n`
    const first = line('e1', 'Dệt lụa Vạn Phúc')
    await streamReasons(stream([
      first.slice(0, 30), first.slice(30),
      `${JSON.stringify({ experience_id: 'zzz', claims: [{ text: 'X.', fact_id: 'zzz#experience_name' }] })}\n`,
      `${JSON.stringify({ experience_id: 'e2', claims: [] })}\n`,
    ]), JOB, event => events.push(event))
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'reason', experience_id: 'e1' })
  })

  it('without a provider it always ends with intro_done and reasons_done', async () => {
    installUnavailableModel()
    const events: WriterEvent[] = []
    await writeStreamed(JOB, 'Mình tìm xưởng dệt lụa.', {}, event => events.push(event), { open: async () => null })
    expect(events).toEqual(expect.arrayContaining([{ type: 'intro_done', written: false }, { type: 'reasons_done' }]))
    expect(events.filter(event => event.type === 'intro' || event.type === 'reason')).toEqual([])
  })

  it('the page reads only well-formed events', () => {
    expect(writerStreamEvent('{"type":"intro","text":" Câu. "}')).toEqual({ type: 'intro', text: 'Câu.' })
    expect(writerStreamEvent('{"type":"reason","experience_id":"e1","text":"Lý do."}')).toEqual({ type: 'reason', experience_id: 'e1', text: 'Lý do.' })
    expect(writerStreamEvent('{"type":"intro_done","written":true}')).toEqual({ type: 'intro_done', written: true })
    expect(writerStreamEvent('{"type":"reason","text":"x"}')).toBeNull()
    expect(writerStreamEvent('{"type":"other"}')).toBeNull()
    expect(writerStreamEvent('not json')).toBeNull()
    expect(writerStreamEvent('')).toBeNull()
  })
})
