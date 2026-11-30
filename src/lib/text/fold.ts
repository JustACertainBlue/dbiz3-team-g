/** Lower case, no accents (đ → d), trimmed: the one text normalisation of the search boxes (chat 25, company combobox of 35). */
export const fold = (value: string): string =>
  value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase().trim()
