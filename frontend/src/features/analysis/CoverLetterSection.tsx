import { useRef, useState } from 'react'
import { BackLink, PhoneBar } from '../../components/PhoneBar'
import { useCopy } from '../../hooks/useCopy'
import { useCoverLetter } from '../../hooks/useCoverLetter'
import type { CoverLetterAnswer } from '../../types/coverLetter'
import {
  MAX_COVER_LETTER_ANSWER_LENGTH as MAX_ANSWER_LENGTH,
  MAX_COVER_LETTER_QUESTION_LENGTH as MAX_QUESTION_LENGTH,
  MAX_COVER_LETTER_QUESTIONS,
  countCharacters,
} from './coverLetterUtils'

const DEFAULT_MAX_LENGTH = '500'

interface QuestionRow {
  id: number
  text: string
  maxLength: string
}

function rowError(row: QuestionRow): string | null {
  const length = countCharacters(row.text.trim())
  if (length === 0) return '문항을 입력해주세요.'
  if (length > MAX_QUESTION_LENGTH) return `문항은 ${MAX_QUESTION_LENGTH}자 이내로 입력해주세요.`
  const maxLength = Number(row.maxLength)
  if (!/^\d+$/.test(row.maxLength.trim()) || maxLength < 1 || maxLength > MAX_ANSWER_LENGTH) {
    return `글자 수 제한은 1~${MAX_ANSWER_LENGTH.toLocaleString('ko-KR')} 사이 정수로 입력해주세요.`
  }
  return null
}

export function CoverLetterSection({ resumeText, onBack, onRequestEnd }: {
  resumeText: string
  onBack: () => void
  /** 초안 요청이 성공이든 실패든 끝났을 때. 초안도 분석 횟수를 쓴다. */
  onRequestEnd?: () => void
}) {
  const nextId = useRef(2)
  const [rows, setRows] = useState<QuestionRow[]>([{ id: 1, text: '', maxLength: DEFAULT_MAX_LENGTH }])
  const [formError, setFormError] = useState('')
  const { answers, error, isSubmitting, submit } = useCoverLetter()
  const [isWriting, setIsWriting] = useState(false)
  const [answerIndex, setAnswerIndex] = useState(0)
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const { copy, notice } = useCopy()

  const updateRow = (id: number, patch: Partial<QuestionRow>) => {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)))
    setFormError('')
  }
  const addRow = () => {
    if (rows.length >= MAX_COVER_LETTER_QUESTIONS) return
    setRows((current) => [...current, { id: nextId.current++, text: '', maxLength: DEFAULT_MAX_LENGTH }])
  }
  const removeRow = (id: number) => {
    setRows((current) => (current.length > 1 ? current.filter((row) => row.id !== id) : current))
    setFormError('')
  }

  const handleSubmit = async () => {
    for (const [index, row] of rows.entries()) {
      const message = rowError(row)
      if (message) {
        setFormError(`${index + 1}번 문항: ${message}`)
        return
      }
    }
    setFormError('')
    setIsWriting(false)
    setAnswerIndex(0)
    setDrafts({})
    await submit({
      resumeText,
      questions: rows.map((row) => ({ text: row.text.trim(), maxLength: Number(row.maxLength) })),
    })
    onRequestEnd?.()
  }

  const answer = answers?.[answerIndex]
  const showAnswers = Boolean(answers?.length && answer && !isWriting)

  return (
    <section className="page cover-letter" aria-label="자기소개서 초안">
      <PhoneBar title="자기소개서 초안" onBack={onBack} />
      <BackLink label="분석 결과" onClick={onBack} />
      <h1>자기소개서 초안</h1>
      <p className="page-sub">{showAnswers
        ? '이력서에 있는 내용만으로 썼어요. 고쳐서 쓰시면 돼요.'
        : '문항과 글자 수를 넣으면 이력서에 있는 내용만으로 초안을 써요.'}</p>

      {showAnswers && answers && answer ? <>
        {answers.length > 1 && <div className="tabs" role="group" aria-label="문항 고르기">
          {answers.map((item, index) => <button type="button" key={`${index}-${item.question}`} aria-pressed={answerIndex === index}
            onClick={() => setAnswerIndex(index)}>문항 {index + 1}</button>)}
        </div>}
        <CoverLetterAnswerCard key={answerIndex} answer={answer} index={answerIndex}
          draft={drafts[answerIndex] ?? answer.draft} onDraftChange={(draft) => setDrafts({ ...drafts, [answerIndex]: draft })} />
        <div className="dock">
          {answerIndex < answers.length - 1 && <button type="button" className="cta-button" onClick={() => setAnswerIndex(answerIndex + 1)}>다음 문항</button>}
          {answer.status === 'READY' && <button type="button" className="ghost-button"
            onClick={() => void copy(drafts[answerIndex] ?? answer.draft, '초안을 복사했어요.')}>초안 복사</button>}
          <button type="button" className="link-button" onClick={() => setIsWriting(true)}>문항 고치기</button>
        </div>
        <p className="copy-notice" role="status">{notice}</p>
      </> : (
        <form
          className="page__grow cover-letter__form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void handleSubmit()
          }}
        >
          <fieldset disabled={isSubmitting} aria-busy={isSubmitting}>
            <legend className="sr-only">자기소개서 문항</legend>
            {rows.map((row, index) => (
              <div className="cover-letter__row" key={row.id}>
                <label className="cover-letter__question">
                  <span className="field-label">{index + 1}번 문항</span>
                  <textarea
                    className="text-area"
                    rows={2}
                    value={row.text}
                    placeholder="예: 지원 직무와 관련된 협업 경험을 작성해 주세요."
                    onChange={(event) => updateRow(row.id, { text: event.target.value })}
                  />
                </label>
                <label className="cover-letter__limit">
                  <span className="field-label">{index + 1}번 글자 수 제한</span>
                  <input
                    className="text-input"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_ANSWER_LENGTH}
                    step={1}
                    value={row.maxLength}
                    onChange={(event) => updateRow(row.id, { maxLength: event.target.value })}
                  />
                </label>
                {rows.length > 1 ? (
                  <button type="button" className="link-button" onClick={() => removeRow(row.id)}>
                    {index + 1}번 문항 삭제
                  </button>
                ) : null}
              </div>
            ))}
            <button type="button" className="link-button" onClick={addRow} disabled={rows.length >= MAX_COVER_LETTER_QUESTIONS}>
              문항 추가 ({rows.length}/{MAX_COVER_LETTER_QUESTIONS})
            </button>
          </fieldset>
          {formError ? <p className="form-error" role="alert">{formError}</p> : null}
          {isSubmitting ? <p className="caption" role="status">이력서에서 문항별 경험을 찾고 초안을 만들고 있습니다.</p> : null}
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <div className="dock">
            <button type="submit" className="cta-button" disabled={isSubmitting}>{isSubmitting ? '초안 만드는 중' : '초안 만들기'}</button>
            {answers?.length ? <button type="button" className="ghost-button" disabled={isSubmitting} onClick={() => setIsWriting(false)}>초안 보기</button> : null}
          </div>
        </form>
      )}
    </section>
  )
}

