// PreToolUse hook for the Bash tool: the agent never pushes and never writes to GitHub; it may bring main into a feature branch.
//
// Rule since H22 (2026-12-13; decision of Khánh Linh 09/12: "Claude Code does not push or touch PRs; Khánh Linh pushes"):
//   - every `git push` is blocked, in any form (also a feature branch, --dry-run, `git -C dir push`);
//   - `gh pr create`, `gh pr merge` and `gh pr review --approve` (or -a) are blocked;
//   - `gh api` is blocked when its method writes: -X / --method other than GET or HEAD, or no method with
//     -f / -F / --field / --raw-field / --input (gh then sends POST), or the graphql endpoint (always POST);
//     a `gh api` call to a .../merge endpoint is blocked whatever the method.
// Until H22 the hook allowed a feature-branch push to a named remote (decision 2026-11-05, build log section 4 row 46).
// A permission prefix rule only sees commands that start with `git push`, so wrappers (`perl -e 'alarm 120; exec @ARGV' git push`,
// `sh -c "..."`, `a && git push`, `a; gh pr create`) slipped through on 2026-11-05: this hook looks at every occurrence anywhere
// in the command. Reading GitHub (`gh pr view`, `gh api` GET) stays allowed.
//
// Second rule (human decision 2026-11-08, build log section 4 row 78), unchanged: the agent may run `git merge origin/main`
// while a feature branch is checked out. Any other `git merge` is blocked: on main or a detached HEAD, of any other ref, with
// other options, or inside a compound command (`git switch main && git merge ...` would merge into main after the check).
// Allowed form, as the whole command (shell redirections allowed):
//
//   git [-C <dir>] [--no-pager] merge [--no-edit|--no-ff|--ff-only|--stat|--no-stat|-q|-v|...] origin/main
//   git [-C <dir>] [--no-pager] merge --abort | --continue | --quit
//
// Contract (Claude Code hooks): JSON on stdin with tool_input.command (and cwd); exit 2
// with the reason on stderr blocks the tool call; exit 0 lets it run. Node standard library
// only, so it runs the same on macOS and Windows (`node .claude/hooks/block-git-push.mjs`).
// It is a port of the former block-git-push.py with the same rules and the same cases.
// Tests: tests/hooks/block-git-push.test.ts.

import { spawnSync } from 'node:child_process'
import path from 'node:path'

const MARKER = 'Blocked by .claude/hooks/block-git-push.mjs'
const RULE =
  'the agent never runs git push, never creates, merges or approves a pull request and never writes through gh api ' +
  '(the human pushes and handles PRs), and may run only `git merge origin/main` as a single command on a feature branch; ask the human'
const PROTECTED_BRANCHES = new Set(['main'])

// One shell word: quoted string or run of non-space characters.
const ARG = /(?:"[^"]*"|'[^']*'|\S+)/.source
// git global options that may stand between `git` and the subcommand.
const OPTION =
  `(?:-[Cc]\\s+${ARG}` +
  `|--(?:git-dir|work-tree|namespace|exec-path|config-env|super-prefix)(?:=|\\s+)${ARG}` +
  `|--?[\\w-]+(?:=${ARG})?)`
