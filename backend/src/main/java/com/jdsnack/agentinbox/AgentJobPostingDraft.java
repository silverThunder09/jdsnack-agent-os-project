package com.jdsnack.agentinbox;

import java.time.LocalDate;
import java.util.List;

/**
 * 저장할 공고 한 건의 값. 검증과 병합을 마친 뒤 저장 계층에 넘긴다.
 *
 * <p>선택 값이 {@code null}(또는 빈 목록)이면 "이번 요청에 없었다"는 뜻이고, 저장 계층은 기존
 * 값을 유지한다. {@code deadlineDate}는 {@code deadline}을 {@link DeadlineParser}로 읽은 결과이며
 * 날짜로 읽히지 않으면 {@code null}이다. {@code agentName}이 {@code null}이면 저장할 때
 * {@link #DEFAULT_AGENT_NAME}로 기록한다.
 */
public record AgentJobPostingDraft(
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
        String description
) {

    public static final String DEFAULT_AGENT_NAME = "AI 에이전트";

    public AgentJobPostingDraft {
        duties = duties == null ? List.of() : List.copyOf(duties);
        requirements = requirements == null ? List.of() : List.copyOf(requirements);
        preferred = preferred == null ? List.of() : List.copyOf(preferred);
        techStack = techStack == null ? List.of() : List.copyOf(techStack);
    }
}
