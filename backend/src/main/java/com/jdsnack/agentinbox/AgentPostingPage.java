package com.jdsnack.agentinbox;

import java.util.List;

/**
 * 추천함 목록의 한 페이지.
 *
 * @param items 이번 페이지의 공고. 최신 수신 순(`created_at DESC, posting_id DESC`)이다.
 * @param nextCursor 다음 페이지를 요청할 커서. 더 없으면 {@code null}이다.
 * @param summary 사용자 전체 현황
 */
public record AgentPostingPage(
        List<AgentJobPostingListItem> items,
        String nextCursor,
        AgentPostingSummary summary
) {
}
