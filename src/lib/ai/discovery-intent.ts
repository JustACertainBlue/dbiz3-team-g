/**
 * Deprecated: keyword/regex-based discovery detection has been replaced by LLM structured output
 * over the full conversation history and closed DB craft enum.
 */
export interface DiscoveryDecision {
  isDiscovery: boolean
  crafts: { preference: string; span: string }[]
}
