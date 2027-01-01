import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'
import { legalInfo } from './legalInfo'

const initialInfo = { ...legalInfo }

describe('이용약관과 개인정보 처리방침 (#700)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    document.title = 'JDSnack'
  })

  afterEach(() => {
    cleanup()
    Object.assign(legalInfo, initialInfo)
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
  })

  it.each([
    ['/terms', '이용약관', '개인정보 처리방침', '/privacy'],
    ['/privacy/', '개인정보 처리방침', '이용약관', '/terms'],
  ])('%s 주소는 로그인과 세션 조회 없이 %s 문서를 연다', (path, title, other, otherPath) => {
    window.history.replaceState({}, '', path)
    render(<App />)

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title)
    expect(document.title).toBe(`${title} | JDSnack`)
    const links = within(screen.getByRole('navigation', { name: '다른 문서' }))
    expect(links.getByRole('link', { name: other })).toHaveAttribute('href', otherPath)
    expect(links.getByRole('link', { name: 'JDSnack 첫 화면' })).toHaveAttribute('href', '/')
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it.each([
    ['/terms', '서비스는 생성형 인공지능(Google Gemini)에 기반하여 운용됩니다.'],
    ['/privacy', '「개인정보 보호법」 제15조 제1항 제4호에 따라 동의 없이 처리합니다.'],
  ])('%s 문서에 법으로 알려야 하는 문장을 넣는다', (path, sentence) => {
    window.history.replaceState({}, '', path)
    render(<App />)
    expect(screen.getByRole('article')).toHaveTextContent(sentence)
  })

  it('비어 있는 운영 정보는 무엇을 확인해야 하는지 보여 주고, 채운 값은 그대로 보여 준다', () => {
    Object.assign(legalInfo, { operatorName: null, contactEmail: null })
    window.history.replaceState({}, '', '/privacy')
    const { unmount } = render(<App />)
    expect(screen.getAllByText('[확인 필요: 운영자 이름]').length).toBeGreaterThan(0)
    expect(screen.getAllByText('[확인 필요: 연락 이메일]').length).toBeGreaterThan(0)
    unmount()

    Object.assign(legalInfo, {
      operatorName: '예시 운영자', contactEmail: 'help@example.com', effectiveDate: '2027년 1월 10일',
      serverCountry: '예시 국가', databaseCountry: '예시 국가',
    })
    render(<App />)
    expect(screen.queryByText(/확인 필요/)).not.toBeInTheDocument()
    expect(screen.getByText('예시 운영자', { selector: 'dd' })).toBeVisible()
    expect(screen.getAllByRole('link', { name: 'help@example.com' })[0]).toHaveAttribute('href', 'mailto:help@example.com')
  })
})
