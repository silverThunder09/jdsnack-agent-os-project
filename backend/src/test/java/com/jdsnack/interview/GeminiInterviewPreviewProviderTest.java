package com.jdsnack.interview;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.GeminiApiException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;

class GeminiInterviewPreviewProviderTest {

    private final GeminiInterviewPreviewProvider provider = new GeminiInterviewPreviewProvider(
            new ObjectMapper(),
            HttpClient.newHttpClient(),
            "test-api-key",
            "gemini-test",
            Duration.ofSeconds(60)
    );

    private static final String RESUME = "Spring Boot와 PostgreSQL로 주문 API를 설계하고 운영하며 응답 시간을 40% 줄인 백엔드 개발자입니다.";

    @Test
    void usesConfiguredTimeoutsWithLongerInterviewDefault() {
        GeminiInterviewPreviewProvider defaults = new GeminiInterviewPreviewProvider(new ObjectMapper(), "key", "model", 10, 60);
        GeminiInterviewPreviewProvider configured = new GeminiInterviewPreviewProvider(new ObjectMapper(), "key", "model", 3, 90);

        assertThat(defaults.connectTimeout()).isEqualTo(Duration.ofSeconds(10));
        assertThat(defaults.requestTimeout()).isEqualTo(Duration.ofSeconds(60));
        assertThat(configured.connectTimeout()).isEqualTo(Duration.ofSeconds(3));
        assertThat(configured.requestTimeout()).isEqualTo(Duration.ofSeconds(90));
        assertThat(configured.thinkingLevel()).isNull();
    }

    @Test // 이슈 #566: 추론 수준은 설정에서만 정하고, 없으면 보내지 않는다.
    void sendsThinkingLevelOnlyWhenConfigured() throws Exception {
        GeminiInterviewPreviewProvider unset = new GeminiInterviewPreviewProvider(
                new ObjectMapper(), "key", "gemini-4-hydrogen", 10, 60);
        assertThat(unset.thinkingLevel()).isNull();
        assertThat(thinkingLevelOf(unset.requestBody("질문 생성 프롬프트"))).isNull();

        GeminiInterviewPreviewProvider configured = new GeminiInterviewPreviewProvider(
                new ObjectMapper(), "key", "gemini-4-hydrogen", 10, 60, "low");
        assertThat(thinkingLevelOf(configured.requestBody("질문 생성 프롬프트"))).isEqualTo("low");

        GeminiInterviewPreviewProvider legacy = new GeminiInterviewPreviewProvider(
                new ObjectMapper(), "key", "gemini-2.5-flash", 10, 60, "low");
        assertThat(thinkingLevelOf(legacy.requestBody("질문 생성 프롬프트"))).isNull();
    }

    private String thinkingLevelOf(String body) throws Exception {
        var generationConfig = new ObjectMapper().readTree(body).path("generationConfig");
        return generationConfig.isMissingNode() || generationConfig.isNull()
                ? null
                : generationConfig.path("thinkingConfig").path("thinkingLevel").asText();
    }

    @Test
    void timeoutReturnsRequestFailureInsteadOfInvalidResponse() throws Exception {
        HttpClient client = mock(HttpClient.class);
        doThrow(new HttpTimeoutException("request timed out"))
                .when(client).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        GeminiInterviewPreviewProvider timingOut = new GeminiInterviewPreviewProvider(
                new ObjectMapper(), client, "test-api-key", "gemini-test", Duration.ofSeconds(60));

        GeminiApiException exception = assertThrows(
                GeminiApiException.class,
                () -> timingOut.preview(new InterviewPreviewRequest(
                        new InterviewPreviewRequest.ResumeSource("TEXT", RESUME), "백엔드 개발자", "JD"))
        );

        assertThat(exception.errorCode()).isEqualTo(ErrorCode.GEMINI_API_REQUEST_FAILED);
    }

