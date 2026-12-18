import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import type { MatchJdSections, MatchPreviewResult, SentenceEdit } from '../src/types/diagnosis'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const fixturePdf = path.resolve(currentDir, 'fixtures/resume-fixture.pdf')
const fixtureDocx = path.resolve(currentDir, 'fixtures/resume-fixture.docx')
const imageOnlyPdf = path.resolve(currentDir, 'fixtures/resume-image-only.pdf')
const shortDocx = path.resolve(currentDir, 'fixtures/resume-short.docx')
const shortResumeWarning = '파일에서 텍스트를 충분히 읽지 못했습니다. 텍스트가 포함된 파일로 바꾸거나 이력서 내용을 직접 붙여넣어 주세요.'
const analysisQuality = { score: 96, evaluatorVersion: 'quality-v1', metrics: [] }
const qualityText = /AI (분석 품질|품질 평가)|quality-v1|96점|96\/100/
const jdText =
  'Spring Boot 기반 REST API 개발과 운영 경험, 테스트 자동화, 배포 경험을 요구하며 협업과 문서화 역량을 중요하게 봅니다.'
const fetchedJdText =
  '백엔드 API 설계와 운영을 담당합니다. Spring Boot와 MySQL 경험이 필요하고 테스트 자동화와 협업 경험을 우대합니다.'
const jdSections: MatchJdSections = {
  responsibilities: ['운영 지표 개선'],
  requirements: ['Java 개발 경험'],
  preferred: [],
  techStack: ['PostgreSQL'],
  basics: { employmentType: '정규직', experience: { text: '3~5년', minYears: 3, maxYears: 5 }, location: null, deadline: '상시채용' },
  source: 'HEADING',
}
const assessments = {
  headline: '주요업무 3개 중 1개는 해 본 일이에요',
  responsibilities: [
    { item: 'API 운영', verdict: 'DONE', evidence: ['REST API를 운영했습니다.'], advice: '운영 기간을 적어 보세요.' },
    { item: '배포 자동화', verdict: 'SIMILAR', evidence: ['CI를 적용했습니다.'], advice: '배포 범위를 적어 보세요.' },
    { item: '보안 점검', verdict: 'NO_EVIDENCE', evidence: [], advice: '점검 경험이 있다면 적어 보세요.' },
  ],
  preferred: [
    { item: '테스트 자동화', verdict: 'MET', evidence: ['테스트를 자동화했습니다.'] },
    { item: '문서화', verdict: 'PARTIAL', evidence: ['API 사용법을 작성했습니다.'] },
    { item: 'Kafka', verdict: 'NOT_MET', evidence: [] },
  ],
} satisfies Pick<MatchPreviewResult, 'headline' | 'responsibilities' | 'preferred'>

type Page = import('@playwright/test').Page

async function next(page: Page) {
  await page.getByRole('button', { name: '다음' }).click()
}

async function pasteJdAndUpload(page: Page, file = fixturePdf, text = jdText) {
  await page.getByRole('tab', { name: '직접 붙여넣기' }).click()
  await page.getByLabel('공고 내용').fill(text)
  await next(page)
  await page.locator('#resume-file').setInputFiles(file)
}

async function openSentenceWindow(page: Page) {
  const popupEvent = page.waitForEvent('popup')
  await page.getByRole('button', { name: '문장 첨삭 보기' }).click()
  const popup = await popupEvent
  await expect(popup.getByRole('heading', { name: '문장 첨삭', exact: true })).toBeVisible()
  await expect(popup.getByRole('heading', { name: /고칠 문장|첨삭할 문장이 없습니다/ })).toBeVisible()
  return popup
}

async function mockFixtureFlow(
  page: Page,
  missingKeywords = ['Kubernetes'],
  match?: Partial<MatchPreviewResult> | null,
  sentenceFixture?: { resumeText: string; edits: SentenceEdit[] },
) {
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

  await page.route('**/api/analysis/resume-file-check', async (route) => {
    const upload = route.request().postData() ?? ''
    const lowText = /filename="resume-(image-only\.pdf|short\.docx)"/.test(upload)
    await route.fulfill({ json: { success: true, data: lowText ? { status: 'LOW_EXTRACTABLE_TEXT' } : { status: 'READY', textLength: 86 } } })
  })

  await page.route('**/api/analysis', async (route) => {
    await route.fulfill({
      json: {
        success: true,
        data: {
          resumeText: sentenceFixture?.resumeText ?? 'Experienced backend engineer with Spring Boot REST API development and test automation delivery.',
          analysisQuality,
          match: match === null
            ? { result: null, error: { code: 'GEMINI_API_REQUEST_FAILED', message: '공고 분석 요청 시간이 초과됐어요.' } }
            : { result: {
            matchingScore: 76,
            summary: 'Spring Boot와 테스트 자동화 키워드는 잘 맞지만 배포 경험 근거를 더 드러내면 좋습니다.',
            strengths: ['Spring Boot 관련 표현이 JD와 겹칩니다.'],
            gaps: ['배포 관련 경험 또는 성과 근거가 이력서에서 약하게 보입니다.'],
            suggestions: ['배포 경험이 있다면 프로젝트 맥락, 사용 기술, 결과를 함께 적어 보세요.'],
            matchedKeywords: ['Spring Boot', 'REST API'],
            partialKeywords: [],
            missingKeywords,
            ...match,
          } },
        },
      },
    })
  })

  await page.route('**/api/analysis/sentence', async (route) => {
    await route.fulfill({
      json: {
        success: true,
        data: {
          edits: sentenceFixture?.edits ?? [{
            original: 'Spring Boot 기반 API를 개발했습니다.',
            improved: 'Spring Boot REST API를 설계하고 테스트 자동화로 안정성을 높였습니다.',
            reason: 'JD 핵심 역량과 성과를 구체적으로 연결했습니다.',
          }],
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

async function mockJdFetchSuccess(page: Page, withCounts: boolean) {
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
          ...(withCounts ? { sectionCounts: { responsibilities: 2, requirements: 1, preferred: 0, techStack: 2 } } : {}),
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

test('브라우저 탭 제목과 설명에 개발 단계 표기가 없다', async ({ page }) => {
  await mockFixtureFlow(page)
  await page.goto('/')

  await expect(page).toHaveTitle('JDSnack')
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    '이력서와 채용 공고를 비교해 주요업무 적합도와 고칠 문장을 알려 주는 JDSnack',
  )
})

test('PDF 업로드 + JD 붙여넣기 후 JD 적합도 결과를 확인한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await page.goto('/')

  await pasteJdAndUpload(page)
  await next(page)
  await page.getByRole('button', { name: '분석 시작하기' }).click()

  await expect(page.getByText('76점').filter({ visible: true })).toBeVisible()
  await page.getByRole('tab', { name: /조건·기술/ }).click()
  await expect(page.getByText('Spring Boot 관련 표현이 JD와 겹칩니다.')).toBeVisible()
  await expect(page.getByRole('heading', { name: '누락 키워드' })).toBeVisible()
  await expect(page.getByText('Kubernetes', { exact: true })).toHaveCount(1)
  await expect(page.getByRole('heading', { name: /ATS|키워드 분석/ })).toHaveCount(0)
  const popup = await openSentenceWindow(page)
  await expect(popup.getByText('Spring Boot REST API를 설계하고 테스트 자동화로 안정성을 높였습니다.')).toBeVisible()
  await expect(page.getByRole('region', { name: '한눈에 보기' })).toBeVisible()
})

test('TC-05·10·11 데스크톱 세 단계의 입력 보존, 키보드 포커스와 대비를 확인한다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockFixtureFlow(page)
  await page.goto('/')
  const stepper = page.getByRole('navigation', { name: '분석 단계' })
  const currentStep = stepper.locator('[aria-current="step"]')
  const nextButton = page.getByRole('button', { name: '다음' })
  await expect(currentStep).toContainText('공고')
  await expect(stepper.getByRole('listitem')).toHaveCount(3)
  await expect(nextButton).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: '분석 시작하기' })).toHaveCount(0)

  // JD 없이 다음 → 1단계에 머물며 오류 표시
  await nextButton.click()
  await expect(page.getByRole('alert')).toContainText('JD')
  await expect(currentStep).toContainText('공고')

  await page.getByRole('tab', { name: '공고 링크' }).press('ArrowRight')
  await expect(page.getByRole('tab', { name: '직접 붙여넣기' })).toBeFocused()
  await page.getByLabel('공고 내용').fill(jdText)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expectFixedInputNavigation(page)
  await nextButton.press('Enter')
  await expect(currentStep).toContainText('이력서')
  await expect(page.getByRole('heading', { name: '내 이력서' })).toBeFocused()

  await expect(nextButton).toBeDisabled()
  await expect(page.getByText('이력서 파일을 올리거나 내용을 입력해 주세요.')).toBeVisible()
  await page.getByRole('tab', { name: '파일 올리기' }).focus()
  await page.keyboard.press('Tab')
  await expect(page.locator('#resume-file')).toBeFocused()
  await expect(page.locator('.file-select-button')).toHaveCSS('outline-style', 'solid')
  await page.locator('#resume-file').setInputFiles(fixturePdf)
  await expect(page.getByText('읽은 분량 86자')).toBeVisible()
  await expect(page.getByText(/서버에 저장하지 않아요/)).toBeVisible()
  await expect(nextButton).toBeEnabled()
  await expect(nextButton).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('checkbox')).toHaveCount(0)

  await page.getByRole('button', { name: '이전' }).press('Enter')
  await expect(page.getByLabel('공고 내용')).toHaveValue(jdText)
  await expect(page.getByRole('heading', { name: '지원할 공고' })).toBeFocused()
  await stepper.getByRole('button', { name: /이력서/ }).press('Enter')
  await expect(page.getByRole('heading', { name: '내 이력서' })).toBeFocused()
  await expect(page.getByRole('region', { name: '내 이력서' }).getByText('resume-fixture.pdf')).toBeVisible()
  await nextButton.press('Enter')
  await expect(currentStep).toContainText('분석 옵션')
  await expect(page.getByRole('heading', { name: '무엇을 받아 볼까요' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('checkbox', { name: '면접 예상 질문' })).toBeFocused()
  await page.keyboard.press('Space')
  await expect(page.getByRole('checkbox', { name: '면접 예상 질문' })).toBeChecked()
  const start = page.getByRole('button', { name: '분석 시작하기' })
  await expect(start).toBeEnabled()
  const contrast = await start.evaluate((element) => {
    const style = getComputedStyle(element)
    const luminance = (color: string) => (color.match(/\d+/g) ?? []).slice(0, 3)
      .map(Number).map((channel) => channel / 255)
      .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
      .reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0)
    const values = [luminance(style.color), luminance(style.backgroundColor)]
    return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05)
  })
  expect(contrast).toBeGreaterThanOrEqual(4.5)
  const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth }))
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport)
})

