import { expect, test, type Locator, type Page } from '@playwright/test'

const adminUsage = {
  userRef: 'a1b2c3d4', role: 'ADMIN', joinedAt: '2026-12-01T10:00+09:00', todayUsedCount: 4, dailyLimit: 4,
  callCount: 120, failureCount: 3, costUsd: 0.4567, lastCalledAt: '2026-12-03T14:05+09:00',
}

async function mockAdminFlow(page: Page, role: 'USER' | 'ADMIN') {
  await page.route('**/api/auth/session', (route) => route.fulfill({
    json: {
      success: true,
      data: { authenticated: true, user: { id: 'e2e-admin', email: 'admin@example.com', displayName: '관리자', role } },
    },
  }))
  const forbidden = { status: 403, json: { success: false, data: null, error: { code: 'ADMIN_FORBIDDEN', message: '관리자 권한이 필요합니다.' } } }
  await page.route('**/api/admin/ai-usage/summary*', (route) => route.fulfill(role === 'ADMIN' ? {
    json: {
      success: true,
      data: {
        from: '2026-12-01', to: '2026-12-03', todayCostUsd: 0.0123, periodCostUsd: 0.4567, krwPerUsd: 1400,
        callCount: 120, userCount: 1, failureCount: 3, failureRate: 0.025, uncostedCallCount: 0,
        byFeature: [{ feature: 'MATCH', callCount: 40, costUsd: 0.2, totalTokens: 120000, avgLatencyMs: 5300 }],
        byModel: [{ model: 'gemini-2.5-flash', callCount: 120, costUsd: 0.4567 }],
      },
    },
  } : forbidden))
  await page.route('**/api/admin/ai-usage/daily*', (route) => {
    const { searchParams } = new URL(route.request().url())
    const from = Date.parse(searchParams.get('from') ?? '')
    const to = Date.parse(searchParams.get('to') ?? '')
    const length = Math.floor((to - from) / 86_400_000) + 1
    return route.fulfill(role === 'ADMIN' ? {
      json: {
        success: true,
        data: Array.from({ length }, (_, index) => ({
          date: new Date(from + index * 86_400_000).toISOString().slice(0, 10),
          callCount: index + 1, failureCount: 0, costUsd: index * 0.001, totalTokens: index * 100,
        })),
      },
    } : forbidden)
  })
  await page.route('**/api/admin/ai-usage/calls*', (route) => route.fulfill(role === 'ADMIN' ? {
    json: {
      success: true,
      data: {
        items: [{
          callId: 'c1', createdAt: '2026-12-03T14:05:00+09:00', feature: 'INTERVIEW', model: 'gemini-2.5-flash', promptVersion: null,
          promptTokens: null, outputTokens: null, thinkingTokens: null, cachedTokens: null, latencyMs: 60000,
          status: 'FAILURE', failureCode: 'TIMEOUT', httpStatus: null, costUsd: null, userRef: 'a1b2c3d4',
        }],
        page: 0, size: 50, totalCount: 1,
      },
    },
  } : forbidden))
  await page.route('**/api/admin/ai-usage/users?*', (route) => {
    const q = new URL(route.request().url()).searchParams.get('q') ?? ''
    const items = adminUsage.userRef.startsWith(q) ? [adminUsage] : []
    return route.fulfill(role === 'ADMIN' ? {
      json: { success: true, data: { items, page: 0, size: 20, totalCount: items.length } },
    } : forbidden)
  })
  await page.route('**/api/admin/ai-usage/users/a1b2c3d4', (route) => route.fulfill(role === 'ADMIN' ? {
    json: {
      success: true,
      data: { ...adminUsage, lastSevenDays: [{ date: '2026-12-03', analysisCount: 4 }], byFeature: [] },
    },
  } : forbidden))
}

test('관리자는 메뉴로 AI 비용 대시보드에 들어간다', async ({ page }) => {
  await mockAdminFlow(page, 'ADMIN')
  await page.goto('/')

  await page.getByRole('button', { name: '관리자' }).click()

  await expect(page).toHaveURL(/\/admin\/ai-usage$/)
  await expect(page.getByRole('heading', { name: 'AI 사용량', exact: true })).toBeVisible()
  await expect(page.getByRole('strong').filter({ hasText: '$0.4567' })).toBeVisible()
  await expect(page.getByText('실패 TIMEOUT')).toBeVisible()
  await expect(page.getByRole('region', { name: 'AI 품질 평가' })).toContainText('표시할 AI 품질 평가 데이터가 없습니다.')
})

