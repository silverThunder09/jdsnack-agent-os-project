import { expect, test, type Locator, type Page } from '@playwright/test'

const loginTitle = '로그인하고 분석을 시작하세요'
const loginError = '로그인을 마치지 못했어요. 잠시 후 다시 시도해 주세요.'
const homeTitle = /지원 버튼 누르기 전에/

async function mockSession(page: Page, options: { role?: 'USER' | 'ADMIN'; limit?: number } = {}) {
  await page.route('**/api/auth/session', (route) => route.fulfill({
    json: { success: true, data: {
      authenticated: Boolean(options.role),
      user: options.role ? { id: 'fixture-user', role: options.role } : null,
      dailyAnalysisLimit: options.limit,
    } },
  }))
}

async function expectViewportFit(page: Page) {
  expect(await page.evaluate(() => ({
    width: document.documentElement.scrollWidth - window.innerWidth,
    height: document.documentElement.scrollHeight - window.innerHeight,
  }))).toEqual({ width: 0, height: 0 })
}

async function contrast(locator: Locator) {
  return locator.evaluate((element) => {
    const styles = getComputedStyle(element)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d')!
    const luminance = (css: string) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = css
      context.fillRect(0, 0, 1, 1)
      const rgb = Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3)
      const [r, g, b] = rgb.map((channel) => {
        const value = channel / 255
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const colors = [luminance(styles.color), luminance(styles.backgroundColor)]
    return (Math.max(...colors) + 0.05) / (Math.min(...colors) + 0.05)
  })
}

test('TC-01·03·11 데스크톱 공개 홈의 토큰, 예시, 서버 한도 및 대비', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockSession(page, { limit: 20 })
  await page.goto('/')

  const example = page.getByRole('region', { name: '분석 결과 예시' })
  const google = page.getByRole('button', { name: 'Google로 시작하기' })
  await expect(page.getByRole('heading', { name: homeTitle })).toBeVisible()
  await expect(page.getByText('하루 20회까지 무료로 분석할 수 있어요.')).toBeVisible()
  await expect(example.getByRole('listitem')).toHaveCount(3)
  await expect(example.locator('blockquote')).toBeVisible()
  for (const label of ['공고 링크 넣기', '이력서 올리기', '결과 보고 고치기']) {
    await expect(page.getByRole('heading', { name: label })).toBeVisible()
  }
  await expectViewportFit(page)
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(247, 247, 248)')
  await expect(google).toHaveCSS('font-family', /Pretendard/)
  await expect(google).toHaveCSS('font-size', '16px')
  await expect(google).toHaveCSS('line-height', '24px')
  await expect(google).toHaveCSS('background-color', 'rgb(26, 115, 232)')
  await expect(google).toHaveCSS('border-radius', '12px')
  await expect(example).toHaveCSS('border-radius', '12px')
  await expect(example.getByText('예시', { exact: true })).toHaveCSS('border-radius', '6px')
  await expect(example).toHaveCSS('word-break', 'keep-all')
  expect(await page.evaluate(async () => {
    await document.fonts.ready
    return Array.from(document.fonts).some((font) => font.family === 'Pretendard Variable' && font.status === 'loaded')
  })).toBe(true)
  for (const control of [google, ...await example.locator('.home-chip').all()]) {
    expect(await contrast(control)).toBeGreaterThanOrEqual(4.5)
  }
})

test('TC-04·11 데스크톱 로그인 포커스 순환, Esc·닫기, OAuth 연결', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockSession(page)
  await page.route('**/api/auth/google/start', (route) =>
    route.fulfill({ status: 302, headers: { location: '/?auth=error' } }))
  await page.goto('/')
  const login = page.getByRole('button', { name: '로그인', exact: true })
  const homeGoogle = page.getByRole('button', { name: 'Google로 시작하기' })
  const dialog = page.getByRole('dialog', { name: loginTitle })
  const close = dialog.getByRole('button', { name: '로그인 창 닫기' })
  const dialogGoogle = dialog.getByRole('button', { name: 'Google로 시작하기' })

  await login.focus()
  await page.keyboard.press('Enter')
  await expect(dialog).toBeVisible()
  await expect(close).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(dialogGoogle).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(login).toBeFocused()

  await homeGoogle.click()
  await expect(dialogGoogle).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  expect(await contrast(dialogGoogle)).toBeGreaterThanOrEqual(4.5)
  await close.click()
  await expect(dialog).toHaveCount(0)
  await expect(homeGoogle).toBeFocused()
  await homeGoogle.click()
  await dialogGoogle.click()
  await expect(dialog.getByRole('alert')).toHaveText(loginError)
  await expect(page).toHaveURL(/\/$/)
})

