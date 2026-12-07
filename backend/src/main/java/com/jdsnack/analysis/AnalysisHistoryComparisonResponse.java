package com.jdsnack.analysis;

import java.util.List;

public record AnalysisHistoryComparisonResponse(
        boolean differentResumes,
        List<AnalysisHistoryComparisonItemResponse> items
) {
}
