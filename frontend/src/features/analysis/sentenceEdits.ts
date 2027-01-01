import type { SentenceEdit } from '../../types/diagnosis'

export interface SentenceLocation {
  start: number
  end: number
  index: number
}

export type SentenceEditState = 'applied' | 'skipped'
export type SentenceEditStates = Partial<Record<number, SentenceEditState>>

/** 문장 순번마다 빈칸에 넣은 값. */
export type SentenceFills = Partial<Record<number, string[]>>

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

export function isSentenceFilled({ blanks = [] }: SentenceEdit, values: string[] = []): boolean {
  return blanks.every((_, index) => Boolean(values[index]?.trim()))
}

const particlePairs = [['은', '는'], ['이', '가'], ['을', '를'], ['과', '와'], ['으로', '로']]

/** 빈칸 바로 뒤의 조사를 넣은 말의 받침에 맞춘다. 한글로 끝나지 않으면 그대로 둔다. */
function matchParticle(value: string, after: string): string {
  const particle = /^(으로|[은는이가을를과와로])(?=[\s,.]|$)/.exec(after)?.[1]
  const syllable = value.charCodeAt(value.length - 1) - 0xac00
  const pair = particlePairs.find((candidates) => particle && candidates.includes(particle))
  if (!particle || !pair || syllable < 0 || syllable > 11_171) return after
  const final = syllable % 28
  const usesFirst = final > 0 && !(pair[1] === '로' && final === 8)
  return pair[usesFirst ? 0 : 1] + after.slice(particle.length)
}

/** 채운 빈칸만 바꾼 문장. 안 채운 빈칸은 서버가 준 `[안내 문구]`로 남는다. */
export function fillSentence({ improved, blanks = [] }: SentenceEdit, values: string[] = []): string {
  return blanks.reduce((text, { start, end }, index) => {
    const value = values[index]?.trim()
    const after = improved.slice(end, blanks[index + 1]?.start)
    return text + (value ? value + matchParticle(value, after) : improved.slice(start, end) + after)
  }, improved.slice(0, blanks[0]?.start))
}

/** 내보내기와 인쇄에 담을 문장. 빈칸이 남은 문장은 완성된 문장이 아니라서 빼고 개수만 센다. */
export function exportSentences(edits: SentenceEdit[], fills: SentenceFills): { edits: SentenceEdit[]; unfilledCount: number } {
  const filled = edits.flatMap((edit, index) => (
    isSentenceFilled(edit, fills[index]) ? [{ ...edit, improved: fillSentence(edit, fills[index]) }] : []))
  return { edits: filled, unfilledCount: edits.length - filled.length }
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
