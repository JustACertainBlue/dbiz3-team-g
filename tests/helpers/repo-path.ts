import path from 'node:path'

/** Path of `file` relative to `root`, always with "/" separators (the allow-lists are written that way).
 * `paths` is node:path by default; tests pass path.win32 to check a Windows checkout from macOS/Linux. */
export function repoPath(root: string, file: string, paths: typeof path.posix = path): string {
  return paths.relative(root, file).split(paths.sep).join('/')
}
