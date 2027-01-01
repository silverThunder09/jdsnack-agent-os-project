import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stubPhoneWidth } from '../../test/phone'
import { ExampleResultView } from './ExampleResultView'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('예시 결과 (#700)', () => {
  it('예시라고 알리고 실제 결과와 같은 탭과 판정을 보여 준다', async () => {
    const user = userEvent.setup()
    render(<ExampleResultView onStart={vi.fn()} />)

    expect(screen.getByText('지어낸 공고와 이력서로 만든 예시예요. 분석 횟수를 쓰지 않아요.')).toBeVisible()
    const panel = within(screen.getByRole('tabpanel', { name: '주요업무 5' }))
    expect(panel.getAllByRole('listitem').map((item) => within(item).getByText(/^(근거 없음|보완 필요|해 봤음)$/).textContent))
      .toEqual(['근거 없음', '보완 필요', '보완 필요', '해 봤음', '해 봤음'])
    expect(panel.getByRole('heading', { name: '대용량 트래픽 처리' })).toBeVisible()
    expect(panel.getByText('많은 요청이 한꺼번에 몰리는 상황을 다뤄 본 적이 있나요?')).toBeVisible()
    expect(panel.queryByRole('button', { name: '답변 준비하기' })).not.toBeInTheDocument()

    await user.click(panel.getByRole('button', { name: /장애 원인 분석과 재발 방지/ }))
    expect(panel.getByRole('heading', { name: '장애 원인 분석과 재발 방지' })).toBeVisible()

    screen.getByRole('tab', { name: '주요업무 5' }).focus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: '우대사항 3' })).toHaveFocus()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('우대사항 3개 중 2개는 근거가 있어요')
    await user.keyboard('{End}')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('자격요건 4개 중 3개를 충족해요')
  })

  it('폰에서는 항목을 다음 화면에 열고 뒤로 돌아온다', async () => {
    stubPhoneWidth()
    const user = userEvent.setup()
    const onStart = vi.fn()
    render(<ExampleResultView onStart={onStart} />)

    await user.click(screen.getByRole('button', { name: /REST API 설계와 개발/ }))
    expect(screen.getByRole('heading', { name: 'REST API 설계와 개발' })).toHaveFocus()
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    expect(screen.getByRole('tablist')).toBeInTheDocument()
    expect(onStart).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: '내 공고로 분석하기' }))
    expect(onStart).toHaveBeenCalledTimes(1)
  })
})
