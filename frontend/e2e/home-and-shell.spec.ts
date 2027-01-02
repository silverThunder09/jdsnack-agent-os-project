import { expect, test, type Page } from '@playwright/test'
import { textContrast } from './contrast'

const loginError = '로그인을 마치지 못했어요. 다시 눌러 주세요.'
const homeTitle = /이력서를 공고에\s*맞춰 고치는 일/
const firstStep = /어떤 공고에\s*지원하세요/
const googleLogin = 'Google 계정으로 로그인'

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

test('TC-01·03·11 데스크톱 공개 홈의 토큰, 예시, 서버 한도 및 대비', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockSession(page, { limit: 20 })
  await page.goto('/')

  const example = page.getByRole('region', { name: '분석 결과 예시' })
  const google = page.getByRole('button', { name: googleLogin })
  await expect(page.getByRole('heading', { name: homeTitle })).toBeVisible()
  await expect(page.getByText('하루 20번까지 무료로 분석해요')).toBeVisible()
  await expect(example.getByRole('heading', { name: '이런 결과를 받아요 (예시)' })).toBeVisible()
  await expect(example.getByRole('listitem')).toHaveCount(4)
  await expectViewportFit(page)
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(google).toBeInViewport({ ratio: 1 })
  await expect(google).toHaveCSS('font-family', /Pretendard/)
  await expect(google).toHaveCSS('font-size', '16px')
  await expect(google).toHaveCSS('height', '56px')
  await expect(google).toHaveCSS('background-color', 'rgb(26, 115, 232)')
  await expect(google).toHaveCSS('border-radius', '12px')
  await expect(example).toHaveCSS('word-break', 'keep-all')
  expect((await example.boundingBox())!.x).toBeGreaterThan(640)
  expect(await page.evaluate(async () => {
    await document.fonts.ready
    return Array.from(document.fonts).some((font) => font.family === 'Pretendard Variable' && font.status === 'loaded')
  })).toBe(true)
  for (const control of [google, ...await example.locator('.chip').all()]) {
    expect(await textContrast(control)).toBeGreaterThanOrEqual(4.5)
  }
})

test('TC-04·11 첫 화면에서 키보드로 바로 Google 로그인을 시작하고 실패하면 제자리에서 알린다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockSession(page)
  await page.route('**/api/auth/google/start', (route) =>
    route.fulfill({ status: 302, headers: { location: '/?auth=error' } }))
  await page.goto('/')
  const google = page.getByRole('button', { name: googleLogin })
  await expect(google).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(google).toBeFocused()
  await expect(google).toHaveCSS('outline-style', 'solid')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert')).toHaveText(loginError)
  await expect(google).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/\/$/)
})

test('TC-03·04·10 폰에서 본문만 스크롤하고 로그인 버튼은 아래에 붙어 있다', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await mockSession(page, { limit: 30 })
  await page.goto('/')
  await expect(page.getByText('하루 30번까지 무료로 분석해요')).toBeVisible()
  const header = page.getByRole('banner')
  const main = page.getByRole('main')
  const google = page.getByRole('button', { name: googleLogin })
  await expect(google).toBeInViewport({ ratio: 1 })
  const before = [await header.boundingBox(), await google.boundingBox()]
  expect(before[1]!.y).toBeGreaterThan(500)
  await main.evaluate((element) => { element.scrollTop = 80 })
  await expect.poll(() => main.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  expect([await header.boundingBox(), await google.boundingBox()]).toEqual(before)
  await expectViewportFit(page)
})

test('TC-04 390px 폰에서 OAuth 세션 확인 중과 오류를 첫 화면에 표시한다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  let finishSessionCheck!: () => void
  const sessionCheck = new Promise<void>((resolve) => { finishSessionCheck = resolve })
  await page.route('**/api/auth/session', async (route) => {
    await sessionCheck
    await route.fulfill({ json: { success: true, data: { authenticated: false, user: null } } })
  })
  await page.goto('/?auth=success')
  const google = page.getByRole('button', { name: googleLogin })
  try {
    await expect(page.getByText('로그인 상태를 확인하고 있어요')).toBeVisible()
    await expect(google).toHaveCount(0)
  } finally {
    finishSessionCheck()
  }
  await expect(page.getByRole('alert')).toHaveText(loginError)
  await expect(google).toBeInViewport({ ratio: 1 })
  await expectViewportFit(page)
})

