package com.jdsnack.jd;

import com.jdsnack.common.ApiException;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JdHtmlExtractorTest {

    private final JdHtmlExtractor extractor = new JdHtmlExtractor();

    @Test
    void extractsArticleContent() {
        String html = """
                <html>
                  <head><title>Backend Engineer</title></head>
                  <body>
                    <article>
                      <h1>Backend Engineer</h1>
                      <p>Spring Boot 기반 REST API 개발과 운영 경험이 필요합니다.</p>
                      <p>테스트 자동화와 배포 경험이 있으면 좋습니다.</p>
                    </article>
                  </body>
                </html>
                """;

        JdFetchResponse response = extractor.extract(html, "https://example.com/jobs/backend");

        assertEquals("Backend Engineer", response.title());
        assertEquals("static-html", response.fetchMode());
        assertEquals(
                "Spring Boot 기반 REST API 개발과 운영 경험이 필요합니다.\n" +
                        "테스트 자동화와 배포 경험이 있으면 좋습니다.",
                response.jdText()
        );
    }

    @Test
    void prefersSemanticJobDescriptionOverLongerNoiseBlock() {
        String html = """
                <html>
                  <head><title>Platform Backend Engineer</title></head>
                  <body>
                    <div class="company-story related-jobs">
                      관련 공고, 추천 포지션, 복지 소개, 회사 홍보 문구가 길게 반복됩니다.
                      관련 공고, 추천 포지션, 복지 소개, 회사 홍보 문구가 길게 반복됩니다.
                      관련 공고, 추천 포지션, 복지 소개, 회사 홍보 문구가 길게 반복됩니다.
                    </div>
                    <div class="job-description">
                      <h1>Platform Backend Engineer</h1>
                      <p>Spring Boot 기반 API 설계와 운영 경험이 필요합니다.</p>
                      <p>대용량 트래픽 대응, 테스트 자동화, 배포 파이프라인 경험을 우대합니다.</p>
                    </div>
                  </body>
                </html>
                """;

        JdFetchResponse response = extractor.extract(html, "https://example.com/jobs/platform");

        assertEquals(
                "Spring Boot 기반 API 설계와 운영 경험이 필요합니다.\n" +
                        "대용량 트래픽 대응, 테스트 자동화, 배포 파이프라인 경험을 우대합니다.",
                response.jdText()
        );
    }

    @Test
    void stripsPromotionalLeadFromStaticCareerFixture() throws IOException {
        String html = fixture("jd/fixtures/telktia-careers-backend-engineer.html");

        JdFetchResponse response = extractor.extract(html, "https://www.telktia.com/careers/backend-engineer");

        assertEquals("Backend Engineer | Telktia Careers", response.title());
        assertEquals(
                "플랫폼 백엔드 API를 설계하고 운영합니다.\n" +
                        "Spring Boot와 MySQL 기반 서비스 개발 경험이 필요합니다.\n" +
                        "테스트 자동화와 배포 파이프라인 개선 경험을 우대합니다.\n" +
                        "장애를 빠르게 분석하고 재발 방지까지 연결할 수 있어야 합니다.",
                response.jdText()
        );
    }

    @Test
    void trimsUnknownEnglishPromotionalLeadBeforeKoreanJdContent() {
        String html = """
                <html>
                  <head><title>Backend Engineer | Example Careers</title></head>
                  <body>
                    <section class="job-description">
                      <p>Build a meaningful future with a product-led team shaping the next generation of workflow tools.</p>
                      <p>백엔드 API를 설계하고 운영합니다.</p>
                      <p>Spring Boot와 데이터베이스 운영 경험이 필요합니다.</p>
                    </section>
                  </body>
                </html>
                """;

        JdFetchResponse response = extractor.extract(html, "https://example.com/careers/backend-engineer");

        assertEquals(
                "백엔드 API를 설계하고 운영합니다.\n" +
                        "Spring Boot와 데이터베이스 운영 경험이 필요합니다.",
                response.jdText()
        );
    }

    @Test
    void trimsDiscountPromotionalLeadBeforeJdContent() {
        String html = """
                <html>
                  <head><title>Backend Engineer | Example Careers</title></head>
                  <body>
                    <section class="job-description">
                      <p>We are currently offering a 20% discount to customers who upgrade this month.</p>
                      <p>백엔드 서비스 API를 설계하고 운영합니다.</p>
                      <p>Spring Boot와 MySQL 운영 경험이 필요합니다.</p>
                    </section>
                  </body>
                </html>
                """;

        JdFetchResponse response = extractor.extract(html, "https://example.com/careers/backend-engineer");

        assertEquals(
                "백엔드 서비스 API를 설계하고 운영합니다.\n" +
                        "Spring Boot와 MySQL 운영 경험이 필요합니다.",
                response.jdText()
        );
    }

    @Test
    void removesStickyApplyAndShareNoiseFromRealisticCareerFixture() throws IOException {
        String html = fixture("jd/fixtures/productive-careers-backend-engineer.html");

        JdFetchResponse response = extractor.extract(html, "https://productive.io/careers/backend-engineer/");

        assertEquals("Senior Backend Engineer - Productive", response.title());
        assertEquals(
                "분산 환경에서 안정적인 백엔드 서비스를 설계하고 운영합니다.\n" +
                        "Kafka, PostgreSQL, 관측성 도구를 활용한 장애 대응 경험이 필요합니다.\n" +
                        "제품 팀과 협업하며 요구사항을 서비스 구조로 구체화할 수 있어야 합니다.",
                response.jdText()
        );
    }

    @Test
    void extractsSaraminFixtureAndDetectsSourceSite() throws IOException {
        String html = fixture("jd/fixtures/saramin-backend-engineer.html");

        JdFetchResponse response = extractor.extract(html, "https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123456");

        assertEquals("백엔드 엔지니어 채용", response.title());
        assertEquals("saramin", response.sourceSite());
        assertEquals(
                "주요업무\n" +
                        "Spring Boot 기반 API 설계와 운영을 담당합니다.\n" +
                        "자격요건\n" +
                        "MySQL, Redis, 메시지 큐 기반 서비스 개발 경험이 필요합니다.\n" +
                        "우대사항\n" +
                        "테스트 자동화와 장애 대응 경험을 우대합니다.",
                response.jdText()
        );
    }

    @Test
    void extractsJobKoreaFixtureAndDetectsSourceSite() throws IOException {
        String html = fixture("jd/fixtures/jobkorea-backend-engineer.html");

        JdFetchResponse response = extractor.extract(
                html,
                "https://www.jobkorea.co.kr/Recruit/GI_Read/123456"
        );

        assertEquals("백엔드 엔지니어 | 잡코리아", response.title());
        assertEquals("jobkorea", response.sourceSite());
        assertEquals("static-html", response.fetchMode());
        assertEquals(
                "담당업무\n" +
                        "Spring Boot 기반 백엔드 API를 설계하고 운영합니다.\n" +
                        "Java와 Kotlin 서비스를 개발하고 장애 대응을 수행합니다.\n" +
                        "자격요건\n" +
                        "REST API와 데이터베이스 운영 경험이 필요합니다.\n" +
                        "테스트 자동화와 배포 파이프라인을 이해해야 합니다.\n" +
                        "우대사항\n" +
                        "클라우드 환경에서 협업하고 서비스 품질을 개선한 경험을 우대합니다.",
                response.jdText()
        );
    }

    @Test
    void removesJobKoreaNoiseFromFixture() throws IOException {
        String html = fixture("jd/fixtures/jobkorea-noise-heavy.html");

        JdFetchResponse response = extractor.extract(
                html,
                "https://jobkorea.co.kr/Recruit/GI_Read/654321"
        );

        assertEquals("jobkorea", response.sourceSite());
        assertTrue(response.jdText().contains("플랫폼 백엔드 API를 설계하고 운영하며 서비스 장애를 분석합니다."));
        assertTrue(response.jdText().contains("Spring Boot와 PostgreSQL 기반 서비스 개발 경험이 필요합니다."));
        assertTrue(response.jdText().contains("테스트 자동화와 배포 파이프라인 개선 경험을 우대합니다."));
        assertTrue(!response.jdText().contains("추천공고"));
        assertTrue(!response.jdText().contains("유사공고"));
        assertTrue(!response.jdText().contains("지원하기"));
        assertTrue(!response.jdText().contains("광고"));
    }

    @Test
    void shortJobKoreaFixtureThrowsEmptyContent() throws IOException {
        String html = fixture("jd/fixtures/jobkorea-empty-content.html");

        ApiException exception = assertThrows(ApiException.class,
                () -> extractor.extract(html, "https://www.jobkorea.co.kr/Recruit/GI_Read/333333"));

        assertEquals("JD_FETCH_EMPTY_CONTENT", exception.errorCode().name());
    }

    @Test
    void rejectsJobKoreaErrorPageFixture() throws IOException {
        String html = fixture("jd/fixtures/jobkorea-error-page.html");

        ApiException exception = assertThrows(ApiException.class,
                () -> extractor.extract(html, "https://www.jobkorea.co.kr/Recruit/GI_Read/444444"));

        assertEquals("JD_FETCH_UNSUPPORTED_SOURCE", exception.errorCode().name());
    }

    @Test
    void prefersSaraminRecruitDetailOverAiMatchPanel() throws IOException {
        String html = fixture("jd/fixtures/saramin-ai-match-noise.html");

        JdFetchResponse response = extractor.extract(html, "https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=222222");

        assertEquals("saramin", response.sourceSite());
        assertEquals(
                "서울 | 정규직\n" +
                        "주요업무\n" +
                        "백엔드 서비스 아키텍처를 설계하고 운영합니다.\n" +
                        "자격요건\n" +
                        "Java, Spring Boot 기반 서비스 개발 경험이 필요합니다.\n" +
                        "우대사항\n" +
                        "장애 대응과 테스트 자동화 경험을 우대합니다.",
                response.jdText()
        );
    }

    @Test
    void extractsSaraminDdContentInsteadOfAiMatchIntro() throws IOException {
        String html = fixture("jd/fixtures/saramin-ai-match-dd-content.html");

        JdFetchResponse response = extractor.extract(html, "https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=53849067");

        assertEquals("saramin", response.sourceSite());
        assertEquals(
                "주요업무\n" +
                        "Java/JSP 기반 웹 서비스를 개발합니다.\n" +
                        "자격요건\n" +
                        "Spring Framework와 Oracle 또는 MySQL 경험이 필요합니다.\n" +
                        "우대사항\n" +
                        "협업과 유지보수 경험을 우대합니다.",
                response.jdText()
        );
    }

    @Test
    void rejectsSaraminBadRequestErrorPage() throws IOException {
        String html = fixture("jd/fixtures/saramin-http-bad-request.html");

        ApiException exception = assertThrows(ApiException.class,
                () -> extractor.extract(html, "https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=53849067"));

        assertEquals("JD_FETCH_UNSUPPORTED_SOURCE", exception.errorCode().name());
    }

    @Test
    void rejectsSaraminAiMatchIntroOnlyPage() throws IOException {
        String html = fixture("jd/fixtures/saramin-ai-match-intro-only.html");

        ApiException exception = assertThrows(ApiException.class,
                () -> extractor.extract(html, "https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=53849067"));

        assertEquals("JD_FETCH_UNSUPPORTED_SOURCE", exception.errorCode().name());
    }

    @Test
    void shortSaraminCandidateThrowsEmptyContent() throws IOException {
        String html = fixture("jd/fixtures/saramin-short-content.html");

        ApiException exception = assertThrows(ApiException.class,
                () -> extractor.extract(html, "https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=333333"));

        assertEquals("JD_FETCH_EMPTY_CONTENT", exception.errorCode().name());
    }

    @Test
    void privacyAndFooterOnlyFixtureThrowsUnsupportedSource() throws IOException {
        String html = fixture("jd/fixtures/saramin-privacy-footer-only.html");

        ApiException exception = assertThrows(ApiException.class,
                () -> extractor.extract(html, "https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=999999"));

        assertEquals("JD_FETCH_UNSUPPORTED_SOURCE", exception.errorCode().name());
    }

    @Test
    void emptyCandidateThrowsEmptyContent() {
        String html = """
                <html>
                  <head><title>JD</title></head>
                  <body>
                    <article><p>짧음</p></article>
                  </body>
                </html>
                """;

        ApiException exception = assertThrows(ApiException.class,
                () -> extractor.extract(html, "https://example.com/jobs/backend"));

        assertEquals("JD_FETCH_EMPTY_CONTENT", exception.errorCode().name());
    }

    @Test
    void noCandidateThrowsUnsupportedSource() {
        String html = """
                <html>
                  <body>
                    <nav>menu</nav>
                    <footer>footer</footer>
                  </body>
                </html>
                """;

        ApiException exception = assertThrows(ApiException.class,
                () -> extractor.extract(html, "https://example.com/jobs/backend"));

        assertEquals("JD_FETCH_UNSUPPORTED_SOURCE", exception.errorCode().name());
    }

    private static final List<String> FULL_POSTING_LINES_IN_ORDER = List.of(
            "대한민국 산업 지능을 이어갑니다.",
            "Our Generation's Challenge",
            "대한민국은 GDP의 4분의 1 이상을 공장에서 만들어 내는 국가입니다.",
            "Join the Mission",
            "Software Engineer",
            "📋 주요업무",
            "각자의 강점에 따라 주로 맡는 영역이 있지만",
            "고객 현장 배포, 운영, 장애 대응까지 서비스 전 과정 참여",
            "Data Infrastructure",
            "대용량 시계열 데이터 저장소 설계와 성능 최적화",
            "Platform & Application",
            "AI Agent",
            "에이전트의 안전장치와 모니터링 구축",
            "📋 기술스택",
            "Data: Kafka, Flink, ClickHouse, PostgreSQL",
            "Infra: Docker, Linux",
            "📋 자격요건",
            "경력 무관 (신입 지원 가능)",
            "운영체제, 네트워크, 자료구조, 데이터베이스 등 컴퓨터공학 기본기",
            "📋 우대사항",
            "PLC, OPC UA, Modbus 등 산업 데이터와 프로토콜 경험",
            "📋 원하는 인재상",
            "AI를 적극적으로 쓰되, 결과를 검증한 뒤에 받아들이는 분",
            "🏠 근무조건",
            "고용형태 : 정규직(수습 3개월)",
            "점심 식대 지원: 팀원들의 든든한 하루를 위해 점심 식비와 커피 비용을 법인카드로 지원합니다.",
            "교육/세미나/컨퍼런스 지원",
            "🚀 채용절차",
            "🛎 유의사항"
    );

    @Test
    void keepsSectionHeadingsIntroAndBulletsOfSaraminDivListPosting() throws IOException {
        String html = fixture("jd/fixtures/saramin-full-posting-div-list.html");

        JdFetchResponse response = extractor.extract(
                html, "https://www.saramin.co.kr/zf_user/jobs/relay/view-detail?rec_idx=123456");

        assertEquals("saramin", response.sourceSite());
        assertContainsInOrder(response.jdText(), FULL_POSTING_LINES_IN_ORDER);
        assertTrue(response.jdText().contains("📋 자격요건\n경력 무관 (신입 지원 가능)\n"));
    }

    @Test
    void extractsSaraminTableAndLineBreakOnlyPosting() throws IOException {
        String html = fixture("jd/fixtures/saramin-full-posting-table-br.html");

        JdFetchResponse response = extractor.extract(
                html, "https://www.saramin.co.kr/zf_user/jobs/relay/view-detail?rec_idx=123456");

        assertEquals("saramin", response.sourceSite());
        assertContainsInOrder(response.jdText(), FULL_POSTING_LINES_IN_ORDER);
        assertTrue(response.jdText().contains("📋 우대사항\n- 스트리밍 처리(Kafka, Flink 등)와 시계열 데이터베이스 경험\n"));
    }

    @Test
    void extractsSaraminDivAndLineBreakOnlyPosting() {
        String html = """
                <html>
                  <head><title>백엔드 개발자 - 사람인</title></head>
                  <body>
                    <div class="user_content">
                      <div>주요업무<br>- Spring Boot 기반 API를 설계하고 운영합니다.<br>- 장애 대응과 성능 개선을 담당합니다.</div>
                      <div>자격요건<br>- Java 기반 서비스 개발 경험이 필요합니다.</div>
                      <div>우대사항<br>- 컴퓨터공학 등 관련 전공자</div>
                      <div>복리후생<br>- 점심 식대 지원</div>
                    </div>
                  </body>
                </html>
                """;

        JdFetchResponse response = extractor.extract(
                html, "https://www.saramin.co.kr/zf_user/jobs/relay/view-detail?rec_idx=123456");

        assertEquals(
                "주요업무\n"
                        + "- Spring Boot 기반 API를 설계하고 운영합니다.\n"
                        + "- 장애 대응과 성능 개선을 담당합니다.\n"
                        + "자격요건\n"
                        + "- Java 기반 서비스 개발 경험이 필요합니다.\n"
                        + "우대사항\n"
                        + "- 컴퓨터공학 등 관련 전공자\n"
                        + "복리후생\n"
                        + "- 점심 식대 지원",
                response.jdText()
        );
    }

    @Test
    void keepsShortJobBoardValuesButDropsInlineChromeLines() {
        String html = """
                <html>
                  <head><title>백엔드 개발자 | 잡코리아</title></head>
                  <body>
                    <section class="jobkorea-job-description">
                      <dl><dt>경력</dt><dd>신입</dd><dt>고용형태</dt><dd>정규직</dd></dl>
                      <h2>담당업무</h2>
                      <p>광고 플랫폼 백엔드 API를 개발합니다.</p>
                      <p>지원하기 저장하기 공유하기</p>
                      <div class="benefit_list"><h2>복리후생</h2><p>점심 식대와 교육비를 지원합니다.</p></div>
                    </section>
                  </body>
                </html>
                """;

        JdFetchResponse response = extractor.extract(html, "https://www.jobkorea.co.kr/Recruit/GI_Read/123456");

        assertEquals(
                "경력\n신입\n고용형태\n정규직\n담당업무\n광고 플랫폼 백엔드 API를 개발합니다.\n"
                        + "복리후생\n점심 식대와 교육비를 지원합니다.",
                response.jdText()
        );
        assertFalse(response.jdText().contains("지원하기"));
    }

    private void assertContainsInOrder(String text, List<String> expectedLines) {
        int cursor = 0;
        for (String expected : expectedLines) {
            int index = text.indexOf(expected, cursor);
            assertTrue(index >= 0, "missing or out of order: " + expected + "\n--- actual ---\n" + text);
            cursor = index + expected.length();
        }
    }

    private String fixture(String path) throws IOException {
        try (InputStream inputStream = getClass().getClassLoader().getResourceAsStream(path)) {
            if (inputStream == null) {
                throw new IOException("Fixture not found: " + path);
            }
            return new String(inputStream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
}
