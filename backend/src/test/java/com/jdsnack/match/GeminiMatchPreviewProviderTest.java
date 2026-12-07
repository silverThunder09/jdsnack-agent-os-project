package com.jdsnack.match;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.jdsnack.analysis.AnalysisExecutionVersion;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.GeminiApiException;
import org.junit.jupiter.api.Test;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class GeminiMatchPreviewProviderTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final GeminiMatchPreviewProvider provider =
            new GeminiMatchPreviewProvider(objectMapper, "test-key", "test-model");

    @Test
    void parsesKeywordBreakdownAndRemovesCrossCategoryDuplicates() throws Exception {
        MatchPreviewResponse response = provider.parseResponse(geminiEnvelope("""
                {
                  "matchingScore": 82,
                  "summary": "매칭 요약입니다.",
                  "strengths": ["강점 1"],
                  "gaps": ["보완점 1"],
                  "suggestions": ["제안 1"],
                  "matchedKeywords": ["Spring Boot", "Spring Boot"],
                  "partialKeywords": ["Spring Boot", "CI/CD"],
                  "missingKeywords": ["CI/CD", "Kubernetes"],
                  "gapDetails": [%s]
                }
                """.formatted(advice("Kubernetes 운영 경험"))), REQUEST);

        assertThat(response.matchedKeywords()).containsExactly("Spring Boot");
        assertThat(response.partialKeywords()).containsExactly("CI/CD");
        assertThat(response.missingKeywords()).containsExactly("Kubernetes");
    }

    @Test
    void missingOrNonArrayKeywordFieldsBecomeEmptyLists() throws Exception {
        MatchPreviewResponse response = provider.parseResponse(geminiEnvelope("""
                {
                  "matchingScore": 82,
                  "summary": "매칭 요약입니다.",
                  "strengths": ["강점 1"],
                  "gaps": ["보완점 1"],
                  "suggestions": ["제안 1"],
                  "partialKeywords": "not-an-array",
                  "gapDetails": [%s]
                }
                """.formatted(advice("Kubernetes 운영 경험"))), REQUEST);

        assertThat(response.matchedKeywords()).isEmpty();
        assertThat(response.partialKeywords()).isEmpty();
        assertThat(response.missingKeywords()).isEmpty();
    }

    @Test
    void reportsTheResolvedModelAndMatchPromptVersion() {
        assertThat(provider.executionVersion())
                .isEqualTo(new AnalysisExecutionVersion("test-model", "match-v2"));
        assertThat(provider.connectTimeout()).isEqualTo(Duration.ofSeconds(10));
        assertThat(provider.requestTimeout()).isEqualTo(Duration.ofSeconds(30));
        GeminiMatchPreviewProvider configuredProvider = new GeminiMatchPreviewProvider(objectMapper, "test-key", "test-model", 3, 7);
        assertThat(configuredProvider.connectTimeout()).isEqualTo(Duration.ofSeconds(3));
        assertThat(configuredProvider.requestTimeout()).isEqualTo(Duration.ofSeconds(7));
    }

    @Test
    void mapsInvalidGeminiResponse() throws Exception { assertThatThrownBy(() -> provider.parseResponse(geminiEnvelope(""), REQUEST)).isInstanceOfSatisfying(GeminiApiException.class, exception -> assertThat(exception.errorCode()).isEqualTo(ErrorCode.GEMINI_API_RESPONSE_INVALID)); }
    @Test void mapsTimeoutToRequestFailure() throws Exception { var client = org.mockito.Mockito.mock(java.net.http.HttpClient.class); org.mockito.Mockito.doThrow(new java.net.http.HttpTimeoutException("timeout")).when(client).send(org.mockito.ArgumentMatchers.any(java.net.http.HttpRequest.class), org.mockito.ArgumentMatchers.any(java.net.http.HttpResponse.BodyHandler.class)); assertThatThrownBy(() -> new GeminiMatchPreviewProvider(objectMapper, client, "test-key", "model", Duration.ofSeconds(30)).preview(new MatchPreviewRequest(new MatchPreviewRequest.ResumeSource("TEXT", "resume"), "jd", null))).isInstanceOfSatisfying(GeminiApiException.class, e -> assertThat(e.errorCode()).isEqualTo(ErrorCode.GEMINI_API_REQUEST_FAILED)); }

    @Test
    void returnsRewriteExamplesOnlyWhenResumeEvidenceIsVerified() throws Exception {
        MatchPreviewResponse response = provider.parseResponse(geminiEnvelope(payloadWithGapDetails(
                """
                {
                  "jdEvidence": "Kubernetes   운영 경험",
                  "resumeEvidence": "Docker Compose로   배포 환경을 구성",
                  "rewriteExamples": ["Docker Compose로 배포 환경을 구성해 서비스 배포 절차를 정리했습니다.", "배포 환경 구성 경험을 컨테이너 운영 관점으로 정리했습니다.", "세 번째 예시"],
                  "improvementAdvice": "무시되어야 하는 안내"
                },
                {
                  "jdEvidence": "Kafka 기반 이벤트 처리",
                  "resumeEvidence": "",
                  "rewriteExamples": ["Kafka 이벤트 파이프라인을 설계했습니다."],
                  "improvementAdvice": "Kafka를 실제로 다룬 경험이 있는지 확인하고 없다면 실습 프로젝트로 근거를 만드세요."
                },
                {
                  "jdEvidence": "Kafka 기반 이벤트 처리",
                  "resumeEvidence": "이력서에 없는 문장",
                  "rewriteExamples": ["지어낸 문장"],
                  "improvementAdvice": ""
                }
                """, 3)), REQUEST);

        assertThat(response.gapDetails()).hasSize(3);
        MatchGapDetail verified = response.gapDetails().get(0);
        assertThat(verified.jdEvidence()).isEqualTo("Kubernetes 운영 경험");
        assertThat(verified.rewriteExamples()).containsExactly(
                "Docker Compose로 배포 환경을 구성해 서비스 배포 절차를 정리했습니다.",
                "배포 환경 구성 경험을 컨테이너 운영 관점으로 정리했습니다."
        );
        assertThat(verified.improvementAdvice()).isNull();

        MatchGapDetail noEvidence = response.gapDetails().get(1);
        assertThat(noEvidence.rewriteExamples()).isEmpty();
        assertThat(noEvidence.improvementAdvice()).isEqualTo("Kafka를 실제로 다룬 경험이 있는지 확인하고 없다면 실습 프로젝트로 근거를 만드세요.");

        MatchGapDetail unverified = response.gapDetails().get(2);
        assertThat(unverified.rewriteExamples()).isEmpty();
        assertThat(unverified.improvementAdvice()).isEqualTo(GeminiMatchPreviewProvider.DEFAULT_IMPROVEMENT_ADVICE);
    }

    @Test
    void rejectsJdEvidenceThatIsNotInTheJdText() throws Exception {
        String body = geminiEnvelope(payloadWithGapDetails("""
                {"jdEvidence": "JD에 없는 요구사항", "resumeEvidence": "", "rewriteExamples": [], "improvementAdvice": "안내"}
                """, 1));

        assertThatThrownBy(() -> provider.parseResponse(body, REQUEST))
                .isInstanceOfSatisfying(GeminiApiException.class, exception -> assertThat(exception.errorCode()).isEqualTo(ErrorCode.GEMINI_API_RESPONSE_INVALID));
    }

    @Test
    void rejectsMissingOrMisalignedGapDetails() throws Exception {
        String missing = geminiEnvelope("""
                {"matchingScore": 70, "summary": "요약", "strengths": ["a"], "gaps": ["b"], "suggestions": ["c"]}
                """);
        String misaligned = geminiEnvelope(payloadWithGapDetails(advice("Kafka 기반 이벤트 처리"), 2));

        assertThatThrownBy(() -> provider.parseResponse(missing, REQUEST)).isInstanceOf(GeminiApiException.class);
        assertThatThrownBy(() -> provider.parseResponse(misaligned, REQUEST)).isInstanceOf(GeminiApiException.class);
    }

    @Test
    void promptRequiresVerbatimEvidenceAndForbidsInventedExperience() throws Exception {
        var client = org.mockito.Mockito.mock(java.net.http.HttpClient.class);
        var captor = org.mockito.ArgumentCaptor.forClass(java.net.http.HttpRequest.class);
        org.mockito.Mockito.doThrow(new java.io.IOException("stop")).when(client).send(captor.capture(), org.mockito.ArgumentMatchers.any(java.net.http.HttpResponse.BodyHandler.class));

        assertThatThrownBy(() -> new GeminiMatchPreviewProvider(objectMapper, client, "test-key", "model", Duration.ofSeconds(30)).preview(REQUEST))
                .isInstanceOf(GeminiApiException.class);

        String body = captor.getValue().bodyPublisher().map(GeminiMatchPreviewProviderTest::readBody).orElseThrow();
        String prompt = objectMapper.readTree(body).path("contents").path(0).path("parts").path(0).path("text").asText();
        assertThat(prompt)
                .contains("gapDetails must have exactly the same length and order as gaps")
                .contains("jdEvidence must be copied exactly from JD Text")
                .contains("rewriteExamples must not add roles, technologies, achievements, numbers, or experiences that are not in resumeEvidence");
    }

    private static final MatchPreviewRequest REQUEST = new MatchPreviewRequest(
            new MatchPreviewRequest.ResumeSource("TEXT", "Spring Boot API를 개발했고 Docker Compose로 배포 환경을 구성했습니다."),
            "Spring Boot 기반 API 개발, Kubernetes 운영 경험, Kafka 기반 이벤트 처리 경험을 요구합니다.",
            null
    );

    private static String advice(String jdEvidence) {
        return """
                {"jdEvidence": "%s", "resumeEvidence": "", "rewriteExamples": [], "improvementAdvice": "실제 경험을 확인해 보강하세요."}
                """.formatted(jdEvidence);
    }

    private static String payloadWithGapDetails(String gapDetails, int gapCount) {
        String gaps = String.join(", ", java.util.Collections.nCopies(gapCount, "\"보완점\""));
        return """
                {"matchingScore": 70, "summary": "요약", "strengths": ["a"], "gaps": [%s], "suggestions": ["c"], "gapDetails": [%s]}
                """.formatted(gaps, gapDetails);
    }

    private static String readBody(java.net.http.HttpRequest.BodyPublisher publisher) {
        var subscriber = java.net.http.HttpResponse.BodySubscribers.ofString(java.nio.charset.StandardCharsets.UTF_8);
        publisher.subscribe(new java.util.concurrent.Flow.Subscriber<>() {
            @Override public void onSubscribe(java.util.concurrent.Flow.Subscription subscription) { subscriber.onSubscribe(subscription); }
            @Override public void onNext(java.nio.ByteBuffer item) { subscriber.onNext(java.util.List.of(item)); }
            @Override public void onError(Throwable throwable) { subscriber.onError(throwable); }
            @Override public void onComplete() { subscriber.onComplete(); }
        });
        return subscriber.getBody().toCompletableFuture().join();
    }

    private String geminiEnvelope(String payload) throws Exception {
        ArrayNode parts = objectMapper.createArrayNode()
                .add(objectMapper.createObjectNode().put("text", payload));
        ObjectNode content = objectMapper.createObjectNode().set("parts", parts);
        ArrayNode candidates = objectMapper.createArrayNode()
                .add(objectMapper.createObjectNode().set("content", content));
        return objectMapper.writeValueAsString(
                objectMapper.createObjectNode().set("candidates", candidates)
        );
    }
}