for (const viewport of [{ width: 1280, height: 800 }, { width: 375, height: 667 }]) {
  test(`#700 첫 화면에서 약관과 처리방침을 읽는다 (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await mockSession(page)
    await page.goto('/')
    const main = page.getByRole('main')
    await main.getByText(/로그인하면 서비스/).getByRole('link', { name: '이용약관' }).click()
    await expect(page).toHaveURL(/\/terms$/)
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('이용약관')
    await main.getByRole('navigation', { name: '다른 문서' }).getByRole('link', { name: '개인정보 처리방침' }).click()
    await expect(page).toHaveURL(/\/privacy$/)
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('개인정보 처리방침')
    expect(await main.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
    await expectViewportFit(page)
    for (const text of [main.locator('dt').first(), main.getByRole('link').last()]) {
      expect(await textContrast(text)).toBeGreaterThanOrEqual(4.5)
    }
    await main.getByRole('link', { name: 'JDSnack 첫 화면' }).click()
    await expect(page.getByRole('heading', { name: homeTitle })).toBeVisible()
  })
}

for (const viewport of [{ width: 1280, height: 800 }, { width: 375, height: 667 }]) {
  test(`#700 첫 화면의 질문과 푸터에서 전체 질문을 연다 (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await mockSession(page, { limit: 7 })
    await page.goto('/')
    const main = page.getByRole('main')
    const footer = main.locator('footer')
    const stored = main.getByText('데이터베이스에 저장하지 않아요.')
    await expect(main.locator('summary')).toHaveText([
      '이력서가 저장되나요?', 'AI가 안 한 경험을 지어내기도 하나요?', '돈이 드나요?', '어떤 공고를 넣을 수 있나요?', '이력서는 어떤 파일로 올리나요?',
    ])
    await expect(stored).toBeVisible()
    await main.locator('summary').first().focus()
    await page.keyboard.press('Enter')
    await expect(stored).toBeHidden()
    await main.getByText('돈이 드나요?').click()
    await expect(main.getByText(/분석은 하루 7번까지 할 수 있고/)).toBeVisible()

    await footer.scrollIntoViewIfNeeded()
    await main.evaluate((element) => { element.scrollTop = element.scrollHeight })
    await expect(footer.getByText(/생성형 AI로 이력서와 공고를/)).toBeInViewport()
    if (viewport.width < 640) {
      const google = (await page.getByRole('button', { name: googleLogin }).boundingBox())!
      expect((await footer.boundingBox())!.y + (await footer.boundingBox())!.height).toBeLessThanOrEqual(google.y)
    }
    expect((await footer.boundingBox())!.width).toBe(await main.evaluate((element) => element.clientWidth))
    for (const text of [footer.locator('p').first(), footer.getByRole('link').first(), main.getByRole('link', { name: '질문 모두 보기' })]) {
      expect(await textContrast(text)).toBeGreaterThanOrEqual(4.5)
    }
    await expectViewportFit(page)

    await main.getByRole('link', { name: '질문 모두 보기' }).click()
    await expect(page).toHaveURL(/\/faq$/)
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('자주 묻는 질문')
    await expect(main.locator('summary')).toHaveCount(11)
    await main.getByText('탈퇴하려면 어떻게 하나요?').click()
    await expect(main.getByText(/문의 이메일로 탈퇴를 요청해 주세요/)).toBeVisible()
    expect(await main.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
    await expectViewportFit(page)
    await footer.getByRole('link', { name: '개인정보 처리방침' }).click()
    await expect(page).toHaveURL(/\/privacy$/)
  })
}

