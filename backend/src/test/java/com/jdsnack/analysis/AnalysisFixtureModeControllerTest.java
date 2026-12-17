package com.jdsnack.analysis;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.test.web.servlet.MockMvc;

import static com.jdsnack.analysis.AnalysisHistoryTestSupport.authenticatedSession;
import static com.jdsnack.analysis.AnalysisHistoryTestSupport.createUser;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "jdsnack.diagnosis.mode=fixture")
@AutoConfigureMockMvc
@Transactional
class AnalysisFixtureModeControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void tc08AnalysisReturnsMatchInFixtureModeAndSentenceEditsOnDemand() throws Exception {
        MockHttpSession session = authenticatedSession(createUser(jdbc));
        mockMvc.perform(post("/api/analysis").session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validRequest()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.match.result.matchingScore").isNumber())
                .andExpect(jsonPath("$.data.match.result.summary").isString())
                .andExpect(jsonPath("$.data.match.result.strengths[0]").isString())
                .andExpect(jsonPath("$.data.match.result.gaps[0]").isString())
                .andExpect(jsonPath("$.data.match.result.suggestions[0]").isString())
                .andExpect(jsonPath("$.data.match.result.matchedKeywords").isArray())
                .andExpect(jsonPath("$.data.match.result.partialKeywords").isArray())
                .andExpect(jsonPath("$.data.match.result.missingKeywords").isArray())
                .andExpect(jsonPath("$.data.sentence").doesNotHaveJsonPath());
        mockMvc.perform(post("/api/analysis/sentence").session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validRequest()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.edits.length()").value(2));
    }

    @Test // AC-07 / TC-10
    void comparesTechnologiesDeterministicallyInFixtureMode() throws Exception {
        MockHttpSession session = authenticatedSession(createUser(jdbc));
        String body = """
                {
                  "resumeText":"Java와 MyBatis를 사용하며 운영 테스트와 백엔드 API 문서화, 코드 리뷰까지 수행했습니다.",
                  "jdText":"백엔드 서비스와 개발 환경을 관리하는 개발자 공고입니다.\\n자격요건: Java 개발\\n기술 스택: Java, JPA, Kafka"
                }
                """;
        var request = post("/api/analysis").session(session).contentType(MediaType.APPLICATION_JSON).content(body);
        var result = mockMvc.perform(request)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.match.result.requirements[0].status").value("UNKNOWN"))
                .andExpect(jsonPath("$.data.match.result.experience.status").value("UNKNOWN"))
                .andExpect(jsonPath("$.data.match.result.techStack.matched[0]").value("Java"))
                .andExpect(jsonPath("$.data.match.result.techStack.similar[0].jd").value("JPA"))
                .andExpect(jsonPath("$.data.match.result.techStack.similar[0].resume").value("MyBatis"))
                .andExpect(jsonPath("$.data.match.result.techStack.missing[0]").value("Kafka"))
                .andReturn();
        var repeated = mockMvc.perform(request).andExpect(status().isOk()).andReturn();
        assertThat(objectMapper.readTree(repeated.getResponse().getContentAsByteArray()).path("data"))
                .isEqualTo(objectMapper.readTree(result.getResponse().getContentAsByteArray()).path("data"));
    }

    private String validRequest() {
        return """
                {
                  "resumeText": "Spring Boot API 개발과 테스트 자동화 경험이 있으며 배포 운영도 다뤘고 협업 문서화를 지속했습니다.",
                  "jdText": "Spring Boot 기반 REST API 개발과 운영 경험, 테스트 자동화, 배포 경험을 요구합니다.",
                  "jdUrl": "https://example.com/jobs/backend"
                }
                """;
    }
}
