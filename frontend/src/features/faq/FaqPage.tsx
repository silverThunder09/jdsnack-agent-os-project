import { useEffect } from 'react'
import { AppShell } from '../../components/AppShell'
import { useAuthGate } from '../../components/AuthGateContext'
import { PhoneBar } from '../../components/PhoneBar'
import { legalInfo } from '../legal/legalInfo'
import { FaqList } from './FaqList'
import { faqGroups, faqItems } from './faqItems'

const title = '자주 묻는 질문'

function goBack() {
  // 새 탭으로 열었으면 돌아갈 화면이 없으므로 첫 화면으로 간다.
  if (window.history.length > 1) window.history.back()
  else window.location.assign('/')
}

/** 로그인하지 않아도 주소로 바로 열린다. 하루 분석 횟수를 알려고 세션만 조회한다. */
export function FaqPage() {
  const { dailyAnalysisLimit } = useAuthGate()
  const items = faqItems(dailyAnalysisLimit)

  useEffect(() => { document.title = `${title} | JDSnack` }, [])

  return (
    <AppShell homeLink>
      <article className="page faq-page">
        <PhoneBar title={title} onBack={goBack} />
        <h1>{title}</h1>
        <p className="page-sub">누르면 답이 펼쳐져요.</p>
        {faqGroups.map((group) => <section key={group}>
          <h2>{group}</h2>
          <FaqList items={items.filter((item) => item.group === group)} />
        </section>)}
        {legalInfo.contactEmail && <section className="faq-page__contact">
          <h2>답을 찾지 못하셨나요?</h2>
          <p><a href={`mailto:${legalInfo.contactEmail}`}>{legalInfo.contactEmail}</a>로 보내 주세요. 이력서 파일은 붙이지 말아 주세요.</p>
        </section>}
      </article>
    </AppShell>
  )
}