    @Test
    @SuppressWarnings("unchecked")
    void nonJsonModelTextReturnsInvalidResponse() throws Exception {
        HttpClient client = mock(HttpClient.class);
        HttpResponse<String> response = mock(HttpResponse.class);
        org.mockito.Mockito.when(response.statusCode()).thenReturn(200);
        org.mockito.Mockito.when(response.body()).thenReturn(geminiResponse("질문을 만들 수 없습니다."));
        org.mockito.Mockito.doReturn(response)
                .when(client).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        GeminiInterviewPreviewProvider invalid = new GeminiInterviewPreviewProvider(
                new ObjectMapper(), client, "test-api-key", "gemini-test", Duration.ofSeconds(60));

        GeminiApiException exception = assertThrows(
                GeminiApiException.class,
                () -> invalid.preview(new InterviewPreviewRequest(
                        new InterviewPreviewRequest.ResumeSource("TEXT", RESUME), null, null))
        );

        assertThat(exception.errorCode()).isEqualTo(ErrorCode.GEMINI_API_RESPONSE_INVALID);
    }

    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void invalidQuestionSchemaReturnsInterviewGenerationFailure(CapturedOutput output) {
        GeminiApiException exception = assertThrows(
                GeminiApiException.class,
                () -> provider.parseResponse(geminiResponse("""
                        {
                          "questions": [],
                          "strategy": "경험과 기술 의사결정을 중심으로 준비하세요.",
                          "summary": "질문 생성 결과입니다."
                        }
                        """), plainRequest())
        );

        assertThat(exception.errorCode()).isEqualTo(ErrorCode.INTERVIEW_QUESTION_GENERATION_FAILED);
        assertThat(exception.errorCode().status().value()).isEqualTo(502);
        assertThat(output.getAll()).contains("reasons=[no_valid_questions] received=0 retained=0");
    }

    @Test
    void promptIncludesAnalysisGapsAndMissingKeywords() throws Exception {
        String prompt = provider.prompt(contextRequest());

        assertThat(prompt).contains("Analysis Context (JSON):");
        assertThat(prompt).contains(GAP);
        assertThat(prompt).contains(KEYWORD);
        assertThat(prompt).contains("start with at least one question that probes those gaps or keywords");
    }

    @Test
    void promptWithoutAnalysisSendsEmptyContext() throws Exception {
        String prompt = provider.prompt(plainRequest());

        assertThat(prompt).contains("{\"gaps\":[],\"missingKeywords\":[]}");
    }

    @Test
    @SuppressWarnings("unchecked")
    void sendsAnalysisContextInGeminiRequestBody() throws Exception {
        HttpClient client = mock(HttpClient.class);
        HttpResponse<String> response = mock(HttpResponse.class);
        org.mockito.Mockito.when(response.statusCode()).thenReturn(200);
        org.mockito.Mockito.when(response.body()).thenReturn(geminiResponse(mixedQuestions()));
        org.mockito.ArgumentCaptor<HttpRequest> captor = org.mockito.ArgumentCaptor.forClass(HttpRequest.class);
        org.mockito.Mockito.doReturn(response)
                .when(client).send(captor.capture(), any(HttpResponse.BodyHandler.class));
        GeminiInterviewPreviewProvider withContext = new GeminiInterviewPreviewProvider(
                new ObjectMapper(), client, "test-api-key", "gemini-test", Duration.ofSeconds(60));

        InterviewPreviewResponse result = withContext.preview(contextRequest());

        String body = requestBody(captor.getValue());
        assertThat(body).contains(GAP).contains(KEYWORD);
        assertThat(result.questions().get(0).evidence().type()).isEqualTo(InterviewPreviewResponse.EvidenceType.MISSING_KEYWORD);
    }

    @Test
    void gapBasedQuestionsComeFirstAndUnverifiableEvidenceIsDropped() throws Exception {
        InterviewPreviewResponse response = provider.parseResponse(geminiResponse(mixedQuestions()), contextRequest());

        assertThat(response.questions()).extracting(InterviewPreviewResponse.Question::question)
                .containsExactly("Kubernetes 운영 질문", "테스트 자동화 질문", "주문 API 질문", "협업 질문");
        assertThat(response.questions()).extracting(q -> q.evidence().type()).containsExactly(
                InterviewPreviewResponse.EvidenceType.MISSING_KEYWORD,
                InterviewPreviewResponse.EvidenceType.GAP,
                InterviewPreviewResponse.EvidenceType.RESUME,
                InterviewPreviewResponse.EvidenceType.RESUME);
        assertThat(response.questions().get(1).evidence().text()).isEqualTo(GAP);
        assertThat(response.questions().get(1).keypoints()).isEqualTo("관련 사례와 보완 계획");
    }