async function expectFixedInputNavigation(page: Page) {
  // A user can resize the JD textarea past the available space.
  await page.getByLabel('공고 내용').evaluate((textarea) => { textarea.style.height = '850px' })
  const footer = page.getByRole('group', { name: '단계 이동' })
  const header = page.getByRole('banner')
  const footerTop = (await footer.boundingBox())?.y
  const headerTop = (await header.boundingBox())?.y
  expect(await page.locator('.start-layout').evaluate((element) => {
    element.scrollTop = element.scrollHeight
    return element.scrollTop
  })).toBeGreaterThan(0)
  expect((await footer.boundingBox())?.y).toBe(footerTop)
  expect((await header.boundingBox())?.y).toBe(headerTop)
  await expect(footer).toBeInViewport({ ratio: 1 })
}

test.describe('분석 한도 안내', () => {
  test.use({ timezoneId: 'America/Los_Angeles' })

  test('AC-01 TC-02 브라우저 시간대와 무관하게 서울 자정과 서버 한도를 표시한다', async ({ page }) => {
    await mockFixtureFlow(page)
    await page.route('**/api/analysis', (route) => route.fulfill({
      status: 429,
      json: { success: false, data: null, error: {
        code: 'AI_QUOTA_EXCEEDED', message: '오늘 사용할 수 있는 AI 분석 횟수를 초과했습니다.',
        metadata: { quotaType: 'ANALYSIS', limit: 5, remaining: 0, resetAt: '2026-12-13T00:00:00+09:00' },
      } },
    }))
    await page.goto('/')
    await page.getByRole('tab', { name: '직접 붙여넣기' }).click()
    await page.getByLabel('공고 내용').fill(jdText)
    await next(page)
    await page.locator('#resume-file').setInputFiles(fixturePdf)
    await next(page)
    await page.getByRole('button', { name: '분석 시작하기' }).click()

    const notice = page.getByText(/오늘 분석 한도를 모두 썼어요/)
    await expect(notice).toContainText('남은 횟수 0/5회')
    await expect(notice).toContainText('2026. 12. 13. 오전 12:00 (한국 시간)')
  })
})

for (const viewport of [{ width: 375, height: 667 }, { width: 390, height: 844 }]) {
  test(`TC-10 모바일 ${viewport.width}px에서 W3 본문만 스크롤하고 결과까지 진행한다`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await mockFixtureFlow(page)
    await page.goto('/')

    const noOverflow = async () => {
      const size = await page.evaluate(() => {
        const root = document.documentElement
        return { width: root.scrollWidth, height: root.scrollHeight, viewportWidth: root.clientWidth, viewportHeight: root.clientHeight }
      })
      expect(size.width).toBeLessThanOrEqual(size.viewportWidth)
      expect(size.height).toBeLessThanOrEqual(size.viewportHeight)
    }
    const currentStep = page.getByRole('navigation', { name: '분석 단계' }).locator('[aria-current="step"]')
    await expect(currentStep).toContainText('공고')
    await noOverflow()
    await next(page)
    await expect(page.getByRole('alert')).toBeVisible()
    await page.getByRole('tab', { name: '직접 붙여넣기' }).click()
    await page.getByLabel('공고 내용').fill(jdText)
    await expectFixedInputNavigation(page)
    await next(page)
    await page.locator('#resume-file').setInputFiles(fixturePdf)
    await expect(currentStep).toContainText('이력서')
    await expect(page.getByRole('heading', { name: '분석할 내용' })).toBeVisible()
    await noOverflow()
    await next(page)
    await expect(currentStep).toContainText('분석 옵션')
    await noOverflow()
    await page.getByRole('button', { name: '분석 시작하기' }).click()

    await page.getByRole('tab', { name: /조건·기술/ }).click()
    await expect(page.getByText('76점').filter({ visible: true })).toBeVisible()
    await expect(page.getByRole('region', { name: '분석 점수 요약' })).toBeVisible()
    const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth }))
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport)
  })
}

