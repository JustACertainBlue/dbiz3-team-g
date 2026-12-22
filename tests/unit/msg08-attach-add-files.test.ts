// MSG-08 (cross-team test 20/12): choosing a second file in the chat dialog replaced the first one, so files
// picked one at a time could not be sent together. Limit unchanged: 1–5 files per action (spec-IAC BR-010).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { addFiles, attachState, removeFileAt } from '@/app/messages/attach-state'

const f = (name: string, size = 2048) => ({ name, size })
const names = (files: readonly { name: string }[]) => files.map(file => file.name)

describe('MSG-08 | files picked in several goes are kept together', () => {
  it('adds the new choice after the files already chosen, one or several at a time', () => {
    const first = addFiles([], [f('1.pdf')])
    const all = addFiles(addFiles(first, [f('2.png'), f('3.docx')]), [f('4.jpg'), f('5.xlsx')])
    expect(names(all)).toEqual(['1.pdf', '2.png', '3.docx', '4.jpg', '5.xlsx'])
    expect(attachState(all, false)).toMatchObject({ canSend: true })
  })

  it('closing the file picker without a choice keeps the list', () => {
    expect(names(addFiles([f('1.pdf')], []))).toEqual(['1.pdf'])
  })

  it('a sixth file, whether added later or in one go, shows "Tối đa 5 tệp" and blocks Send until one is removed', () => {
    const six = ['1.pdf', '2.pdf', '3.pdf', '4.pdf', '5.pdf', '6.pdf'].map(name => f(name))
    for (const files of [addFiles([], six), addFiles(six.slice(0, 5), six.slice(5))]) {
      expect(attachState(files, false)).toMatchObject({ canSend: false, message: 'Tối đa 5 tệp' })
      const five = removeFileAt(files, 1)
      expect(names(five)).toEqual(['1.pdf', '3.pdf', '4.pdf', '5.pdf', '6.pdf'])
      expect(attachState(five, false).canSend).toBe(true)
    }
  })

  it('removes only the chosen row when two files have the same name (spec-IAC #45 allows them)', () => {
    expect(removeFileAt([f('a.pdf', 1), f('a.pdf', 2)], 0)).toEqual([f('a.pdf', 2)])
  })

  it('the dialog adds to the list, can pick the same file again and has a remove button per file', () => {
    const page = readFileSync('src/app/messages/page.tsx', 'utf8')
    expect(page).toMatch(/setAttachFiles\(current => addFiles\(current, picked\)\)/)
    expect(page).toMatch(/setAttachFiles\(current => removeFileAt\(current, index\)\)/)
    expect(page).toMatch(/type="file" multiple/)
    expect(page).toMatch(/event\.target\.value = ''/)
  })
})