test('TC-03·04·10 폰에서 본문만 스크롤하고 로그인은 하단 버튼이 있는 전체 화면으로 열린다', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await mockSession(page, { limit: 30 })
  await page.goto('/')
  await expect(page.getByText('하루 30회까지 무료로 분석할 수 있어요.')).toBeVisible()
  const header = page.getByRole('banner')
  const main = page.getByRole('main')
  const before = await header.boundingBox()
  await main.evaluate((element) => { element.scrollTop = element.scrollHeight })
  await expect.poll(() => main.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  expect(await header.boundingBox()).toEqual(before)
  await expectViewportFit(page)

  const login = header.getByRole('button', { name: '로그인', exact: true })
  await login.click()
  const loginPage = page.getByRole('main', { name: loginTitle })
  await expect(loginPage).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const back = page.getByRole('button', { name: '뒤로 가기' })
  await expect(back).toBeFocused()
  const cta = loginPage.getByRole('button', { name: 'Google로 시작하기' })
  await expect(cta).toBeInViewport()
  const ctaBox = await cta.boundingBox()
  expect(ctaBox!.y).toBeGreaterThan(400)
  await expectViewportFit(page)

  await back.click()
  await expect(page.getByRole('heading', { name: homeTitle })).toBeVisible()
  await expect(login).toBeFocused()
  await login.click()
  await expect(loginPage).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: homeTitle })).toBeVisible()
  await expect(login).toBeFocused()
})

test('TC-04 390px 폰에서 OAuth 세션 확인 중과 오류를 전체 화면으로 표시한다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  let finishSessionCheck!: () => void
  const sessionCheck = new Promise<void>((resolve) => { finishSessionCheck = resolve })
  await page.route('**/api/auth/session', async (route) => {
    await sessionCheck
    await route.fulfill({ json: { success: true, data: { authenticated: false, user: null } } })
  })
  await page.goto('/?auth=success')
  const loginPage = page.getByRole('main', { name: loginTitle })
  try {
    await expect(loginPage.getByText('로그인 상태를 확인하고 있어요')).toBeVisible()
    await expect(loginPage.getByRole('button', { name: 'Google로 시작하기' })).toHaveCount(0)
  } finally {
    finishSessionCheck()
  }
  await expect(loginPage.getByRole('alert')).toHaveText(loginError)
  await expect(loginPage.getByRole('button', { name: 'Google로 시작하기' })).toBeInViewport()
  await expectViewportFit(page)
})

for (const role of ['USER', 'ADMIN'] as const) {
  test(`TC-02·10 폰 헤더 메뉴와 로그아웃 (${role})`, async ({ page }) => {
    const historyRequests: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/analysis-histories')) historyRequests.push(request.url())
    })
    await page.setViewportSize({ width: 1280, height: 800 })
    await mockSession(page, { role })
    await page.route('**/api/agent-inbox/postings?*', (route) => route.fulfill({
      json: { success: true, data: { items: [], nextCursor: null, summary: { total: 0, newCount: 0, importedCount: 0, expiredCount: 0 } } },
    }))
    await page.route('**/api/agent-inbox/key', (route) => route.fulfill({
      json: { success: true, data: { hasKey: false, prefix: null, createdAt: null, lastUsedAt: null } },
    }))
    await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 204 }))
    await page.goto('/')
    const menu = page.getByRole('button', { name: /^메뉴 (열기|닫기)$/ })
    const nav = page.getByRole('navigation', { name: '주요 내비게이션' })
    const expectedMenus = ['새 분석', '분석 결과', '모의 면접', '에이전트 추천함', ...(role === 'ADMIN' ? ['관리자'] : [])]
    await expect(nav.getByRole('button')).toHaveText(expectedMenus)
    for (const name of ['분석 결과', '모의 면접']) {
      await nav.getByRole('button', { name }).click()
      await expect(page.getByText('먼저 새 분석을 시작해 주세요.')).toBeVisible()
    }
    await nav.getByRole('button', { name: '에이전트 추천함' }).click()
    await expect(page.getByText('아직 에이전트가 보낸 공고가 없습니다.')).toBeVisible()
    await nav.getByRole('button', { name: '새 분석' }).click()
    await expect(page.getByRole('heading', { name: '새 분석' })).toBeVisible()
    await page.setViewportSize({ width: 375, height: 667 })
    await expect(menu).toBeVisible()
    await expect(nav).toBeHidden()
    await menu.press('Enter')
    await expect(menu).toHaveAttribute('aria-expanded', 'true')
    await expect(nav.getByRole('button', { name: '새 분석' })).toHaveAttribute('aria-current', 'page')
    await expect(nav.getByRole('button')).toHaveText(expectedMenus)
    await expect(nav.getByRole('button', { name: '분석 기록' })).toHaveCount(0)
    await expect(nav.getByRole('button', { name: '관리자' })).toHaveCount(role === 'ADMIN' ? 1 : 0)
    await expect(nav.getByText('요금제')).toHaveCount(0)
    await expect(nav.getByText('이력서 관리')).toHaveCount(0)
    await menu.press('Escape')
    await expect(nav).toBeHidden()
    await expect(menu).toBeFocused()
    await menu.click()
    await page.getByRole('button', { name: '로그아웃' }).click()
    await expect(page.getByRole('heading', { name: homeTitle })).toBeVisible()
    await expect(page.getByText(/하루 .*회까지 무료/)).toHaveCount(0)
    expect(historyRequests).toEqual([])
    await expectViewportFit(page)
  })
}

