// Sentence and clause splitting that never cuts a number. Vietnamese writes thousands with a dot
// ("1.500.000") and decimals with a comma ("1,5 triệu"), so a dot or comma between two digits is part of the
// number, not a boundary (ROB-06).

const SENTENCE = /(?:[^.!?？]|(?<=\d)\.(?=\d))+[.!?？]*|[.!?？]+/gu

/** Splits text into sentences at . ! ? — a dot between two digits does not end a sentence. */
export function splitSentences(text: string): string[] {
  return text.match(SENTENCE) ?? [text]
}

const CLAUSE_BREAK = /(?:(?<!\d)[,.]|[,.](?!\d)|[;\n!?？])+/u

/** Splits text into clauses at , . ; ! ? and line breaks — a dot or comma between two digits is kept. */
export function splitClauses(text: string): string[] {
  return text.split(CLAUSE_BREAK)
}
