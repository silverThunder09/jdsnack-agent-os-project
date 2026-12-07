package com.jdsnack.match;

import java.util.List;

/**
 * Gap 하나에 대한 보강 안내. {@code gaps}와 같은 순서로 반환된다.
 * 이력서 근거가 확인되면 {@code rewriteExamples}에 1~2개 문장을, 아니면 빈 배열과 {@code improvementAdvice}를 담는다.
 */
public record MatchGapDetail(
        String jdEvidence,
        List<String> rewriteExamples,
        String improvementAdvice
) {
}
