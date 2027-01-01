import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { textContrast } from './contrast'
import type { MatchJdSections, MatchPreviewResult, SentenceEdit } from '../src/types/diagnosis'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const fixturePdf = path.resolve(currentDir, 'fixtures/resume-fixture.pdf')
const fixtureDocx = path.resolve(currentDir, 'fixtures/resume-fixture.docx')
const imageOnlyPdf = path.resolve(currentDir, 'fixtures/resume-image-only.pdf')
const shortDocx = path.resolve(currentDir, 'fixtures/resume-short.docx')
const shortResumeWarning = '파일에서 텍스트를 충분히 읽지 못했습니다. 텍스트가 포함된 파일로 바꾸거나 이력서 내용을 직접 붙여넣어 주세요.'
const aiNotice = '생성형 AI(Google Gemini)가 만든 내용이 들어 있습니다.'
const analysisQuality = { score: 96, evaluatorVersion: 'quality-v1', metrics: [] }
const matchSummary = 'Spring Boot와 테스트 자동화 키워드는 잘 맞지만 배포 경험 근거를 더 드러내면 좋습니다.'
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
  await page.getByRole('button', { name: '다음', exact: true }).click()
}

async function start(page: Page) {
  await page.getByRole('button', { name: '분석 시작', exact: true }).click()
}

async function pasteJdAndUpload(page: Page, file = fixturePdf, text = jdText) {
  await page.getByRole('button', { name: '본문 붙여넣기' }).click()
  await page.getByLabel('공고 내용').fill(text)
  await next(page)
  await page.locator('#resume-file').setInputFiles(file)
}

async function expectNoPageScroll(page: Page) {
  expect(await page.evaluate(() => ({
    x: document.documentElement.scrollWidth - innerWidth,
    y: document.documentElement.scrollHeight - innerHeight,
  }))).toEqual({ x: 0, y: 0 })
}

/** 판정이 없는 응답은 서버 요약이 결과 화면의 큰 제목이 된다. */
async function expectResult(page: Page) {
  await expect(page.getByRole('heading', { level: 1, name: matchSummary })).toBeVisible()
}

async function openSentences(page: Page) {
  await page.getByRole('button', { name: '문장 고치기', exact: true }).click()
  const card = page.getByRole('region', { name: '문장 고치기' })
  await expect(card.getByRole('heading', { level: 2 })).toBeFocused()
  return card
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
          dailyAnalysisLimit: 5,
          remainingAnalysisCount: 4,
        },
      }),
    })
  })

  await page.route('**/api/analysis/resume-file-check', async (route) => {
    const upload = route.request().postData() ?? ''
    const lowText = /filename="resume-(image-only\.pdf|short\.docx)"/.test(upload)
    await route.fulfill({ json: { success: true, data: lowText ? { status: 'LOW_EXTRACTABLE_TEXT' } : { status: 'READY', textLength: 86, pageCount: 1 } } })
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
            summary: matchSummary,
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
            original: 'Spring Boot REST API development',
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

test('PDF 업로드 + JD 붙여넣기 후 결과와 고칠 문장을 확인한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await page.goto('/')
  await pasteJdAndUpload(page)
  await start(page)

  await expectResult(page)
  await page.getByRole('tab', { name: /자격요건/ }).click()
  await page.getByRole('button', { name: '강점과 보완할 점 더 보기' }).click()
  await expect(page.getByText('Spring Boot 관련 표현이 JD와 겹칩니다.').filter({ visible: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '누락 키워드' })).toBeVisible()
  await expect(page.getByText('Kubernetes', { exact: true }).filter({ visible: true })).toHaveCount(1)
  await expect(page.getByRole('heading', { name: /ATS|키워드 분석/ })).toHaveCount(0)
  const card = await openSentences(page)
  await expect(card.getByText('Spring Boot REST API를 설계하고 테스트 자동화로 안정성을 높였습니다.')).toBeVisible()
  await expect(page.getByRole('tab', { name: /주요업무/ })).toHaveAttribute('aria-selected', 'true')
})

test('TC-05·10·11 데스크톱 두 단계의 입력 보존, 키보드 포커스와 대비를 확인한다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockFixtureFlow(page)
  await page.goto('/')
  const heading = page.getByRole('heading', { level: 1 })
  const nextButton = page.getByRole('button', { name: '다음', exact: true })
  await expect(heading).toHaveText(/어떤 공고에\s*지원하세요/)
  await expect(nextButton).toBeDisabled()
  await expect(nextButton).toBeInViewport({ ratio: 1 })

  await page.getByRole('button', { name: '본문 붙여넣기' }).press('Enter')
  await expect(page.getByLabel('공고 내용')).toBeFocused()
  await nextButton.click()
  await expect(page.getByRole('alert')).toContainText('JD')
  await page.getByLabel('공고 내용').fill(jdText)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await nextButton.press('Enter')
  await expect(heading).toHaveText(/이력서를\s*올려 주세요/)
  await expect(heading).toBeFocused()

  const startButton = page.getByRole('button', { name: '분석 시작', exact: true })
  await expect(startButton).toBeDisabled()
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '파일 고르기' }).press('Enter')
  await (await chooser).setFiles(fixturePdf)
  await expect(page.getByText('1쪽, 86자 읽음')).toBeVisible()
  const remaining = page.getByRole('banner').getByText('오늘 4번 남음')
  await expect(remaining).toBeInViewport({ ratio: 1 })
  expect(await textContrast(remaining)).toBeGreaterThanOrEqual(4.5)
  await expect(page.getByText('30초쯤 걸리고, 오늘 남은 4번 중 1번을 써요')).toBeVisible()
  await expect(page.getByText('이력서는 분석에만 쓰고 저장하지 않아요')).toBeVisible()
  await expect(startButton).toBeEnabled()
  await expect(startButton).toBeInViewport({ ratio: 1 })

  await page.getByRole('button', { name: '공고 바꾸기' }).press('Enter')
  await expect(page.getByLabel('공고 내용')).toHaveValue(jdText)
  await expect(heading).toBeFocused()
  await nextButton.press('Enter')
  await expect(page.getByRole('region', { name: '내 이력서' }).getByText('resume-fixture.pdf')).toBeVisible()
  const interview = page.getByRole('checkbox', { name: '면접 예상 질문도 받기' })
  await interview.focus()
  await page.keyboard.press('Space')
  await expect(interview).toBeChecked()
  expect(await textContrast(startButton)).toBeGreaterThanOrEqual(4.5)
  await expectNoPageScroll(page)
})