for (const missingKeywords of [['Kubernetes'], []]) {
  test(`결과·Markdown·인쇄에 누락 키워드를 한 곳에 표시한다 (${missingKeywords.length}건)`, async ({ page }) => {
    const hasSections = missingKeywords.length > 0
    await mockFixtureFlow(page, missingKeywords, hasSections ? { jdSections } : undefined)
    await page.goto('/')
    await pasteJdAndUpload(page)
    await next(page)
    await page.getByRole('button', { name: '분석 시작하기' }).click()

    const result = page.getByRole('region', { name: '분석 결과' })
    const missing = missingKeywords[0] ?? '누락 키워드가 없습니다.'
    const duties = result.getByRole('tabpanel', { name: /주요업무/ })
    if (hasSections) await expect(duties.getByText('운영 지표 개선', { exact: true })).toBeVisible()
    else await expect(duties.getByText('표시할 주요업무가 없어요.')).toBeVisible()
    await result.getByRole('tab', { name: /조건·기술/ }).click()
    await expect(result.getByRole('heading', { name: '누락 키워드' })).toHaveCount(1)
    await expect(result.getByText(missing, { exact: true })).toBeVisible()
    await expect(result.getByRole('button', { name: '문장 첨삭 보기' })).toBeVisible()
    await expect(result.getByRole('heading', { name: /ATS|키워드 분석/ })).toHaveCount(0)
    await expect(result).not.toContainText(qualityText)
    if (hasSections) {
      await expect(result.getByText('공고에 없음', { exact: true })).toBeVisible()
      await expect(result.getByRole('heading', { name: '우대사항' })).toHaveCount(0)
    }

    const popup = await openSentenceWindow(page)
    const popupClosed = popup.waitForEvent('close')
    await popup.getByRole('button', { name: '창 닫기' }).click()
    await popupClosed
    const downloadEvent = page.waitForEvent('download')
    await result.getByRole('button', { name: '내보내기' }).click()
    const download = await downloadEvent
    const markdown = await readFile(await download.path(), 'utf8')
    expect(markdown).toContain('## JD 적합도 점수: 76점')
    expect(markdown.match(/### 누락 키워드/g)).toHaveLength(1)
    expect(markdown).toContain(missing)
    expect(markdown).toContain('## 문장 첨삭')
    expect(markdown).not.toMatch(/ATS|## 키워드 분석/)
    expect(markdown).not.toMatch(qualityText)
    if (hasSections) {
      expect(markdown).toContain('### 자격요건(필수)\n- Java 개발 경험')
      expect(markdown).toContain('### 기술 스택\n- PostgreSQL')
      expect(markdown).toContain('- 경력 조건: 3~5년')
      expect(markdown).toContain('- 마감일: 상시채용')
    } else {
      expect(markdown).not.toContain('### 기본 조건')
    }

    const progress = result.locator('.analysis-progress')
    await expect(progress).toBeHidden()
    await page.emulateMedia({ media: 'print' })
    await expect(result.getByRole('heading', { name: '누락 키워드' })).toHaveCount(1)
    await expect(result.getByText(missing, { exact: true })).toBeVisible()
    await expect(result.getByRole('heading', { name: '문장 첨삭' })).toBeVisible()
    await expect(result.getByRole('heading', { name: /ATS|키워드 분석/ })).toHaveCount(0)
    await expect(result).not.toContainText(qualityText)
    await expect(progress).toBeHidden()
    if (hasSections) await expect(result.getByText('운영 지표 개선', { exact: true })).toBeVisible()
  })
}

for (const historyResult of [false, true]) {
  test(`TC-08·TC-13 항목 판정과 경력 경고를 화면·Markdown·인쇄에 표시한다 (${historyResult ? '이력' : '현재 결과'})`, async ({ page }) => {
    const jdWithAssessments = {
      ...jdSections,
      responsibilities: assessments.responsibilities.map(({ item }) => item),
      preferred: assessments.preferred.map(({ item }) => item),
    }
    const warning = historyResult
      ? '이력서에서 확인한 경력이 공고의 최대 경력 3년을 초과합니다.'
      : '이력서에서 확인한 경력이 공고의 최소 경력 2년에 미달합니다.'
    const match = {
      ...assessments,
      jdSections: jdWithAssessments,
      requirements: [{ item: 'Java 개발 경험', status: 'MET', evidence: ['Java로 API를 개발했습니다.'] }],
      experience: {
        resumeMonths: historyResult ? 48 : 12,
        requiredMinYears: 2, requiredMaxYears: 3,
        status: historyResult ? 'ABOVE' : 'BELOW', warning,
      },
      techStack: { matched: ['Java'], similar: [{ jd: 'JPA', resume: 'MyBatis' }], missing: ['Kafka'] },
    } satisfies Partial<MatchPreviewResult>
    await mockFixtureFlow(page, undefined, match)
    const history = { id: 'history-match', status: 'SUCCEEDED', createdAt: '2026-07-19T12:00:00Z', jdLabel: '판정이 있는 공고' }
    if (historyResult) {
      await page.route('**/api/analysis-histories', (route) => route.fulfill({ json: { success: true, data: [history] } }))
      await page.route('**/api/analysis-histories/history-match', (route) => route.fulfill({
        json: { success: true, data: {
          ...history,
          input: { jdInputType: 'TEXT', jdText },
          result: { match: { matchingScore: 76, summary: '저장된 분석 요약', ...match } },
        } },
      }))
    }

    await page.goto('/')
    if (historyResult) {
      await page.getByRole('button', { name: '분석 기록' }).click()
      await page.getByRole('button', { name: /판정이 있는 공고/ }).click()
    } else {
      await pasteJdAndUpload(page)
      await next(page)
      await page.getByRole('button', { name: '분석 시작하기' }).click()
    }

    const result = page.getByRole('region', { name: historyResult ? '분석 이력 상세' : '분석 결과' })
    await expect(result.getByText('76점').filter({ visible: true })).toBeVisible()
    await expect(result.getByText(assessments.headline)).toBeVisible()
    await expect(result.getByRole('heading', { name: '주요업무' })).toHaveCount(1)
    await expect(result.getByText('REST API를 운영했습니다.')).toBeVisible()
    await expect(result.getByText('운영 기간을 적어 보세요.')).toBeVisible()
    await expect(result).not.toContainText(/합격 가능성/)
    const warningStatus = result.getByRole('status').filter({ hasText: warning })
    await expect(warningStatus).toBeVisible()
    if (historyResult) {
      for (const label of ['해 봤음', '비슷함', '근거 없음', '있음', '일부', '없음', '충족']) {
        await expect(result.getByText(`(${label})`, { exact: true })).toBeVisible()
      }
      for (const label of ['일치', '비슷함', '없음']) {
        await expect(result.getByRole('heading', { name: label, exact: true })).toBeVisible()
      }
    } else {
      await expect(result.getByRole('heading', { level: 1, name: assessments.headline })).toBeVisible()
      await expect(warningStatus.getByText('확인 필요')).toBeVisible()
      const duties = result.getByRole('tabpanel', { name: /주요업무/ })
      for (const label of ['해 봤음', '비슷함', '근거 없음', '이력서에서 찾지 못했어요']) {
        await expect(duties.getByText(label, { exact: true })).toBeVisible()
      }
      await result.getByRole('tab', { name: /우대사항/ }).click()
      const preferred = result.getByRole('tabpanel', { name: /우대사항/ })
      for (const label of ['갖춤', '비슷함', '근거 없음', '테스트를 자동화했습니다.']) {
        await expect(preferred.getByText(label, { exact: true })).toBeVisible()
      }
      await result.getByRole('tab', { name: /조건·기술/ }).click()
      await expect(result.getByText('충족', { exact: true })).toBeVisible()
      await expect(result.getByText('1개 중 1개 충족')).toBeVisible()
      await expect(result.locator('.result-tech dt')).toHaveText(['일치', '비슷함', '없음'])
    }
    await expect(result.getByText('Java로 API를 개발했습니다.')).toBeVisible()
    await expect(result.getByText('JPA ↔ MyBatis')).toBeVisible()

    const downloadEvent = page.waitForEvent('download')
    await result.getByRole('button', { name: '내보내기' }).click()
    const markdown = await readFile(await (await downloadEvent).path(), 'utf8')
    expect(markdown).toContain(assessments.headline)
    expect(markdown).toContain('- API 운영 (해 봤음)\n  > REST API를 운영했습니다.\n  - 운영 기간을 적어 보세요.')
    expect(markdown).toContain('### 우대사항\n- 테스트 자동화 (있음)\n  > 테스트를 자동화했습니다.')
    expect(markdown).toContain(warning)
    expect(markdown).toContain('- Java 개발 경험 (충족)\n  > Java로 API를 개발했습니다.')
    expect(markdown).toContain('#### 일치\n- Java\n\n#### 비슷함\n- JPA ↔ MyBatis\n\n#### 없음\n- Kafka')
    expect(markdown).not.toMatch(/합격 가능성|%/)

    await page.emulateMedia({ media: 'print' })
    await expect(result.getByText(assessments.headline)).toBeVisible()
    await expect(result.getByText('REST API를 운영했습니다.')).toBeVisible()
    await expect(result.getByText('운영 기간을 적어 보세요.')).toBeVisible()
    const preferred = historyResult ? result : result.getByRole('tabpanel', { name: /우대사항/ })
    await expect(preferred.getByText(historyResult ? '(일부)' : '비슷함', { exact: true })).toBeVisible()
    await expect(warningStatus).toBeVisible()
    await expect(result.getByText(historyResult ? '(충족)' : '충족', { exact: true })).toBeVisible()
    await expect(result.getByText('JPA ↔ MyBatis')).toBeVisible()
  })
}

test('TC-13 경력을 판단할 수 없으면 경고 없이 결과와 인쇄에 상태를 표시한다', async ({ page }) => {
  await mockFixtureFlow(page, undefined, {
    experience: { resumeMonths: null, requiredMinYears: 2, requiredMaxYears: null, status: 'UNKNOWN', warning: null },
  })
  await page.goto('/')
  await pasteJdAndUpload(page)
  await next(page)
  await page.getByRole('button', { name: '분석 시작하기' }).click()

  const result = page.getByRole('region', { name: '분석 결과' })
  await result.getByRole('tab', { name: /조건·기술/ }).click()
  await expect(result.getByText('경력 조건 판단 불가')).toBeVisible()
  await expect(result).not.toContainText(/경력이 공고의.*(?:미달|초과)/)
  await page.emulateMedia({ media: 'print' })
  await expect(result.getByText('경력 조건 판단 불가')).toBeVisible()
})

test.describe('면접 일일 한도', () => {
  test.use({ timezoneId: 'America/Los_Angeles' })

  test('AC-02 TC-04 자동·직접 질문 생성과 답변 피드백의 초과 안내를 제자리에서 표시한다', async ({ page }) => {
    const quota = { success: false, error: {
      code: 'AI_QUOTA_EXCEEDED', message: '공통 한도 오류',
      metadata: { quotaType: 'INTERVIEW', limit: 30, remaining: 0, resetAt: '2026-12-13T00:00:00+09:00' },
    } }
    await mockFixtureFlow(page)
    let deniedPreviews = 0
    await page.route('**/api/interview/preview', (route) => {
      if (deniedPreviews++ < 2) return route.fulfill({ status: 429, json: quota })
      return route.fallback()
    })
    await page.route('**/api/interview/feedback', (route) => route.fulfill({ status: 429, json: quota }))
    await page.goto('/')
    await pasteJdAndUpload(page, fixtureDocx)
    await next(page)
    await page.getByRole('checkbox', { name: '면접 예상 질문' }).check()
    await page.getByRole('button', { name: '분석 시작하기' }).click()
    await page.getByRole('button', { name: '면접 예상 질문' }).click()
    const dialog = page.getByRole('dialog', { name: '면접 예상 질문' })
    await expect(dialog.getByRole('alert')).toHaveText(/오늘 면접 한도를 모두 썼어요.*0\/30회.*2026\. 12\. 13\. 오전 12:00 \(한국 시간\)/)
    await page.keyboard.press('Escape')
    await expect(page.getByText('76점').filter({ visible: true })).toBeVisible()

    await page.getByRole('button', { name: '모의 면접' }).click()
    const generate = page.getByRole('button', { name: '면접 질문 생성' })
    await generate.click()
    await expect(page.getByRole('alert')).toContainText('남은 횟수 0/30회')
    await generate.click()
    const workspace = page.getByRole('region', { name: '모의 면접 화면' })
    const answer = workspace.getByRole('textbox', { name: '내 답변' })
    await answer.fill('REST API를 설계하고 테스트를 자동화했습니다.')
    await workspace.getByRole('button', { name: '피드백 받기' }).click()
    await expect(workspace.getByRole('alert')).toContainText('오늘 면접 한도를 모두 썼어요.')
    await expect(answer).toHaveValue('REST API를 설계하고 테스트를 자동화했습니다.')
    await expect(workspace.getByRole('heading', { name: 'Spring Boot API 설계 경험을 설명해 주세요.' })).toBeVisible()
  })
})

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }, { width: 375, height: 667 }]) {
  test(`TC-06·10·11 W4 ${viewport.width}px에서 탭만 스크롤하고 키보드로 이동한다`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const warning = '이력서에서 확인한 경력이 공고의 최대 경력 3년을 초과합니다.'
    await mockFixtureFlow(page, undefined, {
      ...assessments,
      experience: { resumeMonths: 48, requiredMinYears: 2, requiredMaxYears: 3, status: 'ABOVE', warning },
      responsibilities: Array.from({ length: 10 }, (_, index) => ({
        ...assessments.responsibilities[index % 3],
        item: `업무 ${index + 1} ${'배포 시스템 운영과 지표 분석을 담당합니다. '.repeat(4)}`,
      })),
      headline: '주요업무 10개 중 4개는 이미 해 본 일이에요',
    })
    await mockJdFetchSuccess(page, true)
    await page.goto('/')
    await page.getByLabel('공고 주소').fill('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1')
    await page.getByRole('button', { name: '불러오기' }).click()
    await expect(page.getByRole('tabpanel').getByText('백엔드 엔지니어 채용')).toBeVisible()
    await next(page)
    await page.locator('#resume-file').setInputFiles(fixturePdf)
    await next(page)
    await page.getByRole('button', { name: '분석 시작하기' }).click()

    const result = page.getByRole('region', { name: '분석 결과' })
    const title = result.getByRole('heading', { level: 1, name: '주요업무 10개 중 4개는 이미 해 본 일이에요' })
    await expect(title).toBeVisible()
    await expect(result).not.toContainText(/백엔드 엔지니어 채용|사람인|합격 가능성|채용 확률/)
    const tabs = result.getByRole('tablist')
    const actions = result.getByRole('region', { name: '다음 할 일' })
    const header = page.getByRole('banner')
    const fixed = [header, title, tabs, actions]
    const before = await Promise.all(fixed.map((element) => element.boundingBox()))
    await expect(actions).toBeInViewport({ ratio: 1 })
    const scroll = result.locator('.result-page__scroll')
    const overflow = await scroll.evaluate((element) => {
      element.scrollTop = element.scrollHeight
      const root = document.documentElement
      return {
        scrolled: element.scrollTop,
        width: root.scrollWidth - root.clientWidth,
        height: root.scrollHeight - root.clientHeight,
        tabWidth: element.scrollWidth - element.clientWidth,
        windowY: window.scrollY,
      }
    })
    expect(overflow).toMatchObject({ width: 0, height: 0, tabWidth: 0, windowY: 0 })
    expect(overflow.scrolled).toBeGreaterThan(0)
    expect(await Promise.all(fixed.map((element) => element.boundingBox()))).toEqual(before)

    const duties = tabs.getByRole('tab', { name: /주요업무/ })
    const preferred = tabs.getByRole('tab', { name: /우대사항/ })
    const conditions = tabs.getByRole('tab', { name: /조건·기술/ })
    await expect(duties).toHaveAccessibleName(viewport.width < 640 ? '주요업무 10개 중 4개' : '주요업무 4/10')
    await duties.focus()
    await page.keyboard.press('ArrowRight')
    await expect(preferred).toBeFocused()
    await expect(preferred).toHaveAttribute('aria-selected', 'true')
    await expect(result.getByRole('tabpanel')).toHaveAccessibleName(/우대사항/)
    expect(await scroll.evaluate((element) => element.scrollTop)).toBe(0)
    expect(await preferred.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('solid')
    for (const chip of await result.getByRole('tabpanel').locator('.result-chip').all()) {
      const ratio = await chip.evaluate((element) => {
        const context = document.createElement('canvas').getContext('2d')!
        const luminance = (color: string) => {
          context.fillStyle = color
          context.fillRect(0, 0, 1, 1)
          const channels = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map((channel) => {
            const srgb = channel / 255
            return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
          })
          return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
        }
        const style = getComputedStyle(element)
        const text = luminance(style.color)
        const background = luminance(style.backgroundColor)
        return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05)
      })
      expect(ratio).toBeGreaterThanOrEqual(4.5)
    }
    await page.keyboard.press('End')
    await expect(conditions).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(result.getByRole('tabpanel', { name: /조건·기술/ })).toBeFocused()
    await expect(result.getByText('76점').filter({ visible: true })).toBeVisible()
    await conditions.focus()
    await page.keyboard.press('ArrowRight')
    await expect(duties).toBeFocused()
  })
}

