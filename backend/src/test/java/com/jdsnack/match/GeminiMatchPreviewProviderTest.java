package com.jdsnack.match;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.jdsnack.aicost.GeminiCallLogFixture;
import com.jdsnack.analysis.AnalysisExecutionVersion;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.GeminiApiException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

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
                  "missingKeywords": ["CI/CD", "Kubernetes"]
                }
                """), "");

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
                  "partialKeywords": "not-an-array"
                }
                """), "");

        assertThat(response.matchedKeywords()).isEmpty();
        assertThat(response.partialKeywords()).isEmpty();
        assertThat(response.missingKeywords()).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void fillsOnlyMissingSectionsFromOneGeminiResponse(boolean hasHeading) throws Exception {
        String jd = "API 설계 및 서비스 운영. 이 포지션은 테스트 자동화 경험을 우대하고 서울에서 일합니다. 경력은 5년  이상입니다."
                + (hasHeading ? "\n주요업무\n- API 설계" : "");
        String payload = """
                {"matchingScore":82,"summary":"요약","strengths":["a"],"gaps":["b"],"suggestions":["c"],
                 "jdSections":{"responsibilities":["API 설계 및 서비스 운영"],
                   "requirements":42,"preferred":["테스트 자동화 경험",false,"공고에 없는 항목"],
                   "basics":{"location":"서울","employmentType":"정규직","deadline":123,
                             "experience":{"text":"5년 이상","minYears":1}}}}
                """;
        HttpClient httpClient = mock(HttpClient.class);
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(GeminiCallLogFixture.response(200, geminiEnvelope(payload)));
        var provider = new GeminiMatchPreviewProvider(objectMapper, httpClient, "test-key", "model", Duration.ofSeconds(30));

        JdSections sections = provider.preview(new MatchPreviewRequest(
                new MatchPreviewRequest.ResumeSource("TEXT", "이력서에만 있는 정규직 경험"), jd, null)).jdSections();

        assertThat(sections.source()).isEqualTo(hasHeading ? JdSections.Source.MIXED : JdSections.Source.AI);
        assertThat(sections.responsibilities()).containsExactly(hasHeading ? "API 설계" : "API 설계 및 서비스 운영");
        assertThat(sections.preferred()).containsExactly("테스트 자동화 경험");
        assertThat(sections.requirements()).isEmpty();
        assertThat(sections.techStack()).isEmpty();
        assertThat(sections.basics()).isEqualTo(new JdSections.Basics(
                null, new JdSections.Experience("5년 이상", 5, null), "서울", null));
        verify(httpClient).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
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
    void mapsInvalidGeminiResponse() throws Exception { assertThatThrownBy(() -> provider.parseResponse(geminiEnvelope(""), "")).isInstanceOfSatisfying(GeminiApiException.class, exception -> assertThat(exception.errorCode()).isEqualTo(ErrorCode.GEMINI_API_RESPONSE_INVALID)); }
    @Test void mapsTimeoutToRequestFailure() throws Exception { var client = org.mockito.Mockito.mock(java.net.http.HttpClient.class); org.mockito.Mockito.doThrow(new java.net.http.HttpTimeoutException("timeout")).when(client).send(org.mockito.ArgumentMatchers.any(java.net.http.HttpRequest.class), org.mockito.ArgumentMatchers.any(java.net.http.HttpResponse.BodyHandler.class)); assertThatThrownBy(() -> new GeminiMatchPreviewProvider(objectMapper, client, "test-key", "model", Duration.ofSeconds(30)).preview(new MatchPreviewRequest(new MatchPreviewRequest.ResumeSource("TEXT", "resume"), "jd", null))).isInstanceOfSatisfying(GeminiApiException.class, e -> assertThat(e.errorCode()).isEqualTo(ErrorCode.GEMINI_API_REQUEST_FAILED)); }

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
