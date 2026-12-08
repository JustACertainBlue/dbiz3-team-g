import { AsyncLocalStorage } from 'node:async_hooks'

// One store per process, kept on globalThis: Next bundles instrumentation.ts and every route handler separately,
// and a module-level store would be a different object in each bundle.
interface RequestStore { requestId: string }
const holder = globalThis as { __habRequestContext?: AsyncLocalStorage<RequestStore> }
export const requestContext: AsyncLocalStorage<RequestStore> = (holder.__habRequestContext ??= new AsyncLocalStorage<RequestStore>())

export function runWithRequestId<T>(requestId: string, work: () => T): T { return requestContext.run({ requestId }, work) }
export function currentRequestId(): string | undefined { return requestContext.getStore()?.requestId }