test('TC-06 적합도 부분 실패에서 문장 첨삭을 보고 Markdown과 인쇄를 사용한다', async ({ page }) => {
  await mockFixtureFlow(page, undefined, null)
  await page.goto('/')
  await pasteJdAndUpload(page)
  await next(page)
  await page.getByRole('button', { name: '분석 시작하기' }).click()

  const result = page.getByRole('region', { name: '분석 결과' })
  await expect(result.getByRole('heading', { name: '분석을 완료하지 못했습니다' })).toBeVisible()
  const popup = await openSentenceWindow(page)
  await expect(popup.getByText(/테스트 자동화로 안정성을 높였습니다/)).toBeVisible()
  const closed = popup.waitForEvent('close')
  await popup.getByRole('button', { name: '창 닫기' }).click()
  await closed
  await expect(result.getByRole('alert')).toContainText('공고 분석 요청 시간이 초과됐어요.')
  const sentence = result.getByRole('region', { name: '문장 첨삭' })
  const downloadEvent = page.waitForEvent('download')
  await result.getByRole('button', { name: '내보내기' }).click()
  const markdown = await readFile(await (await downloadEvent).path(), 'utf8')
  expect(markdown).toContain('## 문장 첨삭')
  expect(markdown).not.toContain('## JD 적합도 점수')
  await page.evaluate(() => { window.print = () => { document.body.dataset.printRequested = 'true' } })
  await result.getByRole('button', { name: '인쇄' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-print-requested', 'true')
  await page.emulateMedia({ media: 'print' })
  await expect(sentence.getByText(/테스트 자동화로 안정성을 높였습니다/)).toBeVisible()
})

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }, { width: 375, height: 667 }]) {
  test(`TC-07·10·11·13 W5 ${viewport.width}×${viewport.height} 문장 수와 관계없이 패널을 고정한다`, async ({ page, context }) => {
    await page.setViewportSize(viewport)
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const phone = viewport.width < 640
    let firstHeights: number[] | undefined
    for (const count of [3, 20]) {
      const edits = Array.from({ length: count }, (_, index) => ({
        original: `작업 ${index + 1}을 완료했습니다.`,
        improved: `서비스 작업 ${index + 1}을 완료했습니다.`,
        reason: '작업 대상을 명확히 했어요. ' + '기존 업무의 맥락을 설명합니다. '.repeat(20),
        responsibility: index % 2 === 0 ? '서비스 운영' : '배포',
      }))
      const resumeText = [...edits.map((edit) => edit.original), '서비스 운영 기록을 정리했습니다.\n'.repeat(80)].join('\n\n')
      await mockFixtureFlow(page, undefined, undefined, { resumeText, edits })
      await page.goto('/')
      await pasteJdAndUpload(page)
      await next(page)
      await page.getByRole('button', { name: '분석 시작하기' }).click()

      const popup = await openSentenceWindow(page)
      await popup.setViewportSize(viewport)
      await expect(popup).toHaveURL(/\/analysis\/sentence$/)
      await expect(popup.getByText('채용 공고 · resume-fixture.pdf')).toBeVisible()
      const editor = popup.getByRole('tabpanel', { name: '문장 카드' })
      const content = editor.getByLabel('첨삭 내용')
      const heights = [(await editor.boundingBox())!.height, (await content.boundingBox())!.height]
      firstHeights ??= heights
      expect(heights).toEqual(firstHeights)

      const original = popup.getByRole('tabpanel', { name: '내 이력서' })
      if (phone) {
        await popup.getByRole('tab', { name: '문장 카드' }).focus()
        await popup.keyboard.press('ArrowRight')
        await expect(popup.getByRole('tab', { name: '내 이력서' })).toBeFocused()
      }
      await expect(original.locator('mark').first()).toHaveText(edits[0].original)
      const originalText = original.locator('.sentence-resume__text')
      await originalText.evaluate((element) => { element.scrollTop = element.scrollHeight })
      expect(await originalText.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
      await original.getByRole('button', { name: '1번 카드로 이동' }).click()
      await expect(editor.getByRole('heading', { name: `고칠 문장 ${count}개 중 1번` })).toBeFocused()

      const footer = editor.locator('footer')
      const footerTop = (await footer.boundingBox())!.y
      const headerTop = (await popup.locator('header').boundingBox())!.y
      await content.evaluate((element) => { element.scrollTop = element.scrollHeight })
      expect((await footer.boundingBox())!.y).toBe(footerTop)
      expect((await popup.locator('header').boundingBox())!.y).toBe(headerTop)
      expect(await popup.evaluate(() => ({
        x: document.documentElement.scrollWidth - innerWidth,
        y: document.documentElement.scrollHeight - innerHeight,
      }))).toEqual({ x: 0, y: 0 })

      const contrast = await editor.locator('.sentence-editor__chip').evaluate((chip) => {
        function luminance(color: string) {
          const rgb = color.match(/[\d.]+/g)!.slice(0, 3).map((value) => Number(value) / 255)
          return rgb.reduce((sum, value, index) => sum + [0.2126, 0.7152, 0.0722][index]
            * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4), 0)
        }
        const style = getComputedStyle(chip)
        const colors = [luminance(style.color), luminance(style.backgroundColor)]
        return (Math.max(...colors) + 0.05) / (Math.min(...colors) + 0.05)
      })
      expect(contrast).toBeGreaterThanOrEqual(4.5)

      await editor.getByRole('button', { name: `배포 ${Math.floor(count / 2)}` }).click()
      await expect(editor.getByText('주요업무 · 배포')).toBeVisible()
      await editor.getByRole('button', { name: `전체 ${count}` }).click()
      await editor.getByRole('button', { name: `${count}번 문장`, exact: true }).press('Enter')
      await expect(editor.getByRole('button', { name: '다음 문장' })).toBeDisabled()
      await editor.getByRole('button', { name: '이전 문장' }).press('Enter')
      await editor.getByRole('button', { name: '건너뛰기' }).click()
      await expect(editor.getByRole('heading', { name: `고칠 문장 ${count}개 중 ${count}번` })).toBeVisible()
      await editor.getByRole('button', { name: '복사', exact: true }).click()
      await expect(popup.getByRole('status')).toHaveText('문장을 복사했어요.')
      expect(await popup.evaluate(() => navigator.clipboard.readText())).toBe(edits.at(-1)?.improved)
      await editor.getByRole('button', { name: '이 문장 반영' }).click()
      if (phone) await popup.getByRole('tab', { name: '고친 이력서' }).click()
      else await popup.getByRole('button', { name: '고친 이력서 보기' }).click()
      await expect(popup.getByRole('tabpanel', { name: '고친 이력서' })).toContainText(edits.at(-1)!.improved)
      await popup.getByRole('button', { name: '이력서 전체 복사' }).click()
      await expect(popup.getByRole('status')).toHaveText('이력서 전체를 복사했어요.')
      expect(await popup.evaluate(() => navigator.clipboard.readText())).toBe(resumeText.replace(edits.at(-1)!.original, edits.at(-1)!.improved))

      for (const windowPage of [page, popup]) {
        expect(await windowPage.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } })))
          .toEqual({ local: {}, session: {} })
      }
      const closed = popup.waitForEvent('close')
      await popup.getByRole('button', { name: '창 닫기' }).click()
      await closed
    }
  })
}

