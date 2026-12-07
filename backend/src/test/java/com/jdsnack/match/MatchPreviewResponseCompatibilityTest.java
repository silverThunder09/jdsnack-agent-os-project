package com.jdsnack.match;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** TC-306-02: gapDetails가 없는 이전 이력 JSON도 그대로 읽히고, 백필하지 않는다. */
class MatchPreviewResponseCompatibilityTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void readsLegacyMatchJsonWithoutGapDetails() throws Exception {
        String legacyJson = """
                {"matchingScore":70,"summary":"요약","strengths":["a"],"gaps":["b"],"suggestions":["c"],
                 "matchedKeywords":["Java"],"partialKeywords":[],"missingKeywords":["Kafka"]}
                """;

        MatchPreviewResponse response = objectMapper.readValue(legacyJson, MatchPreviewResponse.class);

        assertThat(response.gaps()).containsExactly("b");
        assertThat(response.gapDetails()).isNull();
        assertThat(objectMapper.writeValueAsString(response)).doesNotContain("gapDetails");
    }

    @Test
    void roundTripsGapDetails() throws Exception {
        MatchPreviewResponse response = new MatchPreviewResponse(
                70, "요약", List.of("a"), List.of("b"), List.of("c"), List.of(), List.of(), List.of(),
                List.of(new MatchGapDetail("JD 문구", List.of("예시 문장"), null))
        );

        MatchPreviewResponse restored = objectMapper.readValue(objectMapper.writeValueAsString(response), MatchPreviewResponse.class);

        assertThat(restored).isEqualTo(response);
    }
}