async function expectFixedInputNavigation(page: Page) {
  // 입력 칸을 화면보다 길게 늘려도 다음 버튼은 아래에 붙어 있어야 한다.
  await page.getByLabel('공고 내용').evaluate((textarea) => { textarea.style.height = '850px' })
  const footer = page.getByRole('group', { name: '다음 단계' })
  const footerTop = (await footer.boundingBox())?.y
  expect(await page.getByRole('main').evaluate((element) => {
    element.scrollTop = 200
    return element.scrollTop
  })).toBeGreaterThan(0)
  expect((await footer.boundingBox())?.y).toBe(footerTop)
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
    await pasteJdAndUpload(page)
    await start(page)

    const notice = page.getByText(/오늘 분석 한도를 모두 썼어요/)
    await expect(notice).toContainText('남은 횟수 0/5회')
    await expect(notice).toContainText('2026. 12. 13. 오전 12:00 (한국 시간)')
  })
})

for (const viewport of [{ width: 375, height: 667 }, { width: 390, height: 844 }]) {
  test(`TC-10 폰 ${viewport.width}px에서 버튼을 아래에 붙이고 본문만 스크롤하며 문장까지 고친다`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await mockFixtureFlow(page, undefined, assessments, { resumeText: 'CI를 적용했습니다.\nREST API를 운영했습니다.', edits: [
      { original: 'CI를 적용했습니다.', improved: '빌드와 테스트에 CI를 적용했습니다.', reason: '적용 범위가 드러나지 않아요.', responsibility: '배포 자동화' },
    ] })
    await page.goto('/')
    const atBottom = async (name: string) => {
      const button = page.getByRole('button', { name, exact: true })
      await expect(button).toBeInViewport({ ratio: 1 })
      const box = (await button.boundingBox())!
      expect(viewport.height - box.y - box.height).toBeCloseTo(20, 0)
      await expectNoPageScroll(page)
    }
    await atBottom('다음')
    await page.getByRole('button', { name: '본문 붙여넣기' }).click()
    await expect(page.getByRole('banner')).toBeHidden()
    await page.getByLabel('공고 내용').fill(jdText)
    await expectFixedInputNavigation(page)
    await next(page)
    await page.locator('#resume-file').setInputFiles(fixturePdf)
    await expect(page.getByRole('region', { name: '지원할 공고' })).toBeVisible()
    await atBottom('분석 시작')
    await start(page)

    await expect(page.getByRole('heading', { level: 1, name: '주요업무 3개 중 2개는 근거가 있어요' })).toBeVisible()
    await atBottom('문장 고치기')
    await page.getByRole('button', { name: /보안 점검/ }).click()
    await expect(page.getByRole('heading', { level: 2, name: '보안 점검' })).toBeFocused()
    await atBottom('문장 고치기')
    await page.getByRole('button', { name: '뒤로' }).click()
    const card = await openSentences(page)
    await expect(card.getByRole('heading', { name: '배포 자동화' })).toBeVisible()
    await atBottom('반영하고 마치기')
    await card.getByRole('button', { name: '반영하고 마치기' }).click()
    await expect(page.getByRole('button', { name: '고친 이력서', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('빌드와 테스트에 CI를 적용했습니다.')).toBeVisible()
    await atBottom('고친 이력서 전체 복사')
  })
}

for (const missingKeywords of [['Kubernetes'], []]) {
  test(`결과·Markdown·인쇄에 누락 키워드를 한 곳에 표시한다 (${missingKeywords.length}건)`, async ({ page }) => {
    const hasSections = missingKeywords.length > 0
    await mockFixtureFlow(page, missingKeywords, hasSections ? { jdSections } : undefined)
    await page.goto('/')
    await pasteJdAndUpload(page)
    await start(page)

    const result = page.getByRole('region', { name: '분석 결과' })
    const missing = missingKeywords[0] ?? '누락 키워드가 없습니다.'
    const duties = result.getByRole('tabpanel', { name: /주요업무/ })
    if (hasSections) await expect(duties.getByRole('heading', { name: '운영 지표 개선' })).toBeVisible()
    else await expect(duties.getByText('표시할 주요업무가 없어요.')).toBeVisible()
    await result.getByRole('tab', { name: /자격요건/ }).click()
    await result.getByRole('button', { name: '강점과 보완할 점 더 보기' }).click()
    await expect(result.getByRole('heading', { name: '누락 키워드' })).toHaveCount(1)
    await expect(result.getByText(missing, { exact: true }).filter({ visible: true })).toHaveCount(1)
    await expect(result.getByRole('heading', { name: /ATS|키워드 분석/ })).toHaveCount(0)
    await expect(result).not.toContainText(qualityText)
    if (hasSections) await expect(result.getByText('공고에 없음', { exact: true }).filter({ visible: true })).toHaveCount(1)

    await openSentences(page)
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

    await page.emulateMedia({ media: 'print' })
    const print = result.locator('.result-print')
    await expect(print).toBeVisible()
    await expect(result.getByRole('tablist')).toBeHidden()
    await expect(page.getByRole('banner')).toBeHidden()
    await expect(print.getByRole('heading', { name: '누락 키워드' })).toHaveCount(1)
    await expect(print.getByText(missing, { exact: true })).toBeVisible()
    await expect(print.getByRole('heading', { name: '문장 고치기' })).toBeVisible()
    await expect(print).not.toContainText(qualityText)
    if (hasSections) await expect(print.getByText('운영 지표 개선', { exact: true })).toBeVisible()
  })
}

for (const above of [false, true]) {
  test(`TC-08·TC-13 항목 판정과 경력 경고를 화면·Markdown·인쇄에 표시한다 (${above ? '초과' : '미달'})`, async ({ page }) => {
    const jdWithAssessments = {
      ...jdSections,
      responsibilities: assessments.responsibilities.map(({ item }) => item),
      preferred: assessments.preferred.map(({ item }) => item),
    }
    const warning = above
      ? '이력서에서 확인한 경력이 공고의 최대 경력 3년을 초과합니다.'
      : '이력서에서 확인한 경력이 공고의 최소 경력 2년에 미달합니다.'
    const match = {
      ...assessments,
      jdSections: jdWithAssessments,
      requirements: [{ item: 'Java 개발 경험', status: 'MET', evidence: ['Java로 API를 개발했습니다.'] }],
      experience: {
        resumeMonths: above ? 48 : 12,
        requiredMinYears: 2, requiredMaxYears: 3,
        status: above ? 'ABOVE' : 'BELOW', warning,
      },
      techStack: { matched: ['Java'], similar: [{ jd: 'JPA', resume: 'MyBatis' }], missing: ['Kafka'] },
    } satisfies Partial<MatchPreviewResult>
    await mockFixtureFlow(page, undefined, match)
    await page.goto('/')
    await pasteJdAndUpload(page)
    await start(page)

    const result = page.getByRole('region', { name: '분석 결과' })
    await expect(result.getByRole('heading', { level: 1, name: '주요업무 3개 중 2개는 근거가 있어요' })).toBeVisible()
    await expect(result).not.toContainText(/합격 가능성/)
    const warningStatus = result.getByRole('status').filter({ hasText: warning, visible: true })
    await expect(warningStatus.getByText('확인 필요')).toBeVisible()
    const duties = result.getByRole('tabpanel', { name: /주요업무/ })
    // 근거가 약한 업무가 위에 온다.
    await expect(duties.locator('.pick-list strong')).toHaveText(['보안 점검', '배포 자동화', 'API 운영'])
    await expect(duties.locator('.pick-list .chip')).toHaveText(['근거 없음', '보완 필요', '해 봤음'])
    await expect(duties.getByRole('heading', { level: 2, name: '보안 점검' })).toBeVisible()
    await duties.getByRole('button', { name: /API 운영/ }).click()
    await expect(duties.locator('q')).toHaveText('REST API를 운영했습니다.')
    await expect(duties.getByText('운영 기간을 적어 보세요.')).toBeVisible()
    await result.getByRole('tab', { name: /우대사항/ }).click()
    const preferred = result.getByRole('tabpanel', { name: /우대사항/ })
    await expect(preferred.locator('.pick-list .chip')).toHaveText(['근거 없음', '보완 필요', '해 봤음'])
    await result.getByRole('tab', { name: /자격요건/ }).click()
    await expect(result.getByRole('heading', { level: 1, name: '자격요건 1개를 모두 충족해요' })).toBeVisible()
    const requirements = result.getByRole('tabpanel', { name: /자격요건/ })
    await expect(requirements.getByText('충족', { exact: true })).toBeVisible()
    await expect(requirements.getByText('“Java로 API를 개발했습니다.”')).toBeVisible()
    await expect(requirements.locator('dt').filter({ hasText: /^(일치|비슷함|없음)$/ })).toHaveText(['일치', '비슷함', '없음'])
    await expect(requirements.getByText('JPA ↔ MyBatis')).toBeVisible()

    const downloadEvent = page.waitForEvent('download')
    await result.getByRole('button', { name: '내보내기' }).click()
    const markdown = await readFile(await (await downloadEvent).path(), 'utf8')
    expect(markdown).toContain(assessments.headline)
    expect(markdown).toContain(`> ${aiNotice}`)
    expect(markdown).toContain('- API 운영 (해 봤음)\n  > REST API를 운영했습니다.\n  - 운영 기간을 적어 보세요.')
    expect(markdown).toContain('### 우대사항\n- 테스트 자동화 (해 봤음)\n  > 테스트를 자동화했습니다.')
    expect(markdown).toContain(warning)
    expect(markdown).toContain('- Java 개발 경험 (충족)\n  > Java로 API를 개발했습니다.')
    expect(markdown).toContain('#### 일치\n- Java\n\n#### 비슷함\n- JPA ↔ MyBatis\n\n#### 없음\n- Kafka')
    expect(markdown).not.toMatch(/합격 가능성|%/)

    await page.emulateMedia({ media: 'print' })
    const print = result.locator('.result-print')
    for (const text of [aiNotice, warning, 'REST API를 운영했습니다.', '운영 기간을 적어 보세요.', 'JPA ↔ MyBatis', '(충족)']) {
      await expect(print.getByText(text, { exact: true })).toBeVisible()
    }
    await expect(print.getByRole('heading', { level: 1, name: assessments.headline })).toBeVisible()
    await expect(print.getByText('(보완 필요)')).toHaveCount(2)
  })
}

test('TC-13 경력을 판단할 수 없으면 경고 없이 결과와 인쇄에 상태를 표시한다', async ({ page }) => {
  await mockFixtureFlow(page, undefined, {
    experience: { resumeMonths: null, requiredMinYears: 2, requiredMaxYears: null, status: 'UNKNOWN', warning: null },
  })
  await page.goto('/')
  await pasteJdAndUpload(page)
  await start(page)

  const result = page.getByRole('region', { name: '분석 결과' })
  await result.getByRole('tab', { name: /자격요건/ }).click()
  await expect(result.getByText('이력서에서 근무 기간을 찾지 못해서 경력은 판단하지 못했어요.')).toBeVisible()
  await expect(result).not.toContainText(/경력이 공고의.*(?:미달|초과)/)
  await page.emulateMedia({ media: 'print' })
  await expect(result.locator('.result-print').getByText('경력 조건 판단 불가')).toBeVisible()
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
    await page.getByRole('checkbox', { name: '면접 예상 질문도 받기' }).check()
    await start(page)
    await page.getByRole('button', { name: '면접 예상 질문' }).click()
    const questions = page.getByRole('region', { name: '면접 예상 질문' })
    await expect(questions.getByRole('alert')).toHaveText(/오늘 면접 한도를 모두 썼어요.*0\/30회.*2026\. 12\. 13\. 오전 12:00 \(한국 시간\)/)
    await questions.getByRole('button', { name: '분석 결과' }).click()
    await expectResult(page)

    await page.getByRole('button', { name: '모의 면접' }).click()
    const generate = page.getByRole('button', { name: '질문 만들기' })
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
  test(`TC-06·10·11 W4 ${viewport.width}px에서 업무가 많아도 본문만 스크롤하고 키보드로 탭을 옮긴다`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await mockFixtureFlow(page, undefined, {
      ...assessments,
      responsibilities: Array.from({ length: 10 }, (_, index) => ({
        ...assessments.responsibilities[index % 3],
        item: `업무 ${index + 1} ${'배포 시스템 운영과 지표 분석을 담당합니다. '.repeat(4)}`,
      })),
    })
    await mockJdFetchSuccess(page, true)
    await page.goto('/')
    await page.getByLabel('공고 링크').fill('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1')
    await next(page)
    await expect(page.getByRole('region', { name: '지원할 공고' }).getByText('백엔드 엔지니어 채용')).toBeVisible()
    await page.locator('#resume-file').setInputFiles(fixturePdf)
    await start(page)

    const result = page.getByRole('region', { name: '분석 결과' })
    await expect(result.getByRole('heading', { level: 1, name: '주요업무 10개 중 7개는 근거가 있어요' })).toBeVisible()
    await expect(result.getByText('백엔드 엔지니어 채용')).toBeVisible()
    await expect(result).not.toContainText(/합격 가능성|채용 확률/)
    const main = page.getByRole('main')
    const top = viewport.width < 640 ? page.locator('.phone-bar:visible') : page.getByRole('banner')
    const before = await top.boundingBox()
    expect(await main.evaluate((element) => {
      element.scrollTop = 300
      return { scrolled: element.scrollTop > 0, x: element.scrollWidth - element.clientWidth, windowY: window.scrollY }
    })).toEqual({ scrolled: true, x: 0, windowY: 0 })
    expect(await top.boundingBox()).toEqual(before)
    await expectNoPageScroll(page)

    const tabs = result.getByRole('tablist')
    const duties = tabs.getByRole('tab', { name: '주요업무 10' })
    const preferred = tabs.getByRole('tab', { name: '우대사항 3' })
    const requirements = tabs.getByRole('tab', { name: '자격요건 0' })
    await duties.focus()
    await page.keyboard.press('ArrowRight')
    await expect(preferred).toBeFocused()
    await expect(preferred).toHaveAttribute('aria-selected', 'true')
    await expect(preferred).toHaveCSS('outline-style', 'solid')
    await expect(result.getByRole('tabpanel')).toHaveAccessibleName(/우대사항/)
    for (const chip of await result.getByRole('tabpanel').locator('.chip').all()) {
      expect(await textContrast(chip)).toBeGreaterThanOrEqual(4.5)
    }
    await page.keyboard.press('End')
    await expect(requirements).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(result.getByRole('tabpanel', { name: /자격요건/ })).toBeFocused()
    await requirements.focus()
    await page.keyboard.press('ArrowRight')
    await expect(duties).toBeFocused()
  })
}

test('TC-06 적합도 부분 실패에서 문장을 고치고 Markdown과 인쇄를 사용한다', async ({ page }) => {
  await mockFixtureFlow(page, undefined, null)
  await page.goto('/')
  await pasteJdAndUpload(page)
  await start(page)

  const result = page.getByRole('region', { name: '분석 결과' })
  await expect(result.getByRole('heading', { name: '공고 적합도를 확인하지 못했어요' })).toBeVisible()
  await expect(result.getByRole('alert')).toContainText('공고 분석 요청 시간이 초과됐어요.')
  const card = await openSentences(page)
  await expect(card.getByText(/테스트 자동화로 안정성을 높였습니다/)).toBeVisible()
  const downloadEvent = page.waitForEvent('download')
  await result.getByRole('button', { name: '내보내기' }).click()
  const markdown = await readFile(await (await downloadEvent).path(), 'utf8')
  expect(markdown).toContain('## 문장 첨삭')
  expect(markdown).not.toContain('## JD 적합도 점수')
  await page.evaluate(() => { window.print = () => { document.body.dataset.printRequested = 'true' } })
  await result.getByRole('button', { name: '인쇄' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-print-requested', 'true')
  await page.emulateMedia({ media: 'print' })
  await expect(result.locator('.result-print').getByText(/테스트 자동화로 안정성을 높였습니다/)).toBeVisible()
})

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  test(`TC-07·10·11·13 W5 ${viewport.width}px에서 문장을 반영하고 고친 이력서를 복사한다`, async ({ page, context }) => {
    await page.setViewportSize(viewport)
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const phone = viewport.width < 640
    const edits = Array.from({ length: 3 }, (_, index) => ({
      original: `작업 ${index + 1}을 완료했습니다.`,
      improved: `서비스 작업 ${index + 1}을 완료했습니다.`,
      reason: '작업 대상이 드러나지 않아요.',
      responsibility: ['API 운영', '배포 자동화', '보안 점검'][index],
    }))
    const resumeText = [...edits.map(({ original }) => original), '서비스 운영 기록을 정리했습니다.\n'.repeat(80)].join('\n\n')
    await mockFixtureFlow(page, undefined, assessments, { resumeText, edits })
    await page.goto('/')
    await pasteJdAndUpload(page)
    await start(page)

    const card = await openSentences(page)
    expect(context.pages()).toHaveLength(1)
    expect(await textContrast(card.locator('.chip'))).toBeGreaterThanOrEqual(4.5)
    expect(await textContrast(card.getByText(edits[0].reason))).toBeGreaterThanOrEqual(4.5)
    await card.getByRole('button', { name: '건너뛰기' }).press('Enter')
    await expect(card.getByText(edits[1].improved)).toBeVisible()
    await expect(card.getByRole('heading', { level: 2 })).toBeFocused()
    await card.getByRole('button', { name: '반영하고 다음' }).click()
    await card.getByRole('button', { name: '건너뛰기' }).click()

    if (phone) {
      await expect(page.getByRole('button', { name: '고친 이력서', exact: true })).toHaveAttribute('aria-pressed', 'true')
    } else {
      await expect(page.getByRole('heading', { level: 1, name: '1문장을 반영했어요' })).toBeVisible()
      await expect(page.getByRole('region', { name: '지금 이력서' }).getByRole('button')).toHaveCount(3)
    }
    await expectNoPageScroll(page)
    await page.getByRole('button', { name: '고친 이력서 전체 복사' }).click()
    await expect(page.getByText('이력서 전체를 복사했어요.')).toBeVisible()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    // Windows 클립보드가 반환하는 CRLF를 테스트 입력의 LF와 맞춘다.
    expect(copied.replaceAll('\r\n', '\n')).toBe(resumeText.replace(edits[1].original, edits[1].improved))

    await page.getByRole('button', { name: edits[1].improved }).press('Enter')
    await expect(card.getByText('이력서에 반영한 문장이에요.')).toBeVisible()
    await card.getByRole('button', { name: '반영 취소' }).click()
    await expect(card.getByRole('button', { name: '반영하고 마치기' })).toBeVisible()
    expect(await page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }])).toEqual([{}, {}])
  })
}

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  test(`#702 ${viewport.width}px에서 빈칸을 채워 문장을 반영한다`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const improved = '배포 후 [어떤 오류]가 났을 때 로그로 [원인]을 찾았습니다.'
    const original = '배포 후 로그를 확인했습니다.'
    await mockFixtureFlow(page, undefined, assessments, {
      resumeText: `${original} 서비스 운영 기록을 정리하고 테스트를 자동화한 경험이 있습니다.`,
      edits: [{
        original, improved, reason: '무엇을 찾았는지 드러나지 않아요.', responsibility: 'API 운영',
        blanks: ['[어떤 오류]', '[원인]'].map((blank) => (
          { start: improved.indexOf(blank), end: improved.indexOf(blank) + blank.length, label: blank.slice(1, -1) })),
        unverifiedWords: ['찾았습니다'],
      }],
    })
    await page.goto('/')
    await pasteJdAndUpload(page)
    await start(page)
    const card = await openSentences(page)
    const apply = card.getByRole('button', { name: '반영하고 마치기' })
    const error = card.getByRole('textbox', { name: '어떤 오류' })
    await expect(apply).toBeDisabled()
    expect(await textContrast(error)).toBeGreaterThanOrEqual(4.5)
    expect(await textContrast(card.getByText(/이력서에 없는 말이 있어요/))).toBeGreaterThanOrEqual(4.5)
    // 긴 값을 넣어도 칸이 문장 상자 밖으로 나가지 않는다.
    await error.fill('예약이 몰리는 시간마다 조회 응답이 늦어지는 문제가 반복되는 오류')
    const [box, input] = [await card.locator('.sentence-fix__improved').boundingBox(), await error.boundingBox()]
    expect(input!.x + input!.width).toBeLessThanOrEqual(box!.x + box!.width)
    await expectNoPageScroll(page)
    await error.fill('조회 지연')
    await card.getByRole('textbox', { name: '원인' }).fill('빠진 인덱스')
    await apply.click()
    await expect(page.getByText('배포 후 조회 지연이 났을 때 로그로 빠진 인덱스를 찾았습니다.')).toBeVisible()
  })
}

