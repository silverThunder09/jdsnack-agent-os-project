package com.jdsnack.analysis;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class JdLabelExtractorTest {

    @Test
    void readsExplicitCompanyAndJobTitleLabels() {
        String jd = """
                [회사명]: 스낵랩
                - 모집 직무 : 백엔드 개발자
                자격요건: Spring Boot
                """;
        assertThat(JdLabelExtractor.company(jd)).isEqualTo("스낵랩");
        assertThat(JdLabelExtractor.jobTitle(jd)).isEqualTo("백엔드 개발자");
        assertThat(JdLabelExtractor.company("Company: Snack Lab\nPosition: Backend Engineer"))
                .isEqualTo("Snack Lab");
        assertThat(JdLabelExtractor.jobTitle("Company: Snack Lab\nPosition: Backend Engineer"))
                .isEqualTo("Backend Engineer");
    }

    @Test
    void returnsNullWhenLabelIsMissingOrEmpty() {
        assertThat(JdLabelExtractor.company("Spring Boot 기반 회사 서비스 개발")).isNull();
        assertThat(JdLabelExtractor.jobTitle("직무:   \n우대사항: AWS")).isNull();
        assertThat(JdLabelExtractor.company(null)).isNull();
    }
}
