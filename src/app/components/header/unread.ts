/** Total of the unread counts of the Chat summary (/api/iac/chats?view=summary) shown on the Tin nhắn icon. */
export function unreadTotal(summary: ReadonlyArray<{ unread_count?: number | string }> | undefined): number {
  return (summary ?? []).reduce((sum, chat) => sum + (Number(chat.unread_count || 0) || 0), 0)
}