test('이미지 PDF에서 경고를 표시하고 정상 파일로 교체하면 분석한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await page.goto('/')
  await pasteJdAndUpload(page, imageOnlyPdf)

  const fileInput = page.getByLabel('이력서 파일')
  const startButton = page.getByRole('button', { name: '분석 시작', exact: true })
  await expect(page.getByText(shortResumeWarning)).toBeVisible()
  await expect(fileInput).toHaveAccessibleDescription(shortResumeWarning)
  await expect(startButton).toBeDisabled()

  await fileInput.setInputFiles(fixturePdf)
  await expect(startButton).toBeEnabled()
  await expect(page.getByText(shortResumeWarning)).toHaveCount(0)
  await startButton.click()
  await expectResult(page)
  await openSentences(page)
})

test('본문이 짧은 DOCX에서 경고를 표시하고 텍스트로 바꾸면 분석한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await page.goto('/')
  await pasteJdAndUpload(page, shortDocx)

  const startButton = page.getByRole('button', { name: '분석 시작', exact: true })
  await expect(page.getByText(shortResumeWarning)).toBeVisible()
  await expect(startButton).toBeDisabled()

  await page.getByRole('button', { name: '본문 붙여넣기' }).click()
  await page.getByLabel('이력서 내용').fill('Spring Boot 기반 REST API를 설계·운영했고 테스트 자동화와 배포 파이프라인 개선 경험이 있습니다.')
  await next(page)
  await expect(page.getByText(shortResumeWarning)).toHaveCount(0)
  await startButton.click()
  await expectResult(page)
  await openSentences(page)
})

