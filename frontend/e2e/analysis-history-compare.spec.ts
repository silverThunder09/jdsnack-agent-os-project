import { expect, test, type Page } from '@playwright/test'

// Issue #308 TC-01·TC-02: 분석 이력에서 2~4개를 골라 공고 비교를 열고, 데스크톱은 가로·375px은 세로로 카드를 배치한다.
async function mockHistoryFlow(page: Page) {
  await page.route('**/api/auth/session', (route) => route.fulfill({
    json: {
      success: true,
      data: { authenticated: true, user: { id: 'e2e-user', email: 'dev@example.com', displayName: '개발자', role: 'USER' } },
    },
  }))
  await page.route('**/api/analysis-histories', (route) => route.fulfill({
    json: {
      success: true,
      data: ['h1', 'h2', 'h3', 'h4', 'h5'].map((id, index) => ({
        id, status: 'SUCCEEDED', createdAt: `2026-12-0${index + 1}T03:00:00Z`, jdLabel: 'wanted', jdSourceUrl: null, summary: `${id} 요약`,
      })),
    },
  }))
  await page.route('**/api/analysis-histories/compare*', (route) => route.fulfill({
    json: {
      success: true,
      data: {
        differentResumes: true,
        items: [
          { id: 'h1', createdAt: '2026-12-01T03:00:00Z', jdLabel: 'wanted', company: '스낵랩', jobTitle: '백엔드 개발자', matchingScore: 82, gaps: ['Kafka 운영', 'Kubernetes', '모니터링'], missingKeywords: ['Kafka'] },
          { id: 'h2', createdAt: '2026-12-02T03:00:00Z', jdLabel: 'wanted', company: '쿠키랩', jobTitle: '서버 개발자', matchingScore: 64, gaps: ['AWS'], missingKeywords: ['AWS', 'Terraform'] },
        ],
      },
    },
  }))
}

async function openComparison(page: Page, isMobile = false) {
  await mockHistoryFlow(page)
  await page.goto('/')
  if (isMobile) await page.getByRole('button', { name: '사이드바 열기 또는 닫기' }).click()
  await page.getByRole('button', { name: '분석 내역' }).click()
  const checkboxes = page.getByRole('checkbox')
  await expect(checkboxes).toHaveCount(5)
  const compareButton = page.getByRole('button', { name: '공고 비교' })
  await expect(compareButton).toBeDisabled()
  await checkboxes.nth(0).check()
  await expect(compareButton).toBeDisabled()
  for (const index of [1, 2, 3]) await checkboxes.nth(index).check()
  await expect(checkboxes.nth(4)).toBeDisabled()
  await checkboxes.nth(2).uncheck()
  await checkboxes.nth(3).uncheck()
  await compareButton.click()
  await expect(page.getByText('이력서가 다름')).toBeVisible()
}

test('데스크톱에서 공고 카드를 나란히 비교하고 분석 내역으로 돌아간다', async ({ page }) => {
  await openComparison(page)
  const first = page.getByRole('article', { name: '스낵랩 · 백엔드 개발자 비교 카드' })
  const second = page.getByRole('article', { name: '쿠키랩 · 서버 개발자 비교 카드' })
  await expect(first.getByText('82점')).toBeVisible()
  await expect(second.getByText('Terraform')).toBeVisible()
  const [a, b] = [await first.boundingBox(), await second.boundingBox()]
  expect(a && b && Math.abs(a.y - b.y) < 2 && b.x > a.x).toBe(true)

  await page.getByRole('button', { name: '분석 내역으로' }).click()
  await expect(page.getByRole('checkbox').nth(0)).toBeChecked()
  await expect(page.getByRole('checkbox').nth(1)).toBeChecked()
})

test('모바일 375px에서는 공고 카드가 세로로 쌓이고 가로로 넘치지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await openComparison(page, true)
  const first = await page.getByRole('article', { name: '스낵랩 · 백엔드 개발자 비교 카드' }).boundingBox()
  const second = await page.getByRole('article', { name: '쿠키랩 · 서버 개발자 비교 카드' }).boundingBox()
  expect(first && second && second.y >= first.y + first.height - 1).toBe(true)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})
