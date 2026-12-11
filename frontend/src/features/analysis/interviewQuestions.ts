import type { InterviewQuestion, MatchResponsibility } from '../../types/diagnosis'

export function interviewQuestionKind(question: InterviewQuestion) {
  if (!question.evidence) return undefined
  return question.evidence.type === 'RESUME' ? 'strength' : 'weakness'
}

export function interviewQuestionEvidence(question: InterviewQuestion, duties: MatchResponsibility[] = []) {
  const evidence = question.evidence
  if (!evidence) return undefined

  const text = evidence.text.trim()
  const matchedDuties = duties.filter((duty) => {
    if (evidence.type === 'GAP') return duty.item.trim() === text
    return evidence.type === 'RESUME' && duty.evidence.some((quote) => quote.trim() === text)
  })
  if (matchedDuties.length === 1) return { label: '공고 주요업무', text: matchedDuties[0].item }

  const labels = { GAP: 'Gap 근거', MISSING_KEYWORD: '누락 키워드', RESUME: '이력서 근거' }
  return { label: labels[evidence.type], text: evidence.text }
}

export function interviewKindLabel(kind: string) {
  return kind === 'weakness' ? '이력서에 근거 없음' : '이력서에 있음'
}
