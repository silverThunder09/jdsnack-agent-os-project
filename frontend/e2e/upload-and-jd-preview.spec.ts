import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const fixturePdf = path.resolve(currentDir, 'fixtures/resume-fixture.pdf')
const fixtureDocx = path.resolve(currentDir, 'fixtures/resume-fixture.docx')
const jdText =
  'Spring Boot 기반 REST API 개발과 운영 경험, 테스트 자동화, 배포 경험을 요구하며 협업과 문서화 역량을 중요하게 봅니다.'
const fetchedJdText =
  '백엔드 API 설계와 운영을 담당합니다. Spring Boot와 MySQL 경험이 필요하고 테스트 자동화와 협업 경험을 우대합니다.'

type Page = import('@playwright/test').Page

async function next(page: Page) {
  await page.getByRole('button', { name: '다음 →' }).click()
}

/** 1단계 JD 붙여넣기 → 2단계 이력서 업로드 → 3단계 최종 확인까지 이동한다. */
async function pasteJdAndUpload(page: Page, file = fixturePdf, text = jdText) {
  await page.getByRole('tab', { name: 'JD 내용 붙여넣기' }).click()
  await page.getByLabel('JD 내용 붙여넣기').fill(text)
  await next(page)
  await page.locator('#resume-file').setInputFiles(file)
  await next(page)
}

async function mockFixtureFlow(page: import('@playwright/test').Page) {
  await page.route('**/api/auth/session', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          authenticated: true,
          user: { id: 'e2e-user', email: 'e2e@example.com', displayName: 'E2E 사용자' },
        },
      }),
    })
  })

  await page.route('**/api/analysis', async (route) => {
    await route.fulfill({
      json: {
        success: true,
        data: {
          resumeText: 'Experienced backend engineer with Spring Boot REST API development and test automation delivery.',
          match: { result: {
            matchingScore: 76,
            summary: 'Spring Boot와 테스트 자동화 키워드는 잘 맞지만 배포 경험 근거를 더 드러내면 좋습니다.',
            strengths: ['Spring Boot 관련 표현이 JD와 겹칩니다.'],
            gaps: ['배포 관련 경험 또는 성과 근거가 이력서에서 약하게 보입니다.'],
            suggestions: ['배포 경험이 있다면 프로젝트 맥락, 사용 기술, 결과를 함께 적어 보세요.'],
            matchedKeywords: ['Spring Boot', 'REST API'],
            partialKeywords: [],
            missingKeywords: ['Kubernetes'],
          } },
          ats: { result: { atsScore: 72, summary: 'ATS 진단', formatChecks: [], matchedKeywords: [], missingKeywords: [], strengths: [], risks: [], suggestions: [] } },
          sentence: { result: { edits: [{
            original: 'Spring Boot 기반 API를 개발했습니다.',
            improved: 'Spring Boot REST API를 설계하고 테스트 자동화로 안정성을 높였습니다.',
            reason: 'JD 핵심 역량과 성과를 구체적으로 연결했습니다.',
          }] } },
        },
      },
    })
  })

  await page.route('**/api/interview/preview', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          questions: [
            {
              question: 'Spring Boot API 설계 경험을 설명해 주세요.',
              category: 'technical',
              keypoints: '설계 이유, 테스트 방식, 운영 결과를 함께 말하세요.',
            },
          ],
          strategy: '기술 질문은 의사결정 근거와 검증 방법 중심으로 답변하세요.',
          summary: '백엔드 직무 맥락의 모의 면접 질문을 생성했습니다.',
        },
      }),
    })
  })
}

async function mockJdFetchSuccess(page: import('@playwright/test').Page) {
  await page.route('**/api/jd/fetch', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          jdText: fetchedJdText,
          sourceUrl: 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1',
          title: '백엔드 엔지니어 채용',
          fetchMode: 'static-html',
          sourceSite: 'saramin',
        },
      }),
    })
  })
}

async function mockJdFetchFailure(page: import('@playwright/test').Page) {
  await page.route('**/api/jd/fetch', async (route) => {
    await route.fulfill({
      status: 422,
      contentType: 'application/json',
      body: JSON.stringify({
        success: false,
        error: {
          code: 'JD_FETCH_UNSUPPORTED_SOURCE',
          message: '지원하지 않는 JD 소스입니다.',
        },
      }),
    })
  })
}

test('PDF 업로드 + JD 붙여넣기 후 JD 적합도 결과를 확인한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await page.goto('/')

  await pasteJdAndUpload(page)
  await page.getByRole('button', { name: '분석 시작하기 →' }).click()

  await expect(page.getByText('76점')).toBeVisible()
  await expect(page.getByText('Spring Boot 관련 표현이 JD와 겹칩니다.')).toBeVisible()
  await expect(page.getByRole('heading', { name: '키워드 분석' })).toBeVisible()
  await expect(page.getByText('Kubernetes')).toBeVisible()
  await expect(page.getByRole('heading', { name: '문장 첨삭' })).toBeVisible()
  await expect(page.getByText('Spring Boot REST API를 설계하고 테스트 자동화로 안정성을 높였습니다.')).toBeVisible()
  await expect(page.getByRole('region', { name: '분석 점수 요약' })).toBeVisible()
})

