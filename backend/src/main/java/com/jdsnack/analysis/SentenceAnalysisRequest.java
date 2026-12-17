package com.jdsnack.analysis;

/** 방금 끝난 분석의 이력서·공고 본문으로 문장 첨삭을 요청한다. */
public record SentenceAnalysisRequest(
        String resumeText,
        String jdText,
        String jdUrl
) {
}