const LEAD = /(?<lead>^|[\s;&|(`"'/\\])/.source
const TAIL = /(?=$|[\s;&|)`"'])/.source

const gitSubcommand = (name) =>
  new RegExp(`${LEAD}git(?:\\.exe)?["']?(?<opts>(?:\\s+${OPTION})*)\\s+["']?${name}${TAIL}`, 'gim')
const GH_MERGE = new RegExp(`${LEAD}gh(?:\\.exe)?\\s+(?:pr\\s+merge\\b|api\\b[^;&|\\n]*/merge\\b)`, 'im')
const GH_CALL = new RegExp(`${LEAD}gh(?:\\.exe)?\\s+(?<sub>pr|api)${TAIL}`, 'gim')
// gh api flags that take the next word as their value (so it is not taken for the endpoint).
const GH_API_VALUE_FLAGS = new Set(['-H', '--header', '-q', '--jq', '-t', '--template', '--cache', '--hostname', '-p', '--preview'])
const GH_API_FIELD_FLAGS = new Set(['-f', '-F', '--field', '--raw-field', '--input'])
const READ_METHODS = new Set(['GET', 'HEAD'])
const MERGE_SOURCE = 'origin/main'
const SAFE_MERGE_FLAGS = new Set([
  '--no-edit', '--no-ff', '--ff', '--ff-only', '--stat', '--no-stat', '--log', '--no-log',
  '--quiet', '--verbose', '--progress', '--no-progress', '-q', '-v',
])
const MERGE_CONTROL = new Set(['--abort', '--continue', '--quit'])
// Shell redirections (`2>&1`, `>&2`, `&>log`, `> log`, `>>log`, `2>/dev/null`, `< in`) are not command
// arguments; they are removed before the arguments are split at shell operators.
const REDIRECT = /(?:\d*|&)(?:>>?|<)(?:&\d+|\s*(?:"[^"]*"|'[^']*'|[^\s;&|]+))/g

class Unsafe extends Error {}

// POSIX shell word splitting, like Python's shlex.split: quotes group, a backslash escapes.
function shlexSplit(text) {
  const words = []
  let current = ''
  let inWord = false
  let i = 0
  while (i < text.length) {
    const c = text[i]
    if (/\s/.test(c)) {
      if (inWord) { words.push(current); current = ''; inWord = false }
      i += 1
    } else if (c === "'") {
      const end = text.indexOf("'", i + 1)
      if (end === -1) throw new Unsafe('No closing quotation')
      current += text.slice(i + 1, end)
      inWord = true
      i = end + 1
    } else if (c === '"') {
      i += 1
      let closed = false
      while (i < text.length) {
        const d = text[i]
        if (d === '"') { closed = true; i += 1; break }
        if (d === '\\' && i + 1 < text.length && '"\\$`\n'.includes(text[i + 1])) {
          current += text[i + 1]
          i += 2
        } else {
          current += d
          i += 1
        }
      }
      if (!closed) throw new Unsafe('No closing quotation')
      inWord = true
    } else if (c === '\\') {
      if (i + 1 >= text.length) throw new Unsafe('No escaped character')
      current += text[i + 1]
      inWord = true
      i += 2
    } else {
      current += c
      inWord = true
      i += 1
    }
  }
  if (inWord) words.push(current)
  return words
}

const matchEnd = (match) => match.index + match[0].length

// Text of the arguments after a matched command: up to the closing wrapper quote or the next shell operator.
function argumentText(command, match) {
  let rest = command.slice(matchEnd(match))
  const quote = match.groups.lead
  if ((quote === "'" || quote === '"') && rest.includes(quote)) rest = rest.slice(0, rest.indexOf(quote))
  rest = rest.replace(REDIRECT, ' ')
  const stop = rest.search(/[;&|\n]/)
  if (stop !== -1) rest = rest.slice(0, stop)
  return rest
}

function gitDir(opts, base) {
  let directory = base
  let words
  try {
    words = shlexSplit(opts)
  } catch {
    throw new Unsafe('cannot parse git options')
  }
  let i = 0
  while (i < words.length) {
    const word = words[i]
    if (word === '-C' && i + 1 < words.length) {
      directory = path.resolve(directory, words[i + 1])
      i += 2
    } else if (word === '--no-pager' || word === '-P') {
      i += 1
    } else {
      throw new Unsafe(`git option ${word} before merge`)
    }
  }
  return directory
}

function runGit(directory, args, what) {
  const result = spawnSync('git', ['-C', directory, ...args], { encoding: 'utf8', timeout: 10_000 })
  if (result.error) throw new Unsafe(`cannot run git to ${what}`)
  return result
}

// gh pr create / merge / review --approve (or -a, alone or in a cluster of short flags). Other gh pr commands read.
function checkGhPr(command, match) {
  const words = argumentText(command, match).trim().split(/\s+/).filter(Boolean)
  const action = words[0]
  if (action === 'create' || action === 'merge') throw new Unsafe(`gh pr ${action}`)
  if (action === 'review' && words.slice(1).some((word) => /^--approve(=|$)/.test(word) || /^-[A-Za-z]*a[A-Za-z]*$/.test(word))) {
    throw new Unsafe('gh pr review --approve')
  }
}

// gh api: the method it will send. -X / --method wins; without it gh sends POST when there are fields or --input, and the
// graphql endpoint is always POST. Only GET and HEAD read. What cannot be parsed (command substitution, quotes) is blocked.
function checkGhApi(command, match) {
  const text = argumentText(command, match)
  if (text.includes('$') || text.includes('`')) throw new Unsafe('command substitution or variable in gh api arguments')
  let words
  try {
    words = shlexSplit(text)
  } catch {
    throw new Unsafe('cannot parse gh api arguments')
  }
  let method = null
  let fields = false
  const positional = []
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]
    if (word === '-X' || word === '--method') { method = words[i + 1] ?? ''; i += 1 }
    else if (word.startsWith('--method=')) method = word.slice('--method='.length)
    else if (/^-X./.test(word)) method = word.slice(2)
    else if (GH_API_FIELD_FLAGS.has(word)) { fields = true; i += 1 }
    else if (/^-[fF]./.test(word) || /^--(?:field|raw-field|input)=/.test(word)) fields = true
    else if (GH_API_VALUE_FLAGS.has(word)) i += 1
    else if (!word.startsWith('-')) positional.push(word)
  }
  const sent = method !== null ? method.toUpperCase() : fields || positional[0] === 'graphql' ? 'POST' : 'GET'
  if (!READ_METHODS.has(sent)) throw new Unsafe(`gh api ${sent} (writes to GitHub)`)
}

function currentBranch(directory) {
  const result = runGit(directory, ['symbolic-ref', '--quiet', '--short', 'HEAD'], 'read the current branch')
  if (result.status !== 0) throw new Unsafe('merge on a detached HEAD')
  return result.stdout.trim()
}

function checkMerge(command, match, base) {
  // The branch check below reads HEAD before the command runs, so the merge must be the whole
  // command: anything chained before it (`git switch main && git merge ...`) could move HEAD.
  if (command.slice(0, match.index).trim() || match.groups.lead.trim()) {
    throw new Unsafe('git merge must be the whole command')
  }
  const rest = command.slice(matchEnd(match)).replace(REDIRECT, ' ')
  if (/[;&|\n$`()<>]/.test(rest)) throw new Unsafe('git merge must be the whole command')
  const directory = gitDir(match.groups.opts, base)
  let words
  try {
    words = shlexSplit(rest)
  } catch {
    throw new Unsafe('cannot parse merge arguments')
  }
  const flags = words.filter((word) => word.startsWith('-'))
  const positional = words.filter((word) => !word.startsWith('-'))
  const control = flags.filter((flag) => MERGE_CONTROL.has(flag))
  if (control.length > 0) {
    if (words.length !== 1) throw new Unsafe(`merge ${control[0]} takes no other argument`)
  } else {
    const unknown = flags.filter((flag) => !SAFE_MERGE_FLAGS.has(flag))
    if (unknown.length > 0) throw new Unsafe(`merge option ${unknown[0]}`)
    if (positional.length !== 1 || positional[0] !== MERGE_SOURCE) {
      throw new Unsafe(`merge of ${positional.join(' ') || 'nothing'} (only ${MERGE_SOURCE})`)
    }
  }
  const branch = currentBranch(directory)
  if (PROTECTED_BRANCHES.has(branch)) throw new Unsafe(`merge into ${branch}`)
}

export function blockedReason(command, base) {
  if (GH_MERGE.test(command)) return 'merging a pull request'
  for (const _ of command.matchAll(gitSubcommand('push'))) return 'git push (the human pushes)'
  for (const match of command.matchAll(GH_CALL)) {
    try {
      if (match.groups.sub.toLowerCase() === 'pr') checkGhPr(command, match)
      else checkGhApi(command, match)
    } catch (problem) {
      if (problem instanceof Unsafe) return problem.message
      throw problem
    }
  }
  for (const match of command.matchAll(gitSubcommand('merge'))) {
    try {
      checkMerge(command, match, base)
    } catch (problem) {
      if (problem instanceof Unsafe) return problem.message
      throw problem
    }
  }
  return null
}

async function readStdin() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8')
}

async function main() {
  let payload
  try {
    payload = JSON.parse(await readStdin())
  } catch {
    return 0
  }
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return 0
  const toolInput = payload.tool_input
  const command = toolInput && typeof toolInput === 'object' ? toolInput.command : undefined
  if (typeof command !== 'string') return 0
  const base = typeof payload.cwd === 'string' ? payload.cwd : process.cwd()
  const reason = blockedReason(command, base)
  if (reason) {
    process.stderr.write(`${MARKER}: ${reason}; ${RULE}.\n`)
    return 2
  }
  return 0
}

// Run only as a script, so the module can be imported without reading stdin.
if (import.meta.url === new URL(process.argv[1], 'file://').href || process.argv[1]?.endsWith('block-git-push.mjs')) {
  process.exitCode = await main()
}
