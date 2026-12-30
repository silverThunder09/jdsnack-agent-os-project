import { expect, test, type Page, type Route } from '@playwright/test'

/**
 * 에이전트 추천함 로컬 e2e(#511).
 *
 * 실제 서버 대신 API 응답을 목으로 채워 화면 계약(2단 구성, 목록만 스크롤, 탭·검색·정렬·더 보기,
 * 선택 모드, 모바일 2단계, 연결 화면, 대비·터치 영역)을 확인한다. 데이터는 피클이 보내는 모양
 * 그대로(제목·회사·경력·마감·주요업무·자격요건·기술스택) 만든다.
 */

const TODAY = new Date()

function isoDaysAgo(days: number, hour = 10): string {
  const date = new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate() - days, hour, 0, 0)
  return date.toISOString()
}

function dateAfter(days: number): string {
  const date = new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate() + days)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const companies = ['토스', '당근', '쿠팡', '배달의민족', '네이버', '카카오', '라인', 'NHN', '야놀자', '직방']

const postings = Array.from({ length: 100 }, (_, index) => {
  const company = companies[index % companies.length]
  const deadlineDate = index % 7 === 0 ? null : dateAfter((index % 30) - 5)
  return {
    id: `posting-${index + 1}`,
    agentName: '피클',
    title: `백엔드 신입 개발자 ${index + 1}`,
    companyName: company,
    sourceUrl: `https://example.com/jobs/${index + 1}`,
    career: index % 3 === 0 ? '신입' : '경력 1~3년',
    deadline: deadlineDate ?? '상시',
    deadlineDate,
    status: index % 4 === 0 ? 'IMPORTED' : 'NEW',
    createdAt: isoDaysAgo(index < 3 ? 0 : index < 8 ? 1 : index, 22 - (index % 12)),
    importedAt: index % 4 === 0 ? isoDaysAgo(0, 9) : null,
  }
})

const summary = {
  total: postings.length,
  newCount: postings.filter((posting) => posting.status === 'NEW').length,
  importedCount: postings.filter((posting) => posting.status === 'IMPORTED').length,
  expiredCount: postings.filter((posting) => posting.deadlineDate !== null && posting.deadlineDate < dateAfter(0)).length,
}

const detail = (id: string) => {
  const found = postings.find((posting) => posting.id === id) ?? postings[0]
  return {
    ...found,
    location: '서울 강남구 테헤란로',
    employmentType: '정규직',
    duties: ['Spring Boot 기반 API 설계·개발', '주문·결제 도메인 모델링', '배포 자동화와 모니터링 개선'],
    requirements: ['Java 17 기반 객체지향 설계 이해', '관계형 데이터베이스 모델링 경험', 'REST API 설계 경험'],
    preferred: ['Docker·Kubernetes 운영 경험', '대용량 트래픽 처리 경험'],
    techStack: ['Java', 'Spring Boot', 'PostgreSQL', 'Redis', 'Docker'],
    description: null,
    hasStructuredDetails: true,
  }
}

async function routeJson(route: Route, data: unknown) {
  await route.fulfill({ json: { success: true, data } })
}