test('TC-07·13 W5 주소를 직접 열면 API 호출 없이 결과 화면으로 안내한다', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url())
  })
  await page.goto('/analysis/sentence')
  await expect(page.getByRole('status')).toHaveText('분석 결과 화면에서 문장 첨삭을 다시 열어 주세요.')
  expect(requests).toEqual([])
})

test('이전 분석의 상세와 Markdown에 AI 품질 점수를 표시하지 않는다', async ({ page }) => {
  await mockFixtureFlow(page)
  const history = {
    id: 'history-1', status: 'SUCCEEDED', createdAt: '2026-07-19T12:00:00Z',
    jdLabel: '이전 채용 공고', jdSourceUrl: null, summary: '저장된 분석 요약',
  }
  await page.route('**/api/analysis-histories', (route) => route.fulfill({
    json: { success: true, data: [history] },
  }))
  await page.route('**/api/analysis-histories/history-1', (route) => route.fulfill({
    json: {
      success: true,
      data: {
        ...history,
        input: { jdInputType: 'TEXT', jdText, sourceUrl: null, sourceSite: null, fetchMode: null },
        result: {
          diagnosis: null,
          match: { matchingScore: 79, summary: history.summary },
          analysisQuality,
        },
        failure: null,
        feedback: null,
      },
    },
  }))

  await page.goto('/')
  await page.getByRole('button', { name: '분석 기록' }).click()
  await page.getByRole('button', { name: /이전 채용 공고/ }).click()
  const detail = page.getByRole('region', { name: '분석 이력 상세' })
  await expect(detail.getByRole('heading', { name: 'JD 적합도' })).toBeVisible()
  await expect(detail.getByText('79점')).toBeVisible()
  await expect(detail).not.toContainText(qualityText)

  const downloadEvent = page.waitForEvent('download')
  await detail.getByRole('button', { name: '내보내기' }).click()
  const download = await downloadEvent
  const markdown = await readFile(await download.path(), 'utf8')
  expect(markdown).toContain('## JD 적합도 점수: 79점')
  expect(markdown).not.toMatch(qualityText)
  expect(markdown).not.toContain('### 기본 조건')
  await page.emulateMedia({ media: 'print' })
  await expect(detail.getByText('79점')).toBeVisible()
  await expect(detail.getByRole('heading', { name: '기본 조건' })).toHaveCount(0)
})

