import { AppShell } from './AppShell'
import { AuthLoginAction } from './AuthGate'
import { useAuthGate } from './AuthGateContext'
import { GoogleLoginButton } from './GoogleLoginButton'

const exampleDuties = [
  { name: '결제 API 설계', verdict: '해 봤음', tone: 'success' },
  { name: '서비스 장애 대응', verdict: '비슷함', tone: 'warning' },
  { name: '대용량 트래픽 처리', verdict: '근거 없음', tone: 'error' },
]

export function PublicHome() {
  const { dailyAnalysisLimit, openLogin } = useAuthGate()

  return (
    <AppShell topbarAction={<AuthLoginAction />}>
      <section className="public-home" aria-label="JDSnack 공개 홈">
        <div className="public-home__hero">
          <div>
            <h1>지원 버튼 누르기 전에,<br /> 이 공고에 맞게 이력서를 다듬어 보세요</h1>
            <p>공고 링크와 이력서를 넣으면 주요업무마다 내 이력서에 근거가 있는지 찾아 보여 드려요. 근거가 약한 문장은 공고에 맞게 고쳐 드려요.</p>
            <GoogleLoginButton primary onClick={(event) => openLogin(event.currentTarget)} />
            {typeof dailyAnalysisLimit === 'number' && Number.isInteger(dailyAnalysisLimit) && dailyAnalysisLimit > 0 && (
              <p className="public-home__quota">하루 {dailyAnalysisLimit}회까지 무료로 분석할 수 있어요.</p>
            )}
          </div>
          <section className="public-home__example" aria-label="분석 결과 예시">
            <div className="public-home__example-head">
              <h2>주요업무 매칭</h2>
              <span className="home-chip">예시</span>
            </div>
            <ul className="public-home__duties">
              {exampleDuties.map(({ name, verdict, tone }) => (
                <li key={name}><span>{name}</span><span className={`home-chip home-chip--${tone}`}>{verdict}</span></li>
              ))}
            </ul>
            <figure>
              <figcaption>근거 문장</figcaption>
              <blockquote>결제 승인과 취소를 처리하는 API를 설계하고 운영했습니다.</blockquote>
            </figure>
          </section>
        </div>
        <section className="public-home__guide">
          <h2>이렇게 분석해요</h2>
          <ol>
            <li><h3>공고 링크 넣기</h3><p>지원할 채용공고 링크를 넣거나 공고 내용을 붙여넣으세요.</p></li>
            <li><h3>이력서 올리기</h3><p>파일을 올리거나 내용을 붙여넣으세요. 이력서는 서버에 저장하지 않아요.</p></li>
            <li><h3>결과 보고 고치기</h3><p>주요업무별 근거를 확인하고 공고에 맞게 문장을 다듬으세요.</p></li>
          </ol>
        </section>
      </section>
    </AppShell>
  )
}
