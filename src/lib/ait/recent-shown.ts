// "Còn chỗ khác không": cards already shown are skipped only when they were shown in the last two answers of the chat
// (jade 18/12). Before, every card shown in the session was skipped, so after 5–6 questions about one craft it looked
// as if no workshop was left. Pure: no I/O.

export const RECENT_SHOWN_TURNS = 2

/** The card ids of each recent answer, newest last, after one more answer. An answer with no card counts too, so
 * cards shown two answers ago come back. */
export function withShownTurn(turns: readonly string[][] | undefined, ids: readonly string[]): string[][] {
  const clean = [...new Set(ids.filter(id => typeof id === 'string' && id.length > 0))].slice(0, 20)
  return [...(turns ?? []).map(turn => [...turn]), clean].slice(-RECENT_SHOWN_TURNS)
}

/** Every id shown in the recent answers. */
export function recentShownIds(turns: readonly string[][] | undefined): string[] {
  return [...new Set((turns ?? []).flat())]
}