test('TC-02 관리자 화면에서 로그아웃하면 공개 홈과 루트 주소로 돌아간다', async ({ page }) => {
  await mockAdminFlow(page, 'ADMIN')
  await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 204 }))
  await page.goto('/admin/ai-usage')
  await expect(page.getByRole('heading', { name: 'AI 사용량', exact: true })).toBeVisible()

  await page.getByRole('button', { name: '로그아웃' }).click()

  await expect(page.getByRole('button', { name: 'Google로 시작하기' })).toBeVisible()
  await expect(page).toHaveURL('/')
})

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }, { width: 375, height: 667 }]) {
  test(`TC-10·11·12·14 W10 ${viewport.width}px 기간·검색·키보드·본문 스크롤`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await mockAdminFlow(page, 'ADMIN')
    await page.goto('/admin/ai-usage')

    const period = page.getByRole('button', { name: '7일', exact: true })
    await period.focus()
    await page.keyboard.press('Enter')
    await expect(period).toBeFocused()
    await expect(period).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('list', { name: '일별 예상 비용과 호출 수' }).getByRole('listitem')).toHaveCount(7)
    await expect(page.locator('.admin-page h2')).toHaveText([
      '사용자별 사용량', '최근 7일 일별 예상 비용', '기능별 사용량', '최근 호출 로그', 'AI 품질 평가',
    ])

    const search = page.getByRole('searchbox', { name: '사용자 코드 검색' })
    const searched = page.waitForResponse((res) => new URL(res.url()).searchParams.get('q') === 'a1b')
    await search.fill('a1b')
    await searched
    const userButton = page.getByRole('button', { name: '사용자 a1b2c3d4 자세히 보기' })
    await expect(userButton).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(userButton).toBeFocused()
    expect(await userButton.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none')

    const filtered = page.waitForResponse((res) => new URL(res.url()).searchParams.get('userRef') === 'a1b2c3d4')
    await page.keyboard.press('Enter')
    await filtered
    await expect(userButton).toHaveAttribute('aria-expanded', 'true')
    const detail = page.getByRole('complementary', { name: '사용자 a1b2c3d4 상세' })
    await expect(detail.getByRole('img', { name: '2026-12-03 4회' })).toBeVisible()
    if (viewport.width < 640) {
      await expect(detail.locator('xpath=ancestor::tr/preceding-sibling::tr[1]')).toContainText(adminUsage.userRef)
    } else {
      const buttonBox = await userButton.boundingBox()
      const detailsBox = await detail.boundingBox()
      expect(detailsBox!.x).toBeGreaterThan(buttonBox!.x + buttonBox!.width)
    }

    expect(await textContrast(period)).toBeGreaterThanOrEqual(4.5)
    expect(await textContrast(detail.getByText('오늘 한도를 모두 썼어요'))).toBeGreaterThanOrEqual(4.5)
    expect(await textContrast(page.getByText('실패 TIMEOUT'))).toBeGreaterThanOrEqual(4.5)

    await detail.getByRole('link', { name: '이 사용자의 호출 로그 보기' }).press('Enter')
    await expect(page.getByRole('heading', { name: '최근 호출 로그' })).toBeFocused()
    const cleared = page.waitForResponse((res) => new URL(res.url()).pathname.endsWith('/calls')
      && !new URL(res.url()).searchParams.has('userRef'))
    await page.getByRole('button', { name: '사용자 필터 지우기' }).press('Enter')
    await cleared
    await expect(userButton).toHaveAttribute('aria-expanded', 'false')

    const dimensions = await page.evaluate(() => {
      const main = document.querySelector('main')!
      const header = document.querySelector('.saas-topbar')!
      const before = header.getBoundingClientRect().top
      main.scrollTop = main.scrollHeight
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        documentHeight: document.documentElement.scrollHeight,
        mainOverflow: main.scrollWidth - main.clientWidth,
        scroll: main.scrollTop,
        headerOffset: header.getBoundingClientRect().top - before,
      }
    })
    expect(dimensions.overflow).toBeLessThanOrEqual(0)
    expect(dimensions.documentHeight).toBe(viewport.height)
    expect(dimensions.mainOverflow).toBeLessThanOrEqual(0)
    expect(dimensions.scroll).toBeGreaterThan(0)
    expect(dimensions.headerOffset).toBe(0)
  })
}

async function textContrast(locator: Locator) {
  return locator.evaluate((element) => {
    const style = getComputedStyle(element)
    const context = document.createElement('canvas').getContext('2d')!
    const luminance = (color: string) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map((value) => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const text = luminance(style.color)
    const background = luminance(style.backgroundColor)
    return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05)
  })
}

test('일반 사용자는 관리자 메뉴가 없고 주소로 들어오면 권한 없음 안내를 본다', async ({ page }) => {
  await mockAdminFlow(page, 'USER')
  await page.goto('/')
  await expect(page.getByRole('button', { name: '새 분석' })).toBeVisible()
  await expect(page.getByRole('button', { name: '분석 기록' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '관리자' })).toHaveCount(0)

  await page.goto('/admin/ai-usage')
  await expect(page.getByRole('heading', { name: '관리자 권한이 필요합니다' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'AI 품질 평가' })).toHaveCount(0)
})

test('비로그인 상태로 관리자 주소에 들어오면 로그인 안내만 보인다', async ({ page }) => {
  await page.route('**/api/auth/session', (route) => route.fulfill({
    json: { success: true, data: { authenticated: false, user: null } },
  }))

  await page.goto('/admin/ai-usage')
  await expect(page.getByRole('button', { name: 'Google로 시작하기' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'AI 사용량', exact: true })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'AI 품질 평가' })).toHaveCount(0)
})
