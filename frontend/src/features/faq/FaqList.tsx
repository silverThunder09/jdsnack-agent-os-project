import { LineIcon } from '../../components/LineIcon'
import type { FaqItem } from './faqItems'
import './faq.css'

/** 누르면 답이 펼쳐지는 질문 목록. 키보드 조작과 펼침 상태는 브라우저의 details가 맡는다. */
export function FaqList({ items, openFirst = false }: { items: FaqItem[]; openFirst?: boolean }) {
  return (
    <div className="faq-list">
      {items.map(({ question, answer }, index) => (
        <details key={question} open={openFirst && index === 0}>
          <summary><span>{question}</span><LineIcon name="down" size={20} /></summary>
          <div className="faq-list__answer">{answer.map((text) => <p key={text}>{text}</p>)}</div>
        </details>
      ))}
    </div>
  )
}
