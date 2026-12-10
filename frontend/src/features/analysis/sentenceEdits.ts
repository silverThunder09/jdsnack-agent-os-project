import type { SentenceEdit } from '../../types/diagnosis'

export interface SentenceLocation {
  start: number
  end: number
  index: number
}

export function locateSentenceEdits(resumeText: string, edits: SentenceEdit[]): SentenceLocation[] {
  const locations: SentenceLocation[] = []
  edits.forEach(({ original }, index) => {
    const sentence = original.trim()
    if (!sentence) return
    const literal = sentence.split(/\s+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')
    const pattern = new RegExp(literal, 'g')
    const match = pattern.exec(resumeText)
    if (!match) return
    const start = match.index
    const end = pattern.lastIndex
    pattern.lastIndex = start + 1
    if (pattern.test(resumeText) || locations.some((other) => start < other.end && end > other.start)) return
    locations.push({ start, end, index })
  })
  return locations.sort((left, right) => left.start - right.start)
}

export function applySentenceEdits(
  resumeText: string,
  locations: SentenceLocation[],
  edits: SentenceEdit[],
  state: Partial<Record<number, 'applied' | 'skipped'>>,
): string {
  let revised = ''
  let offset = 0
  for (const { start, end, index } of locations) {
    if (state[index] !== 'applied') continue
    revised += resumeText.slice(offset, start) + edits[index].improved
    offset = end
  }
  return revised + resumeText.slice(offset)
}
