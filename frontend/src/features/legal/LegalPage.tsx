import { useEffect } from 'react'
import { AppShell } from '../../components/AppShell'
import { legalDocuments, type LegalPath } from './legalDocuments'
import { PrivacyPolicy } from './PrivacyPolicy'
import { TermsOfService } from './TermsOfService'
import './LegalPage.css'

/** 로그인하지 않아도 주소로 바로 열리는 문서 화면. 세션을 조회하지 않는다. */
export function LegalPage({ path }: { path: LegalPath }) {
  const title = legalDocuments[path]
  const otherPath = path === '/terms' ? '/privacy' : '/terms'

  useEffect(() => { document.title = `${title} | JDSnack` }, [title])

  return (
    <AppShell homeLink>
      <article className="page legal-page">
        <h1>{title}</h1>
        {path === '/terms' ? <TermsOfService /> : <PrivacyPolicy />}
        <nav className="legal-page__links" aria-label="다른 문서">
          <a href={otherPath}>{legalDocuments[otherPath]}</a>
          <a href="/">JDSnack 첫 화면</a>
        </nav>
      </article>
    </AppShell>
  )
}
