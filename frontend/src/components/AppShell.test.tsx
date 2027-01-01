import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stubPhoneWidth } from '../test/phone'
import { AppShell } from './AppShell'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AppShell (AC-01, AC-02 / TC-01, TC-02)', () => {
  it.each([false, true])('상단에 메뉴 네 개를 두고 관리자 화면은 계정 메뉴에만 보여 준다 (관리자 %s)', async (admin) => {
    const user = userEvent.setup()
    const onNavigate = vi.fn()
    const onLogout = vi.fn()
    render(
      <AppShell currentView="cover" account={{ name: '김지원', dailyAnalysisLimit: 5 }} showAdminMenu={admin}
        onNavigate={onNavigate} onLogout={onLogout}>
        <p>본문</p>
      </AppShell>,
    )

    const header = within(screen.getByRole('banner'))
    expect(header.getByRole('button', { name: 'JDSnack 홈' })).toBeInTheDocument()
    const nav = within(header.getByRole('navigation', { name: '주요 내비게이션' }))
    expect(nav.getAllByRole('button').map((button) => button.textContent)).toEqual([
      '새 분석', '분석 결과', '모의 면접', '추천받은 공고',
    ])
    expect(nav.getByRole('button', { name: '분석 결과' })).toHaveAttribute('aria-current', 'page')
    await user.click(nav.getByRole('button', { name: '추천받은 공고' }))
    expect(onNavigate).toHaveBeenLastCalledWith('inbox')

    expect(screen.queryByRole('button', { name: '로그아웃' })).not.toBeInTheDocument()
    const account = header.getByRole('button', { name: '내 계정' })
    await user.click(account)
    const menu = within(screen.getByRole('group', { name: '내 계정 메뉴' }))
    expect(menu.getByText('김지원')).toBeVisible()
    expect(menu.getByText('하루 분석 5번까지')).toBeVisible()
    expect(screen.queryByText(/번 남음/)).not.toBeInTheDocument()
    expect(menu.queryAllByRole('button', { name: /AI 사용량/ })).toHaveLength(admin ? 1 : 0)
    expect(menu.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('target')]))
      .toEqual([['자주 묻는 질문', '/faq', '_blank'], ['이용약관', '/terms', '_blank'], ['개인정보 처리방침', '/privacy', '_blank']])
    await user.click(menu.getByRole('button', { name: '로그아웃' }))
    expect(onLogout).toHaveBeenCalledTimes(1)

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: '내 계정 메뉴' })).not.toBeInTheDocument()
    expect(account).toHaveFocus()
  })

  it.each([false, true])('#702 남은 분석 횟수를 받으면 상단과 계정 메뉴에 표시한다 (폰 %s)', async (phone) => {
    if (phone) stubPhoneWidth()
    const user = userEvent.setup()
    render(<AppShell currentView="home" account={{ dailyAnalysisLimit: 5, remainingAnalysisCount: 0 }} onNavigate={vi.fn()}>본문</AppShell>)

    expect(within(screen.getByRole('banner')).getByText('오늘 0번 남음')).toBeVisible()
    await user.click(screen.getByRole('button', { name: '내 계정' }))
    expect(screen.getByText('오늘 분석 5번 중 0번 남음')).toBeVisible()
    expect(screen.queryByText('하루 분석 5번까지')).not.toBeInTheDocument()
  })

  it.each([
    ['웹의 로그인 뒤 화면', false, 'home', true],
    ['목록이 화면을 채우는 추천받은 공고', false, 'inbox', false],
    ['폰의 로그인 뒤 화면', true, 'home', false],
  ] as const)('#700 푸터: %s', (_, phone, currentView, visible) => {
    if (phone) stubPhoneWidth()
    render(<AppShell currentView={currentView} onNavigate={vi.fn()}>본문</AppShell>)

    const links = screen.queryByRole('navigation', { name: '문서와 문의' })
    if (!visible) {
      expect(links).not.toBeInTheDocument()
      return
    }
    expect(within(links!).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('target')])).toEqual([
      ['이용약관', '/terms', '_blank'], ['개인정보 처리방침', '/privacy', '_blank'], ['자주 묻는 질문', '/faq', '_blank'],
      ['이메일 문의', expect.stringMatching(/^mailto:.+@/), null],
    ])
    expect(screen.getByText(/생성형 AI\(Google Gemini\)로/)).toBeVisible()
  })

  it('분석 전에는 열 수 없는 메뉴를 이유와 함께 흐리게 두고 이동하지 않는다', async () => {
    const user = userEvent.setup()
    const onNavigate = vi.fn()
    render(<AppShell currentView="home" lockedViews={{ result: '분석을 한 번 하면 볼 수 있어요' }} onNavigate={onNavigate}>본문</AppShell>)

    const locked = screen.getByRole('button', { name: '분석 결과' })
    expect(locked).toHaveAttribute('aria-disabled', 'true')
    expect(locked).toHaveAccessibleDescription('분석을 한 번 하면 볼 수 있어요')
    await user.click(locked)
    expect(onNavigate).not.toHaveBeenCalled()
  })

  it('폰에서는 메뉴와 로그아웃을 내 계정 화면 하나에 모은다', async () => {
    stubPhoneWidth()
    const user = userEvent.setup()
    const onNavigate = vi.fn()
    render(<AppShell currentView="home" showAdminMenu onNavigate={onNavigate}>본문</AppShell>)

    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '내 계정' }))
    const page = within(screen.getByRole('dialog', { name: '내 계정' }))
    expect(page.getByRole('button', { name: '메뉴 닫기' })).toHaveFocus()
    expect(page.getByRole('button', { name: /AI 사용량/ })).toBeVisible()
    expect(page.getAllByRole('link').map((link) => link.textContent)).toEqual(['자주 묻는 질문', '이용약관', '개인정보 처리방침', '이메일 문의'])
    await user.keyboard('{Shift>}{Tab}{/Shift}')
    expect(page.getByRole('button', { name: '로그아웃' })).toHaveFocus()
    await user.click(page.getByRole('button', { name: '추천받은 공고' }))
    expect(onNavigate).toHaveBeenCalledWith('inbox')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