    @Test
    void matchesEvidenceWithDifferentWhitespaceInPdfAndAnalysisContext() throws Exception {
        // AC-02 / TC-02: PDF에서 추출된 이력서 근거와 분석 근거의 공백 차이를 허용한다.
        var request = new InterviewPreviewRequest(
                new InterviewPreviewRequest.ResumeSource("FILE", "Spring Boot로 주문\r\n  API를\u00a0설계했습니다."),
                null, null,
                new InterviewPreviewRequest.AnalysisContext(List.of("테스트  자동화 사례"), List.of("지속적 통합")));

        InterviewPreviewResponse response = provider.parseResponse(geminiResponse("""
                {
                  "questions": [
                    {"question": "주문 API 질문", "category": "experience", "keypoints": "역할과 결과",
                     "evidence": {"type": "RESUME", "text": "주문 API를 설계했습니다."}},
                    {"question": "테스트 질문", "category": "technical", "keypoints": "보완 계획",
                     "evidence": {"type": "GAP", "text": "테스트 자동화 사례"}},
                    {"question": "통합 질문", "category": "technical", "keypoints": "인접 경험",
                     "evidence": {"type": "MISSING_KEYWORD", "text": "지속적\\t  통합"}}
                  ],
                  "strategy": "전략",
                  "summary": "요약"
                }
                """), request);

        assertThat(response.questions()).extracting(InterviewPreviewResponse.Question::evidence).containsExactly(
                new InterviewPreviewResponse.Evidence(InterviewPreviewResponse.EvidenceType.GAP, "테스트 자동화 사례"),
                new InterviewPreviewResponse.Evidence(InterviewPreviewResponse.EvidenceType.MISSING_KEYWORD, "지속적\t  통합"),
                new InterviewPreviewResponse.Evidence(InterviewPreviewResponse.EvidenceType.RESUME, "주문 API를 설계했습니다."));
    }

    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void contextResponseWithoutGapQuestionFails(CapturedOutput output) {
        GeminiApiException exception = assertThrows(
                GeminiApiException.class,
                () -> provider.parseResponse(geminiResponse("""
                        {
                          "questions": [
                            {"question": "주문 API 질문", "category": "experience", "keypoints": "역할과 결과",
                             "evidence": {"type": "RESUME", "text": "주문 API를 설계"}}
                          ],
                          "strategy": "전략",
                          "summary": "요약"
                        }
                        """), contextRequest())
        );

        assertThat(exception.errorCode()).isEqualTo(ErrorCode.INTERVIEW_QUESTION_GENERATION_FAILED);
        assertThat(output.getAll()).contains("reasons=[missing_gap_based_question] received=1 retained=1");
    }

    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void logsOnlyValidationReasonsAndCountsWhenResumeQuestionsAreDropped(CapturedOutput output) {
        // AC-02 / TC-02: 이력서 질문이 걸러지면 502와 원문 없는 집계 로그를 남긴다.
        GeminiApiException exception = assertThrows(
                GeminiApiException.class,
                () -> provider.parseResponse(geminiResponse("""
                        {
                          "questions": [
                            {"question": "테스트 자동화 질문 본문", "category": "technical", "keypoints": "답변 포인트",
                             "evidence": {"type": "GAP", "text": "테스트 자동화 사례가 부족합니다."}},
                            {"question": "키워드 질문 본문", "category": "technical", "keypoints": "답변 포인트",
                             "evidence": {"type": "MISSING_KEYWORD", "text": "Kubernetes"}},
                            {"question": "이력서 질문 본문", "category": "experience", "keypoints": "답변 포인트",
                             "evidence": {"type": "RESUME", "text": "주문API를 설계"}},
                            {"question": "분류가 잘못된 질문 본문", "category": "sensitive_category", "keypoints": "답변 포인트"}
                          ],
                          "strategy": "전략 원문",
                          "summary": "요약 원문"
                        }
                        """), new InterviewPreviewRequest(contextRequest().resumeSource(), "직무명", "공고 원문",
                        contextRequest().analysisContext()))
        );

        assertThat(exception.errorCode()).isEqualTo(ErrorCode.INTERVIEW_QUESTION_GENERATION_FAILED);
        assertThat(output.getAll())
                .containsPattern("(?m)^.*\\bWARN\\b.*Interview preview validation failed")
                .contains("reasons=[missing_resume_question] received=4 retained=2 gap=1 missingKeyword=1 resume=0"
                        + " withoutEvidence=0 discardedInvalidQuestion=1 discardedUnverifiedEvidence=1")
                .doesNotContain(RESUME, "공고 원문", "질문 본문", "답변 포인트", GAP, KEYWORD, "주문API를 설계",
                        "sensitive_category", "전략 원문", "요약 원문", "test-api-key");
    }

    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void logsMissingStrategyAndSummaryWithCounts(CapturedOutput output) {
        GeminiApiException exception = assertThrows(
                GeminiApiException.class,
                () -> provider.parseResponse(geminiResponse("""
                        {
                          "questions": [{"question": "주문 API 질문", "category": "experience", "keypoints": "역할과 결과"}],
                          "summary": "  "
                        }
                        """), plainRequest())
        );

        assertThat(exception.errorCode()).isEqualTo(ErrorCode.INTERVIEW_QUESTION_GENERATION_FAILED);
        assertThat(output.getAll()).contains("reasons=[missing_strategy, missing_summary] received=1 retained=1"
                + " gap=0 missingKeyword=0 resume=0 withoutEvidence=1");
    }