test('#700 짧은 웹 화면에서도 푸터가 맨 아래에 있고 본문 폭은 그대로다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1400 })
  await mockSession(page, { role: 'USER' })
  await page.goto('/')
  const heading = page.getByRole('heading', { name: firstStep })
  const footer = page.getByRole('main').locator('footer')
  // 세션을 확인하는 동안에는 첫 화면의 푸터가 먼저 보였다가 바뀐다.
  await expect(heading).toBeVisible()
  await expect(footer).toBeVisible()
  const box = (await footer.boundingBox())!
  expect(Math.round(box.y + box.height)).toBe(1400)
  expect(Math.round((await heading.boundingBox())!.x)).toBe(80)
  await expectViewportFit(page)
})

for (const role of ['USER', 'ADMIN'] as const) {
  test(`TC-02·10 웹 상단 메뉴와 폰 내 계정 화면 (${role})`, async ({ page }) => {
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
    const account = page.getByRole('button', { name: '내 계정', exact: true })
    const nav = page.getByRole('navigation', { name: '주요 내비게이션' })
    await expect(nav.getByRole('button')).toHaveText(['새 분석', '분석 결과', '모의 면접', '추천받은 공고'])
    const locked = nav.getByRole('button', { name: '분석 결과' })
    await expect(page.getByRole('tooltip', { includeHidden: true }).first()).toBeHidden()
    await locked.hover()
    await expect(nav.getByText('분석을 한 번 하면 볼 수 있어요')).toBeVisible()
    // Playwright는 aria-disabled 버튼을 누를 수 없는 것으로 보므로 강제로 눌러 이동하지 않는지 본다.
    await locked.click({ force: true })
    await expect(page.getByRole('heading', { name: firstStep })).toBeVisible()
    await account.press('Enter')
    const menu = page.getByRole('group', { name: '내 계정 메뉴' })
    await expect(menu.getByRole('button', { name: /AI 사용량/ })).toHaveCount(role === 'ADMIN' ? 1 : 0)
    await expect(menu.getByRole('link')).toHaveText(['자주 묻는 질문', '이용약관', '개인정보 처리방침'])
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(account).toBeFocused()
    await nav.getByRole('button', { name: '추천받은 공고' }).click()
    await expect(page.getByRole('heading', { name: /아직 받은 공고가\s*없어요/ })).toBeVisible()
    await nav.getByRole('button', { name: '새 분석' }).click()

    await page.setViewportSize({ width: 375, height: 667 })
    await expect(nav).toHaveCount(0)
    await account.press('Enter')
    const accountPage = page.getByRole('dialog', { name: '내 계정' })
    await expect(accountPage.getByRole('button', { name: '메뉴 닫기' })).toBeFocused()
    await expect(nav.getByRole('button', { name: '새 분석' })).toHaveAttribute('aria-current', 'page')
    await expect(nav.getByRole('button')).toHaveCount(4)
    await expect(accountPage.getByRole('button', { name: /AI 사용량/ })).toHaveCount(role === 'ADMIN' ? 1 : 0)
    for (const name of ['분석 기록', '요금제', '이력서 관리']) await expect(accountPage.getByText(name)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(accountPage).toHaveCount(0)
    await expect(account).toBeFocused()
    await account.click()
    await accountPage.getByRole('button', { name: '로그아웃' }).click()
    await expect(page.getByRole('heading', { name: homeTitle })).toBeVisible()
    await expect(page.getByText(/하루 .*번까지 무료/)).toHaveCount(0)
    expect(historyRequests).toEqual([])
    await expectViewportFit(page)
  })
}

test('TC-01·02 공통 포인트 색이 버튼, 입력과 포커스에 반영되고 메뉴로 결과를 오간다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockSession(page, { role: 'USER' })
  await page.route('**/api/analysis', (route) => route.fulfill({
    json: { success: true, data: {
      match: { result: { matchingScore: 71, summary: '공고와 경험을 비교한 결과입니다.', strengths: [], gaps: [],
        suggestions: [], matchedKeywords: [], partialKeywords: [], missingKeywords: [] } },
    } },
  }))
  await page.goto('/')
  await page.addStyleTag({ content: ':root { --primary: #234a61; }' })

  const main = page.getByRole('main')
  const nav = page.getByRole('navigation', { name: '주요 내비게이션' })
  const next = main.getByRole('button', { name: '다음', exact: true })
  await main.getByLabel('공고 링크').fill('https://example.com/job')
  await expect(next).toHaveCSS('background-color', 'rgb(35, 74, 97)')
  await expect(next).toHaveCSS('border-radius', '12px')
  await expect(main.getByLabel('공고 링크')).toHaveCSS('border-color', 'rgb(35, 74, 97)')
  await page.getByRole('button', { name: 'JDSnack 홈' }).focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('button', { name: 'JDSnack 홈' })).toHaveCSS('outline-color', 'rgb(35, 74, 97)')
  await expect(page.getByRole('button', { name: 'JDSnack 홈' })).toHaveCSS('outline-style', 'solid')

  await main.getByRole('button', { name: '본문 붙여넣기' }).click()
  await expect(main.getByLabel('공고 내용')).toBeFocused()
  await main.getByLabel('공고 내용').fill('Spring Boot 서비스 설계 및 운영 경험이 필요합니다. 배포 자동화와 서비스 장애 대응을 포함합니다.')
  await next.click()
  await main.getByRole('button', { name: '본문 붙여넣기' }).click()
  await main.getByLabel('이력서 내용').fill('Spring Boot 서비스 설계 및 운영을 담당했습니다. 배포 자동화를 구성하고 서비스 장애 대응을 수행했습니다.')
  await next.click()
  await main.getByRole('button', { name: '분석 시작', exact: true }).click()
  const result = nav.getByRole('button', { name: '분석 결과' })
  await expect(main.getByRole('heading', { name: '공고와 경험을 비교한 결과입니다.' })).toBeVisible()
  await expect(result).toHaveAttribute('aria-current', 'page')
  await expect(result).toHaveCSS('color', 'rgb(26, 29, 35)')
  await expectViewportFit(page)
  await nav.getByRole('button', { name: '새 분석' }).click()
  await expect(main.getByRole('region', { name: '내 이력서' }).getByText('직접 붙여넣은 이력서')).toBeVisible()
  await result.click()
  await expect(main.getByRole('heading', { name: '공고와 경험을 비교한 결과입니다.' })).toBeVisible()
})