test('이미지 PDF에서 경고를 표시하고 정상 파일로 교체하면 분석한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await page.goto('/')
  await pasteJdAndUpload(page, imageOnlyPdf)

  const fileInput = page.getByLabel('파일 고르기')
  const nextButton = page.getByRole('button', { name: '다음' })
  await expect(page.getByText(shortResumeWarning)).toBeVisible()
  await expect(fileInput).toHaveAccessibleDescription(shortResumeWarning)
  await expect(nextButton).toBeDisabled()

  await fileInput.setInputFiles(fixturePdf)
  await expect(nextButton).toBeEnabled()
  await expect(page.getByText(shortResumeWarning)).toHaveCount(0)
  await nextButton.click()
  await page.getByRole('button', { name: '분석 시작하기' }).click()
  await expect(page.getByText('76점').filter({ visible: true })).toBeVisible()
  await openSentenceWindow(page)
})

test('본문이 짧은 DOCX에서 경고를 표시하고 텍스트로 바꾸면 분석한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await page.goto('/')
  await pasteJdAndUpload(page, shortDocx)

  const nextButton = page.getByRole('button', { name: '다음' })
  await expect(page.getByText(shortResumeWarning)).toBeVisible()
  await expect(nextButton).toBeDisabled()

  await page.getByRole('tab', { name: '직접 붙여넣기' }).click()
  await page.getByLabel('이력서 내용').fill('Spring Boot 기반 REST API를 설계·운영했고 테스트 자동화와 배포 파이프라인 개선 경험이 있습니다.')
  await expect(page.getByText(shortResumeWarning)).toHaveCount(0)
  await nextButton.click()
  await page.getByRole('button', { name: '분석 시작하기' }).click()
  await expect(page.getByText('76점').filter({ visible: true })).toBeVisible()
  await openSentenceWindow(page)
})

test('짧은 JD에서는 분석 시작 전 업로드와 매칭 요청을 차단한다', async ({ page }) => {
  let analysisRequests = 0
  await mockFixtureFlow(page)
  await page.route('**/api/analysis', async (route) => {
    analysisRequests += 1
    await route.abort()
  })
  await page.goto('/')

  await page.getByRole('tab', { name: '직접 붙여넣기' }).click()
  await page.getByLabel('공고 내용').fill('짧은 JD')
  await next(page)

  await expect(page.getByRole('alert')).toHaveText('JD 내용이 너무 짧습니다. 핵심 자격요건이 드러나도록 더 입력해주세요.')
  await expect(page.locator('#resume-file')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '분석 시작하기' })).toHaveCount(0)
  expect(analysisRequests).toBe(0)
})

