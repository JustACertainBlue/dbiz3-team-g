// Messages the system writes itself, in the language of the Agency (INP-07). Each one states a missing
// fact or a limit of the platform, so the wording is fixed on purpose; it is never mixed with the other language.

export type MessageLanguage = 'vi' | 'en'

export const languageOf = (isVietnamese: boolean): MessageLanguage => (isVietnamese ? 'vi' : 'en')

/** The named place is not in the system. It is stated before anything else is offered. */
export function unknownPlaceNotice(place: string, language: MessageLanguage): string {
  return language === 'en'
    ? `"${place}" is not in the Hanoi Artisan Bridge system yet.`
    : `"${place}" chưa có trong hệ thống Hanoi Artisan Bridge.`
}

/** A detail of a place that the retrieved facts do not hold: no data, and the Agency can ask the workshop. */
export function placeDetailUnavailable(topic: string, language: MessageLanguage): string {
  return language === 'en'
    ? `I do not have data on ${topic} for this workshop. You can ask the workshop directly through Chat with workshop.`
    : `Mình chưa có dữ liệu về ${topic} của xưởng này. Bạn có thể hỏi trực tiếp xưởng qua Chat với xưởng.`
}

/** Used only when the model named a conflict but wrote no reply for it. */
export function requirementConflictFallback(criteria: string[], language: MessageLanguage): string {
  const names = criteria.join(language === 'en' ? ' and ' : ' và ')
  return language === 'en'
    ? `These requests conflict with each other: ${names}. Which one should I keep as the priority?`
    : `Các yêu cầu sau đang mâu thuẫn nhau: ${names}. Bạn muốn ưu tiên điều nào?`
}

export function unsupportedCraftFallback(phrase: string, closest: string | undefined, language: MessageLanguage): string {
  if (language === 'en') {
    return closest
      ? `Do you mean ${closest}? Please choose the closest craft on the platform.`
      : 'Which craft do you mean? Please choose among the crafts available on the platform.'
  }
  return closest
    ? `Bạn muốn nói ${closest} phải không?`
    : 'Bạn muốn nói nghề nào? Hãy chọn một nghề trong danh mục xưởng của nền tảng.'
}