async function mockInbox(page: Page, options: { hasKey?: boolean } = {}) {
  let listCalls = 0
  await page.route('**/api/auth/session', (route) => routeJson(route, {
    authenticated: true,
    user: { id: 'e2e-user', email: 'e2e@example.com', displayName: '테스트', role: 'USER' },
  }))

  await page.route('**/api/agent-inbox/key', (route) => {
    if (route.request().method() === 'POST') {
      return routeJson(route, { key: 'jds_e2eNewKeyValue1234', prefix: 'jds_e2eNewKe', createdAt: TODAY.toISOString() })
    }
    if (route.request().method() === 'DELETE') {
      return route.fulfill({ status: 204, body: '' })
    }
    return routeJson(route, options.hasKey === false
      ? { hasKey: false, prefix: null, createdAt: null, lastUsedAt: null }
      : { hasKey: true, prefix: 'jds_AbCdEfG', createdAt: TODAY.toISOString(), lastUsedAt: isoDaysAgo(0, 11) })
  })

  // Playwright는 나중에 등록한 route를 먼저 본다. 넓은 패턴을 먼저, 좁은 패턴을 나중에 둔다.
  await page.route('**/api/agent-inbox/postings?*', async (route) => {
    listCalls += 1
    const url = new URL(route.request().url())
    const status = url.searchParams.get('status')
    const q = url.searchParams.get('q')
    const cursor = url.searchParams.get('cursor')
    const limit = Number(url.searchParams.get('limit') ?? '30')

    const offset = cursor ? Number(cursor) : 0
    const filtered = postings.filter((posting) => {
      if (status && posting.status !== status) return false
      if (q && !`${posting.title} ${posting.companyName}`.toLowerCase().includes(q.toLowerCase())) return false
      return true
    })
    const items = filtered.slice(offset, offset + limit)
    await routeJson(route, {
      items,
      nextCursor: offset + limit < filtered.length ? String(offset + limit) : null,
      summary,
    })
    void listCalls
  })

  await page.route('**/api/agent-inbox/postings', async (route) => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 204, body: '' })
    await routeJson(route, { items: postings.slice(0, 30), nextCursor: '30', summary })
  })

  await page.route('**/api/agent-inbox/postings/*', async (route) => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 204, body: '' })
    const url = new URL(route.request().url())
    const id = url.pathname.split('/').pop() as string
    await routeJson(route, detail(id))
  })

  await page.route('**/api/agent-inbox/postings/*/import', async (route) => {
    const url = new URL(route.request().url())
    const id = url.pathname.split('/').slice(-2)[0]
    await routeJson(route, { ...detail(id), status: 'IMPORTED', importedAt: new Date().toISOString() })
  })

  await page.route('**/api/agent-inbox/postings/bulk-import', (route) => routeJson(route, { affected: 2 }))
  await page.route('**/api/agent-inbox/postings/bulk-delete', (route) => routeJson(route, { affected: 2 }))
  await page.route('**/api/agent-inbox/postings/purge-expired', (route) => routeJson(route, { affected: summary.expiredCount }))
}

const INBOX_PATH = '/agent-inbox'

