// AI matching v2 — streamed writing (jade 18/12, "stream thật, kiểm từng câu"). After the cards are found, the reply
// and the "Vì sao hợp" lines are written by the writing model as a stream. The reply is cut into sentences; each
// sentence is checked (no invented amount, number or place, no superlative, no question, no booking claim) and sent to
// the page at once, so the Agency reads the first words about a second after asking. A sentence that fails is dropped.
// The reasons come one JSON line per card; each line is checked the same way as before and sent when it is complete.
// When no provider streams, the whole-answer writers run instead (same checks) and their results are sent as events.
import { ConversationalAiService } from '@/lib/ai/llm-service'
import { raceTextStream, type TextStream } from '@/lib/ai/llm-stream'
import { buildRecommendationReasonsStreamPrompt } from '@/lib/ai/prompt-templates'
import { parseRawGroundedReason } from '@/lib/matching/grounded-reasons'
import { reasonFromRaw, runReasonJob, type ReasonJob } from '@/lib/matching/recommendation-service'
import { STREAM_SYSTEM, introInput, introProblem, noteProblem, writeIntro, type WriteContext } from './intro'

export type WriterEvent =
  | { type: 'intro'; text: string }
  | { type: 'intro_done'; written: boolean }
  | { type: 'note'; text: string }
  | { type: 'reason'; experience_id: string; text: string }
  | { type: 'reasons_done' }

const NOTE_MARK = /^\s*G[ỢO]I\s*[ÝY]\s*:\s*/iu

/** Splits streamed text into finished sentences (". ", "! ", "? ", "… ", or a line end); the rest waits for more text. */
export function takeSentences(buffer: string): { sentences: string[]; rest: string } {
  const sentences: string[] = []
  let rest = buffer
  for (;;) {
    const match = /[.!?…](?=\s)|\n/u.exec(rest)
    if (!match) break
    const end = match.index + match[0].length
    const sentence = rest.slice(0, end).trim()
    if (sentence) sentences.push(sentence)
    rest = rest.slice(end)
  }
  return { sentences, rest }
}

/** The streamed reply: checked sentences as they come, then the line after the cards. */
export async function streamIntro(stream: TextStream, job: ReasonJob, extra: unknown, mayAsk: boolean, emit: (event: WriterEvent) => void): Promise<number> {
  let buffer = ''
  let shown = 0
  let note = ''
  let inNote = false
  const handle = (sentence: string) => {
    if (inNote || NOTE_MARK.test(sentence)) {
      inNote = true
      note = `${note} ${sentence.replace(NOTE_MARK, '')}`.trim()
      return
    }
    // At most three sentences; each one checked on its own (the limit is per sentence here).
    if (shown >= 3 || introProblem(sentence, job, extra, 240)) return
    shown += 1
    emit({ type: 'intro', text: sentence })
  }
  for await (const piece of stream.chunks) {
    buffer += piece
    const { sentences, rest } = takeSentences(buffer)
    buffer = rest
    sentences.forEach(handle)
  }
  if (buffer.trim()) handle(buffer.trim())
  emit({ type: 'intro_done', written: shown > 0 })
  if (note && !noteProblem(note, mayAsk, job, extra)) emit({ type: 'note', text: note })
  return shown
}

/** The streamed reasons: one JSON object per line, each checked and sent when its line is complete. */
export async function streamReasons(stream: TextStream, job: ReasonJob, emit: (event: WriterEvent) => void): Promise<number> {
  let buffer = ''
  let sent = 0
  const used = new Set<string>()
  const done = new Set<string>()
  const handle = (line: string) => {
    const start = line.indexOf('{')
    const end = line.lastIndexOf('}')
    if (start < 0 || end <= start) return
    let parsed: any
    try { parsed = JSON.parse(line.slice(start, end + 1)) } catch { return }
    const id = typeof parsed?.experience_id === 'string' ? parsed.experience_id : ''
    if (!id || done.has(id)) return
    const raw = parseRawGroundedReason(parsed)
    if (!raw) return
    const text = reasonFromRaw(job, id, raw, used)
    if (!text) return
    done.add(id)
    sent += 1
    emit({ type: 'reason', experience_id: id, text })
  }
  for await (const piece of stream.chunks) {
    buffer += piece
    let newline: number
    while ((newline = buffer.indexOf('\n')) >= 0) {
      handle(buffer.slice(0, newline))
      buffer = buffer.slice(newline + 1)
    }
  }
  if (buffer.trim()) handle(buffer)
  return sent
}

export interface WriterSources {
  /** Opens a stream for these messages (tests pass a fake; null = no provider streams). */
  open?: (messages: Array<{ role: 'system' | 'user'; content: string }>, maxTokens: number) => Promise<TextStream | null>
}

/** Tests replace the stream source used when none is passed (null: the real providers). */
let testSources: WriterSources | null = null
export function setWriterSourcesForTest(sources: WriterSources | null) {
  testSources = sources
}

const STREAM_DEADLINE_MS = () => (Number(process.env.AIT_STREAM_DEADLINE_MS) > 0 ? Number(process.env.AIT_STREAM_DEADLINE_MS) : 12_000)

/** Streams only with real provider keys and outside tests, unless AIT_STREAM=1 (tests that pass a fake source). */
function streamingAllowed(sources: WriterSources): boolean {
  if (sources.open) return true
  if (process.env.AIT_STREAM === '0') return false
  return process.env.NODE_ENV !== 'test' || process.env.AIT_STREAM === '1'
}

/**
 * Writes the reply (when a template is given) and the reasons at the same time, sending events as they are ready.
 * Always ends with intro_done (when a reply was asked) and reasons_done.
 */
export async function writeStreamed(job: ReasonJob, templateIntro: string, context: WriteContext, emit: (event: WriterEvent) => void, given?: WriterSources): Promise<void> {
  const sources = given ?? testSources ?? {}
  const open = sources.open ?? ((messages, maxTokens) => raceTextStream(messages, { maxTokens, deadlineMs: STREAM_DEADLINE_MS() }))
  const canStream = streamingAllowed(sources) && job.experiences.length > 0

  const reply = async () => {
    if (!templateIntro) return
    const { input, extra, mayAsk } = await introInput(job, templateIntro, context)
    const stream = canStream ? await open([{ role: 'system', content: STREAM_SYSTEM }, { role: 'user', content: JSON.stringify(input) }], 500) : null
    if (stream) {
      await streamIntro(stream, job, extra, mayAsk, emit)
      return
    }
    // No stream: the whole-answer writer, same checks.
    const whole = await writeIntro(job, templateIntro, context)
    if (whole.intro) emit({ type: 'intro', text: whole.intro })
    emit({ type: 'intro_done', written: Boolean(whole.intro) })
    if (whole.note) emit({ type: 'note', text: whole.note })
  }

  const reasons = async () => {
    const input = { customer_requirements: job.requirements, criteria: job.criteria, experiences: job.experiences }
    const stream = canStream ? await open([{ role: 'system', content: buildRecommendationReasonsStreamPrompt() }, { role: 'user', content: JSON.stringify(input) }], 2000) : null
    if (stream) {
      await streamReasons(stream, job, emit)
    } else if (ConversationalAiService.isConfigured()) {
      for (const [id, text] of await runReasonJob(job)) if (text) emit({ type: 'reason', experience_id: id, text })
    }
    emit({ type: 'reasons_done' })
  }

  await Promise.all([
    reply().catch(() => emit({ type: 'intro_done', written: false })),
    reasons().catch(() => emit({ type: 'reasons_done' })),
  ])
}