test('데스크톱 단계형 입력 흐름의 진행 상태·단계 이동·키보드 포커스를 검증한다', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockFixtureFlow(page)
  await page.goto('/')
  const stepper = page.getByRole('navigation', { name: '분석 단계' })
  const currentStep = stepper.locator('[aria-current="step"]')
  const nextButton = page.getByRole('button', { name: '다음 →' })
  const readiness = page.getByRole('progressbar', { name: '입력 준비 상태' })
  await expect(currentStep).toContainText('채용 공고 입력')
  await expect(readiness).toHaveAttribute('value', '1')
  await expect(nextButton).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: '분석 시작하기 →' })).toHaveCount(0)

  // JD 없이 다음 → 1단계에 머물며 오류 표시
  await nextButton.click()
  await expect(page.getByRole('alert')).toContainText('JD')
  await expect(currentStep).toContainText('채용 공고 입력')

  await page.getByRole('tab', { name: 'JD 내용 붙여넣기' }).click()
  await page.getByLabel('JD 내용 붙여넣기').fill(jdText)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(readiness).toHaveAttribute('value', '2')
  await nextButton.click()
  await expect(currentStep).toContainText('이력서 입력')
  await expect(page.getByRole('heading', { name: /이력서 업로드/ })).toBeFocused()

  // 파일 없이 다음 → 2단계 오류
  await nextButton.click()
  await expect(page.getByRole('alert')).toContainText('이력서 파일을 업로드해 주세요.')
  await page.getByRole('tab', { name: '파일 업로드' }).focus()
  await page.keyboard.press('Tab')
  await expect(page.locator('#resume-file')).toBeFocused()
  await expect(page.locator('.file-select-button')).toHaveCSS('outline-style', 'solid')
  await page.locator('#resume-file').setInputFiles(fixturePdf)
  await expect(readiness).toHaveAttribute('value', '3')
  await nextButton.click()

  const start = page.getByRole('button', { name: '분석 시작하기 →' })
  await expect(currentStep).toContainText('분석 항목·최종 확인')
  await expect(page.getByRole('region', { name: '입력 내용 확인' })).toContainText('resume-fixture.pdf')
  await expect(start).toBeEnabled()
  await expect(start).toBeInViewport({ ratio: 1 })
  for (const option of await page.getByRole('checkbox').all()) await option.uncheck()
  await expect(readiness).toHaveAttribute('value', '2')
  await expect(start).toBeDisabled()
  await page.getByRole('checkbox', { name: /JD 적합도/ }).check()
  await expect(start).toBeEnabled()

  // 이전 단계로 돌아가도 입력값이 보존된다
  await page.getByRole('button', { name: '← 이전' }).click()
  await expect(page.getByText('resume-fixture.pdf')).toBeVisible()
  await stepper.getByRole('button', { name: /채용 공고 입력/ }).click()
  await expect(page.getByLabel('JD 내용 붙여넣기')).toHaveValue(jdText)
  await stepper.getByRole('button', { name: /분석 항목·최종 확인/ }).click()
  await expect(page.getByRole('checkbox', { name: /JD 적합도/ })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: /ATS 분석/ })).not.toBeChecked()
  const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth }))
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport)
})

test('모바일 분석 입력과 결과는 가로 넘침 없이 표시된다', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await mockFixtureFlow(page)
  await page.goto('/')

  const noOverflow = async () => {
    const size = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth }))
    expect(size.scroll).toBeLessThanOrEqual(size.viewport)
  }
  await expect(page.getByText('1 / 4단계')).toBeVisible()
  await noOverflow()
  await next(page)
  await expect(page.getByRole('alert')).toBeVisible()
  await pasteJdAndUpload(page)
  await expect(page.getByText('3 / 4단계')).toBeVisible()
  await expect(page.getByRole('heading', { name: '분석 준비' })).toBeVisible()
  await noOverflow()
  await page.getByRole('button', { name: '분석 시작하기 →' }).click()

  await expect(page.getByText('76점')).toBeVisible()
  await expect(page.getByRole('region', { name: '분석 점수 요약' })).toBeVisible()
  const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth }))
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport)
})

test('키워드 분석만 선택해도 매칭 요청과 키워드 결과를 제공한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await page.goto('/')

  await pasteJdAndUpload(page)
  await page.getByRole('checkbox', { name: /JD 적합도/ }).uncheck()
  await page.getByRole('checkbox', { name: /문장 첨삭/ }).uncheck()
  await page.getByRole('checkbox', { name: /ATS 분석/ }).uncheck()
  await page.getByRole('button', { name: '분석 시작하기 →' }).click()

  await expect(page.getByRole('heading', { name: '키워드 분석' })).toBeVisible()
  await expect(page.getByText('REST API')).toBeVisible()
  await expect(page.getByText('해당 키워드가 없습니다.')).toBeVisible()
  await expect(page.getByText('76점')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '내보내기' })).toBeVisible()
})

