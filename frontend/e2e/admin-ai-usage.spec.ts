import { expect, test, type Page } from '@playwright/test'

// TC-09 E2E: 관리자는 메뉴로 /admin/ai-usage에 들어가고, 375px에서도 페이지가 가로로 넘치지 않는다.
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
        callCount: 120, failureCount: 3, failureRate: 0.025, uncostedCallCount: 0,
        byFeature: [{ feature: 'MATCH', callCount: 40, costUsd: 0.2, totalTokens: 120000, avgLatencyMs: 5300 }],
        byModel: [{ model: 'gemini-2.5-flash', callCount: 120, costUsd: 0.4567 }],
      },
    },
  } : forbidden))
  await page.route('**/api/admin/ai-usage/daily*', (route) => route.fulfill(role === 'ADMIN' ? {
    json: {
      success: true,
      data: Array.from({ length: 30 }, (_, index) => ({
        date: `2026-11-${String(index + 1).padStart(2, '0')}`, callCount: index % 3, failureCount: 0, costUsd: index * 0.001, totalTokens: index * 100,
      })),
    },
  } : forbidden))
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
}

test('관리자는 메뉴로 AI 비용 대시보드에 들어간다', async ({ page }) => {
  await mockAdminFlow(page, 'ADMIN')
  await page.goto('/')

  await page.getByRole('button', { name: '관리자' }).click()

  await expect(page).toHaveURL(/\/admin\/ai-usage$/)
  await expect(page.getByRole('heading', { name: 'AI 비용·호출 로그' })).toBeVisible()
  await expect(page.getByRole('strong').filter({ hasText: '$0.4567' })).toBeVisible()
  await expect(page.getByText('실패 TIMEOUT')).toBeVisible()
  await expect(page.getByRole('region', { name: 'AI 품질 평가' })).toContainText('표시할 AI 품질 평가 데이터가 없습니다.')
})

test('TC-02 관리자 화면에서 로그아웃하면 공개 홈과 루트 주소로 돌아간다', async ({ page }) => {
  await mockAdminFlow(page, 'ADMIN')
  await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 204 }))
  await page.goto('/admin/ai-usage')
  await expect(page.getByRole('heading', { name: 'AI 비용·호출 로그' })).toBeVisible()

  await page.getByRole('button', { name: '로그아웃' }).click()

  await expect(page.getByRole('button', { name: 'Google로 시작하기' })).toBeVisible()
  await expect(page).toHaveURL('/')
})

test('모바일 375px에서 관리자 화면이 가로로 넘치지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await mockAdminFlow(page, 'ADMIN')
  await page.goto('/admin/ai-usage')

  await expect(page.getByRole('heading', { name: 'AI 비용·호출 로그' })).toBeVisible()
  await expect(page.getByText('실패 TIMEOUT')).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('일반 사용자는 관리자 메뉴가 없고 주소로 들어오면 권한 없음 안내를 본다', async ({ page }) => {
  await mockAdminFlow(page, 'USER')
  await page.goto('/')
  await expect(page.getByRole('button', { name: '분석 기록' })).toBeVisible()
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
  await expect(page.getByRole('heading', { name: 'AI 비용·호출 로그' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'AI 품질 평가' })).toHaveCount(0)
})