test('짧은 JD에서는 분석 시작 전 업로드와 매칭 요청을 차단한다', async ({ page }) => {
  let analysisRequests = 0
  await mockFixtureFlow(page)
  await page.route('**/api/analysis', async (route) => {
    analysisRequests += 1
    await route.abort()
  })
  await page.goto('/')

  await page.getByRole('button', { name: '본문 붙여넣기' }).click()
  await page.getByLabel('공고 내용').fill('짧은 JD')
  await next(page)

  await expect(page.getByRole('alert')).toHaveText('JD 내용이 너무 짧습니다. 핵심 자격요건이 드러나도록 더 입력해주세요.')
  await expect(page.locator('#resume-file')).toHaveCount(0)
  expect(analysisRequests).toBe(0)
})

test('분석 후 모의 면접 목적지에서 질문을 생성한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await page.goto('/')

  await pasteJdAndUpload(page, fixtureDocx)
  await start(page)
  await expectResult(page)

  await page.getByRole('button', { name: '모의 면접' }).click()
  await page.getByLabel('지원 직무').fill('백엔드 개발자')
  await page.getByRole('button', { name: '질문 만들기' }).click()

  await expect(page.getByRole('heading', { name: 'Spring Boot API 설계 경험을 설명해 주세요.' })).toBeVisible()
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
    await start(page)
    await page.getByRole('button', { name: /^면접 예상 질문/ }).click()
    const phone = viewport.width < 640
    const view = page.getByRole('region', { name: '면접 예상 질문' })
    await expect(view.getByRole('heading', { level: 1 })).toHaveText(/물어볼 만한 질문\s*12개를 골랐어요/)
    await expect(view.getByRole('button', { name: '1번부터 연습하기' })).toBeInViewport({ ratio: 1 })
    // 근거가 약한 질문이 앞, 이력서에 근거가 있는 질문이 맨 뒤다.
    await expect(view.locator('.pick-list strong').first()).toHaveText(questions[0].question)
    await expect(view.locator('.pick-list strong').last()).toHaveText(questions[1].question)
    await expect(view.getByText('근거 없음: 보안 점검').first()).toBeVisible()
    const chosen = view.getByRole('button', { name: /REST API의 운영 경험/ })
    await chosen.press('Enter')
    await expect(chosen).toHaveAttribute(phone ? 'aria-expanded' : 'aria-current', 'true')
    await expect(view.getByText('상황과 본인의 역할을 구체적으로 말하세요.')).toBeVisible()
    await view.getByRole('button', { name: '이 질문 연습하기' }).press('Enter')

    const practice = page.getByRole('region', { name: '모의 면접 화면' })
    await expect(practice.getByRole('heading', { name: questions[1].question })).toBeFocused()
    await expectNoPageScroll(page)
    const answer = practice.getByRole('textbox', { name: '내 답변' })
    const send = practice.getByRole('button', { name: '피드백 받기' })
    await answer.fill('가'.repeat(1_001))
    await expect(send).toBeDisabled()
    await answer.fill('운영 지표를 확인했습니다.')
    await send.press('Enter')
    await expect(practice.getByRole('heading', { name: '피드백' })).toBeFocused()
    await expect(practice.getByText('잘한 점')).toBeInViewport({ ratio: 1 })
    await expect(practice.getByText('역할을 짚었어요.')).toBeInViewport({ ratio: 1 })
    if (!phone) await expect(practice.getByText('질문 12개 중 1개 답함')).toBeVisible()
    for (const row of await practice.locator('.interview-practice__feedback dl > div').all()) {
      expect(await textContrast(row)).toBeGreaterThanOrEqual(4.5)
    }
    await practice.getByRole('button', { name: '다시 답하기' }).press('Enter')
    await expect(answer).toBeFocused()
    await expect(answer).toHaveValue('운영 지표를 확인했습니다.')
    if (phone) {
      const listButton = practice.getByRole('button', { name: '질문 목록' })
      await listButton.press('Enter')
      const sheet = page.getByRole('dialog', { name: '질문 목록' })
      const box = (await sheet.boundingBox())!
      expect(box.y + box.height).toBeCloseTo(viewport.height, 0)
      expect(box.height).toBeLessThanOrEqual(viewport.height * 0.85 + 1)
      await page.keyboard.press('Shift+Tab')
      await expect(sheet.getByRole('button').last()).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(sheet).toHaveCount(0)
      await expect(listButton).toBeFocused()
      await listButton.press('Enter')
    }
    await expect(practice.getByRole('button', { name: /질문 12:.*답변 완료/ })).toBeVisible()
    await practice.getByRole('button', { name: /^질문 2:/ }).press('Enter')
    await expect(practice.getByRole('heading', { name: questions[2].question })).toBeFocused()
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
      .getByLabel('공고 링크')
      .fill('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1')
    await next(page)
    const posting = page.getByRole('region', { name: '지원할 공고' })
    await expect(posting.getByText('백엔드 엔지니어 채용')).toBeVisible()
    await expect(posting.getByText(/^사람인/)).toBeVisible()
    if (withCounts) {
      await expect(posting.locator('.input-job__read li')).toHaveText(['주요업무2개', '자격요건1개', '우대사항0개', '기술2개'])
    } else {
      await expect(posting.getByText('공고에서 읽은 내용')).toHaveCount(0)
    }
    expect(analysisRequests).toEqual([])

    await page.getByRole('button', { name: '확인, 수정' }).click()
    await expect(page.getByLabel('공고 내용')).toHaveValue(fetchedJdText)

    await next(page)
    await page.locator('#resume-file').setInputFiles(fixturePdf)
    await start(page)
    await expectResult(page)
    expect(analysisRequests).toEqual(['POST'])
  })
}