    @Test
    void legacyResponseWithoutEvidenceStillWorksWithoutAnalysis() throws Exception {
        InterviewPreviewResponse response = provider.parseResponse(geminiResponse("""
                {
                  "questions": [
                    {"question": "장애 대응 경험을 설명해 주세요.", "category": "experience", "keypoints": "상황과 결과"}
                  ],
                  "strategy": "전략",
                  "summary": "요약"
                }
                """), plainRequest());

        assertThat(response.questions()).hasSize(1);
        assertThat(response.questions().get(0).evidence()).isNull();
        assertThat(response.questions().get(0).keypoints()).isEqualTo("상황과 결과");
    }

    private static final String GAP = "테스트 자동화 사례가 부족합니다.";
    private static final String KEYWORD = "Kubernetes";

    private InterviewPreviewRequest plainRequest() {
        return new InterviewPreviewRequest(new InterviewPreviewRequest.ResumeSource("TEXT", RESUME), "백엔드 개발자", "JD");
    }

    private InterviewPreviewRequest contextRequest() {
        return new InterviewPreviewRequest(
                new InterviewPreviewRequest.ResumeSource("TEXT", RESUME),
                "백엔드 개발자",
                "JD",
                new InterviewPreviewRequest.AnalysisContext(List.of(GAP, " ", GAP), List.of(KEYWORD)));
    }

    private String mixedQuestions() {
        return """
                {
                  "questions": [
                    {"question": "주문 API 질문", "category": "experience", "keypoints": "역할과 결과",
                     "evidence": {"type": "RESUME", "text": "주문 API를 설계"}},
                    {"question": "Kubernetes 운영 질문", "category": "technical", "keypoints": "인접 경험",
                     "evidence": {"type": "MISSING_KEYWORD", "text": "Kubernetes"}},
                    {"question": "근거가 조작된 질문", "category": "technical", "keypoints": "무시",
                     "evidence": {"type": "GAP", "text": "목록에 없는 Gap"}},
                    {"question": "테스트 자동화 질문", "category": "technical", "keypoints": "관련 사례와 보완 계획",
                     "evidence": {"type": "GAP", "text": "테스트 자동화 사례가 부족합니다."}},
                    {"question": "협업 질문", "category": "behavioral", "keypoints": "소통 방식",
                     "evidence": {"type": "RESUME", "text": "응답 시간을 40% 줄인"}}
                  ],
                  "strategy": "Gap 질문부터 준비하세요.",
                  "summary": "분석 근거 기반 질문입니다."
                }
                """;
    }

    private String requestBody(HttpRequest request) {
        java.io.ByteArrayOutputStream body = new java.io.ByteArrayOutputStream();
        request.bodyPublisher().orElseThrow().subscribe(new java.util.concurrent.Flow.Subscriber<>() {
            @Override
            public void onSubscribe(java.util.concurrent.Flow.Subscription subscription) {
                subscription.request(Long.MAX_VALUE);
            }

            @Override
            public void onNext(java.nio.ByteBuffer item) {
                byte[] bytes = new byte[item.remaining()];
                item.get(bytes);
                body.writeBytes(bytes);
            }

            @Override
            public void onError(Throwable throwable) {
            }

            @Override
            public void onComplete() {
            }
        });
        return body.toString(java.nio.charset.StandardCharsets.UTF_8);
    }

    private String geminiResponse(String text) {
        return """
                {
                  "candidates": [
                    {
                      "content": {
                        "parts": [
                          {
                            "text": %s
                          }
                        ]
                      }
                    }
                  ]
                }
                """.formatted(new ObjectMapper().valueToTree(text).toString());
    }
}