test('TC-01·02 공통 포인트 색이 입력·결과, 선택 상태와 포커스에 반영된다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockSession(page, { role: 'USER' })
  await page.route('**/api/analysis', (route) => route.fulfill({
    json: { success: true, data: {
      match: { result: { matchingScore: 71, summary: '공고와 경험을 비교한 결과입니다.', strengths: [], gaps: [],
        suggestions: [], matchedKeywords: [], partialKeywords: [], missingKeywords: [] } },
    } },
  }))
  await page.route('**/api/analysis/sentence', (route) => route.fulfill({
    json: { success: true, data: { edits: [] } },
  }))
  await page.goto('/')
  await page.addStyleTag({ content: ':root { --primary: #234a61; }' })

  const main = page.getByRole('main')
  const nav = page.getByRole('navigation', { name: '주요 내비게이션' })
  const start = nav.getByRole('button', { name: '새 분석' })
  const next = main.getByRole('button', { name: '다음', exact: true })
  await expect(next).toHaveCSS('background-color', 'rgb(35, 74, 97)')
  await expect(next).toHaveCSS('background-image', 'none')
  await expect(next).toHaveCSS('border-radius', '12px')
  await expect(start).toHaveCSS('color', 'rgb(35, 74, 97)')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'JDSnack 홈' })).toHaveCSS('outline-color', 'rgb(35, 74, 97)')
  await expect(page.getByRole('button', { name: 'JDSnack 홈' })).toHaveCSS('outline-style', 'solid')
  await expect(main.locator('.step-card').first()).toHaveCSS('border-radius', '12px')

  await main.getByRole('tab', { name: '직접 붙여넣기' }).click()
  await main.getByLabel('공고 내용').fill('Spring Boot 서비스 설계 및 운영 경험이 필요합니다. 배포 자동화와 서비스 장애 대응을 포함합니다.')
  await next.click()
  await main.getByRole('tab', { name: '직접 붙여넣기' }).click()
  await main.getByRole('textbox', { name: /이력서/ }).fill('Spring Boot 서비스 설계 및 운영을 담당했습니다. 배포 자동화를 구성하고 서비스 장애 대응을 수행했습니다.')
  await main.getByRole('button', { name: '다음', exact: true }).click()
  await main.getByRole('button', { name: '분석 시작하기', exact: true }).click()
  const result = nav.getByRole('button', { name: '분석 결과' })
  await expect(main.getByText('공고와 경험을 비교한 결과입니다.')).toBeVisible()
  await expect(main.getByRole('region', { name: '한눈에 보기' })).toHaveCSS('border-radius', '12px')
  await expect(result).toHaveAttribute('aria-current', 'page')
  await expect(result).toHaveCSS('color', 'rgb(35, 74, 97)')
  await expectViewportFit(page)
  await start.click()
  await expect(main.getByRole('heading', { name: '새 분석' })).toBeVisible()
  await result.click()
  await expect(main.getByText('공고와 경험을 비교한 결과입니다.')).toBeVisible()
})
