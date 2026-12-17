package com.jdsnack.sentence;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.gemini.ThinkingLevel;
import org.junit.jupiter.api.Test;

import java.net.http.HttpClient;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

class GeminiSentencePreviewProviderTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final GeminiSentencePreviewProvider provider = new GeminiSentencePreviewProvider(
            objectMapper,
            HttpClient.newHttpClient(),
            "test-key",
            "test-model"
    );

    @Test
    void parsesFencedEditsAndLimitsResultToEight() throws Exception {
        String edits = IntStream.range(0, 10)
                .mapToObj(index -> """
                        {"original":"원문 %d","improved":"개선 %d","reason":"사유 %d"}
                        """.formatted(index, index, index))
                .reduce((left, right) -> left + "," + right)
                .orElseThrow();

        SentencePreviewResponse response = provider.parseResponse(geminiResponse(
                "```json\n{\"edits\":[" + edits + "]}\n```"
        ));

        assertThat(response.edits()).hasSize(8);
        assertThat(response.edits().get(0).improved()).isEqualTo("개선 0");
    }

    @Test
    void missingOrNonArrayEditsBecomeEmptyList() throws Exception {
        assertThat(provider.parseResponse(geminiResponse("{}")).edits()).isEmpty();
        assertThat(provider.parseResponse(geminiResponse("{\"edits\":\"invalid\"}")).edits()).isEmpty();
    }

    @Test
    void promptContainsJsonSchemaAndSafetyRule() {
        String prompt = provider.prompt(validRequest());
        assertThat(prompt).contains("original", "improved", "reason", "at most 8 edits", "do not invent");
    }

    @Test // 이슈 #566: 문장 첨삭은 기본적으로 low 추론 수준을 쓴다.
    void sendsLowThinkingLevelForGemini4Models() throws Exception {
        var gemini4 = new GeminiSentencePreviewProvider(objectMapper, HttpClient.newHttpClient(), "key", "gemini-4-hydrogen");
        assertThat(gemini4.thinkingLevel()).isEqualTo(ThinkingLevel.LOW);
        assertThat(thinkingLevelOf(gemini4.requestBody(validRequest()))).isEqualTo("low");

        var legacy = new GeminiSentencePreviewProvider(objectMapper, HttpClient.newHttpClient(), "key", "gemini-2.5-flash");
        assertThat(thinkingLevelOf(legacy.requestBody(validRequest()))).isNull();
    }

    private String thinkingLevelOf(String body) throws Exception {
        var generationConfig = objectMapper.readTree(body).path("generationConfig");
        return generationConfig.isMissingNode() || generationConfig.isNull()
                ? null
                : generationConfig.path("thinkingConfig").path("thinkingLevel").asText();
    }

    private SentencePreviewRequest validRequest() {
        return new SentencePreviewRequest(
                new SentencePreviewRequest.ResumeSource("TEXT", "이력서 본문 ".repeat(10)),
                "채용 공고 본문 ".repeat(10),
                ""
        );
    }

    private String geminiResponse(String text) throws Exception {
        return """
                {"candidates":[{"content":{"parts":[{"text":%s}]}}]}
                """.formatted(objectMapper.writeValueAsString(text));
    }
}
