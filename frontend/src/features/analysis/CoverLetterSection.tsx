import { useRef, useState } from 'react'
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

export function CoverLetterSection({ resumeText }: { resumeText: string }) {
  const nextId = useRef(2)
  const [rows, setRows] = useState<QuestionRow[]>([{ id: 1, text: '', maxLength: DEFAULT_MAX_LENGTH }])
  const [formError, setFormError] = useState('')
  const { answers, error, isSubmitting, submit } = useCoverLetter()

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
    await submit({
      resumeText,
      questions: rows.map((row) => ({ text: row.text.trim(), maxLength: Number(row.maxLength) })),
    })
  }

  return (
    <section className="preview-panel cover-letter" aria-label="자기소개서 초안">
      <div className="preview-panel__header">
        <span>Cover Letter</span>
        <div>
          <h2>자기소개서 초안</h2>
          <p>문항과 글자 수 제한을 입력하면 이력서 문장만으로 경험 후보, 답변 개요, 초안을 만듭니다.</p>
        </div>
      </div>

      <form
        className="cover-letter__form"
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
                <span>{index + 1}번 문항</span>
                <textarea
                  className="text-input"
                  rows={2}
                  value={row.text}
                  placeholder="예: 지원 직무와 관련된 협업 경험을 작성해 주세요."
                  onChange={(event) => updateRow(row.id, { text: event.target.value })}
                />
              </label>
              <label className="cover-letter__limit">
                <span>{index + 1}번 글자 수 제한</span>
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
                <button type="button" className="ghost-button" onClick={() => removeRow(row.id)}>
                  {index + 1}번 문항 삭제
                </button>
              ) : null}
            </div>
          ))}
          <div className="cover-letter__actions">
            <button
              type="button"
              className="ghost-button"
              onClick={addRow}
              disabled={rows.length >= MAX_COVER_LETTER_QUESTIONS}
            >
              문항 추가 ({rows.length}/{MAX_COVER_LETTER_QUESTIONS})
            </button>
            <button type="submit" className="diagnose-button">
              {isSubmitting ? '초안 만드는 중...' : '초안 만들기'}
            </button>
          </div>
        </fieldset>
      </form>

      {formError ? <p className="form-error" role="alert">{formError}</p> : null}
      {isSubmitting ? <p role="status">이력서에서 문항별 경험을 찾고 초안을 만들고 있습니다.</p> : null}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {answers ? (
        <div className="cover-letter__answers" aria-label="자기소개서 초안 결과">
          {answers.map((answer, index) => <CoverLetterAnswerCard key={`${index}-${answer.question}`} answer={answer} index={index} />)}
        </div>
      ) : null}
    </section>
  )
}

function CoverLetterAnswerCard({ answer, index }: { answer: CoverLetterAnswer; index: number }) {
  return (
    <article className="detail-card cover-letter__answer" aria-label={`${index + 1}번 문항 결과`}>
      <h3>{index + 1}. {answer.question}</h3>
      {answer.status === 'INSUFFICIENT_EVIDENCE' ? (
        <p className="cover-letter__notice">
          근거 부족: 이력서에서 이 문항에 연결할 경험을 찾지 못했습니다. 관련 경험을 이력서에 보강한 뒤 다시 시도해 주세요.
        </p>
      ) : (
        <>
          <h4>경험 후보</h4>
          <ul>{answer.experiences.map((item) => <li key={item}>{item}</li>)}</ul>
          <h4>답변 개요</h4>
          <ol>{answer.outline.map((item) => <li key={item}>{item}</li>)}</ol>
          <h4>답변 초안</h4>
          {answer.status === 'LIMIT_TOO_SHORT' ? (
            <p className="cover-letter__notice">
              글자 수 부족: {answer.maxLength.toLocaleString('ko-KR')}자 안에 담을 수 있는 이력서 문장이 없습니다. 제한을 늘려 다시 시도해 주세요.
            </p>
          ) : (
            <>
              <p className="cover-letter__draft">{answer.draft}</p>
              <p className="cover-letter__count">
                {countCharacters(answer.draft).toLocaleString('ko-KR')} / {answer.maxLength.toLocaleString('ko-KR')}자
              </p>
            </>
          )}
        </>
      )}
    </article>
  )
}
