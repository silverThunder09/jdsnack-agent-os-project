package com.jdsnack.match;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

class JdSectionParserTest {
    @ParameterizedTest
    @ValueSource(strings = {
            """
            백엔드 엔지니어 주요업무 • API 설계 • 서비스 운영 자격요건 Java 개발 경험 우대사항
            테스트 자동화 경험 기술스택 Java, Spring Boot 근무조건 고용형태 정규직 경력 조건 3~5년 근무지 서울 마감일 상시채용
            """,
            """
            📋 담당업무
            - API 설계
            - 서비스 운영
            📋 지원자격
            - Java 개발 경험
            📋 우대사항
            - 테스트 자동화 경험
            📋 기술 스택
            - Java, Spring Boot
            🏠 근무조건
            - 고용형태 : 정규직
            - 경력 : 3~5년
            - 근무지역 : 서울
            - 접수기간 : 상시채용
            """,
            """
            [주요업무]
            1. API 설계
            2. 서비스 운영
            [자격요건]
            Java 개발 경험
            [우대조건]
            테스트 자동화 경험
            [사용 기술]
            Java, Spring Boot
            [근무조건]
            [고용형태] 정규직
            [경력 조건] 3~5년
            [근무지]
            서울
            [마감일] 상시채용
            """
    })
    void separatesJobBoardHeadings(String jdText) {
        JdSections result = JdSectionParser.fromHeadings(jdText);

        assertThat(result.source()).isEqualTo(JdSections.Source.HEADING);
        assertThat(result.responsibilities()).containsExactly("API 설계", "서비스 운영");
        assertThat(result.requirements()).containsExactly("Java 개발 경험");
        assertThat(result.preferred()).containsExactly("테스트 자동화 경험");
        assertThat(result.techStack()).containsExactly("Java", "Spring Boot");
        assertThat(result.basics()).isEqualTo(new JdSections.Basics(
                "정규직", new JdSections.Experience("3~5년", 3, 5), "서울", "상시채용"));
    }

    @ParameterizedTest
    @ValueSource(strings = {": ", "：", " | "})
    void separatesSingleInlineHeadingAfterIntro(String delimiter) {
        JdSections result = JdSectionParser.fromHeadings(
                "백엔드 엔지니어를 모집합니다. 주요업무" + delimiter + "API 설계");

        assertThat(result).isEqualTo(new JdSections(List.of("API 설계"), List.of(), List.of(), List.of(),
                new JdSections.Basics(null, null, null, null), JdSections.Source.HEADING));
    }

    @ParameterizedTest
    @CsvSource(value = {"3~5년|3|5", "5년 이상|5|", "신입|0|0", "경력무관||", "신입/경력 5년 이하||5"}, delimiter = '|')
    void parsesExperienceAndKeepsRawText(String condition, Integer min, Integer max) {
        JdSections result = JdSectionParser.fromHeadings("경력: " + condition + "\n마감일\n2026-12-31");

        assertThat(result.basics()).isEqualTo(new JdSections.Basics(
                null, new JdSections.Experience(condition, min, max), null, "2026-12-31"));
    }

    @Test
    void explicitExperienceTakesPriorityAndDoesNotEndRequirementsSection() {
        var result = JdSectionParser.fromHeadings("""
                자격요건
                - 경력무관
                경력 조건: 5년 이상
                - Java 개발 경험
                전형절차
                - 면접
                """);

        assertThat(result.basics().experience()).isEqualTo(new JdSections.Experience("5년 이상", 5, null));
        assertThat(result.requirements()).containsExactly("경력무관", "Java 개발 경험");
    }

    @Test
    void fixtureIsDeterministicWithMissingSectionsAndCapsHeadingItems() {
        var service = new MatchPreviewService("fixture", null);
        String plainJd = "서비스 개선과 안정적인 운영을 함께 할 개발자를 모집합니다. API 개발과 테스트 자동화 경험이 있는 분을 찾습니다.";
        var resume = new MatchPreviewRequest.ResumeSource("TEXT", plainJd);
        var request = new MatchPreviewRequest(resume, plainJd, null);
        MatchPreviewResponse first = service.preview(request);

        assertThat(service.preview(request)).isEqualTo(first);
        assertThat(first.jdSections()).isEqualTo(new JdSections(List.of(), List.of(), List.of(), List.of(),
                new JdSections.Basics(null, null, null, null), JdSections.Source.HEADING));
        String items = IntStream.rangeClosed(1, 12)
                .mapToObj(n -> "서비스 운영 항목 " + n)
                .collect(Collectors.joining("\n"));
        assertThat(JdSectionParser.fromHeadings("주요업무\n" + items).responsibilities())
                .hasSize(10).endsWith("서비스 운영 항목 10");
    }
}
