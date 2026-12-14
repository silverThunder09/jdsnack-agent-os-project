package com.jdsnack.agentinbox;

import java.time.Instant;

public record AgentJobPostingResponse(
        String id,
        String agentName,
        String title,
        String companyName,
        String sourceUrl,
        String deadline,
        String description,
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
                posting.description(),
                posting.status().name(),
                posting.createdAt(),
                posting.importedAt()
        );
    }
}
