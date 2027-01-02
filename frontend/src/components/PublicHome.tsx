import { FaqList } from '../features/faq/FaqList'
import { homeFaqItems } from '../features/faq/faqItems'
import { usePhone } from '../hooks/usePhone'
import { AppShell } from './AppShell'
import { useAuthGate } from './AuthGateContext'
import { GoogleLoginButton } from './GoogleLoginButton'
import { LineIcon } from './LineIcon'
import { SiteFooter } from './SiteFooter'

const exampleDuties = [
  { name: '대용량 트래픽 처리', note: '이력서에서 찾지 못했어요', verdict: '근거 없음', tone: 'no' },
  { name: '장애 원인 분석과 재발 방지', note: '재발 방지 내용이 없어요', verdict: '보완 필요', tone: 'mid' },
  { name: 'REST API 설계와 개발', note: '“예약 API를 설계하고 배포했습니다”', verdict: '해 봤음', tone: 'ok' },
  { name: '동시성과 데이터 정합성', note: '“낙관적 락으로 중복 예약을 막았습니다”', verdict: '해 봤음', tone: 'ok' },
]

const allQuestions = <a className="public-home__faq-all" href="/faq">질문 모두 보기</a>

export function PublicHome() {
  const { status, dailyAnalysisLimit, startLogin } = useAuthGate()
  const phone = usePhone()
  const hasLimit = typeof dailyAnalysisLimit === 'number' && Number.isInteger(dailyAnalysisLimit) && dailyAnalysisLimit > 0

  return (
    <AppShell hideFooter={phone}>
      <section className="public-home" aria-label="JDSnack 첫 화면">
        <div className="public-home__intro">
          <h1>이력서를 공고에<br /> 맞춰 고치는 일,<br /> 혼자 하지 마세요</h1>
          <p>공고의 주요업무마다 내 이력서에 근거가 있는지 찾아 드려요.</p>
        </div>
        <div className="public-home__login">
          {status === 'error' && (
            <p className="public-home__error" role="alert">로그인을 마치지 못했어요. 다시 눌러 주세요.</p>
          )}
          {status === 'loading'
            ? <p className="public-home__checking" aria-live="polite">로그인 상태를 확인하고 있어요</p>
            : <GoogleLoginButton onClick={startLogin} />}
          <p className="caption">로그인하면 서비스 <a href="/terms">이용약관</a>과 <a href="/privacy">개인정보 처리방침</a>에 동의하게 돼요</p>
        </div>
        <section className="public-home__example" aria-label="분석 결과 예시">
          <h2>이런 결과를 받아요 (예시)</h2>
          <ul className="line-list">
            {exampleDuties.map(({ name, note, verdict, tone }) => (
              <li key={name}>
                <span className="line-list__text"><strong>{name}</strong><small>{note}</small></span>
                <span className={`chip chip--${tone}`}>{verdict}</span>
              </li>
            ))}
          </ul>
        </section>
        <ul className="public-home__facts">
          <li><LineIcon name="lock" size={16} />이력서는 분석에만 쓰고 저장하지 않아요</li>
          <li><LineIcon name="check" size={16} strokeWidth={2.6} />이력서에 없는 경험은 ‘근거 없음’으로 알려 드려요</li>
          {hasLimit && <li><LineIcon name="check" size={16} strokeWidth={2.6} />하루 {dailyAnalysisLimit}번까지 무료로 분석해요</li>}
        </ul>
        <section className="public-home__faq" aria-labelledby="home-faq">
          <div>
            <h2 id="home-faq">자주 묻는 질문</h2>
            <p>더 궁금한 점은<br /> 이메일로 물어봐 주세요.</p>
            {!phone && allQuestions}
          </div>
          <FaqList items={homeFaqItems(hasLimit ? dailyAnalysisLimit : undefined)} openFirst />
          {phone && allQuestions}
        </section>
        {/* 폰에서는 로그인 버튼이 푸터 위에도 붙어 있도록 같은 묶음 안에 둔다. */}
        {phone && <SiteFooter />}
      </section>
    </AppShell>
  )
}
