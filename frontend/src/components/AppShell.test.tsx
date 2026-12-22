import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from './AppShell'

afterEach(cleanup)

describe('AppShell (AC-01, AC-02 / TC-01, TC-02)', () => {
  it.each([false, true])('상단에 사용할 수 있는 메뉴만 표시한다 (관리자 %s)', async (admin) => {
    const user = userEvent.setup()
    const onNavigate = vi.fn()
    render(
      <AppShell topbarAction={<button type="button">로그아웃</button>} currentView="result"
        showAdminMenu={admin} onNavigate={onNavigate}>
        <p>본문</p>
      </AppShell>,
    )

    const header = within(screen.getByRole('banner'))
    expect(header.getByRole('button', { name: 'JDSnack 홈' })).toBeInTheDocument()
    const nav = within(header.getByRole('navigation', { name: '주요 내비게이션' }))
    expect(nav.getByRole('button', { name: '분석 결과' })).toHaveAttribute('aria-current', 'page')
    expect(header.getByRole('button', { name: '로그아웃' })).toBeInTheDocument()
    expect(nav.queryAllByRole('button', { name: '관리자' })).toHaveLength(admin ? 1 : 0)
    expect(nav.queryByText('이력서 관리')).not.toBeInTheDocument()
    expect(nav.queryByText('요금제')).not.toBeInTheDocument()
    expect(nav.getAllByRole('button').map((button) => button.textContent)).toEqual([
      '새 분석', '분석 결과', '모의 면접', '에이전트 추천함', ...(admin ? ['관리자'] : []),
    ])
    await user.click(nav.getByRole('button', { name: '에이전트 추천함' }))
    expect(onNavigate).toHaveBeenCalledWith('inbox')
  })
})
