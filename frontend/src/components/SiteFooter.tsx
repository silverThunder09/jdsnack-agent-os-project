import { legalInfo } from '../features/legal/legalInfo'
import './SiteFooter.css'

/** 문서와 문의로 가는 푸터. 로그인한 화면에서는 보고 있던 분석이 사라지지 않게 새 탭으로 연다. */
export function SiteFooter({ newTab = false }: { newTab?: boolean }) {
  const target = newTab ? { target: '_blank', rel: 'noreferrer' } : {}
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div>
          <strong className="site-footer__brand">JDSnack</strong>
          <p>생성형 AI(Google Gemini)로 이력서와 공고를 비교하고 문장을 써요. <br />AI가 쓴 내용은 틀릴 수 있으니 확인하고 써 주세요.</p>
        </div>
        <nav aria-label="문서와 문의">
          <a href="/terms" {...target}>이용약관</a>
          <a href="/privacy" {...target}><strong>개인정보 처리방침</strong></a>
          <a href="/faq" {...target}>자주 묻는 질문</a>
          {legalInfo.contactEmail && <a href={`mailto:${legalInfo.contactEmail}`}>이메일 문의</a>}
        </nav>
        {legalInfo.operatorName && <p className="site-footer__owner">© 2026 {legalInfo.operatorName}</p>}
      </div>
    </footer>
  )
}
