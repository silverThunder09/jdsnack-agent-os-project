import type { InterviewPreviewResult, InterviewQuestion, MatchResponsibility } from '../../types/diagnosis'

export function interviewQuestionKind(question: InterviewQuestion) {
  if (!question.evidence) return undefined
  return question.evidence.type === 'RESUME' ? 'strength' : 'weakness'
}

/** 질문의 근거가 공고 주요업무 하나로 정해지면 그 업무 이름을 돌려준다. */
export function interviewQuestionDuty(question: InterviewQuestion, duties: MatchResponsibility[] = []): string | undefined {
  const evidence = question.evidence
  if (!evidence) return undefined
  const text = evidence.text.trim()
  const matched = duties.filter((duty) => (evidence.type === 'GAP' && duty.item.trim() === text)
    || (evidence.type === 'RESUME' && duty.evidence.some((quote) => quote.trim() === text)))
  return matched.length === 1 ? matched[0].item.trim() : undefined
}

/** 질문 아래 한 줄로 붙는 이유. 근거가 없는 구 질문에는 붙이지 않는다. */
export function interviewQuestionReason(question: InterviewQuestion, duties?: MatchResponsibility[]): string | undefined {
  const kind = interviewQuestionKind(question)
  if (!kind || !question.evidence) return undefined
  const subject = interviewQuestionDuty(question, duties) ?? question.evidence.text.trim()
  return `${kind === 'weakness' ? '근거 없음' : '이력서에 있음'}: ${subject}`
}

/** 근거가 약한 질문을 앞에 둔다. 같은 종류끼리는 받은 순서를 지킨다. */
export function orderInterviewQuestions(preview: InterviewPreviewResult): InterviewPreviewResult {
  const rank = (question: InterviewQuestion) => {
    const kind = interviewQuestionKind(question)
    return kind === 'weakness' ? 0 : kind === 'strength' ? 2 : 1
  }
  return { ...preview, questions: [...preview.questions].sort((left, right) => rank(left) - rank(right)) }
}
