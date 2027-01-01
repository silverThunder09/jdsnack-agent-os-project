package com.jdsnack.analysis;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.aicost.AiCallLogRecorder;
import com.jdsnack.aicost.GeminiCallLogFixture;
import com.jdsnack.ats.AtsPreviewService;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.TestResumeSamples;
import com.jdsnack.match.GeminiMatchPreviewProvider;
import com.jdsnack.match.MatchPreviewService;
import com.jdsnack.sentence.SentencePreviewResponse;
import com.jdsnack.sentence.SentencePreviewService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static com.jdsnack.analysis.AnalysisTestSupport.*;
import static com.jdsnack.diagnose.ResumeExtractionService.MAX_FILE_SIZE_BYTES;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.aMapWithSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = "jdsnack.ai.usage.daily-limit=2")
@AutoConfigureMockMvc
@Transactional
class AnalysisControllerTest {

    private static final String ANALYSIS_PATH = "/api/analysis";
    private static final String SENTENCE_PATH = ANALYSIS_PATH + "/sentence";
    private static final String FILE_CHECK_PATH = ANALYSIS_PATH + "/resume-file-check";
    private static final String HISTORY_PATH = "/api/analysis-histories";
    private static final String DOCX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

    @Autowired private MockMvc mockMvc;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private AiCallLogRecorder callLogRecorder;
    @Autowired private ObjectMapper objectMapper;
    @MockitoBean private SentencePreviewService sentenceService;
    @MockitoSpyBean private MatchPreviewService matchService;
    @MockitoSpyBean private AtsPreviewService atsService;
    private String userId;
    private MockHttpSession session;

