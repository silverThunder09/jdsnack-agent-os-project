package com.jdsnack.analysis;

import com.jdsnack.ats.AtsPreviewResponse;
import com.jdsnack.common.ErrorDetail;
import com.jdsnack.match.MatchPreviewResponse;
import com.jdsnack.sentence.SentencePreviewResponse;

public record AnalysisResponse(
        String resumeText,
        Task<MatchPreviewResponse> match,
        Task<AtsPreviewResponse> ats,
        Task<SentencePreviewResponse> sentence
) {
    public record Task<T>(T result, ErrorDetail error) {}
}