function SourceSentences({ answer }: { answer: CoverLetterAnswer }) {
  return (
    <aside className="columns__side" aria-label="초안의 근거">
      <h3 className="field-label">이력서에서 가져온 문장</h3>
      <ul className="line-list">{answer.experiences.map((item) => <li key={item}>{item}</li>)}</ul>
      <h3 className="field-label cover-letter__outline">답변 개요</h3>
      <ol className="line-list">{answer.outline.map((item) => <li key={item}>{item}</li>)}</ol>
    </aside>
  )
}

function CoverLetterAnswerCard({ answer, index, draft, onDraftChange }: {
  answer: CoverLetterAnswer
  index: number
  draft: string
  onDraftChange: (draft: string) => void
}) {
  const id = `cover-letter-draft-${index}`
  return (
    <article className="page__grow" aria-label={`${index + 1}번 문항 결과`}>
      <h2>{answer.question}</h2>
      {answer.status === 'INSUFFICIENT_EVIDENCE' ? (
        <p className="result-warning">
          근거 부족: 이력서에서 이 문항에 연결할 경험을 찾지 못했습니다. 관련 경험을 이력서에 보강한 뒤 다시 시도해 주세요.
        </p>
      ) : (
        <div className="columns">
          <div className="columns__main">
            {answer.status === 'LIMIT_TOO_SHORT' ? (
              <p className="result-warning">
                글자 수 부족: {answer.maxLength.toLocaleString('ko-KR')}자 안에 담을 수 있는 이력서 문장이 없습니다. 제한을 늘려 다시 시도해 주세요.
              </p>
            ) : (
              <>
                <label className="field-label" htmlFor={id}>초안</label>
                <textarea id={id} className="text-area cover-letter__draft" value={draft} onChange={(event) => onDraftChange(event.target.value)} />
                <p className="char-count">
                  {countCharacters(draft).toLocaleString('ko-KR')} / {answer.maxLength.toLocaleString('ko-KR')}자
                </p>
              </>
            )}
          </div>
          <SourceSentences answer={answer} />
        </div>
      )}
    </article>
  )
}