    @BeforeEach
    void login() {
        userId = createUser(jdbc);
        session = authenticatedSession(userId);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void textAnalysisReturnsMatchOnlyAndDefersSentenceEdits(boolean legacyOptions) throws Exception {
        String body = textInput(RESUME_TEXT);
        if (legacyOptions) {
            body = body.replace("{", """
                    {"options":{"jdMatch":false,"ats":true,"sentence":false,"keyword":true},
                    """);
        }

        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.data.resumeText").value(RESUME_TEXT))
                .andExpect(jsonPath("$.data.match.result.matchingScore").isNumber())
                .andExpect(jsonPath("$.data.match.result.missingKeywords").isArray())
                .andExpect(jsonPath("$.data.match.result.jdSections.source").value("HEADING"))
                .andExpect(jsonPath("$.data.match.result.jdSections.responsibilities").isEmpty())
                .andExpect(jsonPath("$.data.match.result.headline").value("공고에서 확인할 수 있는 주요업무가 없어요."))
                .andExpect(jsonPath("$.data.match.result.responsibilities").isEmpty())
                .andExpect(jsonPath("$.data.match.result.preferred").isEmpty())
                .andExpect(jsonPath("$.data.sentence").doesNotHaveJsonPath())
                .andExpect(jsonPath("$.data.ats").doesNotHaveJsonPath());
        verifyMatchOnlyAnalysis();
    }

    @Test // AC-11 / TC-04: T3 response fields also stay out of persistence.
    void expandedMatchWritesOnlyCallMetadataAndDailyCount() throws Exception {
        String quote = "테스트 자동화를 구축했습니다.";
        String resume = RESUME_TEXT + "\n" + quote + "\nA사 2022.01 ~ 2022.12 Java, MyBatis 사용";
        String payload = """
                {"matchingScore":82,"summary":"요약","strengths":["a"],"gaps":["b"],"suggestions":["c"],
                 "jdSections":{"preferred":["테스트 자동화 경험"]},
                 "responsibilities":[{"item":"REST API 개발 및 운영","verdict":"SIMILAR","evidence":["%s"],"advice":"개발 범위를 추가해 보세요."}],
                 "preferred":[{"item":"테스트 자동화 경험","verdict":"MET","evidence":["%s"]}],
                 "requirements":[{"item":"테스트 자동화","status":"MET","evidence":["%s"]}],
                 "experiencePeriods":[{"evidence":"A사 2022.01 ~ 2022.12"}]}
                """.formatted(quote, quote, quote);
        var httpClient = mock(HttpClient.class);
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class))).thenReturn(
                GeminiCallLogFixture.response(200, GeminiCallLogFixture.geminiBody(objectMapper.writeValueAsString(payload))));
        var provider = new GeminiMatchPreviewProvider(objectMapper, "test-key", "test-model");
        ReflectionTestUtils.setField(provider, "httpClient", httpClient);
        ReflectionTestUtils.invokeMethod(provider, "setCallLogRecorder", callLogRecorder);
        doAnswer(call -> provider.preview(call.getArgument(0))).when(matchService).preview(any());
        String jd = """
                테스트 자동화 경험을 우대하는 백엔드 채용 공고입니다.
                주요업무
                - REST API 개발 및 운영
                자격요건: 테스트 자동화
                기술 스택: Java, JPA, Pulsar
                경력 조건: 2년 이상
                """;

        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("resumeText", resume, "jdText", jd))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.match.result.jdSections.source").value("MIXED"))
                .andExpect(jsonPath("$.data.match.result.jdSections.responsibilities[0]").value("REST API 개발 및 운영"))
                .andExpect(jsonPath("$.data.match.result.jdSections.preferred[0]").value("테스트 자동화 경험"))
                .andExpect(jsonPath("$.data.match.result.responsibilities[0].verdict").value("SIMILAR"))
                .andExpect(jsonPath("$.data.match.result.responsibilities[0].evidence[0]").value(quote))
                .andExpect(jsonPath("$.data.match.result.preferred[0].verdict").value("MET"))
                .andExpect(jsonPath("$.data.match.result.preferred[0].evidence[0]").value(quote))
                .andExpect(jsonPath("$.data.match.result.requirements[0].status").value("MET"))
                .andExpect(jsonPath("$.data.match.result.requirements[0].evidence[0]").value(quote))
                .andExpect(jsonPath("$.data.match.result.experience.resumeMonths").value(12))
                .andExpect(jsonPath("$.data.match.result.experience.status").value("BELOW"))
                .andExpect(jsonPath("$.data.match.result.experience.warning").isString())
                .andExpect(jsonPath("$.data.match.result.techStack.matched[0]").value("Java"))
                .andExpect(jsonPath("$.data.match.result.techStack.similar[0].resume").value("MyBatis"))
                .andExpect(jsonPath("$.data.match.result.techStack.missing[0]").value("Pulsar"))
                .andExpect(jsonPath("$.data.match.result.headline").value("주요업무 1개 중 0개는 해 본 일이에요"));

        verifyMatchOnlyAnalysis();
        var rows = jdbc.queryForList("SELECT * FROM ai_call_log WHERE user_id = ?", userId);
        assertThat(rows).singleElement().satisfies(row -> {
            assertThat(row.keySet()).map(String::toLowerCase).containsExactlyInAnyOrder(
                    "call_id", "user_id", "feature", "model_name", "prompt_version", "prompt_tokens",
                    "output_tokens", "thinking_tokens", "cached_tokens", "latency_ms", "status",
                    "failure_code", "http_status", "estimated_cost_usd", "created_at");
            assertThat(row).containsEntry("feature", "MATCH").containsEntry("prompt_version", "match-v3")
                    .containsEntry("status", "SUCCESS");
        });
    }

    @Test // AC-08 / TC-11
    void matchHttpTimeoutIsReportedAndRecordsTimeout() throws Exception {
        var httpClient = mock(HttpClient.class);
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenThrow(new HttpTimeoutException("timeout"));
        var provider = new GeminiMatchPreviewProvider(objectMapper, "test-key", "test-model", 10, 72);
        ReflectionTestUtils.setField(provider, "httpClient", httpClient);
        ReflectionTestUtils.invokeMethod(provider, "setCallLogRecorder", callLogRecorder);
        doAnswer(invocation -> provider.preview(invocation.getArgument(0))).when(matchService).preview(any());

        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(textInput(RESUME_TEXT)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.match.result").isEmpty())
                .andExpect(jsonPath("$.data.match.error.code").value("GEMINI_API_REQUEST_FAILED"))
                .andExpect(jsonPath("$.data.sentence").doesNotHaveJsonPath());

        verify(httpClient).send(argThat(request -> request.timeout().orElseThrow().equals(Duration.ofSeconds(72))),
                any(HttpResponse.BodyHandler.class));
        assertThat(jdbc.queryForObject("SELECT failure_code FROM ai_call_log WHERE user_id = ?",
                String.class, userId)).isEqualTo("TIMEOUT");
        verifyMatchOnlyAnalysis();
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void multipartAnalysisRunsMatchOnly(boolean pdf) throws Exception {
        var file = resumeFile(pdf, RESUME_TEXT);
        var request = new MockMultipartFile("input", "input.json", MediaType.APPLICATION_JSON_VALUE,
                "{\"jdText\":\"%s\"}".formatted(JD_TEXT).getBytes(StandardCharsets.UTF_8));

        mockMvc.perform(multipart(ANALYSIS_PATH).file(file).file(request).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.resumeText").value(RESUME_TEXT))
                .andExpect(jsonPath("$.data.match.result.matchingScore").isNumber())
                .andExpect(jsonPath("$.data.sentence").doesNotHaveJsonPath())
                .andExpect(jsonPath("$.data.ats").doesNotHaveJsonPath());
        verifyMatchOnlyAnalysis();
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void checksActualExtractedTextLengthWithoutReturningText(boolean pdf) throws Exception {
        // AC-05 / TC-05: 읽기 성공에는 글자 수만 추가하고 부족한 경우에는 상태만 반환한다.
        for (int length : new int[]{0, 49, 50}) {
            var file = resumeFile(pdf, "a".repeat(length));
            var result = mockMvc.perform(multipart(FILE_CHECK_PATH).file(file).session(session))
                    .andExpect(status().isOk())
                    .andExpect(header().string("Cache-Control", "no-store"))
                    .andExpect(jsonPath("$.data", aMapWithSize(length < 50 ? 1 : pdf ? 3 : 2)))
                    .andExpect(jsonPath("$.data.status").value(length < 50 ? "LOW_EXTRACTABLE_TEXT" : "READY"));
            if (length < 50) {
                result.andExpect(jsonPath("$.data.textLength").doesNotHaveJsonPath());
            } else {
                result.andExpect(jsonPath("$.data.textLength").value(length));
            }
        }
        assertUnusedAnalysis();
    }

    @Test // #702: PDF는 실제 쪽수를 주고, DOCX는 정확한 쪽수를 알 수 없어 주지 않는다.
    void fileCheckReportsPageCountForPdfOnly() throws Exception {
        for (int pages : new int[]{1, 2, 3}) {
            var pdf = new MockMultipartFile("resumeFile", "resume.pdf", "application/pdf",
                    TestResumeSamples.createPdfBytes(RESUME_TEXT, pages));
            mockMvc.perform(multipart(FILE_CHECK_PATH).file(pdf).session(session))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.textLength").value(RESUME_TEXT.length()))
                    .andExpect(jsonPath("$.data.pageCount").value(pages));
        }
        mockMvc.perform(multipart(FILE_CHECK_PATH).file(resumeFile(false, RESUME_TEXT)).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.textLength").value(RESUME_TEXT.length()))
                .andExpect(jsonPath("$.data.pageCount").doesNotHaveJsonPath());
        assertUnusedAnalysis();
    }

    @Test
    void fileCheckPreservesValidationErrors() throws Exception {
        byte[] corrupt = "not a valid resume".getBytes(StandardCharsets.UTF_8);
        assertFileCheckError(new MockMultipartFile("resumeFile", "resume.txt", "text/plain", corrupt),
                ErrorCode.UNSUPPORTED_FILE_TYPE);
        assertFileCheckError(new MockMultipartFile("resumeFile", "resume.pdf", "application/pdf", corrupt),
                ErrorCode.FILE_TEXT_EXTRACTION_FAILED);
        assertFileCheckError(new MockMultipartFile("resumeFile", "resume.docx", DOCX_CONTENT_TYPE, corrupt),
                ErrorCode.FILE_TEXT_EXTRACTION_FAILED);
        assertFileCheckError(new MockMultipartFile("resumeFile", "resume.pdf", "application/pdf",
                new byte[(int) MAX_FILE_SIZE_BYTES + 1]), ErrorCode.FILE_TEXT_EXTRACTION_FAILED);
        assertFileCheckError(resumeFile(false, "a".repeat(10_001)), ErrorCode.TEXT_TOO_LONG);

        mockMvc.perform(multipart(FILE_CHECK_PATH).session(session))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("FILE_TEXT_EXTRACTION_FAILED"));
        assertUnusedAnalysis();
    }

    @ParameterizedTest
    @ValueSource(strings = {"resumeFile", "input"})
    void analysisWithOnlyOneMultipartPartReturnsBadRequest(String presentPart) throws Exception {
        var part = presentPart.equals("resumeFile")
                ? resumeFile(true, RESUME_TEXT)
                : new MockMultipartFile("input", "input.json", MediaType.APPLICATION_JSON_VALUE,
                        "{\"jdText\":\"%s\"}".formatted(JD_TEXT).getBytes(StandardCharsets.UTF_8));

        mockMvc.perform(multipart(ANALYSIS_PATH).file(part).session(session))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
        assertUnusedAnalysis();
    }

    @Test
    void unsupportedMethodReturnsMethodNotAllowedWithAllowHeader() throws Exception {
        mockMvc.perform(get(SENTENCE_PATH).session(session))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(header().string("Allow", "POST"))
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("METHOD_NOT_ALLOWED"));
        assertUnusedAnalysis();
    }

    @Test
    void fileCheckRequiresLogin() throws Exception {
        mockMvc.perform(multipart(FILE_CHECK_PATH).file(resumeFile(true, RESUME_TEXT)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_REQUIRED"));
        assertUnusedAnalysis();
    }

    @Test
    void matchFailureReturnsErrorTaskAndSentenceStillLoadsLater() throws Exception {
        doAnswer(invocation -> {
            throw new ApiException(ErrorCode.GEMINI_API_REQUEST_FAILED);
        }).when(matchService).preview(any());
        when(sentenceService.preview(any())).thenReturn(new SentencePreviewResponse(List.of()));

        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(textInput(RESUME_TEXT)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.match.result").isEmpty())
                .andExpect(jsonPath("$.data.match.error.code").value("GEMINI_API_REQUEST_FAILED"))
                .andExpect(jsonPath("$.data.ats").doesNotHaveJsonPath());
        verify(sentenceService, never()).preview(any());

        mockMvc.perform(post(SENTENCE_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(textInput(RESUME_TEXT)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.edits").isArray());
        assertThat(quotaUsedCount()).isEqualTo(1);
        assertNoAnalysisRecords();
    }

    @Test
    void analysisDoesNotStoreWantedAnalysisAndKeepsSentenceContinuation() throws Exception {
        when(sentenceService.preview(any())).thenReturn(new SentencePreviewResponse(List.of()));
        String body = textInput(RESUME_TEXT).replace(
                "\"jdText\":", "\"jdUrl\":\"https://www.wanted.co.kr/wd/400228\",\"jdText\":"
        );
        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.match.result.matchingScore").isNumber());

        mockMvc.perform(post(SENTENCE_PATH).session(session).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.edits").isArray());
        verify(sentenceService).preview(any());
        assertThat(quotaUsedCount()).isEqualTo(1);
        assertNoAnalysisRecords();
    }

    @Test
    void sentenceRequiresLogin() throws Exception {
        mockMvc.perform(post(SENTENCE_PATH).contentType(MediaType.APPLICATION_JSON).content(textInput(RESUME_TEXT)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_REQUIRED"));
        verifyNoInteractions(matchService, sentenceService, atsService);
        assertThat(count("ai_usage_quota")).isZero();
    }

    @Test
    void sentenceReusesAnalysisAllowanceAndCachesTheResult() throws Exception {
        when(sentenceService.preview(any())).thenReturn(new SentencePreviewResponse(List.of()));
        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(textInput(RESUME_TEXT)))
                .andExpect(status().isOk());

        for (int attempt = 0; attempt < 2; attempt++) {
            mockMvc.perform(post(SENTENCE_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                            .content(textInput(RESUME_TEXT)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.edits").isArray());
        }
        verify(sentenceService, times(1)).preview(any());
        assertThat(quotaUsedCount()).isEqualTo(1);
    }

    @Test
    void sentenceWithoutRecentAnalysisUsesTheDailyAllowance() throws Exception {
        when(sentenceService.preview(any())).thenReturn(new SentencePreviewResponse(List.of()));
        for (String suffix : new String[]{" 1", " 2"}) {
            mockMvc.perform(post(SENTENCE_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                            .content(textInput(RESUME_TEXT + suffix)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.edits").isArray());
        }
        mockMvc.perform(post(SENTENCE_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(textInput(RESUME_TEXT + " 3")))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error.metadata.quotaType").value("ANALYSIS"))
                .andExpect(jsonPath("$.error.metadata.limit").value(2));
        verify(matchService, never()).preview(any());
        verify(sentenceService, times(2)).preview(any());
        assertThat(quotaUsedCount()).isEqualTo(2);
    }

    @Test
    void sentenceInvalidInputsDoNotUseQuota() throws Exception {
        mockMvc.perform(post(SENTENCE_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"resumeText\":\"짧은 이력서\",\"jdText\":\"%s\"}".formatted(JD_TEXT)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("TEXT_TOO_SHORT"));
        mockMvc.perform(post(SENTENCE_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(textInput(RESUME_TEXT).replace(JD_TEXT, "short JD")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("JD_TEXT_TOO_SHORT"));
        mockMvc.perform(post(SENTENCE_PATH).session(session).contentType(MediaType.APPLICATION_JSON))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ANALYSIS_INPUT"));
        verifyNoInteractions(matchService, sentenceService, atsService);
        assertThat(count("ai_usage_quota")).isZero();
    }

    @Test
    void sentenceProviderFailureReturnsAnErrorEnvelope() throws Exception {
        when(sentenceService.preview(any())).thenThrow(new ApiException(ErrorCode.GEMINI_API_REQUEST_FAILED));
        mockMvc.perform(post(SENTENCE_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(textInput(RESUME_TEXT)))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.error.code").value("GEMINI_API_REQUEST_FAILED"));
        assertThat(quotaUsedCount()).isEqualTo(1);
    }

    @Test
    void quotaRejectionOccursBeforeCallingProviders() throws Exception {
        for (int attempt = 0; attempt < 2; attempt++) {
            mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                            .content(textInput(RESUME_TEXT)))
                    .andExpect(status().isOk());
        }
        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(textInput(RESUME_TEXT)))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error.metadata.quotaType").value("ANALYSIS"))
                .andExpect(jsonPath("$.error.metadata.remaining").value(0))
                .andExpect(jsonPath("$.error.metadata.limit").value(2))
                .andExpect(jsonPath("$.error.metadata.resetAt").isString());
        verify(matchService, times(2)).preview(any());
        verifyNoInteractions(atsService);
        assertNoAnalysisRecords();
    }

    @Test
    void tc07SessionAdvertisesTheConfiguredAnalysisLimit() throws Exception {
        mockMvc.perform(get("/api/auth/session").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.dailyAnalysisLimit").value(2));
    }

    @Test // #702: 세션 조회는 남은 횟수를 읽기만 하고, 분석 한 번에 1씩 줄어 0에서 멈춘다.
    void sessionReportsRemainingAnalysesWithoutUsingThem() throws Exception {
        for (int read = 0; read < 2; read++) {
            assertRemainingAnalyses(2);
        }
        assertThat(count("ai_usage_quota")).isZero();

        for (int remaining : new int[]{1, 0, 0}) {
            mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                    .content(textInput(RESUME_TEXT)));
            assertRemainingAnalyses(remaining);
        }
        assertThat(quotaUsedCount()).isEqualTo(2);
    }

    @Test
    void anonymousSessionOmitsRemainingAnalyses() throws Exception {
        mockMvc.perform(get("/api/auth/session"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.authenticated").value(false))
                .andExpect(jsonPath("$.data.dailyAnalysisLimit").value(2))
                .andExpect(jsonPath("$.data.remainingAnalysisCount").doesNotHaveJsonPath());
    }

    @Test
    void invalidInputsAndUnauthenticatedRequestsDoNotUseQuota() throws Exception {
        mockMvc.perform(post(ANALYSIS_PATH).contentType(MediaType.APPLICATION_JSON).content(textInput(RESUME_TEXT)))
                .andExpect(status().isUnauthorized());
        for (String resume : new String[]{"", "a".repeat(49), "a".repeat(10_001)}) {
            mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                            .content(textInput(resume)))
                    .andExpect(status().isBadRequest());
        }
        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(textInput(RESUME_TEXT).replace(JD_TEXT, "short JD")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("JD_TEXT_TOO_SHORT"));
        verifyNoInteractions(matchService, sentenceService, atsService);
        assertThat(count("ai_usage_quota")).isZero();
        assertNoAnalysisRecords();
    }

    @Test
    void tc08RemovedPreviewRoutesReturnNotFoundWithoutStartingAnalysis() throws Exception {
        for (String path : List.of("/api/diagnose", "/api/match/preview", "/api/sentence/preview")) {
            mockMvc.perform(post(path).session(session).contentType(MediaType.APPLICATION_JSON)
                            .content(textInput(RESUME_TEXT)))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));
        }
        mockMvc.perform(multipart("/api/diagnose/file")
                        .file(resumeFile(true, RESUME_TEXT))
                        .session(session))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));

        verifyNoInteractions(matchService, sentenceService, atsService);
        assertThat(count("ai_usage_quota")).isZero();
    }

    /** TC-03: 폐기된 쓰기 API는 분석을 실행하거나 데이터를 기록하지 않습니다. */
    @Test
    void tc03RetiredHistoryWriteRoutesReturnNotFoundWithoutStartingAnalysis() throws Exception {
        for (String path : List.of(HISTORY_PATH, HISTORY_PATH + "/old/retry", HISTORY_PATH + "/old/feedback")) {
            assertRetiredHistoryRoute(post(path).contentType(MediaType.APPLICATION_JSON).content(textInput(RESUME_TEXT)));
        }
        assertRetiredHistoryRoute(multipart(HISTORY_PATH + "/file").file(resumeFile(true, RESUME_TEXT)));

        assertUnusedAnalysis();
    }

    /** TC-03, TC-04: 과거 기록이 남아 있어도 조회와 삭제는 404를 반환합니다. */
    @Test
    void tc03RetiredHistoryReadAndDeleteRoutesReturnNotFoundAndPreserveLegacyRows() throws Exception {
        String snapshotId = UUID.randomUUID().toString();
        String historyId = UUID.randomUUID().toString();
        jdbc.update("""
                INSERT INTO analysis_input_snapshot (snapshot_id, user_id, resume_text, jd_input_type, jd_text, created_at)
                VALUES (?, ?, ?, 'TEXT', ?, CURRENT_TIMESTAMP)
                """, snapshotId, userId, RESUME_TEXT, JD_TEXT);
        String diagnosis = "{\"score\":84,\"summary\":\"Diagnosis\",\"ats\":{\"atsScore\":72}}";
        String match = "{\"matchingScore\":79,\"missingKeywords\":[\"Kubernetes\"]}";
        jdbc.update("""
                INSERT INTO analysis_history (
                    history_id, user_id, snapshot_id, status, diagnosis_json, match_json, created_at, updated_at
                ) VALUES (?, ?, ?, 'SUCCEEDED', ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, historyId, userId, snapshotId, diagnosis, match);
        jdbc.update("""
                INSERT INTO analysis_feedback (feedback_id, history_id, user_id, rating, comment, created_at, updated_at)
                VALUES (?, ?, ?, 'HELPFUL', 'Legacy feedback', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, UUID.randomUUID().toString(), historyId, userId);

        assertRetiredHistoryRoute(get(HISTORY_PATH));
        for (String id : List.of(historyId, UUID.randomUUID().toString())) {
            assertRetiredHistoryRoute(get(HISTORY_PATH + "/" + id));
            assertRetiredHistoryRoute(delete(HISTORY_PATH + "/" + id));
        }

        assertThat(jdbc.queryForObject("SELECT diagnosis_json FROM analysis_history WHERE history_id = ?",
                String.class, historyId)).isEqualTo(diagnosis);
        assertThat(jdbc.queryForObject("SELECT match_json FROM analysis_history WHERE history_id = ?",
                String.class, historyId)).isEqualTo(match);
        assertThat(jdbc.queryForObject("SELECT resume_text FROM analysis_input_snapshot WHERE snapshot_id = ?",
                String.class, snapshotId)).isEqualTo(RESUME_TEXT);
        assertThat(jdbc.queryForObject("SELECT comment FROM analysis_feedback WHERE history_id = ?",
                String.class, historyId)).isEqualTo("Legacy feedback");
    }

    private void assertRetiredHistoryRoute(MockHttpServletRequestBuilder request) throws Exception {
        mockMvc.perform(request.session(session).accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));
    }

    private String textInput(String resume) {
        return """
                {"resumeText":"%s","jdText":"%s"}
                """.formatted(resume, JD_TEXT);
    }

    private MockMultipartFile resumeFile(boolean pdf, String text) throws Exception {
        return pdf
                ? new MockMultipartFile("resumeFile", "resume.pdf", "application/pdf",
                        TestResumeSamples.createPdfBytes(text))
                : new MockMultipartFile("resumeFile", "resume.docx", DOCX_CONTENT_TYPE,
                        TestResumeSamples.createDocxBytes(text));
    }

    private void assertFileCheckError(MockMultipartFile file, ErrorCode errorCode) throws Exception {
        mockMvc.perform(multipart(FILE_CHECK_PATH).file(file).session(session))
                .andExpect(status().is(errorCode.status().value()))
                .andExpect(jsonPath("$.error.code").value(errorCode.name()));
    }

    private void assertUnusedAnalysis() {
        verifyNoInteractions(matchService, sentenceService, atsService);
        assertThat(count("ai_usage_quota")).isZero();
        assertNoAnalysisRecords();
    }

    private void verifyMatchOnlyAnalysis() {
        verify(matchService).preview(any());
        verifyNoInteractions(sentenceService, atsService);
        assertThat(quotaUsedCount()).isEqualTo(1);
        assertNoAnalysisRecords();
    }

    private void assertRemainingAnalyses(int remaining) throws Exception {
        mockMvc.perform(get("/api/auth/session").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.remainingAnalysisCount").value(remaining));
    }

    private int quotaUsedCount() {
        return jdbc.queryForObject("SELECT used_count FROM ai_usage_quota WHERE user_id = ?", Integer.class, userId);
    }

    private int count(String table) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM " + table + " WHERE user_id = ?", Integer.class, userId);
    }

    private void assertNoAnalysisRecords() {
        for (String table : new String[]{"analysis_history", "analysis_input_snapshot", "analysis_feedback", "ai_usage_ledger"}) {
            assertThat(count(table)).as(table).isZero();
        }
    }
}
