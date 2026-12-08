// M2: bcrypt runs in a small pool of worker threads so a burst of logins cannot freeze the main thread (the one that
// renders the pages of every other visitor). Same library (bcryptjs), same hashes ($2a/$2b, cost 12): nothing stored changes.
// A worker only ever sees {plain, hash} or {plain, cost} in memory; nothing is logged here except counters.
import { availableParallelism } from 'node:os'
import { Worker } from 'node:worker_threads'

export const PASSWORD_BUSY_MESSAGE = 'Hệ thống đang bận, vui lòng thử lại'

/** The pool could not give an answer (queue full, timeout, worker died). It is NOT a wrong password: answer 503 + Retry-After. */
export class PasswordBusyError extends Error {
  readonly status = 503
  constructor(public readonly reason: string, public readonly retryAfterSeconds = 5) { super(PASSWORD_BUSY_MESSAGE) }
}

// Evaluated inside each worker (`eval: true`): no separate file to bundle, so it also runs after `next build && next start`.
// bcryptjs is resolved INSIDE the worker from the project root (process.cwd(), as on Render). It must not be resolved in the
// parent with createRequire().resolve(): webpack turns that into a numeric module id in the production bundle.
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads')
const bcrypt = require('node:module').createRequire(workerData.cwd + '/package.json')('bcryptjs')
parentPort.on('message', async message => {
  try {
    const value = message.op === 'hash' ? await bcrypt.hash(message.plain, message.cost) : await bcrypt.compare(message.plain, message.hash)
    parentPort.postMessage({ id: message.id, ok: true, value })
  } catch { parentPort.postMessage({ id: message.id, ok: false }) }
})`

export interface PasswordPoolOptions { size?: number; maxQueue?: number; timeoutMs?: number; workerSource?: string }
export interface PasswordPool {
  hash(plain: string, cost: number): Promise<string>
  compare(plain: string, hash: string): Promise<boolean>
  close(): Promise<void>
}

interface Job { id: number; message: Record<string, unknown>; resolve(value: unknown): void; reject(error: Error): void; timer: NodeJS.Timeout }
interface Slot { worker?: Worker; job?: Job }

export function createPasswordPool(options: PasswordPoolOptions = {}): PasswordPool {
  const size = Math.max(1, options.size ?? Math.min(2, availableParallelism()))
  const maxQueue = options.maxQueue ?? 32
  const timeoutMs = options.timeoutMs ?? 10_000
  const source = options.workerSource ?? WORKER_SOURCE
  const slots: Slot[] = Array.from({ length: size }, () => ({}))
  const queue: Job[] = []
  let nextId = 1, closed = false

  const warn = (reason: string) => console.warn(`[password-pool] WARN ${reason} (workers=${size}, queued=${queue.length})`)

  function dropWorker(slot: Slot) {
    const worker = slot.worker
    slot.worker = undefined
    if (worker) { worker.removeAllListeners(); worker.on('error', () => {}); void worker.terminate() }
  }
  function fail(job: Job, reason: string) {
    clearTimeout(job.timer)
    warn(reason)
    job.reject(new PasswordBusyError(reason))
  }
  function start(slot: Slot, job: Job) {
    slot.job = job
    if (!slot.worker) {
      const worker = new Worker(source, { eval: true, workerData: { cwd: process.cwd() } })
      worker.unref()
      worker.on('message', (reply: { id: number; ok: boolean; value?: unknown }) => {
        const current = slot.job
        if (!current || current.id !== reply.id) return
        slot.job = undefined
        clearTimeout(current.timer)
        if (reply.ok) current.resolve(reply.value); else fail(current, 'worker error')
        dispatch()
      })
      const dead = (why: string) => { const current = slot.job; slot.job = undefined; dropWorker(slot); if (current) fail(current, `worker died (${why})`); dispatch() }
      // Only the error's own message (a module or runtime fault, never the job payload) goes to the log.
      worker.on('error', error => dead(String(error?.message ?? error).slice(0, 160)))
      worker.on('exit', code => dead(`exit ${code}`))
      slot.worker = worker
    }
    slot.worker.postMessage({ ...job.message, id: job.id })
  }
  function dispatch() {
    for (const slot of slots) {
      if (!queue.length) return
      if (!slot.job) start(slot, queue.shift()!)
    }
  }
  function submit<T>(message: Record<string, unknown>): Promise<T> {
    if (closed) return Promise.reject(new PasswordBusyError('pool closed'))
    if (!slots.some(slot => !slot.job) && queue.length >= maxQueue) { warn('queue full'); return Promise.reject(new PasswordBusyError('queue full')) }
    return new Promise<T>((resolve, reject) => {
      const job: Job = {
        id: nextId++, message, resolve: resolve as (value: unknown) => void, reject,
        timer: setTimeout(() => {
          const waiting = queue.indexOf(job)
          if (waiting >= 0) queue.splice(waiting, 1)
          const running = slots.find(slot => slot.job === job)
          if (running) { running.job = undefined; dropWorker(running) } // a stuck worker is replaced, not reused
          fail(job, 'timeout')
          dispatch()
        }, timeoutMs),
      }
      job.timer.unref()
      queue.push(job)
      dispatch()
    })
  }
  return {
    hash: (plain, cost) => submit<string>({ op: 'hash', plain, cost }),
    compare: (plain, hash) => submit<boolean>({ op: 'compare', plain, hash }),
    async close() {
      closed = true
      for (const job of queue.splice(0)) fail(job, 'pool closed')
      for (const slot of slots) { const job = slot.job; slot.job = undefined; if (job) fail(job, 'pool closed'); dropWorker(slot) }
    },
  }
}

const globalPool = globalThis as typeof globalThis & { __habPasswordPool?: PasswordPool }
/** One pool per server process (kept on globalThis so dev hot reload does not leak workers). */
export function passwordPool(): PasswordPool { return (globalPool.__habPasswordPool ??= createPasswordPool()) }
