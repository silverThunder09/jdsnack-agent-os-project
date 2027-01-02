import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'
import { homeFaqItems } from './faqItems'

function stubSession(dailyAnalysisLimit?: number) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ success: true, data: { authenticated: false, user: null, dailyAnalysisLimit } }),
  } as Response))
}

describe('자주 묻는 질문 (#700)', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
  })

  it('로그인하지 않아도 질문 11개를 묶음별로 접어서 보여 주고 서버의 하루 횟수를 쓴다', async () => {
    stubSession(3)
    window.history.replaceState({}, '', '/faq/')
    const { container } = render(<App />)

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('자주 묻는 질문')
    expect(document.title).toBe('자주 묻는 질문 | JDSnack')
    const page = within(screen.getByRole('article'))
    expect(page.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent))
      .toEqual(['이용하기', '결과', '내 정보', '답을 찾지 못하셨나요?'])
    expect(container.querySelectorAll('details')).toHaveLength(11)
    expect(container.querySelectorAll('details[open]')).toHaveLength(0)
    expect(await page.findByText(/분석은 하루 3번까지 할 수 있고/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'JDSnack 첫 화면' })).toHaveAttribute('href', '/')
  })

  it('하루 횟수를 받지 못하면 숫자를 지어내지 않는다', () => {
    const cost = homeFaqItems().find(({ question }) => question === '돈이 드나요?')
    expect(cost?.answer[0]).toBe('무료예요. 분석은 하루에 정해진 횟수까지 할 수 있고, 한국 시간으로 자정에 다시 채워져요.')
  })
})
