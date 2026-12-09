package com.jdsnack.match;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc(addFilters = false)
@TestPropertySource(properties = "jdsnack.diagnosis.mode=fixture")
class MatchPreviewFixtureModeControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void validPreviewRequestReturnsRuleBasedPreviewInFixtureMode() throws Exception {
        mockMvc.perform(post("/api/match/preview")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validRequest()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.matchingScore").isNumber())
                .andExpect(jsonPath("$.data.summary").isString())
                .andExpect(jsonPath("$.data.strengths[0]").isString())
                .andExpect(jsonPath("$.data.gaps[0]").isString())
                .andExpect(jsonPath("$.data.suggestions[0]").isString())
                .andExpect(jsonPath("$.data.matchedKeywords").isArray())
                .andExpect(jsonPath("$.data.partialKeywords").isArray())
                .andExpect(jsonPath("$.data.missingKeywords").isArray());
    }

    @Test // AC-07 / TC-10
    void comparesTechnologiesDeterministicallyInFixtureMode() throws Exception {
        String body = """
                {
                  "resumeSource":{"type":"TEXT","value":"Java와 MyBatis를 사용하며 운영 테스트와 백엔드 API 문서화, 코드 리뷰까지 수행했습니다."},
                  "jdText":"백엔드 서비스와 개발 환경을 관리하는 개발자 공고입니다.\\n자격요건: Java 개발\\n기술 스택: Java, JPA, Kafka"
                }
                """;
        var request = post("/api/match/preview").contentType(MediaType.APPLICATION_JSON).content(body);
        var result = mockMvc.perform(request)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.requirements[0].status").value("UNKNOWN"))
                .andExpect(jsonPath("$.data.experience.status").value("UNKNOWN"))
                .andExpect(jsonPath("$.data.techStack.matched[0]").value("Java"))
                .andExpect(jsonPath("$.data.techStack.similar[0].jd").value("JPA"))
                .andExpect(jsonPath("$.data.techStack.similar[0].resume").value("MyBatis"))
                .andExpect(jsonPath("$.data.techStack.missing[0]").value("Kafka"))
                .andReturn();
        var repeated = mockMvc.perform(request).andExpect(status().isOk()).andReturn();
        assertThat(objectMapper.readTree(repeated.getResponse().getContentAsByteArray()).path("data"))
                .isEqualTo(objectMapper.readTree(result.getResponse().getContentAsByteArray()).path("data"));
    }

    private String validRequest() {
        return """
                {
                  "resumeSource": {
                    "type": "TEXT",
                    "value": "Spring Boot API 개발과 테스트 자동화 경험이 있으며 배포 운영도 다뤘고 협업 문서화를 지속했습니다."
                  },
                  "jdText": "Spring Boot 기반 REST API 개발과 운영 경험, 테스트 자동화, 배포 경험을 요구합니다.",
                  "jdUrl": "https://example.com/jobs/backend"
                }
                """;
    }
}