test('분석 후 모의 면접 목적지에서 질문을 생성한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await page.goto('/')

  await pasteJdAndUpload(page, fixtureDocx)
  await next(page)
  await page.getByRole('button', { name: '분석 시작하기' }).click()
  await expect(page.getByText('76점').filter({ visible: true })).toBeVisible()

  await page.getByRole('button', { name: '모의 면접' }).click()
  await page.getByLabel('대상 직무').fill('백엔드 개발자')
  await page.getByRole('button', { name: '면접 질문 생성' }).click()

  await expect(page.getByRole('heading', { name: 'Spring Boot API 설계 경험을 설명해 주세요.' })).toBeVisible()
  await page.getByRole('button', { name: '질문 목록' }).click()
  await expect(
    page.getByText('기술 질문은 의사결정 근거와 검증 방법 중심으로 답변하세요.'),
  ).toBeVisible()
})

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }, { width: 375, height: 667 }]) {
  test(`TC-08~11·13 예상 질문과 모의 면접 ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await mockFixtureFlow(page, ['Kubernetes'], assessments)
    const questions = [
      { question: '보안 점검을 어떻게 시작하겠어요?', evidence: { type: 'GAP', text: '보안 점검' } },
      { question: 'REST API의 운영 경험을 설명해 주세요.', evidence: { type: 'RESUME', text: 'REST API를 운영했습니다.' } },
      ...Array.from({ length: 10 }, (_, index) => ({ question: `질문 ${index + 3}: 배포 검증 경험을 설명해 주세요.` })),
    ].map((question) => ({ ...question, category: 'technical', keypoints: '상황과 본인의 역할을 구체적으로 말하세요.' }))
    await page.route('**/api/interview/preview', (route) => route.fulfill({ json: {
      success: true, data: { questions, summary: '질문을 만들었어요.', strategy: '구체적인 경험을 설명하세요.' },
    } }))
    await page.route('**/api/interview/feedback', async (route) => {
      expect(route.request().postDataJSON()).toMatchObject({ question: questions[1].question, answer: '운영 지표를 확인했습니다.', jdText })
      await route.fulfill({ json: { success: true, data: { good: '역할을 짚었어요.', add: '어떤 지표였는지 추가해 보세요.', caution: '개인 기여를 구분해 보세요.' } } })
    })

    await page.goto('/')
    const storage = () => page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }])
    const beforeStorage = await storage()
    await pasteJdAndUpload(page)
    await next(page)
    await page.getByRole('button', { name: '분석 시작하기' }).click()
    await page.getByRole('button', { name: '면접 예상 질문' }).click()
    const dialog = page.getByRole('dialog', { name: '면접 예상 질문' })
    const start = dialog.getByRole('button', { name: /번부터 연습 시작$/ })
    const close = dialog.getByRole('button', { name: '닫기', exact: true }).first()
    await expect(start).toBeEnabled()
    await expect(close).toBeFocused()
    const dialogBox = await dialog.boundingBox()
    expect(dialogBox).not.toBeNull()
    if (viewport.width < 640) {
      expect(dialogBox!.y + dialogBox!.height).toBeCloseTo(viewport.height, 0)
      expect(dialogBox!.height).toBeLessThanOrEqual(viewport.height * 0.92 + 1)
    } else {
      expect(dialogBox!.x + dialogBox!.width / 2).toBeCloseTo(viewport.width / 2, 0)
    }
    await page.keyboard.press('Shift+Tab')
    await expect(start).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(close).toBeFocused()
    expect(await close.evaluate((button) => getComputedStyle(button).outlineStyle)).toBe('solid')
    const footerBeforeScroll = await start.boundingBox()
    expect(await dialog.locator('.interview-dialog__body').evaluate((body) => {
      body.scrollTop = body.scrollHeight
      return body.scrollTop
    })).toBeGreaterThan(0)
    expect(await start.boundingBox()).toEqual(footerBeforeScroll)
    await page.keyboard.press('Escape')
    const trigger = page.getByRole('button', { name: '면접 예상 질문 12개' })
    await expect(trigger).toBeFocused()
    await trigger.press('Enter')
    await dialog.getByRole('button', { name: '근거 없음 1' }).click()
    await expect(dialog.getByText('보안 점검', { exact: false }).last()).toBeVisible()
    await dialog.getByRole('button', { name: '이력서에 있음 1' }).click()
    const toggle = dialog.getByRole('button', { name: /REST API의 운영 경험/ })
    await toggle.press('Enter')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(dialog.getByText('상황과 본인의 역할을 구체적으로 말하세요.')).toBeVisible()
    await expect(start).toHaveText('2번부터 연습 시작')
    await start.press('Enter')

    const practice = page.getByRole('region', { name: '모의 면접 화면' })
    await expect(practice.getByRole('heading', { name: questions[1].question })).toBeFocused()
    expect(await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight])).toEqual([0, 0])
    const answer = practice.getByRole('textbox', { name: '내 답변' })
    const send = practice.getByRole('button', { name: '피드백 받기' })
    await answer.fill('가'.repeat(1_001))
    await expect(send).toBeDisabled()
    await answer.fill('운영 지표를 확인했습니다.')
    await send.press('Enter')
    await expect(practice.getByRole('heading', { name: '피드백' })).toBeFocused()
    await expect(practice.getByText('잘한 점')).toBeInViewport({ ratio: 1 })
    await expect(practice.getByText('역할을 짚었어요.')).toBeInViewport({ ratio: 1 })
    await expect(practice.getByText(/1개 답함/)).toBeVisible()
    const contrasts = await practice.locator('.interview-practice__feedback dl > div').evaluateAll((cards) => {
      const luminance = (color: string) => {
        const rgb = color.startsWith('color(srgb')
          ? color.match(/[\d.]+/g)!.slice(0, 3).map(Number)
          : color.match(/[\d.]+/g)!.slice(0, 3).map((value) => Number(value) / 255)
        const linear = rgb.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
        return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
      }
      return cards.map((card) => {
        const style = getComputedStyle(card)
        return (luminance(style.backgroundColor) + 0.05) / (luminance(style.color) + 0.05)
      })
    })
    expect(contrasts).toHaveLength(3)
    for (const contrast of contrasts) expect(contrast).toBeGreaterThanOrEqual(4.5)
    await practice.getByRole('button', { name: '다시 답하기' }).press('Enter')
    await expect(answer).toBeFocused()
    await expect(answer).toHaveValue('운영 지표를 확인했습니다.')
    const listButton = practice.getByRole('button', { name: '질문 목록' })
    await listButton.press('Enter')
    await expect(practice.getByRole('button', { name: /질문 2:.*답변 완료/ })).toBeVisible()
    await practice.getByRole('button', { name: /질문 3:/ }).press('Enter')
    await expect(practice.getByRole('heading', { name: questions[2].question })).toBeFocused()
    await listButton.press('Enter')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Escape')
    await expect(listButton).toBeFocused()
    expect(await storage()).toEqual(beforeStorage)
  })
}

for (const withCounts of [true, false]) {
  test(`TC-05 공고 응답의 개수 지원 여부(${withCounts})와 관계없이 분석으로 이어진다`, async ({ page }) => {
    await mockFixtureFlow(page)
    await mockJdFetchSuccess(page, withCounts)
    const analysisRequests: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/analysis') analysisRequests.push(request.method())
    })
    await page.goto('/')

    await page
      .getByLabel('공고 주소')
      .fill('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1')
    await page.getByRole('button', { name: '불러오기' }).click()
    const posting = page.getByRole('region', { name: '지원할 공고' })
    await expect(posting.getByText('백엔드 엔지니어 채용')).toBeVisible()
    await expect(posting.getByText('사람인', { exact: true })).toBeVisible()
    if (withCounts) {
      for (const label of ['주요업무 2개', '자격요건 1개', '우대사항 0개', '기술 2개']) {
        await expect(posting.getByText(label)).toBeVisible()
      }
    } else {
      await expect(posting.getByText('공고에서 이렇게 나눠 읽었어요')).toHaveCount(0)
    }
    expect(analysisRequests).toEqual([])

    await page.getByRole('tab', { name: '직접 붙여넣기' }).click()
    await expect(page.getByLabel('공고 내용')).toHaveValue(fetchedJdText)

    await next(page)
    await page.locator('#resume-file').setInputFiles(fixturePdf)
    await next(page)
    await page.getByRole('button', { name: '분석 시작하기' }).click()
    await expect(page.getByText('76점').filter({ visible: true })).toBeVisible()
    expect(analysisRequests).toEqual(['POST'])
  })
}

test('JD 링크 실패 후 직접 붙여넣기로 복구한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await mockJdFetchFailure(page)
  await page.goto('/')

  await page
    .getByLabel('공고 주소')
    .fill('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=2')
  await page.getByRole('button', { name: '불러오기' }).click()

  await expect(page.getByRole('alert')).toContainText('붙여넣어')
  await page.getByRole('button', { name: '본문 직접 붙여넣기로 전환' }).click()
  await expect(page.getByRole('tab', { name: '직접 붙여넣기' })).toHaveAttribute('aria-selected', 'true')

  await pasteJdAndUpload(page)
  await next(page)
  await page.getByRole('button', { name: '분석 시작하기' }).click()
  await expect(page.getByText('76점').filter({ visible: true })).toBeVisible()
})

for (const posting of [
  {
    sourceSite: 'saramin', name: '사람인 모바일', sourceLabel: '사람인', fetchMode: 'static-html',
    input: 'https://m.saramin.co.kr/job-search/view?rec_idx=123&utm_source=share',
    desktop: 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123',
  },
  {
    sourceSite: 'jobkorea', name: '잡코리아 모바일', sourceLabel: '잡코리아', fetchMode: 'image-ocr',
    input: 'https://m.jobkorea.co.kr/Recruit/GI_Read/777777',
    desktop: 'https://www.jobkorea.co.kr/Recruit/GI_Read/777777',
  },
  {
    sourceSite: 'jobkorea', name: '잡코리아 앱 공유', sourceLabel: '잡코리아', fetchMode: 'static-html',
    input: '백엔드 개발자 채용 | 잡코리아\nhttps://m.jobkorea.co.kr/info/app_down.asp?Gno=777777&positionId=123456',
    desktop: 'https://www.jobkorea.co.kr/Recruit/GI_Read/777777',
  },
  {
    sourceSite: 'saramin', name: '사람인 단축 링크', sourceLabel: '사람인', fetchMode: 'static-html',
    input: 'http://r.saramin.co.kr/r=123',
    desktop: 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123',
  },
]) {
  test(`AC-06 / TC-09 ${posting.name} 공고의 출처를 표시하고 분석으로 이어간다`, async ({ page }) => {
    await mockFixtureFlow(page)
    await page.route('**/api/jd/fetch', (route) => {
      expect(route.request().postDataJSON()).toEqual({ jdUrl: posting.input })
      return route.fulfill({ json: { success: true, data: {
        jdText: fetchedJdText, title: '모바일 백엔드 공고',
        sourceUrl: posting.desktop, sourceSite: posting.sourceSite, fetchMode: posting.fetchMode,
      } } })
    })
    const historyWrites: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/analysis-histories') && request.method() === 'POST') {
        historyWrites.push(request.url())
      }
    })
    await page.goto('/')
    const link = page.getByLabel('공고 주소')
    await expect(link).toHaveAttribute('inputmode', 'url')
    await link.fill(`${posting.input}  `)
    await page.getByRole('button', { name: '불러오기' }).click()
    const summary = page.getByRole('region', { name: '지원할 공고' }).getByRole('status')
    await expect(summary.getByText('모바일 백엔드 공고')).toBeVisible()
    await expect(summary.getByText(posting.sourceLabel, { exact: true })).toBeVisible()
    await expect(summary.getByText('이미지형 공고의 인식 결과를 확인해 주세요.'))
      .toHaveCount(posting.fetchMode === 'image-ocr' ? 1 : 0)
    await page.getByRole('tab', { name: '직접 붙여넣기' }).click()
    await expect(page.getByLabel('공고 내용')).toHaveValue(fetchedJdText)

    await next(page)
    await page.locator('#resume-file').setInputFiles(fixturePdf)
    await next(page)
    const analysis = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/analysis')
    await page.getByRole('button', { name: '분석 시작하기' }).click()
    const submitted = (await analysis).postData()
    expect(submitted).toContain(fetchedJdText)
    expect(submitted).toContain(posting.desktop)
    await expect(page.getByText('76점').filter({ visible: true })).toBeVisible()
    expect(historyWrites).toEqual([])
  })
}

test('AC-04 / TC-05 잘못된 공유 텍스트를 유지하고 공고 본문 붙여넣기로 복구한다', async ({ page }) => {
  await mockFixtureFlow(page)
  const fetchRequests: string[] = []
  await page.route('**/api/jd/fetch', (route) => {
    fetchRequests.push(route.request().url())
    return route.abort()
  })
  await page.goto('/')
  await page.getByRole('tab', { name: '직접 붙여넣기' }).click()
  await page.getByLabel('공고 내용').fill(jdText)
  await page.getByRole('tab', { name: '공고 링크' }).click()
  const link = page.getByLabel('공고 주소')
  for (const invalid of [
    '백엔드 개발자 채용',
    '채용 공고\nhttps://m.jobkorea.co.kr/info/app_down.asp?Gno=777777\nhttps://example.org/job',
  ]) {
    await link.fill(invalid)
    await page.getByRole('button', { name: '불러오기' }).click()
    await expect(page.getByRole('alert')).toContainText('공고 링크를 한 개만')
    await expect(link).toHaveValue(invalid)
    await page.getByRole('button', { name: '본문 직접 붙여넣기로 전환' }).click()
    await expect(page.getByLabel('공고 내용')).toBeFocused()
    await expect(page.getByLabel('공고 내용')).toHaveValue(jdText)
    await page.getByRole('tab', { name: '공고 링크' }).click()
    await expect(link).toHaveValue(invalid)
  }
  expect(fetchRequests).toEqual([])
})

test.describe('공고 이미지 읽기 한도', () => {
  test.use({ timezoneId: 'America/Los_Angeles' })

  test('AC-02 / TC-03 모바일 OCR 초과 뒤 링크와 기존 본문을 유지하고 붙여넣기로 분석한다', async ({ page }) => {
    await mockFixtureFlow(page)
    await page.route('**/api/jd/fetch', (route) => route.fulfill({
      status: 429,
      json: {
        success: false,
        error: {
          code: 'AI_QUOTA_EXCEEDED',
          message: '공통 한도 오류',
          metadata: { quotaType: 'JD_OCR', limit: 7, remaining: 0, resetAt: '2030-01-02T00:00:00+09:00' },
        },
      },
    }))
    await page.goto('/')
    const imageUrl = 'https://m.jobkorea.co.kr/Recruit/GI_Read/777777'
    await page.getByRole('tab', { name: '직접 붙여넣기' }).click()
    await page.getByLabel('공고 내용').fill(jdText)
    await page.getByRole('tab', { name: '공고 링크' }).click()
    const link = page.getByLabel('공고 주소')
    await link.fill(imageUrl)
    await page.getByRole('button', { name: '불러오기' }).click()

    const notice = page.getByRole('alert')
    await expect(notice).toContainText('오늘 공고 이미지 읽기 한도를 모두 썼어요.')
    await expect(notice).toContainText('남은 횟수 0/7회.')
    await expect(notice).toContainText(/2030\. 1\. 2\. 오전 12:00 \(한국 시간\)/)
    await expect(link).toHaveValue(imageUrl)

    await page.getByRole('button', { name: '본문 직접 붙여넣기로 전환' }).click()
    const jdInput = page.getByLabel('공고 내용')
    await expect(jdInput).toBeFocused()
    await expect(jdInput).toHaveValue(jdText)
    await next(page)
    await page.locator('#resume-file').setInputFiles(fixturePdf)
    await next(page)
    await page.getByRole('button', { name: '분석 시작하기' }).click()
    await expect(page.getByText('76점').filter({ visible: true })).toBeVisible()
  })
})

test('TC-05·13 저장된 이전 옵션과 관계없이 세 단계에서 텍스트 이력서를 한 번 제출한다', async ({ page }) => {
  await mockFixtureFlow(page)
  const analysisRequests: unknown[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/analysis') {
      analysisRequests.push(request.postDataJSON())
    }
  })
  await page.addInitScript(() => {
    window.localStorage.setItem('jdsnack.analysis-input', JSON.stringify({
      options: { jdMatch: false, ats: false, keyword: false, sentence: false },
    }))
  })
  await page.goto('/')

  const resumeText = 'Spring Boot 기반 REST API를 설계·운영했고 테스트 자동화와 배포 파이프라인 개선 경험이 있습니다.'
  await page.getByRole('tab', { name: '직접 붙여넣기' }).click()
  await page.getByLabel('공고 내용').fill(jdText)
  await next(page)
  await page.getByRole('tab', { name: '직접 붙여넣기' }).click()
  await page.getByLabel('이력서 내용').fill(resumeText)
  await page.getByRole('button', { name: '이전' }).click()
  await expect(page.getByLabel('공고 내용')).toHaveValue(jdText)
  await next(page)
  await expect(page.getByLabel('이력서 내용')).toHaveValue(resumeText)
  await next(page)
  await expect(page.getByRole('checkbox', { name: '면접 예상 질문' })).not.toBeChecked()
  await page.getByRole('button', { name: '분석 시작하기' }).click()

  const stepper = page.getByRole('navigation', { name: '분석 단계' })
  await expect(page.getByRole('heading', { name: '분석이 완료되었습니다' })).toBeVisible()
  await expect(stepper).toHaveCount(0)
  await expect(page.getByText('76점').filter({ visible: true })).toBeVisible()
  expect(analysisRequests).toEqual([{ jdText, resumeText }])
  const storage = await page.evaluate(() => ({
    local: { ...window.localStorage },
    session: { ...window.sessionStorage },
  }))
  expect(storage.local).toEqual({
    'jdsnack.analysis-input': JSON.stringify({ options: { jdMatch: false, ats: false, keyword: false, sentence: false } }),
  })
  expect(storage.session).toEqual({})
  await page.getByRole('region', { name: '분석 결과' }).getByRole('button', { name: '새 분석' }).click()
  await expect(stepper.locator('[aria-current="step"]')).toContainText('공고')
  await next(page)
  await expect(page.getByLabel('이력서 내용')).toHaveValue('')
})
