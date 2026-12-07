package com.jdsnack.match;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

/**
 * JD 매칭 결과. {@code gapDetails}는 #306에서 추가된 선택 필드로, 이전 이력 JSON에는 없을 수 있다.
 */
public record MatchPreviewResponse(
        int matchingScore,
        String summary,
        List<String> strengths,
        List<String> gaps,
        List<String> suggestions,
        List<String> matchedKeywords,
        List<String> partialKeywords,
        List<String> missingKeywords,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        List<MatchGapDetail> gapDetails
) {
}
