package com.jdsnack.agentinbox;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/**
 * 사용자의 에이전트 추천함에 쌓인 공고 한 건.
 *
 * <p>{@code sourceUrl}은 저장만 하고 서버가 직접 열지 않는다. 외부 URL을 가져오지 않으므로
 * 인입 경로에 SSRF 표면이 없다. 목록 API는 {@code description}과 상세 항목을 싣지 않고,
 * 상세 API가 이 값을 그대로 돌려준다.
 */
public record AgentJobPosting(
        String id,
        String userId,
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
        AgentJobPostingStatus status,
        Instant createdAt,
        Instant updatedAt,
        Instant importedAt
) {

    public boolean isImported() {
        return status == AgentJobPostingStatus.IMPORTED;
    }

    /** 항목별로 나눠 받은 상세 값이 하나라도 있는지. 없으면 화면은 설명 원문을 보여 준다. */
    public boolean hasStructuredDetails() {
        return !duties.isEmpty() || !requirements.isEmpty() || !preferred.isEmpty() || !techStack.isEmpty();
    }
}