test('JD 링크 실패 후 직접 붙여넣기로 복구한다', async ({ page }) => {
  await mockFixtureFlow(page)
  await mockJdFetchFailure(page)
  await page.goto('/')

  await page
    .getByLabel('공고 링크')
    .fill('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=2')
  await next(page)

  await expect(page.getByRole('alert')).toContainText('붙여넣어')

  await pasteJdAndUpload(page)
  await start(page)
  await expectResult(page)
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
    const historyRequests: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/analysis-histories')) {
        historyRequests.push(request.url())
      }
    })
    await page.goto('/')
    const link = page.getByLabel('공고 링크')
    await expect(link).toHaveAttribute('inputmode', 'url')
    await link.fill(`${posting.input}  `)
    await next(page)
    const summary = page.getByRole('region', { name: '지원할 공고' })
    await expect(summary.getByText('모바일 백엔드 공고')).toBeVisible()
    await expect(summary.getByText(posting.sourceLabel, { exact: true })).toBeVisible()
    await expect(summary.getByText('이미지에서 읽은 본문이에요. 맞는지 확인해 주세요.'))
      .toHaveCount(posting.fetchMode === 'image-ocr' ? 1 : 0)
    await page.getByRole('button', { name: '확인, 수정' }).click()
    await expect(page.getByLabel('공고 내용')).toHaveValue(fetchedJdText)

    await next(page)
    await page.locator('#resume-file').setInputFiles(fixturePdf)
    const analysis = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/analysis')
    await start(page)
    const submitted = (await analysis).postData()
    expect(submitted).toContain(fetchedJdText)
    expect(submitted).toContain(posting.desktop)
    await expectResult(page)
    expect(historyRequests).toEqual([])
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
  await page.getByRole('button', { name: '본문 붙여넣기' }).click()
  await page.getByLabel('공고 내용').fill(jdText)
  await page.getByRole('button', { name: '링크로 넣기' }).click()
  const link = page.getByLabel('공고 링크')
  for (const invalid of [
    '백엔드 개발자 채용',
    '채용 공고\nhttps://m.jobkorea.co.kr/info/app_down.asp?Gno=777777\nhttps://example.org/job',
  ]) {
    await link.fill(invalid)
    await next(page)
    await expect(page.getByRole('alert')).toContainText('공고 링크를 한 개만')
    await expect(link).toHaveValue(invalid)
    await page.getByRole('button', { name: '본문 붙여넣기' }).click()
    await expect(page.getByLabel('공고 내용')).toBeFocused()
    await expect(page.getByLabel('공고 내용')).toHaveValue(jdText)
    await page.getByRole('button', { name: '링크로 넣기' }).click()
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
    await page.getByRole('button', { name: '본문 붙여넣기' }).click()
    await page.getByLabel('공고 내용').fill(jdText)
    await page.getByRole('button', { name: '링크로 넣기' }).or(page.getByRole('button', { name: '뒤로' })).click()
    const link = page.getByLabel('공고 링크')
    await link.fill(imageUrl)
    await next(page)

    const notice = page.getByRole('alert')
    await expect(notice).toContainText('오늘 공고 이미지 읽기 한도를 모두 썼어요.')
    await expect(notice).toContainText('남은 횟수 0/7회.')
    await expect(notice).toContainText(/2030\. 1\. 2\. 오전 12:00 \(한국 시간\)/)
    await expect(link).toHaveValue(imageUrl)

    await page.getByRole('button', { name: '본문 붙여넣기' }).click()
    const jdInput = page.getByLabel('공고 내용')
    await expect(jdInput).toBeFocused()
    await expect(jdInput).toHaveValue(jdText)
    await next(page)
    await page.locator('#resume-file').setInputFiles(fixturePdf)
    await start(page)
    await expectResult(page)
  })
})

