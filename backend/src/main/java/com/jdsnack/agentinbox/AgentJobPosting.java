package com.jdsnack.agentinbox;

import java.time.Instant;

/**
 * 사용자의 에이전트 추천함에 쌓인 공고 한 건.
 *
 * <p>{@code sourceUrl}은 저장만 하고 서버가 직접 열지 않는다. 외부 URL을 가져오지 않으므로
 * 인입 경로에 SSRF 표면이 없다.
 */
public record AgentJobPosting(
        String id,
        String userId,
        String agentName,
        String title,
        String companyName,
        String sourceUrl,
        String deadline,
        String description,
        AgentJobPostingStatus status,
        Instant createdAt,
        Instant updatedAt,
        Instant importedAt
) {

    public boolean isImported() {
        return status == AgentJobPostingStatus.IMPORTED;
    }
}
