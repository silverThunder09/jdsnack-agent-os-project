package com.jdsnack.interview;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc(addFilters = false)
@TestPropertySource(properties = "jdsnack.diagnosis.mode=fixture")
class InterviewPreviewFixtureModeControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void validRequestReturnsFixtureInterviewQuestions() throws Exception {
        mockMvc.perform(post("/api/interview/preview")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validRequest()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.questions").isArray())
                .andExpect(jsonPath("$.data.questions[0].question").isString())
                .andExpect(jsonPath("$.data.questions[0].category").value("experience"))
                .andExpect(jsonPath("$.data.questions[0].keypoints").isString())
                .andExpect(jsonPath("$.data.questions[0].evidence").doesNotExist())
                .andExpect(jsonPath("$.data.strategy").isString())
                .andExpect(jsonPath("$.data.summary").isString());
    }

    @Test
    void analysisContextPutsGapBasedQuestionsFirst() throws Exception {
        mockMvc.perform(post("/api/interview/preview")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validRequest().replace(
                                "\"jobTitle\"",
                                "\"analysisContext\": {\"gaps\": [\"테스트 자동화 사례가 부족합니다.\"], \"missingKeywords\": [\"Kubernetes\"]}, \"jobTitle\"")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.questions[0].evidence.type").value("GAP"))
                .andExpect(jsonPath("$.data.questions[0].evidence.text").value("테스트 자동화 사례가 부족합니다."))
                .andExpect(jsonPath("$.data.questions[0].keypoints").isString())
                .andExpect(jsonPath("$.data.questions[1].evidence.type").value("MISSING_KEYWORD"))
                .andExpect(jsonPath("$.data.questions[1].evidence.text").value("Kubernetes"))
                .andExpect(jsonPath("$.data.questions[2].category").value("experience"))
                .andExpect(jsonPath("$.data.questions[2].evidence").doesNotExist());
    }

    @Test
    void emptyAnalysisContextKeepsExistingQuestions() throws Exception {
        mockMvc.perform(post("/api/interview/preview")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validRequest().replace(
                                "\"jobTitle\"",
                                "\"analysisContext\": {\"gaps\": [\"  \"], \"missingKeywords\": null}, \"jobTitle\"")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.questions.length()").value(3))
                .andExpect(jsonPath("$.data.questions[0].category").value("experience"))
                .andExpect(jsonPath("$.data.questions[0].evidence").doesNotExist());
    }

    @Test
    void malformedJsonReturnsInvalidRequest() throws Exception {
        mockMvc.perform(post("/api/interview/preview")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"resumeSource\": "))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    }

    @Test
    void unsupportedContentTypeReturnsInvalidRequest() throws Exception {
        mockMvc.perform(post("/api/interview/preview")
                        .contentType(MediaType.TEXT_PLAIN)
                        .content("resume"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    }

    @Test
    void shortResumeReturnsValidationError() throws Exception {
        mockMvc.perform(post("/api/interview/preview")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "resumeSource": {
                                    "type": "TEXT",
                                    "value": "짧은 이력서"
                                  }
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("TEXT_TOO_SHORT"));
    }

    @Test
    void emptyResumeReturnsValidationError() throws Exception {
        mockMvc.perform(post("/api/interview/preview")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "resumeSource": {
                                    "type": "TEXT",
                                    "value": "   "
                                  }
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("EMPTY_RESUME"));
    }

    @Test
    void tooLongResumeReturnsValidationError() throws Exception {
        mockMvc.perform(post("/api/interview/preview")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "resumeSource": {
                                    "type": "TEXT",
                                    "value": "%s"
                                  }
                                }
                                """.formatted("a".repeat(10_001))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("TEXT_TOO_LONG"));
    }

    private String validRequest() {
        return """
                {
                  "resumeSource": {
                    "type": "TEXT",
                    "value": "Spring Boot 기반 API 개발과 테스트 자동화 경험이 있으며 배포 운영도 다뤘습니다. 장애 대응과 협업 경험을 프로젝트 중심으로 정리했습니다."
                  },
                  "jobTitle": "백엔드 개발자",
                  "jdText": "Spring Boot API 개발, MySQL 운영, 테스트 자동화 경험을 요구합니다."
                }
                """;
    }
}
