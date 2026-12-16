package com.jdsnack.agentinbox;

import java.time.Instant;
import java.time.LocalDate;

/**
 * 목록에 한 줄로 보여 줄 공고. {@code description}과 주요업무·자격요건 같은 상세 항목은 넣지 않고,
 * 항목을 고르면 상세 API에서 받는다. {@code career}는 목록 줄에 회사와 함께 보여 주는 값이고,
 * {@code sourceUrl}은 목록에서 바로 원본 공고를 열 수 있게 함께 보낸다.
 */
public record AgentJobPostingListItem(
        String id,
        String agentName,
        String title,
        String companyName,
        String sourceUrl,
        String career,
        String deadline,
        LocalDate deadlineDate,
        String status,
        Instant createdAt,
        Instant importedAt
) {

    public static AgentJobPostingListItem from(AgentJobPosting posting) {
        return new AgentJobPostingListItem(
                posting.id(),
                posting.agentName(),
                posting.title(),
                posting.companyName(),
                posting.sourceUrl(),
                posting.career(),
                posting.deadline(),
                posting.deadlineDate(),
                posting.status().name(),
                posting.createdAt(),
                posting.importedAt()
        );
    }
}
