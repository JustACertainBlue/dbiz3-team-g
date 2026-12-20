// Store callbacks are synchronous, a provider call is not. An adapter that needs the network returns the send as a function;
// it runs after the writes and before the commit, so a failed send rolls the writes back. Local adapters act at once.
import { demoRepository } from '../db/application-store'

export type DeferredSend = () => Promise<void>

export async function withDelivery<M, T>(deliver: (message: M) => void | DeferredSend, work: (hand: (message: M) => void) => Promise<T>): Promise<T> {
  return demoRepository().atomic([], async () => {
    const queue: DeferredSend[] = []
    const result = await work(message => { const later = deliver(message); if (typeof later === 'function') queue.push(later) })
    for (const send of queue) await send()
    return result
  })
}
