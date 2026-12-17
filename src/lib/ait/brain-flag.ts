// Which AI matching brain answers (jade 16/12): v2 (rules first, src/lib/ait/v2) is the default; AIT_BRAIN=v1 brings back
// the old model-first brain (docs/archive/ai-matching-v1).
export function brainV2Enabled(): boolean {
  return process.env.AIT_BRAIN !== 'v1'
}