for (const viewport of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) {
  test(`#700 예시 결과를 열고 새 분석으로 돌아온다 (${viewport.width}px)`, async ({ page }) => {
    const apiRequests: string[] = []
    page.on('request', (request) => {
      const { pathname } = new URL(request.url())
      if (pathname.startsWith('/api/') && pathname !== '/api/auth/session') apiRequests.push(pathname)
    })
    await page.setViewportSize(viewport)
    await mockSession(page, { role: 'USER' })
    await page.goto('/')
    const main = page.getByRole('main')
    const example = main.getByRole('button', { name: '예시 결과' })
    await expect(example).toBeInViewport({ ratio: 1 })
    if (viewport.width > 640) {
      expect((await example.boundingBox())!.x).toBeGreaterThan((await main.getByLabel('공고 링크').boundingBox())!.x + 600)
    }
    await expectViewportFit(page)
    await example.click()
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('주요업무 5개 중 4개는 근거가 있어요')
    await expect(main.getByText('지어낸 공고와 이력서로 만든 예시예요. 분석 횟수를 쓰지 않아요.')).toBeVisible()
    const start = main.getByRole('button', { name: '내 공고로 분석하기' })
    await expect(start).toBeInViewport({ ratio: 1 })
    for (const chip of await main.locator('.chip:visible').all()) {
      expect(await textContrast(chip)).toBeGreaterThanOrEqual(4.5)
    }
    await expectViewportFit(page)
    await start.click()
    await expect(main.getByRole('heading', { name: firstStep })).toBeVisible()
    expect(apiRequests).toEqual([])
  })
}
