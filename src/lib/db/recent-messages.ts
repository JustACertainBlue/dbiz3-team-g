// Egress round 5: query of ApplicationStore.recentChatMessages, shared by the fixture store and AsyncPostgresStore.
export interface RecentChatMessagesQuery { chatIds: readonly string[]; limit?: number; after?: string }

export function checkRecentQuery(query: RecentChatMessagesQuery): void {
  if (!query.chatIds.length || query.chatIds.some(id => typeof id !== 'string' || !id)) throw new Error('recentChatMessages() needs chat ids')
  if (query.limit === undefined && query.after === undefined) throw new Error('recentChatMessages() needs a limit or an after time')
  if (query.limit !== undefined && (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 500)) throw new Error('Invalid limit')
  if (query.after !== undefined && Number.isNaN(Date.parse(query.after))) throw new Error('Invalid after time')
}
