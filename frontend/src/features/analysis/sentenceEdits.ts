import type { SentenceEdit } from '../../types/diagnosis'

export interface SentenceLocation {
  start: number
  end: number
  index: number
}

export type SentenceEditState = 'applied' | 'skipped'
export type SentenceEditStates = Partial<Record<number, SentenceEditState>>

export interface ResumeSegment {
  text: string
  /** 고칠 문장이면 첨삭 순번. */
  index?: number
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

function segments(resumeText: string, locations: SentenceLocation[], textOf: (location: SentenceLocation) => string): ResumeSegment[] {
  const result: ResumeSegment[] = []
  let offset = 0
  for (const location of locations) {
    result.push({ text: resumeText.slice(offset, location.start) }, { text: textOf(location), index: location.index })
    offset = location.end
  }
  result.push({ text: resumeText.slice(offset) })
  return result.filter(({ text }) => text)
}

/** 지금 이력서에서 고칠 문장이 있는 자리를 나눈다. */
export function originalSegments(resumeText: string, locations: SentenceLocation[]): ResumeSegment[] {
  return segments(resumeText, locations, ({ start, end }) => resumeText.slice(start, end))
}

/** 반영한 문장만 바꾼 이력서를, 바뀐 자리를 알 수 있게 나눈다. */
export function revisedSegments(
  resumeText: string,
  locations: SentenceLocation[],
  edits: SentenceEdit[],
  states: SentenceEditStates,
): ResumeSegment[] {
  return segments(resumeText, locations.filter(({ index }) => states[index] === 'applied'), ({ index }) => edits[index].improved)
}

/** 다음에 볼 문장. 뒤쪽부터 찾고, 없으면 앞에 남겨 둔 문장으로 돌아간다. */
export function nextUndecided(count: number, states: SentenceEditStates, from: number): number | undefined {
  const undecided = Array.from({ length: count }, (_, index) => index).filter((index) => index !== from && !states[index])
  return undecided.find((index) => index > from) ?? undecided[0]
}
