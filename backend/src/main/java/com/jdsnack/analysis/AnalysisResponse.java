package com.jdsnack.analysis;

import com.jdsnack.common.ErrorDetail;
import com.jdsnack.match.MatchPreviewResponse;

/**
 * 분석 응답은 JD 적합도만 담는다. 문장 첨삭은 사용자가 그 화면을 열 때
 * {@code POST /api/analysis/sentence}로 따로 요청해 같은 이력서·공고 입력을 두 번 보내지 않는다.
 */
public record AnalysisResponse(
        String resumeText,
        Task<MatchPreviewResponse> match
) {
    public record Task<T>(T result, ErrorDetail error) {}
}
