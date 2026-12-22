package com.jdsnack.jd;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.analysis.AiUsageQuotaService;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;

import javax.net.ssl.SSLSession;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class JdFetchImageOcrTest {
    private static final String USER_ID = "jd-test-user";

    private final AiUsageQuotaService quotaService = mock(AiUsageQuotaService.class);

    private static final String JOB_URL = "https://www.saramin.co.kr/zf_user/jobs/view?rec_idx=123";
    private static final String JOBKOREA_URL = "https://www.jobkorea.co.kr/Recruit/GI_Read/777777";
    private static final String MOBILE_JOBKOREA_URL = "https://m.jobkorea.co.kr/Recruit/GI_Read/777777?utm_source=share";
    private static final String RSC_MAIN = "jd/fixtures/jobkorea-rsc-main.html";
    private static final String RSC_DETAIL = "jd/fixtures/jobkorea-rsc-detail-text.html";
    private static final String IMAGE_HTML = """
            <html><head><title>백엔드 개발자 채용</title></head><body>
              <div class="user_content"><img src="/images/jd.png" width="1200" height="2400"></div>
            </body></html>
            """;
    private static final String OCR_TEXT =
            "주요업무 Java Spring Boot 기반 API를 개발하고 운영합니다. 자격요건 테스트 자동화와 장애 대응 경험이 필요합니다.";

    private JdFetchService fetchService(HttpClient client, JdHtmlExtractor extractor) {
        return fetchService(client, extractor, mock(JdImageOcr.class));
    }

    private JdFetchService fetchService(HttpClient client, JdHtmlExtractor extractor, JdImageOcr ocr) {
        return new JdFetchService(client, client, extractor, ocr, quotaService, mock(JdFetchLogRecorder.class));
    }

    @Test
    void textExtractionSuccessDoesNotInvokeOcr() throws Exception {
        // AC-03 / TC-05: OCR 한도가 소진된 계정도 텍스트 공고를 읽을 수 있다.
        doThrow(new ApiException(ErrorCode.AI_QUOTA_EXCEEDED)).when(quotaService).reserveJdOcr(USER_ID);
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(htmlResponse("""
                        <section class="job-description">
                          <h2>주요업무</h2>
                          <p>Java와 Spring Boot 기반 백엔드 API를 설계하고 운영 서비스를 개발합니다.</p>
                          <h2>자격요건</h2>
                          <p>MySQL 데이터베이스 운영, 테스트 자동화, 배포 및 장애 대응 경험이 필요합니다.</p>
                          <h2>우대사항</h2>
                          <p>협업을 통한 플랫폼 아키텍처 개선 경험을 우대합니다.</p>
                        </section>
                        """, URI.create(JOB_URL)));
        JdFetchService service = fetchService(httpClient, new JdHtmlExtractor(), ocr);

        JdFetchResponse result = service.fetch(USER_ID, new JdFetchRequest(JOB_URL));

        assertThat(result.fetchMode()).isEqualTo("static-html");
        verify(ocr, never()).isAvailable();
        verify(ocr, never()).extractText(any(), any());
        verifyNoInteractions(quotaService);
    }

    @Test
    void imageOnlyPostingUsesRelativeImageAndReturnsImageOcrMode() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(ocr.isAvailable()).thenReturn(true);
        when(ocr.extractText(any(), any())).thenReturn(OCR_TEXT);
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> responseFor(invocation.getArgument(0), "image/png", new byte[]{1, 2, 3}));
        JdFetchService service = fetchService(httpClient, new JdHtmlExtractor(), ocr);

        JdFetchResponse result = service.fetch(USER_ID, new JdFetchRequest(JOB_URL));

        assertThat(result.fetchMode()).isEqualTo("image-ocr");
        assertThat(result.sourceSite()).isEqualTo("saramin");
        assertThat(result.jdText()).isEqualTo(OCR_TEXT);
        verify(ocr).extractText(new byte[]{1, 2, 3}, "image/png");
        var requestCaptor = org.mockito.ArgumentCaptor.forClass(HttpRequest.class);
        verify(httpClient, times(2)).send(requestCaptor.capture(), any(HttpResponse.BodyHandler.class));
        assertThat(requestCaptor.getAllValues().get(1).uri())
                .isEqualTo(URI.create("https://www.saramin.co.kr/images/jd.png"));
    }

    @Test
    void multiImagePostingReadsEveryContentImageInDocumentOrder() throws Exception {
        // AC-03 / TC-05: 첫 이미지의 제공자 호출 직전에 요청을 한 번 예약한다.
        String html = """
                <html><head><title>백엔드 개발자 채용</title></head><body>
                  <div class="user_content">
                    <img src="/images/logo.png" width="120" height="40">
                    <img src="/images/01_role.png" width="860" height="1200">
                    <img src="/images/02_requirements.png" width="860" height="1600">
                    <img src="/images/03_benefits.png">
                  </div>
                </body></html>
                """;
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(ocr.isAvailable()).thenReturn(true);
        when(ocr.extractText(any(), any())).thenAnswer(invocation -> switch (((byte[]) invocation.getArgument(0))[0]) {
            case 1 -> "주요업무 Java Spring Boot 기반 API를 개발하고 운영합니다.";
            case 2 -> "자격요건 테스트 자동화와 장애 대응 경험이 필요합니다.";
            case 3 -> "복리후생 점심 식대와 교육비를 지원합니다.";
            default -> "로고";
        });
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    HttpRequest request = invocation.getArgument(0);
                    String path = request.uri().getPath();
                    if (path.endsWith("01_role.png")) {
                        return imageResponse("image/png", new byte[]{1}, request.uri());
                    }
                    if (path.endsWith("02_requirements.png")) {
                        return imageResponse("image/png", new byte[]{2}, request.uri());
                    }
                    if (path.endsWith("03_benefits.png")) {
                        return imageResponse("image/png", new byte[]{3}, request.uri());
                    }
                    if (path.endsWith(".png")) {
                        return imageResponse("image/png", new byte[]{9}, request.uri());
                    }
                    return htmlResponse(html, URI.create(JOB_URL));
                });

        JdFetchResponse result = fetchService(httpClient, new JdHtmlExtractor(), ocr)
                .fetch(USER_ID, new JdFetchRequest(JOB_URL));

        assertThat(result.fetchMode()).isEqualTo("image-ocr");
        assertThat(result.jdText()).isEqualTo(
                "주요업무 Java Spring Boot 기반 API를 개발하고 운영합니다.\n"
                        + "자격요건 테스트 자동화와 장애 대응 경험이 필요합니다.\n"
                        + "복리후생 점심 식대와 교육비를 지원합니다.");
        verify(ocr, never()).extractText(new byte[]{9}, "image/png");
        var order = inOrder(quotaService, ocr);
        order.verify(quotaService).reserveJdOcr(USER_ID);
        order.verify(ocr).extractText(new byte[]{1}, "image/png");
        order.verify(ocr).extractText(new byte[]{2}, "image/png");
        order.verify(ocr).extractText(new byte[]{3}, "image/png");
        verify(quotaService).reserveJdOcr(USER_ID);
    }

    @Test
    void ocrQuotaErrorStopsProviderBeforeTheFirstImage() throws Exception {
        // AC-03 / TC-05: 429는 일반 수집 실패로 바뀌지 않는다.
        HttpClient client = mock(HttpClient.class);
        JdImageOcr ocr = availableOcr();
        var quotaError = new ApiException(ErrorCode.AI_QUOTA_EXCEEDED, Map.of("quotaType", "JD_OCR"));
        doThrow(quotaError).when(quotaService).reserveJdOcr(USER_ID);
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> responseFor(invocation.getArgument(0), "image/png", new byte[]{1}));

        var service = fetchService(client, new JdHtmlExtractor(), ocr);
        assertThat(assertThrows(ApiException.class, () -> service.fetch(USER_ID, new JdFetchRequest(JOB_URL))))
                .isSameAs(quotaError);
        verify(quotaService).reserveJdOcr(USER_ID);
        verify(ocr, never()).extractText(any(), any());
    }

    @Test
    void multiImagePostingKeepsTextWhenOneImageFails() throws Exception {
        String html = """
                <html><head><title>백엔드 개발자 채용</title></head><body>
                  <div class="user_content">
                    <img src="/images/01_role.png" width="860" height="1200">
                    <img src="/images/02_broken.png" width="860" height="1200">
                    <img src="/images/03_requirements.png" width="860" height="1200">
                  </div>
                </body></html>
                """;
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(ocr.isAvailable()).thenReturn(true);
        when(ocr.extractText(any(), any())).thenAnswer(invocation -> ((byte[]) invocation.getArgument(0))[0] == 1
                ? "주요업무 Java Spring Boot 기반 API를 개발하고 운영합니다."
                : "자격요건 테스트 자동화와 장애 대응 경험이 필요합니다.");
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    HttpRequest request = invocation.getArgument(0);
                    String path = request.uri().getPath();
                    if (path.endsWith("01_role.png")) {
                        return imageResponse("image/png", new byte[]{1}, request.uri());
                    }
                    if (path.endsWith("02_broken.png")) {
                        return imageResponse("text/html", new byte[]{0}, request.uri());
                    }
                    if (path.endsWith("03_requirements.png")) {
                        return imageResponse("image/png", new byte[]{3}, request.uri());
                    }
                    return htmlResponse(html, URI.create(JOB_URL));
                });

        JdFetchResponse result = fetchService(httpClient, new JdHtmlExtractor(), ocr)
                .fetch(USER_ID, new JdFetchRequest(JOB_URL));

        assertThat(result.fetchMode()).isEqualTo("image-ocr");
        assertThat(result.jdText()).isEqualTo(
                "주요업무 Java Spring Boot 기반 API를 개발하고 운영합니다.\n"
                        + "자격요건 테스트 자동화와 장애 대응 경험이 필요합니다.");
        verify(ocr, times(2)).extractText(any(), any());
    }

    @Test
    void multiImagePostingStopsAtTenImages() throws Exception {
        StringBuilder images = new StringBuilder();
        for (int index = 0; index < 12; index++) {
            images.append("<img src=\"/images/part-").append(index).append(".png\" width=\"860\" height=\"1200\">");
        }
        String html = "<html><head><title>백엔드 개발자 채용</title></head><body><div class=\"user_content\">"
                + images + "</div></body></html>";
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(ocr.isAvailable()).thenReturn(true);
        when(ocr.extractText(any(), any())).thenReturn(OCR_TEXT);
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    HttpRequest request = invocation.getArgument(0);
                    if (request.uri().getPath().endsWith(".png")) {
                        return imageResponse("image/png", new byte[]{1}, request.uri());
                    }
                    return htmlResponse(html, URI.create(JOB_URL));
                });

        fetchService(httpClient, new JdHtmlExtractor(), ocr).fetch(USER_ID, new JdFetchRequest(JOB_URL));

        verify(ocr, times(10)).extractText(any(), any());
    }

    @Test
    void jobKoreaImageOnlyPostingUsesSourceSpecificOcrAndPreservesMetadata() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(ocr.isAvailable()).thenReturn(true);
        when(ocr.extractText(any(), any())).thenReturn(OCR_TEXT);
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    HttpRequest request = invocation.getArgument(0);
                    if (request.uri().getPath().endsWith(".png") || "/optimize".equals(request.uri().getPath())) {
                        return imageResponse("image/png", new byte[]{9, 8, 7}, request.uri());
                    }
                    return htmlResponse(fixture("jd/fixtures/jobkorea-image-only.html"), URI.create(JOBKOREA_URL));
                });

        JdFetchResponse result = fetchService(httpClient, new JdHtmlExtractor(), ocr)
                .fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL));

        assertThat(result.fetchMode()).isEqualTo("image-ocr");
        assertThat(result.sourceSite()).isEqualTo("jobkorea");
        assertThat(result.sourceUrl()).isEqualTo(JOBKOREA_URL);
        assertThat(result.title()).isEqualTo("백엔드 엔지니어 | 잡코리아");
        assertThat(result.jdText()).isEqualTo(OCR_TEXT);
        verify(ocr).extractText(new byte[]{9, 8, 7}, "image/png");
        var requestCaptor = org.mockito.ArgumentCaptor.forClass(HttpRequest.class);
        verify(httpClient, times(2)).send(requestCaptor.capture(), any(HttpResponse.BodyHandler.class));
        assertThat(requestCaptor.getAllValues().get(1).uri())
                .isEqualTo(URI.create("https://img.jobkorea.co.kr/job-description/backend-engineer.png"));
    }

    @Test
    @DisplayName("AC-01·AC-02 / TC-02: 잡코리아 모바일 텍스트는 데스크톱과 같고 OCR을 호출하지 않는다")
    void jobKoreaPostingReadsDetailIframeTextInsteadOfOuterSummary() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> jobKoreaPage(invocation.getArgument(0),
                        "jd/fixtures/jobkorea-gi-read-main.html", "jd/fixtures/jobkorea-gi-read-detail-text.html"));

        var service = fetchService(httpClient, new JdHtmlExtractor(), ocr);
        JdFetchResponse desktop = service.fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL));
        JdFetchResponse result = service.fetch(USER_ID, new JdFetchRequest(MOBILE_JOBKOREA_URL));

        assertThat(result).isEqualTo(desktop);
        assertThat(result.fetchMode()).isEqualTo("static-html");
        assertThat(result.sourceSite()).isEqualTo("jobkorea");
        assertThat(result.sourceUrl()).isEqualTo(JOBKOREA_URL);
        assertThat(result.title()).isEqualTo("플랫폼 백엔드 개발자 모집 | 잡코리아");
        assertThat(result.jdText())
                .contains("[주요업무]", "플랫폼 백엔드 API를 설계하고 운영합니다.", "[자격요건]",
                        "RDBMS 설계와 SQL 튜닝 경험", "[우대사항]", "Kafka 등 메시지 큐 운영 경험",
                        "[전형절차]", "서류전형 - 1차 면접 - 2차 면접 - 최종합격")
                .doesNotContain("요약정보");
        var requestCaptor = org.mockito.ArgumentCaptor.forClass(HttpRequest.class);
        verify(httpClient, times(4)).send(requestCaptor.capture(), any(HttpResponse.BodyHandler.class));
        HttpRequest detailRequest = requestCaptor.getAllValues().get(1);
        assertThat(detailRequest.uri().getHost()).isEqualTo("www.jobkorea.co.kr");
        assertThat(detailRequest.uri().getPath()).isEqualTo("/Recruit/GI_Read_Comt_Ifrm");
        assertThat(detailRequest.uri().getQuery()).startsWith("Gno=777777");
        assertThat(detailRequest.headers().firstValue("Referer")).contains(JOBKOREA_URL);
        assertThat(requestCaptor.getAllValues().stream().map(HttpRequest::uri).toList())
                .containsExactly(URI.create(JOBKOREA_URL), detailRequest.uri(), URI.create(JOBKOREA_URL), detailRequest.uri());
        verifyNoInteractions(ocr, quotaService);
    }

    @Test
    void jobKoreaImageDetailIframeIsReadByOcrBeforeOuterSummary() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(ocr.isAvailable()).thenReturn(true);
        when(ocr.extractText(any(), any())).thenReturn(OCR_TEXT);
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    HttpRequest request = invocation.getArgument(0);
                    if ("file2.jobkorea.co.kr".equals(request.uri().getHost())) {
                        return imageResponse("image/png", new byte[]{6, 6, 6}, request.uri());
                    }
                    return jobKoreaPage(request,
                            "jd/fixtures/jobkorea-gi-read-main.html", "jd/fixtures/jobkorea-gi-read-detail-images.html");
                });

        JdFetchResponse result = fetchService(httpClient, new JdHtmlExtractor(), ocr)
                .fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL));

        assertThat(result.fetchMode()).isEqualTo("image-ocr");
        assertThat(result.sourceSite()).isEqualTo("jobkorea");
        assertThat(result.jdText()).isEqualTo(OCR_TEXT);
        verify(ocr).extractText(new byte[]{6, 6, 6}, "image/png");
        var requestCaptor = org.mockito.ArgumentCaptor.forClass(HttpRequest.class);
        verify(httpClient, times(3)).send(requestCaptor.capture(), any(HttpResponse.BodyHandler.class));
        assertThat(requestCaptor.getAllValues().get(2).uri())
                .isEqualTo(URI.create("https://file2.jobkorea.co.kr/Net/Mng/DownImage/CorpEditor?file_No=1660560"));
    }

    @Test
    void jobKoreaPositionPageReadsSrcdocDescriptionTextInsteadOfOuterSections() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> htmlResponse(
                        fixture("jd/fixtures/jobkorea-position-description-text.html"), URI.create(JOBKOREA_URL)));

        JdFetchResponse result = fetchService(httpClient, new JdHtmlExtractor(), ocr)
                .fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL));

        assertThat(result.fetchMode()).isEqualTo("static-html");
        assertThat(result.sourceSite()).isEqualTo("jobkorea");
        assertThat(result.sourceUrl()).isEqualTo(JOBKOREA_URL);
        assertThat(result.title()).isEqualTo("㈜예시보안 채용 - Java 백엔드 개발자 신입/경력 채용 (판교) | 잡코리아");
        assertThat(result.jdText())
                .contains("주요업무", "보안 솔루션 백엔드 API를 Java/Spring으로 설계하고 개발합니다.", "자격요건",
                        "RDBMS 설계와 SQL 작성 경험", "우대사항", "Kafka, Elasticsearch 운영 경험",
                        "전형절차", "지원서 검토 - 1차 면접(실무진) - 2차 면접(임원) - 최종합격")
                .doesNotContain("모집 포지션", "개인정보처리방침", "즉시 지원");
        verify(httpClient, times(1)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        verify(ocr, never()).extractText(any(), any());
    }

    @Test
    @DisplayName("AC-02 / TC-02: 잡코리아 모바일 이미지도 데스크톱과 같은 본문을 읽고 요청별로 한도를 예약한다")
    void jobKoreaPositionPageReadsSrcdocDescriptionImagesByOcr() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(ocr.isAvailable()).thenReturn(true);
        when(ocr.extractText(new byte[]{1, 1, 1}, "image/png")).thenReturn(OCR_TEXT);
        when(ocr.extractText(new byte[]{2, 2, 2}, "image/png")).thenReturn("전형절차 서류 - 면접 - 최종합격");
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    HttpRequest request = invocation.getArgument(0);
                    String path = request.uri().getPath();
                    if (path.endsWith("sample-description.png")) {
                        return imageResponse("image/png", new byte[]{1, 1, 1}, request.uri());
                    }
                    if (path.endsWith("relative-description.png")) {
                        return imageResponse("image/png", new byte[]{2, 2, 2}, request.uri());
                    }
                    return htmlResponse(
                            fixture("jd/fixtures/jobkorea-position-description-image.html"), URI.create(JOBKOREA_URL));
                });

        var service = fetchService(httpClient, new JdHtmlExtractor(), ocr);
        JdFetchResponse desktop = service.fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL));
        JdFetchResponse result = service.fetch(USER_ID, new JdFetchRequest(MOBILE_JOBKOREA_URL));

        assertThat(result).isEqualTo(desktop);
        assertThat(result.fetchMode()).isEqualTo("image-ocr");
        assertThat(result.sourceSite()).isEqualTo("jobkorea");
        assertThat(result.title()).isEqualTo("㈜예시보안 채용 - Java 백엔드 개발자 신입/경력 채용 (판교) | 잡코리아");
        assertThat(result.jdText()).isEqualTo(OCR_TEXT + "\n전형절차 서류 - 면접 - 최종합격");
        var requestCaptor = org.mockito.ArgumentCaptor.forClass(HttpRequest.class);
        verify(httpClient, times(6)).send(requestCaptor.capture(), any(HttpResponse.BodyHandler.class));
        assertThat(requestCaptor.getAllValues().get(1).uri())
                .isEqualTo(URI.create("https://imgraph.jobkorea.co.kr/images/jobkorea/sample-description.png"));
        // Relative images resolve against the posting page, never the srcdoc's own base href.
        assertThat(requestCaptor.getAllValues().get(2).uri())
                .isEqualTo(URI.create("https://www.jobkorea.co.kr/images/jobkorea/relative-description.png"));
        assertThat(requestCaptor.getAllValues())
                .noneMatch(request -> "evil.example.com".equals(request.uri().getHost())
                        || request.uri().getHost().endsWith("amazonaws.com"));
        var uris = requestCaptor.getAllValues().stream().map(HttpRequest::uri).toList();
        assertThat(uris.get(0)).isEqualTo(URI.create(JOBKOREA_URL));
        assertThat(uris.subList(3, 6)).containsExactlyElementsOf(uris.subList(0, 3));
        var calls = inOrder(quotaService, ocr);
        for (int request = 0; request < 2; request++) {
            calls.verify(quotaService).reserveJdOcr(USER_ID);
            calls.verify(ocr).extractText(new byte[]{1, 1, 1}, "image/png");
            calls.verify(ocr).extractText(new byte[]{2, 2, 2}, "image/png");
        }
        verify(quotaService, times(2)).reserveJdOcr(USER_ID);
    }

    @Test
    void jobKoreaIgnoresDetailIframeForAnotherPostingOrHost() throws Exception {
        for (String iframeSource : List.of(
                "/Recruit/GI_Read_Comt_Ifrm?Gno=123&amp;blnKeepInLink=0",
                "https://evil.example.com/Recruit/GI_Read_Comt_Ifrm?Gno=777777",
                "https://www.jobkorea.co.kr/Recruit/Other?Gno=777777")) {
            HttpClient httpClient = mock(HttpClient.class);
            String mainHtml = fixture("jd/fixtures/jobkorea-gi-read-main.html")
                    .replace("/Recruit/GI_Read_Comt_Ifrm?Gno=777777&amp;blnKeepInLink=0&amp;rPageCode=", iframeSource);
            when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                    .thenAnswer(invocation -> htmlResponse(mainHtml, URI.create(JOBKOREA_URL)));

            try {
                fetchService(httpClient, new JdHtmlExtractor(), mock(JdImageOcr.class))
                        .fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL));
            } catch (ApiException ignored) {
                // The outer page alone may not pass the JD quality check; only the request count matters.
            }

            verify(httpClient, times(1)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        }
    }

    @Test
    void jobKoreaReadsRscDetailAndKeepsPostingTitleAndRequestedUrl() throws Exception {
        HttpClient client = mock(HttpClient.class);
        String requestUrl = JOBKOREA_URL + "?ref=search";
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(htmlResponse(fixture(RSC_MAIN), URI.create(JOBKOREA_URL)))
                .thenAnswer(call -> htmlResponse(fixture(RSC_DETAIL), call.<HttpRequest>getArgument(0).uri()));

        JdFetchResponse result = fetchService(client, new JdHtmlExtractor())
                .fetch(USER_ID, new JdFetchRequest(requestUrl));

        assertThat(result.sourceUrl()).isEqualTo(requestUrl);
        assertThat(result.title()).isEqualTo("플랫폼 개발자 채용 | 잡코리아");
        assertThat(result.sourceSite()).isEqualTo("jobkorea");
        assertThat(result.fetchMode()).isEqualTo("static-html");
        assertThat(result.jdText()).contains("채용 플랫폼의 검색 API를 설계하고 운영합니다.", "자격요건", "우대사항")
                .doesNotContain("요약정보", "근무지 서울");
        var captor = ArgumentCaptor.forClass(HttpRequest.class);
        verify(client, times(2)).send(captor.capture(), any(HttpResponse.BodyHandler.class));
        HttpRequest detailRequest = captor.getValue();
        assertThat(detailRequest.uri().toString()).isEqualTo(
                "https://www.jobkorea.co.kr/Recruit/GI_Read_Comt_Ifrm?Gno=777777&isHiringCenter=false&hideMapView=false");
        assertThat(detailRequest.headers().firstValue("Referer")).contains(requestUrl);
        assertThat(detailRequest.timeout()).contains(Duration.ofSeconds(15));
    }

    @Test
    void jobKoreaDecodesSplitPayloadAndUsesFirstValidDetailUrl() throws Exception {
        String main = rscScript("1:[{\"src\":\"/Recruit/GI_Read_Comt_Ifrm?Gno=123\"},{\"sr")
                + rscScript("c\":\"\\/recruit\\/gi_read_comt_ifrm?Gno=777777\\u0026first=true&amp;view=detail\"},"
                + "{\"src\":\"/Recruit/GI_Read_Comt_Ifrm?Gno=777777&second=true\"}]\n");
        HttpClient client = mock(HttpClient.class);
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(htmlResponse(main, URI.create(JOBKOREA_URL)))
                .thenAnswer(call -> htmlResponse(fixture(RSC_DETAIL), call.<HttpRequest>getArgument(0).uri()));

        var result = fetchService(client, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL));

        var captor = ArgumentCaptor.forClass(HttpRequest.class);
        verify(client, times(2)).send(captor.capture(), any(HttpResponse.BodyHandler.class));
        assertThat(captor.getValue().uri().toString()).isEqualTo(
                "https://www.jobkorea.co.kr/recruit/gi_read_comt_ifrm?Gno=777777&first=true&view=detail");
        assertThat(result.title()).isEqualTo("플랫폼 개발자 상세요강");
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "/Recruit/GI_Read_Comt_Ifrm?Gno=123",
            "https://other.example/Recruit/GI_Read_Comt_Ifrm?Gno=777777",
            "/Recruit/Other?Gno=777777",
            "https://www.jobkorea.co.kr:443/Recruit/GI_Read_Comt_Ifrm?Gno=777777",
            "https://user@www.jobkorea.co.kr/Recruit/GI_Read_Comt_Ifrm?Gno=777777"
    })
    void jobKoreaIgnoresInvalidRscDetailUrls(String source) throws Exception {
        assertJobKoreaRscIsIgnored(JOBKOREA_URL, rscScript("1:{\"src\":\"" + source + "\"}\n"));
    }

    @Test
    void jobKoreaRscRequiresNumericPostingIdInRequestedPath() throws Exception {
        assertJobKoreaRscIsIgnored("https://www.jobkorea.co.kr/Recruit/GI_Read/not-a-number?Gno=777777",
                fixture(RSC_MAIN));
    }

    @Test
    void jobKoreaRscImageDetailUsesOcr() throws Exception {
        HttpClient client = mock(HttpClient.class);
        JdImageOcr ocr = availableOcr();
        byte[] image = {6, 6, 6};
        when(ocr.extractText(image, "image/png")).thenReturn(OCR_TEXT);
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(call -> {
                    HttpRequest request = call.getArgument(0);
                    if ("file2.jobkorea.co.kr".equals(request.uri().getHost())) {
                        return imageResponse("image/png", image, request.uri());
                    }
                    return jobKoreaPage(request, RSC_MAIN, "jd/fixtures/jobkorea-gi-read-detail-images.html");
                });

        var result = fetchService(client, new JdHtmlExtractor(), ocr).fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL));

        assertThat(result.fetchMode()).isEqualTo("image-ocr");
        assertThat(result.sourceSite()).isEqualTo("jobkorea");
        assertThat(result.sourceUrl()).isEqualTo(JOBKOREA_URL);
        assertThat(result.title()).isEqualTo("플랫폼 개발자 채용 | 잡코리아");
        assertThat(result.jdText()).isEqualTo(OCR_TEXT);
        verify(ocr).extractText(image, "image/png");
        verify(client, times(3)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
    }

    @Test
    void jobKoreaRscDetailFailureDoesNotReturnOtherwiseExtractableOuterText() throws Exception {
        HttpClient client = mock(HttpClient.class);
        String main = fixture("jd/fixtures/jobkorea-backend-engineer.html")
                .replace("</body>", rscScript("1:{\"src\":\"/Recruit/GI_Read_Comt_Ifrm?Gno=777777\"}\n") + "</body>");
        JdHtmlExtractor extractor = new JdHtmlExtractor();
        assertThat(extractor.extract(main, JOBKOREA_URL).jdText()).contains("담당업무");
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(htmlResponse(main, URI.create(JOBKOREA_URL)))
                .thenAnswer(call -> htmlResponse("<img src=\"/description.png\">", call.<HttpRequest>getArgument(0).uri()))
                .thenAnswer(call -> imageResponse("image/png", new byte[]{6}, call.<HttpRequest>getArgument(0).uri()));
        JdImageOcr ocr = availableOcr();
        when(ocr.extractText(any(), any())).thenReturn("");

        ApiException error = assertThrows(ApiException.class,
                () -> fetchService(client, extractor, ocr).fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL)));

        assertThat(error.errorCode()).isEqualTo(ErrorCode.JD_FETCH_EMPTY_CONTENT);
        verify(ocr).extractText(new byte[]{6}, "image/png");
        verify(client, times(3)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
    }

    @Test
    void jobKoreaRscDetailRejectsRedirectOffTheAllowlist() throws Exception {
        HttpClient client = mock(HttpClient.class);
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(htmlResponse(fixture(RSC_MAIN), URI.create(JOBKOREA_URL)))
                .thenAnswer(call -> new TestResponse<>(302, InputStream.nullInputStream(),
                        call.<HttpRequest>getArgument(0).uri(), Map.of("Location", List.of("https://other.example/"))));

        ApiException error = assertThrows(ApiException.class,
                () -> fetchService(client, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL)));

        assertThat(error.errorCode()).isEqualTo(ErrorCode.JD_FETCH_FAILED);
        verify(client, times(2)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
    }

    @ParameterizedTest
    @CsvSource({
            "jobkorea-gi-read-main.html, 플랫폼 백엔드 API를 설계하고 운영합니다., 2",
            "jobkorea-position-description-text.html, 보안 솔루션 백엔드 API를 Java/Spring으로 설계하고 개발합니다., 1"
    })
    void jobKoreaDeclaredIframeTakesPriorityOverRsc(String mainFixture, String expectedText, int requestCount)
            throws Exception {
        HttpClient client = mock(HttpClient.class);
        String main = fixture("jd/fixtures/" + mainFixture).replace("</body>",
                rscScript("1:{\"src\":\"/Recruit/GI_Read_Comt_Ifrm?Gno=777777&rsc=true\"}\n") + "</body>");
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(htmlResponse(main, URI.create(JOBKOREA_URL)))
                .thenAnswer(call -> htmlResponse(fixture("jd/fixtures/jobkorea-gi-read-detail-text.html"),
                        call.<HttpRequest>getArgument(0).uri()));

        var result = fetchService(client, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL));

        assertThat(result.jdText()).contains(expectedText);
        var captor = ArgumentCaptor.forClass(HttpRequest.class);
        verify(client, times(requestCount)).send(captor.capture(), any(HttpResponse.BodyHandler.class));
        assertThat(captor.getAllValues()).noneMatch(request -> request.uri().toString().contains("rsc=true"));
    }

    @Test
    void wantedImageOnlyPostingUsesWantedAllowlistAndRequiresJdSections() throws Exception {
        String url = "https://www.wanted.co.kr/wd/400228";
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(ocr.isAvailable()).thenReturn(true);
        when(ocr.extractText(any(), any())).thenReturn(
                "주요업무 Java Spring Boot 기반 API를 개발하고 운영합니다. 자격요건 테스트 자동화와 장애 대응 경험이 필요합니다."
        );
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    HttpRequest request = invocation.getArgument(0);
                    if (request.uri().getPath().endsWith(".png") || "/optimize".equals(request.uri().getPath())) {
                        return imageResponse("image/png", new byte[]{4, 5, 6}, request.uri());
                    }
                    return htmlResponse(fixture("jd/fixtures/wanted-image-only.html"), URI.create(url));
                });

        JdFetchResponse result = fetchService(httpClient, new JdHtmlExtractor(), ocr)
                .fetch(USER_ID, new JdFetchRequest(url));

        assertThat(result.sourceSite()).isEqualTo("wanted");
        assertThat(result.fetchMode()).isEqualTo("image-ocr");
        assertThat(result.sourceUrl()).isEqualTo(url);
        verify(ocr).extractText(new byte[]{4, 5, 6}, "image/png");
        var captor = org.mockito.ArgumentCaptor.forClass(HttpRequest.class);
        verify(httpClient, times(2)).send(captor.capture(), any(HttpResponse.BodyHandler.class));
        assertThat(captor.getAllValues().get(1).uri())
                .isEqualTo(URI.create("https://image.wanted.co.kr/optimize?src=https%3A%2F%2Fstatic.wanted.co.kr%2Fimages%2Fjob%2Fjob-description.png&w=700&q=100"));
    }

    @Test
    void wantedImageFromUntrustedHostIsNeverDownloaded() throws Exception {
        String url = "https://www.wanted.co.kr/wd/400228";
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = availableOcr();
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(htmlResponse(
                        "<html><body><main><section class='descriptionWrapper'><article class='JobDescription'>"
                                + "<img src='https://evil.example.com/jd.png'></article></section></main></body></html>",
                        URI.create(url)
                ));

        assertThrows(ApiException.class, () ->
                fetchService(httpClient, new JdHtmlExtractor(), ocr).fetch(USER_ID, new JdFetchRequest(url)));
        verify(httpClient, times(1)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        verify(ocr, never()).extractText(any(), any());
    }

    @Test
    void wantedImageAndOptimizerSourceWithCustomPortAreRejectedBeforeDownload() throws Exception {
        String url = "https://www.wanted.co.kr/wd/400228";
        String html = fixture("jd/fixtures/wanted-image-only.html");
        for (String replacement : List.of(
                "https://static.wanted.co.kr:8443/images/job/job-description.png",
                "https://image.wanted.co.kr:8443/optimize?src=https%3A%2F%2Fstatic.wanted.co.kr%2Fimages%2Fjob%2Fjob-description.png",
                "https://image.wanted.co.kr/optimize?src=https%3A%2F%2Fstatic.wanted.co.kr%3A8443%2Fimages%2Fjob%2Fjob-description.png"
        )) {
            HttpClient client = mock(HttpClient.class);
            JdImageOcr ocr = availableOcr();
            String imageWithPort = html.replace(
                    "https://image.wanted.co.kr/optimize?src=https%3A%2F%2Fstatic.wanted.co.kr%2Fimages%2Fjob%2Fjob-description.png",
                    replacement
            );
            when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                    .thenReturn(htmlResponse(imageWithPort, URI.create(url)));

            assertThrows(ApiException.class, () ->
                    fetchService(client, new JdHtmlExtractor(), ocr).fetch(USER_ID, new JdFetchRequest(url)));
            verify(client, times(1)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
            verify(ocr, never()).extractText(any(), any());
        }
    }

    @Test
    void wantedOcrTextWithoutJobSectionsIsRejected() throws Exception {
        String url = "https://www.wanted.co.kr/wd/400228";
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(ocr.isAvailable()).thenReturn(true);
        when(ocr.extractText(any(), any())).thenReturn(
                "회사 소개와 복지 제도를 안내합니다. 자유로운 근무 환경과 다양한 휴가 제도를 제공합니다."
        );
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    HttpRequest request = invocation.getArgument(0);
                    if (request.uri().getPath().endsWith(".png") || "/optimize".equals(request.uri().getPath())) {
                        return imageResponse("image/png", new byte[]{1}, request.uri());
                    }
                    return htmlResponse(fixture("jd/fixtures/wanted-image-only.html"), URI.create(url));
                });

        assertThrows(ApiException.class, () ->
                fetchService(httpClient, new JdHtmlExtractor(), ocr).fetch(USER_ID, new JdFetchRequest(url)));
        verify(ocr).extractText(new byte[]{1}, "image/png");
    }

    @Test
    void jobKoreaUntrustedImageHostIsNeverDownloaded() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = availableOcr();
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(htmlResponse(
                        "<main id=\"jobkorea-job-description\"><img src=\"https://evil.example.com/job.png\"></main>",
                        URI.create(JOBKOREA_URL)
                ));

        assertThrows(ApiException.class, () ->
                fetchService(httpClient, new JdHtmlExtractor(), ocr)
                        .fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL)));
        verify(httpClient).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        verify(ocr, never()).extractText(any(), any());
    }

    @Test
    void jobKoreaPrivateAndLoopbackImageHostsAreNeverDownloaded() throws Exception {
        for (String imageUrl : List.of(
                "http://127.0.0.1/private.png",
                "http://10.0.0.5/private.png",
                "http://localhost/private.png"
        )) {
            HttpClient httpClient = mock(HttpClient.class);
            JdImageOcr ocr = availableOcr();
            String html = "<main id=\"jobkorea-job-description\"><img src=\"" + imageUrl + "\"></main>";
            when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                    .thenReturn(htmlResponse(html, URI.create(JOBKOREA_URL)));

            assertThrows(ApiException.class, () ->
                    fetchService(httpClient, new JdHtmlExtractor(), ocr)
                            .fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL)));
            verify(httpClient, times(1)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
            verify(ocr, never()).extractText(any(), any());
        }
    }

    @Test
    void jobKoreaImageRedirectToUntrustedHostIsRejectedBeforeOcr() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = availableOcr();
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    HttpRequest request = invocation.getArgument(0);
                    if (!request.uri().getPath().endsWith(".png")) {
                        return htmlResponse(fixture("jd/fixtures/jobkorea-image-only.html"), URI.create(JOBKOREA_URL));
                    }
                    return new TestResponse<>(
                            302,
                            new ByteArrayInputStream(new byte[0]),
                            request.uri(),
                            Map.of("Location", List.of("https://evil.example.com/final.png"))
                    );
                });

        assertThrows(ApiException.class, () ->
                fetchService(httpClient, new JdHtmlExtractor(), ocr)
                        .fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL)));
        verify(httpClient, times(2)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        verify(ocr, never()).extractText(any(), any());
    }

    @Test
    void relayFallbackReusesDetailHtmlAndSelectsLargestImage() throws Exception {
        String relayUrl = "https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123";
        String detailHtml = """
                <div class="wrap_jv_cont"><div class="user_content">
                  <img src="/images/logo.png" width="100" height="50">
                  <img src="/images/full-jd.png" width="1200" height="2400">
                </div></div>
                """;
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(ocr.isAvailable()).thenReturn(true);
        when(ocr.extractText(any(), any())).thenReturn(OCR_TEXT);
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    HttpRequest request = invocation.getArgument(0);
                    return switch (request.uri().getPath()) {
                        case "/zf_user/jobs/relay/view" -> htmlResponse(
                                "<div class=\"jview_wing\">추천 공고 안내</div>",
                                URI.create(relayUrl)
                        );
                        case "/zf_user/jobs/relay/view-ajax" -> htmlResponse(
                                "<div class=\"relay-empty\">채용 절차 안내</div>",
                                request.uri()
                        );
                        case "/zf_user/jobs/relay/view-detail" -> htmlResponse(detailHtml, request.uri());
                        case "/images/full-jd.png" -> imageResponse("image/png", new byte[]{4, 5, 6}, request.uri());
                        default -> throw new AssertionError("unexpected request: " + request.uri());
                    };
                });

        JdFetchResponse result = fetchService(httpClient, new JdHtmlExtractor(), ocr)
                .fetch(USER_ID, new JdFetchRequest(relayUrl));

        assertThat(result.fetchMode()).isEqualTo("image-ocr");
        verify(ocr).extractText(new byte[]{4, 5, 6}, "image/png");
    }

    @Test
    void unsafeAndUntrustedImageHostsAreNeverDownloaded() throws Exception {
        for (String imageUrl : List.of(
                "http://127.0.0.1/private.png",
                "https://evil.example.com/jd.png"
        )) {
            HttpClient httpClient = mock(HttpClient.class);
            JdImageOcr ocr = availableOcr();
            when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                    .thenReturn(htmlResponse(imageHtml(imageUrl), URI.create(JOB_URL)));
            JdFetchService service = fetchService(httpClient, new JdHtmlExtractor(), ocr);

            assertThrows(ApiException.class, () -> service.fetch(USER_ID, new JdFetchRequest(JOB_URL)));
            verify(httpClient).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
            verify(ocr, never()).extractText(any(), any());
        }
    }

    @Test
    void missingOrDataImagesSkipOcr() throws Exception {
        for (String html : List.of(
                "<div class=\"user_content\"></div>",
                "<div class=\"user_content\"><img src=\"data:image/png;base64,AQID\"></div>"
        )) {
            HttpClient httpClient = mock(HttpClient.class);
            JdImageOcr ocr = availableOcr();
            when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                    .thenReturn(htmlResponse(html, URI.create(JOB_URL)));

            assertThrows(ApiException.class, () ->
                    fetchService(httpClient, new JdHtmlExtractor(), ocr).fetch(USER_ID, new JdFetchRequest(JOB_URL)));
            verify(ocr, never()).extractText(any(), any());
        }
    }

    @Test
    void invalidContentTypeAndOversizedImagesFallBackToOriginalError() throws Exception {
        assertRejectedImage("text/html", new byte[]{1, 2, 3});
        assertRejectedImage("image/png", new byte[0]);
        assertRejectedImage("image/png", new byte[8 * 1024 * 1024 + 1]);
        assertRejectedJobKoreaImage("text/html", new byte[]{1, 2, 3});
        assertRejectedJobKoreaImage("image/png", new byte[8 * 1024 * 1024 + 1]);
        verifyNoInteractions(quotaService);
    }

    @Test
    void missingKeyOrOcrFailurePreservesOriginalError() throws Exception {
        HttpClient unavailableClient = mock(HttpClient.class);
        JdImageOcr unavailableOcr = mock(JdImageOcr.class);
        when(unavailableOcr.isAvailable()).thenReturn(false);
        when(unavailableClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(htmlResponse(IMAGE_HTML, URI.create(JOB_URL)));

        ApiException unavailableError = assertThrows(ApiException.class, () ->
                fetchService(unavailableClient, new JdHtmlExtractor(), unavailableOcr)
                        .fetch(USER_ID, new JdFetchRequest(JOB_URL)));
        assertThat(unavailableError.errorCode().name()).isEqualTo("JD_FETCH_UNSUPPORTED_SOURCE");
        verify(unavailableClient).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        verifyNoInteractions(quotaService);

        HttpClient failingClient = mock(HttpClient.class);
        JdImageOcr failingOcr = availableOcr();
        when(failingOcr.extractText(any(), any())).thenThrow(new IllegalStateException("ocr failed"));
        when(failingClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> responseFor(invocation.getArgument(0), "image/png", new byte[]{1}));

        ApiException failedError = assertThrows(ApiException.class, () ->
                fetchService(failingClient, new JdHtmlExtractor(), failingOcr)
                        .fetch(USER_ID, new JdFetchRequest(JOB_URL)));
        assertThat(failedError.errorCode().name()).isEqualTo("JD_FETCH_UNSUPPORTED_SOURCE");
        verify(quotaService).reserveJdOcr(USER_ID);
    }

    @Test
    @DisplayName("AC-02 / TC-03: 잡코리아 모바일 이미지의 OCR 한도 초과 뒤에도 텍스트 공고는 읽는다")
    void mobileJobKoreaTextStillLoadsAfterOcrQuotaError() throws Exception {
        HttpClient client = mock(HttpClient.class);
        JdImageOcr ocr = availableOcr();
        var quotaError = new ApiException(ErrorCode.AI_QUOTA_EXCEEDED, Map.of("quotaType", "JD_OCR"));
        doThrow(quotaError).when(quotaService).reserveJdOcr(USER_ID);
        URI imagePosting = URI.create(JOBKOREA_URL);
        URI textPosting = URI.create("https://www.jobkorea.co.kr/Recruit/GI_Read/123456");
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    URI uri = invocation.<HttpRequest>getArgument(0).uri();
                    if (uri.equals(imagePosting)) {
                        return htmlResponse(fixture("jd/fixtures/jobkorea-position-description-image.html"), uri);
                    }
                    if (uri.equals(textPosting)) {
                        return htmlResponse(fixture("jd/fixtures/jobkorea-position-description-text.html"), uri);
                    }
                    return imageResponse("image/png", new byte[]{1}, uri);
                });

        var service = fetchService(client, new JdHtmlExtractor(), ocr);
        assertThat(assertThrows(ApiException.class, () -> service.fetch(USER_ID, new JdFetchRequest(MOBILE_JOBKOREA_URL))))
                .isSameAs(quotaError);
        assertThat(service.fetch(USER_ID, new JdFetchRequest("https://m.jobkorea.co.kr/Recruit/GI_Read/123456")))
                .satisfies(result -> {
                    assertThat(result.sourceUrl()).isEqualTo(textPosting.toString());
                    assertThat(result.fetchMode()).isEqualTo("static-html");
                });
        verify(quotaService).reserveJdOcr(USER_ID);
        verify(ocr, never()).extractText(any(), any());
    }

    @Test
    void redirectedImageMustStillEndOnTrustedHost() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = availableOcr();
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    HttpRequest request = invocation.getArgument(0);
                    if (!request.uri().getPath().endsWith(".png")) {
                        return htmlResponse(IMAGE_HTML, URI.create(JOB_URL));
                    }
                    return imageResponse("image/png", new byte[]{1}, URI.create("https://evil.example.com/jd.png"));
                });

        assertThrows(ApiException.class, () ->
                fetchService(httpClient, new JdHtmlExtractor(), ocr).fetch(USER_ID, new JdFetchRequest(JOB_URL)));
        verify(ocr, never()).extractText(any(), any());
    }

    @Test
    void untrustedRedirectIsRejectedBeforeFollowingLocation() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = availableOcr();
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    HttpRequest request = invocation.getArgument(0);
                    if (!request.uri().getPath().endsWith(".png")) {
                        return htmlResponse(IMAGE_HTML, URI.create(JOB_URL));
                    }
                    return new TestResponse<>(
                            302,
                            new ByteArrayInputStream(new byte[0]),
                            request.uri(),
                            Map.of("Location", List.of("http://127.0.0.1/private.png"))
                    );
                });

        assertThrows(ApiException.class, () ->
                fetchService(httpClient, new JdHtmlExtractor(), ocr).fetch(USER_ID, new JdFetchRequest(JOB_URL)));
        verify(httpClient, times(2)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        verify(ocr, never()).extractText(any(), any());
    }

    @Test
    void trustedRedirectIsFollowedAfterValidation() throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(ocr.isAvailable()).thenReturn(true);
        when(ocr.extractText(any(), any())).thenReturn(OCR_TEXT);
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    HttpRequest request = invocation.getArgument(0);
                    if (!request.uri().getPath().endsWith(".png")) {
                        return htmlResponse(IMAGE_HTML, URI.create(JOB_URL));
                    }
                    if (request.uri().getHost().equals("www.saramin.co.kr")) {
                        return new TestResponse<>(
                                302,
                                new ByteArrayInputStream(new byte[0]),
                                request.uri(),
                                Map.of("Location", List.of("https://cdn.saramin.co.kr/final.png"))
                        );
                    }
                    return imageResponse("image/png", new byte[]{7, 8}, request.uri());
                });

        JdFetchResponse result = fetchService(httpClient, new JdHtmlExtractor(), ocr)
                .fetch(USER_ID, new JdFetchRequest(JOB_URL));

        assertThat(result.fetchMode()).isEqualTo("image-ocr");
        verify(ocr).extractText(new byte[]{7, 8}, "image/png");
    }

    private void assertRejectedImage(String mimeType, byte[] bytes) throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = availableOcr();
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> responseFor(invocation.getArgument(0), mimeType, bytes));

        assertThrows(ApiException.class, () ->
                fetchService(httpClient, new JdHtmlExtractor(), ocr).fetch(USER_ID, new JdFetchRequest(JOB_URL)));
        verify(ocr, never()).extractText(any(), any());
    }

    private void assertRejectedJobKoreaImage(String mimeType, byte[] bytes) throws Exception {
        HttpClient httpClient = mock(HttpClient.class);
        JdImageOcr ocr = availableOcr();
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(invocation -> {
                    HttpRequest request = invocation.getArgument(0);
                    if (request.uri().getPath().endsWith(".png")) {
                        return imageResponse(mimeType, bytes, request.uri());
                    }
                    return htmlResponse(
                            fixture("jd/fixtures/jobkorea-image-only.html"),
                            URI.create(JOBKOREA_URL)
                    );
                });

        assertThrows(ApiException.class, () ->
                fetchService(httpClient, new JdHtmlExtractor(), ocr)
                        .fetch(USER_ID, new JdFetchRequest(JOBKOREA_URL)));
        verify(httpClient, times(2)).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        verify(ocr, never()).extractText(any(), any());
    }

    private void assertJobKoreaRscIsIgnored(String url, String html) throws Exception {
        HttpClient client = mock(HttpClient.class);
        when(client.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(htmlResponse(html, URI.create(url)));

        assertThrows(ApiException.class,
                () -> fetchService(client, new JdHtmlExtractor()).fetch(USER_ID, new JdFetchRequest(url)));
        verify(client).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
    }

    private String rscScript(String payload) throws Exception {
        return "<script>self.__next_f.push(" + new ObjectMapper().writeValueAsString(List.of(1, payload)) + ")</script>";
    }

    private JdImageOcr availableOcr() {
        JdImageOcr ocr = mock(JdImageOcr.class);
        when(ocr.isAvailable()).thenReturn(true);
        return ocr;
    }

    private Object responseFor(HttpRequest request, String mimeType, byte[] bytes) {
        if (request.uri().getPath().endsWith(".png")) {
            return imageResponse(mimeType, bytes, request.uri());
        }
        return htmlResponse(IMAGE_HTML, URI.create(JOB_URL));
    }

    private HttpResponse<InputStream> jobKoreaPage(HttpRequest request, String mainFixture, String detailFixture)
            throws Exception {
        if ("/Recruit/GI_Read_Comt_Ifrm".equals(request.uri().getPath())) {
            return htmlResponse(fixture(detailFixture), request.uri());
        }
        return htmlResponse(fixture(mainFixture), URI.create(JOBKOREA_URL));
    }

    private String imageHtml(String source) {
        return "<div class=\"user_content\"><img src=\"" + source + "\"></div>";
    }

    private HttpResponse<InputStream> htmlResponse(String body, URI uri) {
        return new TestResponse<>(200, new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8)), uri,
                Map.of("Content-Type", List.of("text/html; charset=UTF-8")));
    }

    private HttpResponse<InputStream> imageResponse(String mimeType, byte[] bytes, URI uri) {
        return new TestResponse<>(
                200,
                new ByteArrayInputStream(bytes),
                uri,
                Map.of("Content-Type", List.of(mimeType))
        );
    }

    private String fixture(String name) throws Exception {
        try (InputStream input = getClass().getClassLoader().getResourceAsStream(name)) {
            assertThat(input).isNotNull();
            return new String(input.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    private record TestResponse<T>(
            int statusCode,
            T body,
            URI uri,
            Map<String, List<String>> headerValues
    ) implements HttpResponse<T> {
        @Override
        public HttpRequest request() {
            return HttpRequest.newBuilder().uri(uri).build();
        }

        @Override
        public Optional<HttpResponse<T>> previousResponse() {
            return Optional.empty();
        }

        @Override
        public HttpHeaders headers() {
            return HttpHeaders.of(headerValues, (a, b) -> true);
        }

        @Override
        public Optional<SSLSession> sslSession() {
            return Optional.empty();
        }

        @Override
        public HttpClient.Version version() {
            return HttpClient.Version.HTTP_1_1;
        }
    }
}
