package com.jdsnack.jd;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.analysis.AiUsageQuotaService;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.io.IOException;
import java.io.InputStream;
import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import javax.net.ssl.SSLSession;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentCaptor.forClass;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class JdFetchServiceTest {
    private static final String USER_ID = "jd-test-user";
    private static final String WANTED_RSC_PROPS = """
            {"initialData":{"id":404273,"status":"active","hidden":false,"is_private":false,
            "main_tasks":"Spring Boot로 채용 플랫폼의 서버 API를 개발하고 관계형 데이터베이스 조회 성능을 개선합니다.",
            "requirements":"Java 서비스 개발 경험과 운영 환경의 장애 대응 경험이 필요합니다."}}"""
            .replace("\n", "");
    private static final String WANTED_RSC_POSTING = "[\"$\",\"$L54\",null," + WANTED_RSC_PROPS + "]";

    private final AiUsageQuotaService quotaService = mock(AiUsageQuotaService.class);
    private final JdFetchLogRecorder recorder = mock(JdFetchLogRecorder.class);

    private JdFetchService fetchService(HttpClient client, JdHtmlExtractor extractor) {
        return new JdFetchService(client, client, extractor, mock(JdImageOcr.class), quotaService, recorder);
    }

    @Test
    @DisplayName("AC-05 / TC-05: 제목으로 나뉜 공고의 항목 수를 세고 없는 섹션은 0으로 반환한다")
    void headedPostingReturnsSectionCountsWithoutRequestingMorePages() throws Exception {
        HttpClient client = mock(HttpClient.class);
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, """
                        <html><head><title>백엔드 개발자 채용</title></head><body>
                          <section class="job-description">
                            <h2>주요업무</h2>
                            <p>Spring Boot 기반 API를 개발하고 운영합니다.</p>
                            <p>장애 원인을 분석하고 서비스의 응답 속도를 개선합니다.</p>
                            <h2>자격요건</h2>
                            <p>프로덕션 데이터베이스를 운영해 본 경험이 필요합니다.</p>
                            <h2>기술 스택</h2>
                            <p>Java, Spring Boot · PostgreSQL</p>
                          </section>
                        </body></html>
                        """));

        JdFetchResponse result = fetchService(client, new JdHtmlExtractor()).fetch(USER_ID,
                new JdFetchRequest("https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123456"));

        assertEquals("백엔드 개발자 채용", result.title());
        assertEquals(new JdFetchResponse.SectionCounts(2, 1, 0, 3), result.sectionCounts());
        verify(client).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
    }

    @Test
    void supportedSaraminUrlReturnsFetchedResponse() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdHtmlExtractor extractor = new JdHtmlExtractor();
        JdFetchService service = fetchService(httpClient, extractor);

        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, """
                        <html>
                          <head><title>백엔드 엔지니어 채용</title></head>
                          <body>
                            <section class="job-description">
                              <p>Spring Boot 기반 API 설계와 운영을 담당합니다.</p>
                              <p>MySQL 운영 경험이 필요합니다.</p>
                            </section>
                          </body>
                        </html>
                        """));

        JdFetchResponse response = service.fetch(USER_ID, new JdFetchRequest("https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123456"));

        assertEquals("saramin", response.sourceSite());
        assertEquals("static-html", response.fetchMode());
        assertEquals(new JdFetchResponse.SectionCounts(0, 0, 0, 0), response.sectionCounts());
    }

    @Test
    void supportedJobKoreaUrlReturnsFetchedResponse() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdFetchService service = fetchService(httpClient, new JdHtmlExtractor());
        String jobKoreaUrl = "https://www.jobkorea.co.kr/Recruit/GI_Read/123456";

        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(
                        200,
                        fixture("jd/fixtures/jobkorea-backend-engineer.html"),
                        URI.create(jobKoreaUrl)
                ));

        JdFetchResponse fetched = service.fetch(USER_ID, new JdFetchRequest(jobKoreaUrl));

        assertEquals("jobkorea", fetched.sourceSite());
        assertEquals("static-html", fetched.fetchMode());
        assertEquals(jobKoreaUrl, fetched.sourceUrl());
        assertTrue(fetched.jdText().contains("Spring Boot 기반 백엔드 API"));
    }

    @Test
    @DisplayName("AC-01 / TC-01: 사람인 모바일·relay·canonical 주소가 같은 상세 본문을 읽는다")
    void saraminMobileAndDesktopReadTheSamePosting() throws Exception {
        String relay = "https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123456";
        String canonical = "https://www.saramin.co.kr/zf_user/jobs/view?rec_idx=123456";
        String posting = """
                <section class="job-description">
                  <h2>주요업무</h2><p>Spring Boot 기반 API를 설계하고 운영합니다.</p>
                  <h2>자격요건</h2><p>MySQL과 테스트 자동화 업무 경험이 필요합니다.</p>
                </section>
                """;
        HttpClient client = mock(HttpClient.class);
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    URI uri = invocation.<HttpRequest>getArgument(0).uri();
                    String html = uri.toString().equals(relay) ? "<p>공고 상세 보기</p>" : posting;
                    return response(200, html, uri);
                });
        var service = fetchService(client, new JdHtmlExtractor());

        var mobile = service.fetch(USER_ID,
                new JdFetchRequest(" https://m.saramin.co.kr/job-search/view?rec_idx=00123456&utm_source=share#detail "));
        var desktop = service.fetch(USER_ID, new JdFetchRequest(relay));
        var web = service.fetch(USER_ID, new JdFetchRequest(canonical));

        assertEquals(desktop, mobile);
        assertEquals(mobile.jdText(), web.jdText());
        assertEquals(mobile.sectionCounts(), web.sectionCounts());
        assertEquals(new JdFetchResponse.SectionCounts(1, 1, 0, 0), mobile.sectionCounts());
        assertEquals("saramin", mobile.sourceSite());
        assertEquals(relay, mobile.sourceUrl());
        assertEquals(canonical, web.sourceUrl());
        var requests = forClass(HttpRequest.class);
        verify(client, times(5)).send(requests.capture(), any(HttpResponse.BodyHandler.class));
        var ajax = URI.create("https://www.saramin.co.kr/zf_user/jobs/relay/view-ajax");
        assertEquals(List.of(URI.create(relay), ajax, URI.create(relay), ajax, URI.create(canonical)),
                requests.getAllValues().stream().map(HttpRequest::uri).toList());
    }

    @ParameterizedTest
    @CsvSource({
            "http://saram.in/s/share123, https://saramin.co.kr/zf_user/jobs/view?rec_idx=123456",
            "http://r.saramin.co.kr/r=123456, https://m.saramin.co.kr/job-search/view?rec_idx=00123456&utm_source=share",
            "https://saram.in/s/share123, https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123456"
    })
    @DisplayName("AC-05·AC-06 / TC-06: 단축 주소를 데스크톱 relay 주소로 정규화하고 같은 공고를 수집한다")
    void shortSaraminLinksReturnTheSamePosting(String shortUrl, String landingUrl) throws Exception {
        URI shortUri = URI.create(shortUrl);
        URI relay = URI.create("https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123456");
        String posting = """
                <section class="job-description">
                  <h2>주요업무</h2><p>Spring Boot 기반 API를 설계하고 운영합니다.</p>
                  <h2>자격요건</h2><p>MySQL과 테스트 자동화 업무 경험이 필요합니다.</p>
                </section>
                """;
        HttpClient client = mock(HttpClient.class);
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(redirect(shortUri, landingUrl), response(200, posting, relay),
                        response(200, posting, relay));
        var service = fetchService(client, new JdHtmlExtractor());

        var shortened = service.fetch(USER_ID, new JdFetchRequest(shortUrl));
        var desktop = service.fetch(USER_ID, new JdFetchRequest(relay.toString()));

        assertEquals(desktop, shortened);
        assertEquals("saramin", shortened.sourceSite());
        assertEquals(relay.toString(), shortened.sourceUrl());
        assertEquals(new JdFetchResponse.SectionCounts(1, 1, 0, 0), shortened.sectionCounts());
        var requests = forClass(HttpRequest.class);
        verify(client, times(3)).send(requests.capture(), any(HttpResponse.BodyHandler.class));
        assertEquals(List.of(shortUri, relay, relay), requests.getAllValues().stream().map(HttpRequest::uri).toList());
        verifyNoInteractions(quotaService);
    }

    @Test
    @DisplayName("AC-05 / TC-06: 상대 경로와 다른 사람인 단축 주소를 거쳐 세 번째 이동에서 도착한다")
    void followsAllowedShortLinksUpToLimit() throws Exception {
        URI start = URI.create("http://saram.in/s/start");
        URI relative = URI.create("http://saram.in/s/next");
        URI intermediate = URI.create("https://r.saramin.co.kr/r=123456");
        URI relay = URI.create("https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123456");
        HttpClient client = mock(HttpClient.class);
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(redirect(start, "/s/next"), redirect(relative, intermediate.toString()),
                        redirect(intermediate, "https://m.saramin.co.kr/job-search/view?rec_idx=123456"),
                        response(200, fixture("jd/fixtures/saramin-backend-engineer.html"), relay));

        var result = fetchService(client, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(start.toString()));

        assertEquals(relay.toString(), result.sourceUrl());
        var requests = forClass(HttpRequest.class);
        verify(client, times(4)).send(requests.capture(), any(HttpResponse.BodyHandler.class));
        assertEquals(List.of(start, relative, intermediate, relay),
                requests.getAllValues().stream().map(HttpRequest::uri).toList());
    }

    @ParameterizedTest
    @CsvSource({
            "http://saram.in/other/share, JD_FETCH_UNSUPPORTED_SOURCE",
            "http://r.saramin.co.kr/other, JD_FETCH_UNSUPPORTED_SOURCE",
            "http://r.saramin.co.kr/r=, INVALID_JD_URL",
            "http://r.saramin.co.kr/r=abc, INVALID_JD_URL",
            "http://saram.in:80/s/share, INVALID_JD_URL"
    })
    @DisplayName("AC-05 / TC-07: 허용하지 않은 단축 입력은 외부 요청 전에 거절한다")
    void invalidSaraminShortInputDoesNotFetch(String url, ErrorCode code) {
        HttpClient client = mock(HttpClient.class);
        var service = fetchService(client, new JdHtmlExtractor());

        assertEquals(code, assertThrows(ApiException.class,
                () -> service.fetch(USER_ID, new JdFetchRequest(url))).errorCode());
        verifyNoInteractions(client, quotaService);
    }

    @ParameterizedTest
    @CsvSource(value = {
            "200 | https://www.saramin.co.kr/zf_user/jobs/view?rec_idx=123456 | JD_FETCH_UNSUPPORTED_SOURCE",
            "302 | https://www.jobkorea.co.kr/Recruit/GI_Read/123456 | JD_FETCH_UNSUPPORTED_SOURCE",
            "302 | https://www.saramin.co.kr/zf_user/ | JD_FETCH_UNSUPPORTED_SOURCE",
            "302 | https://m.saramin.co.kr/job-search/view | JD_FETCH_UNSUPPORTED_SOURCE",
            "302 | https://www.saramin.co.kr/zf_user/jobs/view?rec_idx=12&rec_idx=34 | JD_FETCH_UNSUPPORTED_SOURCE",
            "302 | https://www.saramin.co.kr/zf_user/jobs/view?rec_idx=abc | JD_FETCH_UNSUPPORTED_SOURCE",
            "302 | https://saram.in/other | JD_FETCH_UNSUPPORTED_SOURCE",
            "302 | http://127.0.0.1/ | JD_FETCH_UNSUPPORTED_SOURCE",
            "302 | https://m.saramin.co.kr:443/job-search/view?rec_idx=123456 | JD_FETCH_UNSUPPORTED_SOURCE",
            "302 | https://www.saramin.co.kr:/zf_user/jobs/view?rec_idx=123456 | JD_FETCH_UNSUPPORTED_SOURCE",
            "302 | https://user@www.saramin.co.kr/zf_user/jobs/view?rec_idx=123456 | JD_FETCH_UNSUPPORTED_SOURCE",
            "302 | ftp://saram.in/s/share | JD_FETCH_UNSUPPORTED_SOURCE",
            "302 | | JD_FETCH_FAILED",
            "302 | https://[ | JD_FETCH_FAILED"
    }, delimiter = '|')
    @DisplayName("AC-05 / TC-07: 비공고 응답과 허용 범위 밖 또는 잘못된 이동을 거절한다")
    void shortLinkStopsBeforeUnsafeOrInvalidRedirect(int status, String location, ErrorCode expected)
            throws Exception {
        URI start = URI.create("http://saram.in/s/share123");
        HttpClient client = mock(HttpClient.class);
        var headers = location == null ? Map.<String, List<String>>of() : Map.of("Location", List.of(location));
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(status, "<p>안내 페이지</p>", start, headers));

        var service = fetchService(client, new JdHtmlExtractor());
        assertEquals(expected, assertThrows(ApiException.class,
                () -> service.fetch(USER_ID, new JdFetchRequest(start.toString()))).errorCode());
        verify(client, times(1)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        verifyNoInteractions(quotaService);
    }

    @Test
    @DisplayName("AC-05 / TC-07: 세 번 이동한 뒤 다음 주소를 요청하지 않는다")
    void shortLinkDoesNotFollowFourthRedirect() throws Exception {
        var start = URI.create("http://saram.in/s/start");
        HttpClient client = mock(HttpClient.class);
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    URI uri = invocation.<HttpRequest>getArgument(0).uri();
                    return redirect(uri, uri.getRawPath() + "x");
                });

        var service = fetchService(client, new JdHtmlExtractor());
        assertEquals(ErrorCode.JD_FETCH_FAILED, assertThrows(ApiException.class,
                () -> service.fetch(USER_ID, new JdFetchRequest(start.toString()))).errorCode());
        verify(client, times(4)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        verifyNoInteractions(quotaService);
    }

    private HttpResponse<InputStream> redirect(URI from, String location) {
        return response(302, "", from, Map.of("Location", List.of(location)));
    }

    @ParameterizedTest
    @CsvSource({
            "https://m.saramin.co.kr/job-search/view, INVALID_JD_URL",
            "https://m.saramin.co.kr/job-search/view?rec_idx=0, INVALID_JD_URL",
            "https://m.saramin.co.kr/job-search/view?rec_idx=abc, INVALID_JD_URL",
            "https://m.saramin.co.kr/job-search/view?rec_idx=12&%72ec_idx=34, INVALID_JD_URL",
            "https://m.jobkorea.co.kr/Recruit/GI_Read/, INVALID_JD_URL",
            "https://m.jobkorea.co.kr/Recruit/GI_Read/abc, INVALID_JD_URL",
            "https://m.jobkorea.co.kr/Recruit/GI_Read/-12, INVALID_JD_URL",
            "https://m.saramin.co.kr/job-search/list?rec_idx=123, JD_FETCH_UNSUPPORTED_SOURCE",
            "https://m.jobkorea.co.kr/info/other.asp?Gno=123, JD_FETCH_UNSUPPORTED_SOURCE",
            "https://m.jobkorea.co.kr.example.com/Recruit/GI_Read/123, JD_FETCH_UNSUPPORTED_SOURCE",
            "https://m.jobkorea.co.kr:443/Recruit/GI_Read/123, INVALID_JD_URL",
            "https://someone@m.saramin.co.kr/job-search/view?rec_idx=123, INVALID_JD_URL",
            "https://192.168.1.1/Recruit/GI_Read/123, INVALID_JD_URL"
    })
    @DisplayName("AC-05 / TC-08: 지원하지 않는 모바일 입력은 요청이나 OCR 없이 거절한다")
    void invalidMobileInputStopsBeforeNetwork(String url, ErrorCode expected) {
        HttpClient http = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        var service = new JdFetchService(http, http, new JdHtmlExtractor(), ocr, quotaService, recorder);

        assertEquals(expected, assertThrows(ApiException.class,
                () -> service.fetch(USER_ID, new JdFetchRequest(url))).errorCode());
        verifyNoInteractions(http, ocr, quotaService);
    }

    @ParameterizedTest
    @ValueSource(strings = {"Gno", "gno", "%47NO"})
    @DisplayName("AC-03 / TC-04: 잡코리아 앱 공유 주소에서 공고 ID만 읽고 데스크톱 공고를 요청한다")
    void jobKoreaAppShareReadsTheSameDesktopPosting(String idKey) throws Exception {
        URI desktop = URI.create("https://www.jobkorea.co.kr/Recruit/GI_Read/123456");
        String html = fixture("jd/fixtures/jobkorea-backend-engineer.html");
        HttpClient client = mock(HttpClient.class);
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> response(200, html, desktop));
        var service = fetchService(client, new JdHtmlExtractor());

        var shared = service.fetch(USER_ID, new JdFetchRequest("https://m.jobkorea.co.kr/info/app_down.asp?"
                + "positionId=98765&" + idKey + "=00123456&utm_source=share"));
        var direct = service.fetch(USER_ID, new JdFetchRequest(desktop.toString()));

        assertEquals(direct, shared);
        assertEquals("jobkorea", shared.sourceSite());
        assertEquals("static-html", shared.fetchMode());
        assertEquals(desktop.toString(), shared.sourceUrl());
        var requests = forClass(HttpRequest.class);
        verify(client, times(2)).send(requests.capture(), any(HttpResponse.BodyHandler.class));
        assertEquals(List.of(desktop, desktop), requests.getAllValues().stream().map(HttpRequest::uri).toList());
        verifyNoInteractions(quotaService);
    }

    @ParameterizedTest
    @ValueSource(strings = {"positionId=123", "Gno", "Gno=", "Gno=0", "Gno=-1", "Gno=12a", "Gno=１２",
            "Gno=123&gno=123", "Gno=123&%67No=456"})
    @DisplayName("AC-03 / TC-04: 누락·중복·잘못된 잡코리아 앱 공유 ID는 수집 전에 거절한다")
    void invalidJobKoreaAppShareIdStopsBeforeNetwork(String query) {
        HttpClient client = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        var service = new JdFetchService(client, client, new JdHtmlExtractor(), ocr, quotaService, recorder);

        assertEquals(ErrorCode.INVALID_JD_URL, assertThrows(ApiException.class, () -> service.fetch(USER_ID,
                new JdFetchRequest("https://m.jobkorea.co.kr/info/app_down.asp?" + query))).errorCode());
        verifyNoInteractions(client, ocr, quotaService);
    }

    @Test
    @DisplayName("AC-04 / TC-05: 제목과 줄바꿈이 있는 공유 문구에서 공고 링크 하나를 읽는다")
    void sharedTextReturnsSamePostingAsItsSingleUrl() throws Exception {
        URI desktop = URI.create("https://www.jobkorea.co.kr/Recruit/GI_Read/123456");
        String html = fixture("jd/fixtures/jobkorea-backend-engineer.html");
        HttpClient client = mock(HttpClient.class);
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> response(200, html, desktop));
        var service = fetchService(client, new JdHtmlExtractor());

        var shared = service.fetch(USER_ID, new JdFetchRequest("잡코리아 | 백엔드 개발자 채용\r\n" + desktop + "  \n"));
        var direct = service.fetch(USER_ID, new JdFetchRequest(desktop.toString()));

        assertEquals(direct, shared);
        var requests = forClass(HttpRequest.class);
        verify(client, times(2)).send(requests.capture(), any(HttpResponse.BodyHandler.class));
        assertEquals(List.of(desktop, desktop), requests.getAllValues().stream().map(HttpRequest::uri).toList());
    }

    @ParameterizedTest
    @ValueSource(strings = {"백엔드 개발자 채용", "제목\nhttps://",
            "제목\nhttps://www.jobkorea.co.kr/Recruit/GI_Read/123456\nhttps://example.org/job",
            "https://example.org/job https://www.jobkorea.co.kr/Recruit/GI_Read/123456"})
    @DisplayName("AC-04 / TC-05: URL이 없거나 두 개인 공유 문구는 수집 전에 거절한다")
    void invalidSharedTextStopsBeforeNetwork(String input) {
        HttpClient client = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        var service = new JdFetchService(client, client, new JdHtmlExtractor(), ocr, quotaService, recorder);

        assertEquals(ErrorCode.INVALID_JD_URL, assertThrows(ApiException.class,
                () -> service.fetch(USER_ID, new JdFetchRequest(input))).errorCode());
        verifyNoInteractions(client, ocr, quotaService);
    }

    @Test
    void saraminRelayViewFallsBackToAjaxWhenStaticPageHasNoJobDetail() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdFetchService service = fetchService(httpClient, new JdHtmlExtractor());

        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, """
                        <html>
                          <head><title>[(주)테스트] 백엔드 개발자 채용 - 사람인</title></head>
                          <body>
                            <div class="jview_wing">사람인 인공지능 기술 기반으로 맞춤 공고를 추천해드리는 서비스입니다.</div>
                          </body>
                        </html>
                        """))
                .thenReturn(response(200, """
                        <div class="wrap_jv_cont">
                          <h1 class="tit_job">백엔드 개발자 채용</h1>
                          <div class="jv_cont jv_summary">
                            <div class="cont">
                              <dl><dt>담당업무</dt><dd>Spring Boot 기반 API 설계와 Java 서비스 개발을 담당합니다.</dd></dl>
                              <dl><dt>자격요건</dt><dd>MySQL 운영 경험과 REST API 구현 경험이 필요합니다.</dd></dl>
                              <dl><dt>우대사항</dt><dd>테스트 자동화와 배포 경험을 우대합니다.</dd></dl>
                            </div>
                          </div>
                        </div>
                        """));

        JdFetchResponse response = service.fetch(USER_ID, new JdFetchRequest(
                "https://www.saramin.co.kr/zf_user/jobs/relay/view?view_type=search&rec_idx=53864907&t_ref=search&t_ref_content=generic"
        ));

        assertEquals("saramin", response.sourceSite());
        assertEquals("static-html", response.fetchMode());
        assertTrue(response.jdText().contains("Spring Boot 기반 API 설계"));

        var requestCaptor = forClass(HttpRequest.class);
        verify(httpClient, times(2)).send(requestCaptor.capture(), any(HttpResponse.BodyHandler.class));
        HttpRequest ajaxRequest = requestCaptor.getAllValues().get(1);
        assertEquals("POST", ajaxRequest.method());
        assertEquals("/zf_user/jobs/relay/view-ajax", ajaxRequest.uri().getPath());
    }

    @Test
    void saraminAjaxTemporaryAndPermanentRedirectsPreservePostAndFormBody() throws Exception {
        String url = "https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123456";
        URI ajaxUri = URI.create("https://www.saramin.co.kr/zf_user/jobs/relay/view-ajax");
        for (int status : new int[]{307, 308}) {
            HttpClient client = mock(HttpClient.class);
            when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                    .thenReturn(response(200, """
                            <html><body><div>추천공고만 표시되는 페이지입니다.</div></body></html>
                            """, URI.create(url)))
                    .thenReturn(response(status, "", ajaxUri, java.util.Map.of(
                            "Location", java.util.List.of("/zf_user/jobs/relay/view-ajax?redirected=1")
                    )))
                    .thenReturn(response(200, """
                            <div class="wrap_jv_cont"><div class="jv_cont jv_summary"><div class="cont">
                            <dl><dt>담당업무</dt><dd>Spring Boot 기반 API 설계와 Java 서비스 개발을 담당합니다.</dd></dl>
                            <dl><dt>자격요건</dt><dd>MySQL 운영 경험과 REST API 구현 경험이 필요합니다.</dd></dl>
                            <dl><dt>우대사항</dt><dd>테스트 자동화와 배포 경험을 우대합니다.</dd></dl>
                            </div></div></div>
                            """, URI.create("https://www.saramin.co.kr/zf_user/jobs/relay/view-ajax?redirected=1")));

            JdFetchResponse result = fetchService(client, new JdHtmlExtractor())
                    .fetch(USER_ID, new JdFetchRequest(url));
            assertEquals("saramin", result.sourceSite());
            assertTrue(result.jdText().contains("Spring Boot 기반 API"));

            var requests = forClass(HttpRequest.class);
            verify(client, times(3)).send(requests.capture(), any(HttpResponse.BodyHandler.class));
            HttpRequest originalAjax = requests.getAllValues().get(1);
            HttpRequest redirectedAjax = requests.getAllValues().get(2);
            assertEquals("POST", originalAjax.method());
            assertEquals("POST", redirectedAjax.method(), "HTTP " + status);
            assertEquals("redirected=1", redirectedAjax.uri().getQuery());
            assertEquals(originalAjax.bodyPublisher().orElseThrow(),
                    redirectedAjax.bodyPublisher().orElseThrow(), "form body must be replayed");
            assertTrue(redirectedAjax.bodyPublisher().orElseThrow().contentLength() > 0);
            assertEquals("application/x-www-form-urlencoded; charset=UTF-8",
                    redirectedAjax.headers().firstValue("Content-Type").orElseThrow());
        }
    }

    @Test
    void saraminAjaxSeeOtherRedirectUsesGet() throws Exception {
        String url = "https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123456";
        HttpClient client = mock(HttpClient.class);
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, "<div>추천공고 목록</div>", URI.create(url)))
                .thenReturn(response(303, "",
                        URI.create("https://www.saramin.co.kr/zf_user/jobs/relay/view-ajax"),
                        java.util.Map.of("Location", java.util.List.of("/zf_user/jobs/relay/view-detail?rec_idx=123456"))))
                .thenReturn(response(200, """
                        <div class="user_content">
                        <h3>주요업무</h3><p>Java Spring Boot API 개발을 담당합니다.</p>
                        <h3>자격요건</h3><p>SQL과 백엔드 서비스 운영 경험을 요구합니다.</p>
                        <h3>우대사항</h3><p>테스트 자동화 경험을 우대합니다.</p></div>
                        """, URI.create("https://www.saramin.co.kr/zf_user/jobs/relay/view-detail?rec_idx=123456")));
        JdFetchResponse result = fetchService(client, new JdHtmlExtractor())
                .fetch(USER_ID, new JdFetchRequest(url));
        assertEquals("saramin", result.sourceSite());
        var requests = forClass(HttpRequest.class);
        verify(client, times(3)).send(requests.capture(), any(HttpResponse.BodyHandler.class));
        HttpRequest redirected = requests.getAllValues().get(2);
        assertEquals("GET", redirected.method());
        assertTrue(redirected.bodyPublisher().isEmpty());
    }

    @Test
    void saraminRelayViewLoadsDetailIframeWhenAjaxUsesIframeContent() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdFetchService service = fetchService(httpClient, new JdHtmlExtractor());

        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, """
                        <html>
                          <head><title>[(주)테스트] 자바 클라이언트 개발 - 사람인</title></head>
                          <body>
                            <div class="jview_wing">사람인 인공지능 기술 기반으로 맞춤 공고를 추천해드리는 서비스입니다.</div>
                          </body>
                        </html>
                        """))
                .thenReturn(response(200, """
                        <div class="wrap_jv_cont">
                          <div class="jv_cont jv_detail">
                            <iframe class="iframe_content" src="/zf_user/jobs/relay/view-detail?rec_idx=53815724&rec_seq=0&t_ref=search"></iframe>
                          </div>
                        </div>
                        """))
                .thenReturn(response(200, """
                        <html>
                          <body>
                            <div class="user_content">
                              <h3>주요업무</h3>
                              <pre>LG U+ 기업메시징 자바 클라이언트 아키텍처 설계 및 개발을 담당합니다.</pre>
                              <h3>자격요건</h3>
                              <pre>Java 17, Spring Boot 3, Gradle 기반 상용 서비스 개발 및 운영 경험이 필요합니다.</pre>
                              <h3>우대사항</h3>
                              <pre>JUnit5 테스트 자동화와 Pull Request 기반 코드리뷰 경험을 우대합니다.</pre>
                            </div>
                          </body>
                        </html>
                        """));

        JdFetchResponse response = service.fetch(USER_ID, new JdFetchRequest(
                "https://www.saramin.co.kr/zf_user/jobs/relay/view?view_type=search&rec_idx=53815724&t_ref=search&t_ref_content=generic"
        ));

        assertEquals("saramin", response.sourceSite());
        assertTrue(response.jdText().contains("기업메시징 자바 클라이언트"));
        assertTrue(response.jdText().contains("Spring Boot 3"));

        var requestCaptor = forClass(HttpRequest.class);
        verify(httpClient, times(3)).send(requestCaptor.capture(), any(HttpResponse.BodyHandler.class));
        assertEquals("/zf_user/jobs/relay/view-detail", requestCaptor.getAllValues().get(2).uri().getPath());
    }

    @Test
    void saraminRelayViewLoadsDirectDetailWhenAjaxHasNoJobDetail() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdFetchService service = fetchService(httpClient, new JdHtmlExtractor());

        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, """
                        <html>
                          <head><title>[(주)이노시스컴퍼니] JAVA 신입/경력 개발자 모집 - 사람인</title></head>
                          <body>
                            <div class="jview_wing">사람인 인공지능 기술 기반으로 맞춤 공고를 추천해드리는 서비스입니다.</div>
                            <footer>개인정보 보호 채용 절차 안내</footer>
                          </body>
                        </html>
                        """))
                .thenReturn(response(200, """
                        <div class="relay-empty">
                          <p>개인정보 보호 채용 절차 안내와 AI매치 추천공고만 표시됩니다.</p>
                        </div>
                        """))
                .thenReturn(response(200, """
                        <html>
                          <body>
                            <div class="user_content">
                              <h3>주요업무</h3>
                              <pre>JAVA 기반 기업 메시징 서비스 클라이언트와 서버 API를 개발합니다.</pre>
                              <h3>자격요건</h3>
                              <pre>Java, Spring Framework, SQL 기반 웹 서비스 개발 경험이 필요합니다.</pre>
                              <h3>우대사항</h3>
                              <pre>운영 환경 장애 대응과 Git 기반 협업 경험을 우대합니다.</pre>
                            </div>
                          </body>
                        </html>
                        """));

        JdFetchResponse response = service.fetch(USER_ID, new JdFetchRequest(
                "https://www.saramin.co.kr/zf_user/jobs/relay/view?view_type=search&rec_idx=53815724&location=ts&searchword=%EC%9E%90%EB%B0%94&searchType=recently&paid_fl=n&search_uuid=ffa67e8c-4ae8-4f89-94ea-2dd1cedaa968&t_ref=search&t_ref_content=generic#seq=0"
        ));

        assertEquals("saramin", response.sourceSite());
        assertTrue(response.jdText().contains("기업 메시징 서비스"));
        assertTrue(response.jdText().contains("Spring Framework"));

        var requestCaptor = forClass(HttpRequest.class);
        verify(httpClient, times(3)).send(requestCaptor.capture(), any(HttpResponse.BodyHandler.class));
        HttpRequest detailRequest = requestCaptor.getAllValues().get(2);
        assertEquals("GET", detailRequest.method());
        assertEquals("/zf_user/jobs/relay/view-detail", detailRequest.uri().getPath());
        assertEquals("rec_idx=53815724&rec_seq=0&t_ref=search&t_ref_content=generic", detailRequest.uri().getQuery());
    }

    @Test
    void localhostUrlIsRejected() {
        JdFetchService service = fetchService(mock(HttpClient.class), new JdHtmlExtractor());

        ApiException exception = assertThrows(ApiException.class,
                () -> service.fetch(USER_ID, new JdFetchRequest("http://localhost:8080/internal")));

        assertEquals("INVALID_JD_URL", exception.errorCode().name());
        // AC-04 / TC-07: 입력 검증 실패에는 OCR 예약이 없다.
        verifyNoInteractions(quotaService);
    }

    @Test
    void privateIpUrlIsRejected() {
        JdFetchService service = fetchService(mock(HttpClient.class), new JdHtmlExtractor());

        ApiException exception = assertThrows(ApiException.class,
                () -> service.fetch(USER_ID, new JdFetchRequest("https://192.168.0.10/job")));

        assertEquals("INVALID_JD_URL", exception.errorCode().name());
    }

    @Test
    void metadataIpUrlIsRejected() {
        JdFetchService service = fetchService(mock(HttpClient.class), new JdHtmlExtractor());

        ApiException exception = assertThrows(ApiException.class,
                () -> service.fetch(USER_ID, new JdFetchRequest("http://169.254.169.254/latest/meta-data")));

        assertEquals("INVALID_JD_URL", exception.errorCode().name());
    }

    @Test
    void unsupportedDomainReturnsUnsupportedSource() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdFetchService service = fetchService(httpClient, new JdHtmlExtractor());

        ApiException exception = assertThrows(ApiException.class,
                () -> service.fetch(USER_ID, new JdFetchRequest("https://jobs.ashbyhq.com/company/backend")));

        assertEquals("JD_FETCH_UNSUPPORTED_SOURCE", exception.errorCode().name());
        verify(httpClient, never()).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
    }

    @Test
    void fetchIoFailureReturnsBadGateway() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdFetchService service = fetchService(httpClient, new JdHtmlExtractor());
        doThrow(new IOException("timeout"))
                .when(httpClient)
                .send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));

        ApiException exception = assertThrows(ApiException.class,
                () -> service.fetch(USER_ID, new JdFetchRequest("https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123456")));

        assertEquals("JD_FETCH_FAILED", exception.errorCode().name());
    }

    @Test
    void interruptedFetchReturnsBadGateway() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdFetchService service = fetchService(httpClient, new JdHtmlExtractor());
        doThrow(new InterruptedException("interrupted"))
                .when(httpClient)
                .send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));

        ApiException exception = assertThrows(ApiException.class,
                () -> service.fetch(USER_ID, new JdFetchRequest("https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123456")));

        assertEquals("JD_FETCH_FAILED", exception.errorCode().name());
    }

    @Test
    void nonSuccessfulHttpStatusReturnsBadGateway() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdFetchService service = fetchService(httpClient, new JdHtmlExtractor());
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(302, "<html><body>redirect</body></html>"));

        ApiException exception = assertThrows(ApiException.class,
                () -> service.fetch(USER_ID, new JdFetchRequest("https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123456")));

        assertEquals("JD_FETCH_FAILED", exception.errorCode().name());
    }

    @Test
    void oversizedResponseReturnsBadGateway() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdFetchService service = fetchService(httpClient, new JdHtmlExtractor());
        String body = "a".repeat(1_000_001);
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, body));

        ApiException exception = assertThrows(ApiException.class,
                () -> service.fetch(USER_ID, new JdFetchRequest("https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123456")));

        assertEquals("JD_FETCH_FAILED", exception.errorCode().name());
    }

    @Test
    void missingHtmlContentTypeIsRejectedWithoutParsingBody() throws Exception {
        String url = "https://www.wanted.co.kr/wd/400228";
        HttpClient client = mock(HttpClient.class);
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, fixture("jd/fixtures/wanted-static.html"),
                        URI.create(url), java.util.Map.of()));

        ApiException error = assertThrows(ApiException.class, () ->
                fetchService(client, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)));
        assertEquals("JD_FETCH_FAILED", error.errorCode().name());
        verify(client, times(1)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
    }

    @Test
    void redirectOutsideAllowlistReturnsBadGateway() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdFetchService service = fetchService(httpClient, new JdHtmlExtractor());
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(
                        200,
                        fixture("jd/fixtures/jobkorea-backend-engineer.html"),
                        URI.create("https://example.com/jobs/redirected")
                ));

        ApiException exception = assertThrows(ApiException.class,
                () -> service.fetch(USER_ID, new JdFetchRequest("https://jobkorea.co.kr/Recruit/GI_Read/123456")));

        assertEquals("JD_FETCH_FAILED", exception.errorCode().name());
    }

    @Test
    @DisplayName("AC-01 / TC-01: 원티드 추적 쿼리가 공고 본문 수집에 영향을 주지 않는다")
    void wantedStaticHtmlReturnsJobDescriptionWithoutRecommendationNoise() throws Exception {
        String url = "https://www.wanted.co.kr/wd/400228";
        String shareUrl = url + "?utm_source=share";
        String html = fixture("jd/fixtures/wanted-static.html");
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> response(200, html, invocation.<HttpRequest>getArgument(0).uri()));

        var service = fetchService(http, new JdHtmlExtractor());
        JdFetchResponse result = service.fetch(USER_ID, new JdFetchRequest(url));
        JdFetchResponse shared = service.fetch(USER_ID, new JdFetchRequest(shareUrl));

        assertEquals("wanted", result.sourceSite());
        assertEquals("static-html", result.fetchMode());
        assertEquals(url, result.sourceUrl());
        assertTrue(result.jdText().contains("Spring Boot 기반 REST API"));
        assertTrue(result.jdText().contains("MySQL 데이터베이스 설계"));
        assertTrue(!result.jdText().contains("추천 채용공고"));
        assertTrue(!result.jdText().contains("예비 텍스트"));
        assertEquals("wanted", shared.sourceSite());
        assertEquals(shareUrl, shared.sourceUrl());
        assertEquals(result.jdText(), shared.jdText());
        assertEquals(result.sectionCounts(), shared.sectionCounts());
    }

    @Test
    void wantedCollapsedArticleUsesFullEmbeddedPostingWithSectionTitles() throws Exception {
        String url = "https://www.wanted.co.kr/wd/382907";
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, fixture("jd/fixtures/wanted-collapsed.html"), URI.create(url)));

        JdFetchResponse result = fetchService(http, new JdHtmlExtractor())
                .fetch(USER_ID, new JdFetchRequest(url));

        assertEquals("wanted", result.sourceSite());
        assertEquals("static-html", result.fetchMode());
        String text = result.jdText();
        List<String> expectedInOrder = List.of(
                "포지션 상세\n플로우는 SaaS와 고객사 환경에 직접 구축되는 엔터프라이즈",
                "대한민국 No.1 AI Work Agent 플로우와 함께 성장하실 개발자 여러분의 지원을 기다립니다.",
                "주요업무\n• 플로우 웹서비스 신규 기능 개발 및 유지 보수\n• 프론트엔드 화면 및 백엔드 REST API 개발",
                "자격요건\n• Java 또는 JavaScript 언어를 활용한 개발 경험",
                "우대사항\n• Spring, NestJS와 같은 웹 프레임워크 기반 서비스 개발 경험",
                "• 컴퓨터공학 등 관련 전공자",
                "혜택 및 복지\n• 유연출근제도 시행 (8시~10시 30분 출근)",
                "채용 전형\n서류평가 - 과제전형 - 인적성검사 - 실무인터뷰 - 컬쳐인터뷰 - 처우협의 - 최종합격",
                "• 신입/경력 여부와 상관없이 4개월의 수습기간을 가진 후",
                "※ 공통질문 (자기소개서에 반드시 포함해주세요)\n1. 플로우에 입사하여 어떤 기능을 개발해 보고 싶으신가요?"
        );
        int cursor = 0;
        for (String expected : expectedInOrder) {
            int index = text.indexOf(expected, cursor);
            assertTrue(index >= 0, "missing or out of order: " + expected + "\n--- actual ---\n" + text);
            cursor = index + expected.length();
        }
        assertTrue(text.contains("\n\n자격요건\n"));
        assertTrue(!text.contains("상세 정보 더 보기"));
        assertTrue(!text.contains("추천 채용공고"));
    }

    @Test
    void wantedNextDataExtractsActualJobSectionsWithoutRenderedArticle() throws Exception {
        String url = "https://www.wanted.co.kr/wd/400228?ref=bookmark";
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, fixture("jd/fixtures/wanted-next-data.html"), URI.create(url)));

        JdFetchResponse result = fetchService(http, new JdHtmlExtractor())
                .fetch(USER_ID, new JdFetchRequest(url));

        assertEquals("wanted", result.sourceSite());
        assertEquals("static-html", result.fetchMode());
        assertTrue(result.jdText().contains("Spring Boot를 사용하여 서버 API"));
        assertTrue(result.jdText().contains("클라우드 서비스 운영 경험"));
        assertTrue(!result.jdText().contains("맞춤 공고 추천"));
    }

    @Test
    @DisplayName("AC-03 / TC-03: 요청한 원티드 공고의 RSC에서 여섯 섹션을 순서대로 읽는다")
    void wantedAppRouterExtractsJobSectionsAndResolvesLongText() throws Exception {
        String url = "https://www.wanted.co.kr/wd/404273/?ref=bookmark";
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, fixture("jd/fixtures/wanted-rsc.html"), URI.create(url)));

        JdFetchResponse result = fetchService(http, new JdHtmlExtractor())
                .fetch(USER_ID, new JdFetchRequest(url));

        assertEquals("wanted", result.sourceSite());
        assertEquals("static-html", result.fetchMode());
        assertTrue(result.jdText().contains("주요업무\n• Spring Boot로 채용 플랫폼의 서버 API를 개발합니다."));
        assertTrue(result.jdText().contains("• 배포 이후 장애 지표를 점검합니다.\n\n자격요건"));
        assertTrue(result.jdText().contains("자격요건\n• Java 서비스 개발 경험이 필요합니다."));
        assertTrue(result.jdText().contains("우대사항\n• 클라우드 서비스 운영 경험을 우대합니다."));
        assertFalse(result.jdText().contains("$50"));
        assertFalse(result.jdText().contains("$99"));
        assertEquals("""
                포지션 상세
                사용자와 기업을 연결하는 채용 플랫폼을 함께 개발합니다.

                주요업무
                • Spring Boot로 채용 플랫폼의 서버 API를 개발합니다.
                • 데이터 수집과 배치 처리 성능을 개선합니다.
                • 본문에 포함된 예시 행을 유지합니다.
                55:["$","$L54",null,{"initialData":{"id":404273,"status":"active","hidden":false,"is_private":false,"main_tasks":"다른 공고 본문"}}]
                • 배포 이후 장애 지표를 점검합니다.

                자격요건
                • Java 서비스 개발 경험이 필요합니다.
                • 관계형 데이터베이스 모델을 설계한 경험이 필요합니다.

                우대사항
                • 클라우드 서비스 운영 경험을 우대합니다.

                혜택 및 복지
                • 유연근무를 지원합니다.
                • 교육비를 지원합니다.

                채용 전형
                서류 검토와 인터뷰를 진행합니다.""", result.jdText());
    }

    @Test
    @DisplayName("AC-03 / TC-03: 원티드 RSC의 미해결 문자열 참조는 섹션에서 생략한다")
    void wantedAppRouterOmitsUnresolvedTextReference() throws Exception {
        String url = "https://www.wanted.co.kr/wd/404273";
        String html = fixture("jd/fixtures/wanted-rsc.html").replace("99:T46,", "98:T46,");
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, html, URI.create(url)));

        String jdText = fetchService(http, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)).jdText();

        assertFalse(jdText.contains("$99"));
        assertFalse(jdText.contains("혜택 및 복지"));
        assertTrue(jdText.contains("우대합니다.\n\n채용 전형\n서류 검토와 인터뷰를 진행합니다."));
    }

    @Test
    @DisplayName("AC-03 / TC-03: 원티드 RSC의 경로 참조는 생략하고 이스케이프된 경로 문자열은 보존한다")
    void wantedAppRouterDistinguishesPathReferenceFromEscapedText() throws Exception {
        String url = "https://www.wanted.co.kr/wd/404273";
        String html = fixture("jd/fixtures/wanted-rsc.html")
                .replace("$99", "$50:main_tasks")
                .replace("서류 검토와 인터뷰를 진행합니다.", "$$50:main_tasks");
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, html, URI.create(url)));

        String jdText = fetchService(http, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)).jdText();

        assertFalse(jdText.contains("혜택 및 복지"));
        assertTrue(jdText.endsWith("우대합니다.\n\n채용 전형\n$50:main_tasks"));
    }

    @Test
    @DisplayName("AC-03 / TC-03: 한 스크립트의 연속 호출로 나뉜 중첩 원티드 공고를 복원한다")
    void wantedAppRouterReadsNestedPostingAcrossPushesInOneScript() throws Exception {
        String url = "https://www.wanted.co.kr/wd/404273";
        String row = "5b:{\"children\":[" + WANTED_RSC_POSTING + "]}\n";
        int split = row.indexOf("Spring Boot");
        String html = "<script>" + rscPush(row.substring(0, split)) + ";\n"
                + "self.__next_f.push([2,null]); " + rscPush(row.substring(split)) + "</script>";
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, html, URI.create(url)));

        String jdText = fetchService(http, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)).jdText();

        assertTrue(jdText.contains("주요업무\nSpring Boot로 채용 플랫폼의 서버 API를 개발하고"));
        assertTrue(jdText.contains("자격요건\nJava 서비스 개발 경험과 운영 환경의 장애 대응 경험이 필요합니다."));
    }

    @Test
    @DisplayName("AC-03 / TC-03: 원티드 RSC 초기화와 본문 호출이 한 스크립트에 있어도 수집한다")
    void wantedAppRouterReadsPostingAfterBootstrapInOneScript() throws Exception {
        String url = "https://www.wanted.co.kr/wd/404273";
        String html = "<script>(self.__next_f=self.__next_f||[]).push([0]);\n"
                + rscPush("4a:" + WANTED_RSC_POSTING + "\n") + "</script>";
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, html, URI.create(url)));

        JdFetchResponse result = fetchService(http, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url));

        assertEquals("static-html", result.fetchMode());
        assertTrue(result.jdText().contains("주요업무\nSpring Boot로 채용 플랫폼의 서버 API를 개발하고"));
    }

    @Test
    @DisplayName("AC-03 / TC-03: 일반 중첩 객체가 직접 가진 원티드 공고를 수집한다")
    void wantedAppRouterReadsPostingInPlainNestedObject() throws Exception {
        String url = "https://www.wanted.co.kr/wd/404273";
        String row = "4a:{\"children\":[{\"props\":" + WANTED_RSC_PROPS + "}]}\n";
        String html = "<script>" + rscPush(row) + "</script>";
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, html, URI.create(url)));

        JdFetchResponse result = fetchService(http, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url));

        assertEquals("wanted", result.sourceSite());
        assertTrue(result.jdText().contains("자격요건\nJava 서비스 개발 경험과 운영 환경의 장애 대응 경험이 필요합니다."));
    }

    @ParameterizedTest
    @CsvSource({"status, '\"active\"', '\"closed\"'", "hidden, false, true", "is_private, false, true"})
    @DisplayName("AC-04 / TC-05: 원티드 RSC의 종료·숨김·비공개 공고를 거절한다")
    void wantedAppRouterRejectsUnavailablePosting(String field, String currentValue, String unavailableValue)
            throws Exception {
        String url = "https://www.wanted.co.kr/wd/404273";
        HttpClient http = mock(HttpClient.class);
        String fieldPrefix = "\\\"" + field + "\\\":";
        String html = fixture("jd/fixtures/wanted-rsc.html");
        // Keep the earlier posting and the row-shaped text active. Change only the requested posting.
        int posting = html.lastIndexOf(fieldPrefix + currentValue.replace("\"", "\\\""));
        assertTrue(posting >= 0);
        html = html.substring(0, posting) + html.substring(posting).replace(
                fieldPrefix + currentValue.replace("\"", "\\\""),
                fieldPrefix + unavailableValue.replace("\"", "\\\""));
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, html, URI.create(url)));

        ApiException error = assertThrows(ApiException.class, () ->
                fetchService(http, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)));
        assertEquals(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE, error.errorCode());
    }

    @ParameterizedTest
    @ValueSource(ints = {404273, 404275})
    @DisplayName("AC-04 / TC-05: 요청 ID와 일치하는 원티드 RSC 데이터가 중복되거나 없으면 거절한다")
    void wantedAppRouterRejectsMissingOrDuplicatePosting(int requestedId) throws Exception {
        String url = "https://www.wanted.co.kr/wd/" + requestedId;
        String html = fixture("jd/fixtures/wanted-rsc.html").replace("404274", "404273");
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, html, URI.create(url)));

        ApiException error = assertThrows(ApiException.class, () ->
                fetchService(http, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)));
        assertEquals(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE, error.errorCode());
    }

    @ParameterizedTest
    @ValueSource(strings = {"[%s]", "{\"children\":%s}"})
    @DisplayName("AC-04 / TC-05: 배열이나 객체 안에 요청 ID의 두 번째 원티드 공고가 있으면 거절한다")
    void wantedAppRouterRejectsNestedDuplicatePosting(String rowShape) throws Exception {
        String url = "https://www.wanted.co.kr/wd/404273";
        String nestedRow = "5b:" + rowShape.formatted(WANTED_RSC_POSTING) + "\n";
        String html = fixture("jd/fixtures/wanted-rsc.html") + "<script>" + rscPush(nestedRow) + "</script>";
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, html, URI.create(url)));

        ApiException error = assertThrows(ApiException.class, () ->
                fetchService(http, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)));
        assertEquals(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE, error.errorCode());
    }

    @Test
    @DisplayName("AC-04 / TC-05: 일반 중첩 객체에 같은 ID의 마감 공고가 함께 있으면 거절한다")
    void wantedAppRouterRejectsClosedDuplicateInPlainNestedObject() throws Exception {
        String url = "https://www.wanted.co.kr/wd/404273";
        String closedProps = WANTED_RSC_PROPS.replace("\"status\":\"active\"", "\"status\":\"closed\"");
        String rows = "4a:" + WANTED_RSC_POSTING + "\n5b:{\"children\":[{\"props\":" + closedProps + "}]}\n";
        String html = "<script>" + rscPush(rows) + "</script>";
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, html, URI.create(url)));

        ApiException error = assertThrows(ApiException.class, () ->
                fetchService(http, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)));
        assertEquals(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE, error.errorCode());
    }

    @Test
    @DisplayName("AC-04 / TC-05: 한 스크립트의 두 번째 호출에 요청 ID의 중복 원티드 공고가 있으면 거절한다")
    void wantedAppRouterRejectsDuplicatePostingInSecondPushOfOneScript() throws Exception {
        String url = "https://www.wanted.co.kr/wd/404273";
        String html = "<script>" + rscPush("4a:" + WANTED_RSC_POSTING + "\n") + "; "
                + rscPush("5b:" + WANTED_RSC_POSTING + "\n") + "</script>";
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, html, URI.create(url)));

        ApiException error = assertThrows(ApiException.class, () ->
                fetchService(http, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)));
        assertEquals(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE, error.errorCode());
    }

    private static String rscPush(String payload) throws JsonProcessingException {
        return "self.__next_f.push(" + new ObjectMapper().writeValueAsString(List.of(1, payload)) + ")";
    }

    @Test
    void wantedClosedPostingIsNeverReportedAsSuccessful() throws Exception {
        String url = "https://www.wanted.co.kr/wd/400228";
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, fixture("jd/fixtures/wanted-closed.html"), URI.create(url)));

        ApiException error = assertThrows(ApiException.class, () ->
                fetchService(http, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)));
        assertEquals("JD_FETCH_UNSUPPORTED_SOURCE", error.errorCode().name());
    }

    @Test
    void wantedRecommendationOnlyIsNotAcceptedAsJd() throws Exception {
        String url = "https://www.wanted.co.kr/wd/400228";
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200,
                        "<html><body><main>원티드 채용 공고를 추천해드리는 서비스입니다. "
                                + "지원하기 추천 포지션을 확인하세요.</main></body></html>", URI.create(url)));

        ApiException error = assertThrows(ApiException.class, () ->
                fetchService(http, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)));
        assertEquals("JD_FETCH_UNSUPPORTED_SOURCE", error.errorCode().name());
    }

    @Test
    void wantedPostingWithoutVerifiedActiveStatusIsRejected() throws Exception {
        String url = "https://www.wanted.co.kr/wd/400228";
        HttpClient client = mock(HttpClient.class);
        String html = fixture("jd/fixtures/wanted-static.html")
                .replace("\"status\":\"active\"", "\"status\":\"\"");
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(200, html, URI.create(url)));
        ApiException error = assertThrows(ApiException.class, () ->
                fetchService(client, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)));
        assertEquals("JD_FETCH_UNSUPPORTED_SOURCE", error.errorCode().name());
    }

    @Test
    void wantedOnlyAcceptsNumericPostingPathsAndExactHosts() throws Exception {
        HttpClient http = mock(HttpClient.class);
        JdFetchService service = fetchService(http, new JdHtmlExtractor());
        for (String url : java.util.List.of(
                "https://www.wanted.co.kr/jobs",
                "https://www.wanted.co.kr/wd/not-a-number",
                "https://wanted.co.kr.evil.example/wd/400228",
                "https://www.wanted.co.kr:8443/wd/400228",
                "https://127.0.0.1/wd/400228"
        )) {
            assertThrows(ApiException.class, () -> service.fetch(USER_ID, new JdFetchRequest(url)), url);
        }
        verify(http, never()).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
    }

    @Test
    void wantedHtmlRedirectToPrivateOrExternalUrlIsBlockedBeforeSecondRequest() throws Exception {
        String url = "https://www.wanted.co.kr/wd/400228";
        for (String destination : java.util.List.of("http://127.0.0.1/private", "https://evil.example.com/jd")) {
            HttpClient http = mock(HttpClient.class);
            when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                    .thenReturn(new HttpResponse<InputStream>() {
                        public int statusCode() { return 302; }
                        public InputStream body() { return new ByteArrayInputStream(new byte[0]); }
                        public HttpRequest request() { return HttpRequest.newBuilder().uri(URI.create(url)).build(); }
                        public Optional<HttpResponse<InputStream>> previousResponse() { return Optional.empty(); }
                        public HttpHeaders headers() { return HttpHeaders.of(java.util.Map.of("Location", java.util.List.of(destination)), (a, b) -> true); }
                        public Optional<SSLSession> sslSession() { return Optional.empty(); }
                        public URI uri() { return URI.create(url); }
                        public HttpClient.Version version() { return HttpClient.Version.HTTP_1_1; }
                    });
            ApiException error = assertThrows(ApiException.class, () ->
                    fetchService(http, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)));
            assertEquals("JD_FETCH_FAILED", error.errorCode().name());
            verify(http, times(1)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        }
    }

    @Test
    void wantedRedirectAllowsTrailingSlashNormalizationForSamePosting() throws Exception {
        String original = "https://www.wanted.co.kr/wd/400228";
        for (String from : java.util.List.of(original, original + "/")) {
            String to = from.endsWith("/") ? original : original + "/";
            URI source = URI.create(from);
            URI destination = URI.create(to);
            HttpClient http = mock(HttpClient.class);
            when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                    .thenReturn(response(301, "", source, java.util.Map.of(
                            "Location", java.util.List.of(to)
                    )))
                    .thenReturn(response(200, fixture("jd/fixtures/wanted-static.html"), destination));

            JdFetchResponse result = fetchService(http, new JdHtmlExtractor())
                    .fetch(USER_ID, new JdFetchRequest(from));

            assertEquals("wanted", result.sourceSite());
            assertEquals(from, result.sourceUrl());
            assertTrue(result.jdText().contains("Spring Boot 기반 REST API"));
            var requests = forClass(HttpRequest.class);
            verify(http, times(2)).send(requests.capture(), any(HttpResponse.BodyHandler.class));
            assertEquals(destination, requests.getAllValues().get(1).uri());
        }
    }

    @Test
    void wantedRedirectToDifferentPostingIdIsRejectedBeforeSecondRequest() throws Exception {
        String original = "https://www.wanted.co.kr/wd/400228/";
        HttpClient http = mock(HttpClient.class);
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(response(302, "", URI.create(original), java.util.Map.of(
                        "Location", java.util.List.of("/wd/400229")
                )));

        ApiException error = assertThrows(ApiException.class, () ->
                fetchService(http, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(original)));
        assertEquals("JD_FETCH_FAILED", error.errorCode().name());
        verify(http, times(1)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
    }

    private HttpResponse<InputStream> response(int statusCode, String body) {
        return response(statusCode, body, URI.create("https://www.saramin.co.kr"));
    }

    @Test
    void rejectsOversizedHtmlWhileReadingAndClosesResponseBody() throws Exception {
        HttpClient client = mock(HttpClient.class);
        String url = "https://www.wanted.co.kr/wd/400228";
        java.io.InputStream largeBody = new java.io.InputStream() {
            private int readCount;
            private boolean closed;

            @Override
            public int read() {
                if (closed) {
                    throw new IllegalStateException("body already closed");
                }
                readCount++;
                if (readCount > 1_000_001) {
                    throw new IllegalStateException("read exceeded bound");
                }
                return 'x';
            }

            @Override
            public void close() {
                closed = true;
            }
        };
        HttpResponse<InputStream> response = new HttpResponse<>() {
            public int statusCode() { return 200; }
            public HttpRequest request() { return HttpRequest.newBuilder(URI.create(url)).build(); }
            public Optional<HttpResponse<InputStream>> previousResponse() { return Optional.empty(); }
            public HttpHeaders headers() { return HttpHeaders.of(java.util.Map.of("Content-Type", java.util.List.of("text/html")), (a, b) -> true); }
            public InputStream body() { return largeBody; }
            public Optional<SSLSession> sslSession() { return Optional.empty(); }
            public URI uri() { return URI.create(url); }
            public HttpClient.Version version() { return HttpClient.Version.HTTP_1_1; }
        };
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class))).thenReturn(response);
        ApiException error = assertThrows(ApiException.class, () ->
                fetchService(client, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)));
        assertEquals("JD_FETCH_FAILED", error.errorCode().name());
        assertThrows(IllegalStateException.class, largeBody::read);
    }

    private HttpResponse<InputStream> response(int statusCode, String body, URI responseUri) {
        return response(statusCode, body, responseUri,
                java.util.Map.of("Content-Type", java.util.List.of("text/html; charset=UTF-8")));
    }

    private HttpResponse<InputStream> response(int statusCode, String body, URI responseUri,
                                                java.util.Map<String, java.util.List<String>> headers) {
        return new HttpResponse<>() {
            @Override
            public int statusCode() {
                return statusCode;
            }

            @Override
            public HttpRequest request() {
                return HttpRequest.newBuilder().uri(responseUri).build();
            }

            @Override
            public Optional<HttpResponse<InputStream>> previousResponse() {
                return Optional.empty();
            }

            @Override
            public HttpHeaders headers() {
                return HttpHeaders.of(headers, (a, b) -> true);
            }

            @Override
            public InputStream body() {
                return new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8));
            }

            @Override
            public Optional<SSLSession> sslSession() {
                return Optional.empty();
            }

            @Override
            public URI uri() {
                return responseUri;
            }

            @Override
            public HttpClient.Version version() {
                return HttpClient.Version.HTTP_1_1;
            }
        };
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
