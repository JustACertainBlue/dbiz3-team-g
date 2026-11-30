// Which section tab is chosen (pure).
export const activeFromHash = (hash: string, items: Array<{ href: string }>): string => items.find(item => item.href === hash)?.href ?? items[0]?.href ?? ''