test('TC-05·13 저장된 이전 옵션과 관계없이 텍스트 이력서를 한 번 제출한다', async ({ page }) => {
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
  await page.getByRole('button', { name: '본문 붙여넣기' }).click()
  await page.getByLabel('공고 내용').fill(jdText)
  await next(page)
  await page.getByRole('button', { name: '본문 붙여넣기' }).click()
  await page.getByLabel('이력서 내용').fill(resumeText)
  await next(page)
  await page.getByRole('button', { name: '공고 바꾸기' }).click()
  await expect(page.getByLabel('공고 내용')).toHaveValue(jdText)
  await next(page)
  await page.getByRole('button', { name: '이력서 바꾸기' }).click()
  await expect(page.getByLabel('이력서 내용')).toHaveValue(resumeText)
  await next(page)
  await expect(page.getByRole('checkbox', { name: '면접 예상 질문도 받기' })).not.toBeChecked()
  await start(page)

  await expectResult(page)
  expect(analysisRequests).toEqual([{ jdText, resumeText }])
  const storage = await page.evaluate(() => ({
    local: { ...window.localStorage },
    session: { ...window.sessionStorage },
  }))
  expect(storage.local).toEqual({
    'jdsnack.analysis-input': JSON.stringify({ options: { jdMatch: false, ats: false, keyword: false, sentence: false } }),
  })
  expect(storage.session).toEqual({})
  await page.getByRole('button', { name: '다른 공고로 새 분석' }).click()
  await next(page)
  await expect(page.getByLabel('이력서 내용')).toHaveValue('')
})
