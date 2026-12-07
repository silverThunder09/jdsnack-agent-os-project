package com.jdsnack.analysis;

import java.time.Instant;
import java.util.List;

public record AnalysisHistoryComparisonItemResponse(
        String id,
        Instant createdAt,
        String jdLabel,
        String company,
        String jobTitle,
        Integer matchingScore,
        List<String> gaps,
        List<String> missingKeywords
) {
}
