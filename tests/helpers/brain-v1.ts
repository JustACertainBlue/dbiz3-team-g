import { afterAll, beforeAll } from 'vitest'

/** The file's tests cover the old model-first brain (AIT_BRAIN=v1). v2, the default since 16/12, is covered by
 * tests/contract/ai-matching and the ait-v2-* tests. */
export function useBrainV1(): void {
  let before: string | undefined
  beforeAll(() => { before = process.env.AIT_BRAIN; process.env.AIT_BRAIN = 'v1' })
  afterAll(() => { if (before === undefined) delete process.env.AIT_BRAIN; else process.env.AIT_BRAIN = before })
}