test.describe('에이전트 추천함 화면', () => {
  test('TC-12 데스크톱은 목록과 상세를 함께 보여 주고 목록만 스크롤한다', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 640 })
    await mockInbox(page)
    await page.goto(INBOX_PATH)

    await expect(page.getByRole('heading', { name: '추천받은 공고', level: 1 })).toBeVisible()
    await expect(page.getByText('에이전트 연결됨')).toBeVisible()
    await expect(page.getByRole('complementary', { name: '추천 공고 목록' })).toBeVisible()
    await expect(page.getByRole('region', { name: '공고 상세' })).toBeVisible()

    await page.locator('.inbox-row__button').first().click()
    await expect(page.getByRole('region', { name: '공고 상세' }).getByRole('heading', { name: /백엔드 신입 개발자 \d+/ })).toBeVisible()
    await expect(page.getByText('Spring Boot 기반 API 설계·개발')).toBeVisible()

    const layout = await page.evaluate(() => {
      const scroll = document.querySelector('.inbox-list__scroll') as HTMLElement
      const footer = document.querySelector('.inbox-detail__footer') as HTMLElement
      const body = document.querySelector('.inbox-detail__body') as HTMLElement
      const list = document.querySelector('.inbox-list') as HTMLElement
      return {
        listScrolls: scroll.scrollHeight > scroll.clientHeight,
        pageScrolls: document.documentElement.scrollHeight > document.documentElement.clientHeight + 1,
        footerBottom: footer.getBoundingClientRect().bottom,
        viewport: window.innerHeight,
        bodyScrolls: body.scrollHeight > body.clientHeight,
        detailGap: body.getBoundingClientRect().left - list.getBoundingClientRect().right,
      }
    })
    expect(layout.listScrolls).toBe(true)
    expect(layout.pageScrolls).toBe(false)
    expect(layout.footerBottom).toBeLessThanOrEqual(layout.viewport)
    expect(layout.bodyScrolls).toBe(true)
    expect(layout.detailGap).toBeGreaterThan(20)
  })

  test('TC-15 공고를 빠르게 바꿔 눌러도 마지막에 고른 공고로 분석한다', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await mockInbox(page)
    let releaseFirst: () => void = () => {}
    const firstHeld = new Promise<void>((resolve) => { releaseFirst = resolve })
    await page.route('**/api/agent-inbox/postings/posting-1', async (route) => {
      await firstHeld
      await routeJson(route, detail('posting-1'))
    })
    await page.goto(INBOX_PATH)

    await page.getByRole('button', { name: /^백엔드 신입 개발자 1\D/ }).click()
    await page.getByRole('button', { name: /^백엔드 신입 개발자 2\D/ }).click()
    const panel = page.getByRole('region', { name: '공고 상세' })
    await expect(panel.getByRole('heading', { name: '백엔드 신입 개발자 2', exact: true })).toBeVisible()

    const firstResponse = page.waitForResponse('**/api/agent-inbox/postings/posting-1')
    releaseFirst()
    await (await firstResponse).finished()
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await expect(panel.getByRole('heading', { name: '백엔드 신입 개발자 2', exact: true })).toBeVisible()

    const importRequest = page.waitForRequest('**/api/agent-inbox/postings/*/import')
    await panel.getByRole('button', { name: /^이 공고로 (다시 )?분석$/ }).click()
    expect((await importRequest).url()).toContain('/postings/posting-2/import')
  })

  test('TC-13 탭·검색·정렬·더 보기가 목록 API로 동작한다', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await mockInbox(page)
    await page.goto(INBOX_PATH)

    await expect.poll(() => page.locator('.inbox-row__button').count()).toBe(30)

    await page.getByRole('button', { name: /이전 공고 더 보기/ }).click()
    await expect.poll(() => page.locator('.inbox-row__button').count()).toBe(60)

    await page.getByRole('button', { name: new RegExp(`분석함 ${summary.importedCount}`) }).click()
    await expect(page.getByRole('button', { name: new RegExp(`분석함 ${summary.importedCount}`) })).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => page.locator('.inbox-row__button').count()).toBeGreaterThan(0)

    await page.getByRole('button', { name: new RegExp(`전체 ${summary.total}`) }).click()
    await page.getByRole('searchbox', { name: '공고 검색' }).fill('토스')
    await expect.poll(() => page.locator('.inbox-row__button').count()).toBeLessThan(30)

    await page.getByRole('searchbox', { name: '공고 검색' }).fill('')
    await page.getByLabel('정렬').selectOption('deadline')
    const firstTitle = await page.locator('.inbox-row__title').first().textContent()
    expect(firstTitle).toBeTruthy()
  })

  test('TC-14 선택 모드에서 여러 건을 골라 분석함으로 옮긴다', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await mockInbox(page)
    await page.goto(INBOX_PATH)

    await page.getByRole('button', { name: '선택', exact: true }).click()
    await page.getByRole('checkbox', { name: /선택$/ }).first().check()
    await page.getByRole('checkbox', { name: /선택$/ }).nth(1).check()
    await expect(page.getByText('2건 선택')).toBeVisible()
    await page.getByRole('button', { name: '분석함 표시' }).click()
    await expect(page.getByText('2건을 분석함으로 옮겼어요.')).toBeVisible()
  })

  test('TC-16 이 공고로 분석은 분석 입력으로 넘어간다', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await mockInbox(page)
    await page.goto(INBOX_PATH)

    await page.locator('.inbox-row__button').nth(1).click()
    await page.getByRole('button', { name: /^이 공고로 (다시 )?분석$/ }).click()

    await expect(page.getByRole('heading', { name: /어떤 공고에\s*지원하세요/ })).toBeVisible()
    // 상세 픽스처는 description이 null이라 계약대로 링크 화면에 공고 링크가 채워진다.
    await expect(page.locator('#jd-url')).toHaveValue(postings[1].sourceUrl)
  })

  test('TC-15 모바일은 목록에서 상세로 넘어가고 연결은 별도 화면으로 열린다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await mockInbox(page)
    await page.goto(INBOX_PATH)

    await expect(page.getByRole('complementary', { name: '추천 공고 목록' })).toBeVisible()
    await expect(page.getByRole('region', { name: '공고 상세' })).toBeHidden()

    await page.locator('.inbox-row__button').first().click()
    await expect(page.getByRole('region', { name: '공고 상세' })).toBeVisible()
    await expect(page.getByRole('complementary', { name: '추천 공고 목록' })).toBeHidden()

    const footer = await page.locator('.inbox-detail__footer').boundingBox()
    expect(footer && footer.y + footer.height).toBeLessThanOrEqual(844)

    await page.getByRole('button', { name: '뒤로' }).click()
    await expect(page.getByRole('complementary', { name: '추천 공고 목록' })).toBeVisible()

    await page.getByRole('button', { name: '연결 설정' }).click()
    await expect(page.getByRole('heading', { name: '에이전트 연결' })).toBeFocused()
    await page.getByRole('button', { name: '키 재발급' }).click()
    await expect(page.getByRole('textbox', { name: '연결 키' })).toHaveValue('jds_e2eNewKeyValue1234')
    const done = page.getByRole('button', { name: '다 넣었어요' })
    await expect(done).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    await done.click()
    await page.getByRole('button', { name: '연결 설정' }).click()
    await expect(page.getByRole('textbox', { name: '연결 키' })).toHaveCount(0)
  })

  test('TC-18 글자 대비 4.5:1 이상, 버튼 터치 영역 44px 이상', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await mockInbox(page)
    await page.goto(INBOX_PATH)
    await page.locator('.inbox-row__button').first().click()
    await expect(page.getByRole('region', { name: '공고 상세' }).getByRole('heading', { name: /백엔드 신입 개발자 \d+/ })).toBeVisible()

    const result = await page.evaluate(() => {
      function parse(color: string): [number, number, number] {
        const match = /rgba?\(([^)]+)\)/.exec(color)
        if (!match) return [0, 0, 0]
        const [r, g, b] = match[1].split(',').map((value) => Number(value.trim()))
        return [r, g, b]
      }
      function luminance([r, g, b]: [number, number, number]): number {
        const [rl, gl, bl] = [r, g, b].map((channel) => {
          const value = channel / 255
          return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl
      }
      function ratio(foreground: [number, number, number], background: [number, number, number]): number {
        const [lighter, darker] = [luminance(foreground), luminance(background)].sort((left, right) => right - left)
        return (lighter + 0.05) / (darker + 0.05)
      }
      function backgroundOf(element: Element): [number, number, number] {
        let current: Element | null = element
        while (current) {
          const color = getComputedStyle(current).backgroundColor
          const parsed = parse(color)
          if (!color.includes('rgba(0, 0, 0, 0)') && color !== 'transparent') return parsed
          current = current.parentElement
        }
        return [255, 255, 255]
      }

      const textTargets = [
        '.inbox__state',
        '.inbox-row__meta',
        '.inbox-due--soon',
        '.inbox-detail__received',
        '.inbox-detail__facts dt',
      ]
      const ratios = textTargets.map((selector) => {
        const element = document.querySelector(selector)
        if (!element) return { selector, ratio: 0 }
        return { selector, ratio: ratio(parse(getComputedStyle(element).color), backgroundOf(element)) }
      })

      const buttonTargets = [
        '.inbox-link-button',
        '.inbox-tab',
        '.inbox-select',
        '.inbox-row__button',
        '.inbox-detail__use',
        '.inbox-detail__source',
        '.inbox-icon-button',
      ]
      const heights = buttonTargets.map((selector) => {
        const element = document.querySelector(selector)
        return { selector, height: element ? element.getBoundingClientRect().height : 0 }
      })

      return { ratios, heights }
    })

    for (const entry of result.ratios) {
      expect(entry.ratio, `${entry.selector} 대비`).toBeGreaterThanOrEqual(4.5)
    }
    for (const entry of result.heights) {
      expect(entry.height, `${entry.selector} 높이`).toBeGreaterThanOrEqual(44)
    }
  })
})