test('문장 첨삭만 선택하면 Before→After 결과를 제공한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await page.goto('/')

  await pasteJdAndUpload(page)
  await page.getByRole('checkbox', { name: /JD 적합도/ }).uncheck()
  await page.getByRole('checkbox', { name: /키워드 분석/ }).uncheck()
  await page.getByRole('button', { name: '분석 시작하기 →' }).click()

  await expect(page.getByRole('heading', { name: '문장 첨삭' })).toBeVisible()
  await expect(page.getByText('Spring Boot 기반 API를 개발했습니다.')).toBeVisible()
  await expect(page.getByText('Spring Boot REST API를 설계하고 테스트 자동화로 안정성을 높였습니다.')).toBeVisible()
  await expect(page.getByText('76점')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '내보내기' })).toBeVisible()
})

test('짧은 JD에서는 분석 시작 전 업로드와 매칭 요청을 차단한다', async ({ page }) => {
  let analysisRequests = 0
  await mockFixtureFlow(page)
  await page.route('**/api/analysis', async (route) => {
    analysisRequests += 1
    await route.abort()
  })
  await page.goto('/')

  await page.getByRole('tab', { name: 'JD 내용 붙여넣기' }).click()
  await page.getByLabel('JD 내용 붙여넣기').fill('짧은 JD')
  await next(page)

  await expect(page.getByRole('alert')).toHaveText('JD 내용이 너무 짧습니다. 핵심 자격요건이 드러나도록 더 입력해주세요.')
  await expect(page.locator('#resume-file')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '분석 시작하기 →' })).toHaveCount(0)
  expect(analysisRequests).toBe(0)
})

test('분석 후 모의 면접 목적지에서 질문을 생성한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await page.goto('/')

  await pasteJdAndUpload(page, fixtureDocx)
  await page.getByRole('button', { name: '분석 시작하기 →' }).click()
  await expect(page.getByText('76점')).toBeVisible()

  await page.getByRole('button', { name: '모의 면접' }).click()
  await page.getByLabel('대상 직무').fill('백엔드 개발자')
  await page.getByRole('button', { name: '면접 질문 생성' }).click()

  await expect(page.getByText('Spring Boot API 설계 경험을 설명해 주세요.')).toBeVisible()
  await expect(
    page.getByText('기술 질문은 의사결정 근거와 검증 방법 중심으로 답변하세요.'),
  ).toBeVisible()
})

test('JD 링크 불러오기 성공 후 분석으로 이어진다', async ({ page }) => {
  await mockFixtureFlow(page)
  await mockJdFetchSuccess(page)
  await page.goto('/')

  await page
    .getByLabel('채용 공고 URL')
    .fill('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1')
  await page.getByRole('button', { name: 'JD 불러오기' }).click()

  await page.getByRole('tab', { name: 'JD 내용 붙여넣기' }).click()
  await expect(page.getByLabel('JD 내용 붙여넣기')).toHaveValue(fetchedJdText)

  await next(page)
  await page.locator('#resume-file').setInputFiles(fixturePdf)
  await next(page)
  await expect(page.getByRole('region', { name: '입력 내용 확인' })).toContainText('링크에서 불러온 본문')
  await page.getByRole('button', { name: '분석 시작하기 →' }).click()
  await expect(page.getByText('76점')).toBeVisible()
})

test('JD 링크 실패 후 직접 붙여넣기로 복구한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await mockJdFetchFailure(page)
  await page.goto('/')

  await page
    .getByLabel('채용 공고 URL')
    .fill('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=2')
  await page.getByRole('button', { name: 'JD 불러오기' }).click()

  await expect(page.getByRole('alert')).toContainText('붙여넣어')
  await page.getByRole('button', { name: '본문 직접 붙여넣기로 전환' }).click()
  await expect(page.getByRole('tab', { name: 'JD 내용 붙여넣기' })).toHaveAttribute('aria-selected', 'true')

  await pasteJdAndUpload(page)
  await page.getByRole('button', { name: '분석 시작하기 →' }).click()
  await expect(page.getByText('76점')).toBeVisible()
})

test('이력서 텍스트 입력으로 분석하고 결과에서 4단계 진행 상태와 새 분석을 제공한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await page.goto('/')

  await page.getByRole('tab', { name: 'JD 내용 붙여넣기' }).click()
  await page.getByLabel('JD 내용 붙여넣기').fill(jdText)
  await next(page)
  await page.getByRole('tab', { name: '텍스트 입력' }).click()
  await page.getByLabel('이력서 내용').fill('Spring Boot 기반 REST API를 설계·운영했고 테스트 자동화와 배포 파이프라인 개선 경험이 있습니다.')
  await next(page)
  await expect(page.getByRole('region', { name: '입력 내용 확인' })).toContainText('텍스트 입력')
  await page.getByRole('button', { name: '분석 시작하기 →' }).click()

  const stepper = page.getByRole('navigation', { name: '분석 단계' })
  await expect(stepper.locator('[aria-current="step"]')).toContainText('분석 진행·결과')
  await expect(page.getByText('76점')).toBeVisible()
  await page.getByRole('button', { name: '새 분석' }).click()
  await expect(stepper.locator('[aria-current="step"]')).toContainText('채용 공고 입력')
})
