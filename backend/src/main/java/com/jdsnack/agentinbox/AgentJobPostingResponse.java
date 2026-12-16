package com.jdsnack.agentinbox;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/**
 * 공고 한 건의 전체 값. 인입·가져오기 응답과 상세 API가 이 모양을 쓴다.
 *
 * <p>목록 API는 이 대신 {@link AgentJobPostingListItem}을 돌려주어 큰 {@code description}과
 * 항목별 상세 값을 싣지 않는다.
 */
public record AgentJobPostingResponse(
        String id,
        String agentName,
        String title,
        String companyName,
        String sourceUrl,
        String deadline,
        LocalDate deadlineDate,
        String location,
        String career,
        String employmentType,
        List<String> duties,
        List<String> requirements,
        List<String> preferred,
        List<String> techStack,
        String description,
        boolean hasStructuredDetails,
        String status,
        Instant createdAt,
        Instant importedAt
) {

    public static AgentJobPostingResponse from(AgentJobPosting posting) {
        return new AgentJobPostingResponse(
                posting.id(),
                posting.agentName(),
                posting.title(),
                posting.companyName(),
                posting.sourceUrl(),
                posting.deadline(),
                posting.deadlineDate(),
                posting.location(),
                posting.career(),
                posting.employmentType(),
                posting.duties(),
                posting.requirements(),
                posting.preferred(),
                posting.techStack(),
                posting.description(),
                posting.hasStructuredDetails(),
                posting.status().name(),
                posting.createdAt(),
                posting.importedAt()
        );
    }
}
