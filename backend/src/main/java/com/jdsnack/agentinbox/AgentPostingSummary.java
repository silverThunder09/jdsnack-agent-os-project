package com.jdsnack.agentinbox;

/**
 * 추천함 전체 현황. 필터·검색과 관계없이 사용자의 모든 공고를 센 값이라 화면의 탭 개수와
 * "공고 N건 중 분석하지 않은 공고 M건" 문구가 필터를 바꿔도 흔들리지 않는다.
 *
 * @param total 전체 공고 수
 * @param newCount 아직 분석 입력으로 가져가지 않은 공고(`NEW`) 수
 * @param importedCount 분석함으로 옮긴 공고(`IMPORTED`) 수
 * @param expiredCount 마감일이 지난 공고 수
 */
public record AgentPostingSummary(
        int total,
        int newCount,
        int importedCount,
        int expiredCount
) {
}
