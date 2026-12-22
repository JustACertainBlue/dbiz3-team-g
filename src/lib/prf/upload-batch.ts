// Several photos chosen in one go (workshop profile and experience form): a refused photo does not stop the others.
import { userMessage } from './user-message'

/** Photos the workshop profile sends in one go. */
export const MAX_FILES_PER_UPLOAD = 20
const RETRY = 'Chưa tải lên được, bạn thử lại nhé.'

/** Uploads one by one; returns one Vietnamese line per failure ("name: reason"), [] when everything is stored. */
export async function uploadBatch(files: File[], upload: (file: File) => Promise<void>, onProgress?: (done: number) => void, max = Infinity): Promise<string[]> {
  const failures: string[] = []
  for (const [index, file] of files.slice(0, max).entries()) {
    onProgress?.(index)
    try { await upload(file) } catch (cause) {
      // TypeError: no connection; SyntaxError: the answer is not JSON (a proxy page). Their text is English and technical.
      const technical = cause instanceof TypeError || cause instanceof SyntaxError || !(cause instanceof Error)
      failures.push(`${file.name}: ${technical ? RETRY : userMessage(cause.message, RETRY)}`)
    }
  }
  if (files.length > max) failures.push(`Mỗi lần tải tối đa ${max} ảnh, còn ${files.length - max} ảnh chưa được tải.`)
  return failures
}
