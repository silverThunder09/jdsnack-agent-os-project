import { useState } from 'react'
import { LineIcon } from '../../components/LineIcon'
import { BackLink, PhoneBar } from '../../components/PhoneBar'
import { usePhone } from '../../hooks/usePhone'
import type { MatchResponsibility, ResultState } from '../../types/diagnosis'
import { interviewQuestionKind, interviewQuestionReason } from './interviewQuestions'
import './InterviewWorkspace.css'

interface Props {
  result: ResultState
  duties?: MatchResponsibility[]
  onBack: () => void
  onGenerate: () => void
  onPractice: (questionIndex: number) => void
}

export function InterviewQuestionsView({ result, duties, onBack, onGenerate, onPractice }: Props) {
  const phone = usePhone()
  // 웹은 첫 질문을 옆에 펼쳐 두고, 폰은 누른 질문만 그 자리에서 펼친다.
  const [chosen, setChosen] = useState<number | null>(null)
  const questions = result.interviewPreview?.questions ?? []
  const openIndex = chosen ?? (phone ? -1 : 0)
  const open = questions[openIndex]
  const canRetry = result.status === 'error' || (result.status === 'success' && !questions.length)
  const startButton = questions.length > 0
    ? <button type="button" className="cta-button" onClick={() => onPractice(0)}>1번부터 연습하기</button>
    : canRetry && <button type="button" className="cta-button" onClick={onGenerate}>질문 다시 만들기</button>
  const heading = questions.length
    ? <>물어볼 만한 질문 <br className="phone-break" />{questions.length}개를 골랐어요</>
    : result.status === 'loading' ? '면접 질문을 만들고 있어요' : '면접 질문을 만들지 못했어요'

  function guide(index: number) {
    return <>
      <h3>이렇게 준비해 보세요</h3>
      <p>{questions[index].keypoints}</p>
      <button type="button" className={phone ? 'link-button' : 'ghost-button'} onClick={() => onPractice(index)}>이 질문 연습하기</button>
    </>
  }

  return (
    <section className="page questions-page" aria-label="면접 예상 질문">
      <PhoneBar onBack={onBack} />
      <BackLink label="분석 결과" onClick={onBack} />
      <header className="page__head">
        <div>
          <h1>{heading}</h1>
          {questions.length > 0 && <p className="page-sub">근거가 약한 업무부터 보여 드려요.</p>}
          {result.status === 'loading' && <p className="page-sub" role="status">이력서와 공고를 보고 질문을 고르고 있어요.</p>}
          {result.status === 'error' && <p className="form-error" role="alert">{result.message}</p>}
        </div>
        {!phone && startButton && <div className="dock">{startButton}</div>}
      </header>
      {questions.length > 0 && <div className="columns page__grow">
        <div className="columns__list">
          <ol className="pick-list">
            {questions.map((question, index) => {
              const expanded = openIndex === index
              return (
                <li key={index}>
                  <button type="button" aria-expanded={phone ? expanded : undefined} aria-current={!phone && expanded ? 'true' : undefined}
                    onClick={() => setChosen(phone && expanded ? null : index)}>
                    <span className="pick-list__number" aria-hidden="true">{index + 1}</span>
                    <span className="line-list__text">
                      <strong>{question.question}</strong>
                      <small>{interviewQuestionReason(question, duties)}</small>
                    </span>
                    {phone && <LineIcon name={expanded ? 'up' : 'down'} />}
                  </button>
                  {phone && expanded && <div className="questions-page__guide">{guide(index)}</div>}
                </li>
              )
            })}
          </ol>
          {result.interviewPreview?.strategy && <p className="caption questions-page__strategy">{result.interviewPreview.strategy}</p>}
        </div>
        {!phone && open && <section className="columns__main columns__main--sticky questions-page__detail" aria-label="고른 질문">
          <p className={interviewQuestionKind(open) === 'weakness' ? 'question-reason question-reason--weak' : 'question-reason'}>
            {interviewQuestionReason(open, duties)}
          </p>
          <h2>{open.question}</h2>
          <div className="questions-page__guide">{guide(openIndex)}</div>
        </section>}
      </div>}
      {phone && startButton && <div className="dock">{startButton}</div>}
    </section>
  )
}
