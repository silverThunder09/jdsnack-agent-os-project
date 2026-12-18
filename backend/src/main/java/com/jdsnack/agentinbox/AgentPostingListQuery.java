package com.jdsnack.agentinbox;

/**
 * 목록 조회 조건. 값이 없는 항목은 조건에서 빠진다.
 *
 * @param status {@code NEW} 또는 {@code IMPORTED}. 없으면 전체
 * @param q 제목·회사명 부분 검색어. 없으면 전체
 * @param cursor 다음 페이지 커서. 없으면 첫 페이지
 * @param limit 한 페이지 크기
 */
public record AgentPostingListQuery(
        AgentJobPostingStatus status,
        String q,
        AgentPostingCursor cursor,
        int limit
) {
}
