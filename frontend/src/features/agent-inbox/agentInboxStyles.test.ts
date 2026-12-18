import { describe, expect, it } from 'vitest'
import tokens from '../../index.css?raw'
import css from './AgentInboxView.css?raw'

/**
 * 화면 계약의 대비·터치 영역을 CSS에서 확인한다(#511 AC-14).
 *
 * 브라우저(Playwright)를 내려받을 수 없는 환경에서도 확인할 수 있도록, 글자 토큰의 대비를 계산하고
 * 상호작용 요소가 44px 이상의 최소 높이를 선언했는지 본다. 실제 렌더링 확인은
 * `frontend/e2e/agent-inbox.spec.ts`가 맡는다.
 */

function hexOf(token: string): [number, number, number] {
  const match = new RegExp(`${token}:\\s*#([0-9a-fA-F]{3,6})`).exec(tokens)
  if (!match) throw new Error(`${token} 토큰을 찾지 못했습니다.`)
  const value = match[1].length === 3
    ? match[1].split('').map((character) => character + character).join('')
    : match[1]
  return [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16)) as [number, number, number]
}

function mix(color: [number, number, number], ratio: number, base: [number, number, number]): [number, number, number] {
  return color.map((channel, index) => Math.round(channel * ratio + base[index] * (1 - ratio))) as [number, number, number]
}

function luminance([red, green, blue]: [number, number, number]): number {
  const [r, g, b] = [red, green, blue].map((channel) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(foreground: [number, number, number], background: [number, number, number]): number {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((left, right) => right - left)
  return (lighter + 0.05) / (darker + 0.05)
}

const WHITE: [number, number, number] = [255, 255, 255]

describe('추천함 화면의 대비와 터치 영역', () => {
  it('AC-14 본문·보조 글자가 흰 배경에서 4.5:1 이상이다', () => {
    expect(contrast(hexOf('--text'), WHITE)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(hexOf('--muted'), WHITE)).toBeGreaterThanOrEqual(4.5)
  })

  it('AC-14 상태 칩 글자가 각 상태 배경(8% mix)에서 4.5:1 이상이다', () => {
    expect(contrast(hexOf('--success'), mix(hexOf('--status-success'), 0.08, WHITE))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(hexOf('--warning'), mix(hexOf('--status-warning'), 0.08, WHITE))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(hexOf('--danger'), mix(hexOf('--status-error'), 0.08, WHITE))).toBeGreaterThanOrEqual(4.5)
  })

  it('AC-14 주요 버튼 글자가 차콜 배경에서 4.5:1 이상이다', () => {
    expect(contrast(hexOf('--on-primary'), hexOf('--primary'))).toBeGreaterThanOrEqual(4.5)
  })

  it('AC-14 누를 수 있는 요소가 44px 이상의 최소 높이를 선언한다', () => {
    for (const selector of [
      '.inbox-pill',
      '.inbox-icon-button',
      '.inbox-tab',
      '.inbox-select',
      '.inbox-search',
      '.inbox-row__button',
      '.inbox-more',
      '.inbox-detail__source',
      '.inbox-detail__use',
      '.inbox-detail__menu-items button',
      '.inbox-connect__guide-toggle',
      '.inbox-link-button',
    ]) {
      const rule = new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`)
      const match = rule.exec(css)
      expect(match, `${selector} 규칙을 찾지 못했습니다.`).not.toBeNull()
      const declared = [...(match?.[1] ?? '').matchAll(/(?:min-)?height:\s*(\d+)px/g)]
        .map((entry) => Number(entry[1]))
      expect(Math.max(0, ...declared), `${selector} 높이`).toBeGreaterThanOrEqual(44)
    }
  })

  it('AC-14 좁은 화면에서 목록과 상세를 2단계로 나누고 하단 버튼을 고정한다', () => {
    expect(css).toContain("[data-detail='true'] .inbox-list")
    expect(css).toContain('.inbox__body[data-detail=\'false\'] .inbox-detail')
    expect(css).toMatch(/\.inbox-detail\s*\{[^}]*grid-template-rows:\s*auto minmax\(0, 1fr\) auto/)
    expect(css).toMatch(/\.inbox-detail__body\s*\{[^}]*overflow-y:\s*auto/)
  })
})
