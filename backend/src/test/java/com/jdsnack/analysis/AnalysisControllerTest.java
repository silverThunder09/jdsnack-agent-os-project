package com.jdsnack.analysis;

import com.jdsnack.ats.AtsPreviewService;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.TestResumeSamples;
import com.jdsnack.match.MatchPreviewService;
import com.jdsnack.sentence.SentencePreviewResponse;
import com.jdsnack.sentence.SentencePreviewService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static com.jdsnack.analysis.AnalysisHistoryTestSupport.*;
import static com.jdsnack.diagnose.ResumeExtractionService.MAX_FILE_SIZE_BYTES;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.aMapWithSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = "jdsnack.ai.usage.daily-limit=2")
@AutoConfigureMockMvc
@Transactional
class AnalysisControllerTest {

    private static final String ANALYSIS_PATH = "/api/analysis";
    private static final String FILE_CHECK_PATH = ANALYSIS_PATH + "/resume-file-check";
    private static final String HISTORY_PATH = "/api/analysis-histories";
    private static final String DOCX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

    @Autowired private MockMvc mockMvc;
    @Autowired private JdbcTemplate jdbc;
    @MockitoBean private SentencePreviewService sentenceService;
    @MockitoSpyBean private MatchPreviewService matchService;
    @MockitoSpyBean private AtsPreviewService atsService;
    private String userId;
    private MockHttpSession session;

    @BeforeEach
    void login() {
        userId = createUser(jdbc);
        session = authenticatedSession(userId);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void textAnalysisRunsBothTasksAndWritesOnlyTheDailyCount(boolean legacyOptions) throws Exception {
        when(sentenceService.preview(any())).thenReturn(new SentencePreviewResponse(List.of()));
        String body = textInput(RESUME_TEXT);
        if (legacyOptions) {
            body = body.replace("{", """
                    {"options":{"jdMatch":false,"ats":true,"sentence":false,"keyword":true},
                    """);
        }

        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.data.resumeText").value(RESUME_TEXT))
                .andExpect(jsonPath("$.data.match.result.matchingScore").isNumber())
                .andExpect(jsonPath("$.data.match.result.missingKeywords").isArray())
                .andExpect(jsonPath("$.data.sentence.result.edits").isArray())
                .andExpect(jsonPath("$.data.ats").doesNotHaveJsonPath());
        verifyDefaultAnalysis();
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void multipartAnalysisRunsBothTasks(boolean pdf) throws Exception {
        when(sentenceService.preview(any())).thenReturn(new SentencePreviewResponse(List.of()));
        var file = resumeFile(pdf, RESUME_TEXT);
        var request = new MockMultipartFile("input", "input.json", MediaType.APPLICATION_JSON_VALUE,
                "{\"jdText\":\"%s\"}".formatted(JD_TEXT).getBytes(StandardCharsets.UTF_8));

        mockMvc.perform(multipart(ANALYSIS_PATH).file(file).file(request).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.resumeText").value(RESUME_TEXT))
                .andExpect(jsonPath("$.data.match.result.matchingScore").isNumber())
                .andExpect(jsonPath("$.data.sentence.result.edits").isArray())
                .andExpect(jsonPath("$.data.ats").doesNotHaveJsonPath());
        verifyDefaultAnalysis();
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void checksActualExtractedTextLengthAndReturnsStatusOnly(boolean pdf) throws Exception {
        for (int length : new int[]{0, 49, 50}) {
            var file = resumeFile(pdf, "a".repeat(length));
            mockMvc.perform(multipart(FILE_CHECK_PATH).file(file).session(session))
                    .andExpect(status().isOk())
                    .andExpect(header().string("Cache-Control", "no-store"))
                    .andExpect(jsonPath("$.data", aMapWithSize(1)))
                    .andExpect(jsonPath("$.data.status").value(length < 50 ? "LOW_EXTRACTABLE_TEXT" : "READY"));
        }
        assertUnusedAnalysis();
    }

    @Test
    void fileCheckPreservesValidationErrors() throws Exception {
        byte[] corrupt = "not a valid resume".getBytes(StandardCharsets.UTF_8);
        assertFileCheckError(new MockMultipartFile("resumeFile", "resume.txt", "text/plain", corrupt),
                ErrorCode.UNSUPPORTED_FILE_TYPE);
        assertFileCheckError(new MockMultipartFile("resumeFile", "resume.pdf", "application/pdf", corrupt),
                ErrorCode.FILE_TEXT_EXTRACTION_FAILED);
        assertFileCheckError(new MockMultipartFile("resumeFile", "resume.docx", DOCX_CONTENT_TYPE, corrupt),
                ErrorCode.FILE_TEXT_EXTRACTION_FAILED);
        assertFileCheckError(new MockMultipartFile("resumeFile", "resume.pdf", "application/pdf",
                new byte[(int) MAX_FILE_SIZE_BYTES + 1]), ErrorCode.FILE_TEXT_EXTRACTION_FAILED);
        assertFileCheckError(resumeFile(false, "a".repeat(10_001)), ErrorCode.TEXT_TOO_LONG);

        mockMvc.perform(multipart(FILE_CHECK_PATH).session(session))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("FILE_TEXT_EXTRACTION_FAILED"));
        assertUnusedAnalysis();
    }

    @Test
    void fileCheckRequiresLogin() throws Exception {
        mockMvc.perform(multipart(FILE_CHECK_PATH).file(resumeFile(true, RESUME_TEXT)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_REQUIRED"));
        assertUnusedAnalysis();
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void returnsSuccessfulTaskWhenOtherTaskFails(boolean matchFails) throws Exception {
        if (matchFails) {
            doAnswer(invocation -> {
                throw new ApiException(ErrorCode.GEMINI_API_REQUEST_FAILED);
            }).when(matchService).preview(any());
            when(sentenceService.preview(any())).thenReturn(new SentencePreviewResponse(List.of()));
        } else {
            when(sentenceService.preview(any())).thenThrow(new ApiException(ErrorCode.GEMINI_API_REQUEST_FAILED));
        }

        String failedTask = matchFails ? "match" : "sentence";
        String successfulTask = matchFails ? "sentence" : "match";
        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(textInput(RESUME_TEXT)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data." + successfulTask + ".result").isMap())
                .andExpect(jsonPath("$.data." + failedTask + ".error.code").value("GEMINI_API_REQUEST_FAILED"))
                .andExpect(jsonPath("$.data.ats").doesNotHaveJsonPath());
        verifyDefaultAnalysis();
    }

    @Test
    void startsSentenceAnalysisWhileMatchingAndDoesNotStoreWantedAnalysis() throws Exception {
        var sentenceStarted = new CountDownLatch(1);
        when(sentenceService.preview(any())).thenAnswer(invocation -> {
            sentenceStarted.countDown();
            return new SentencePreviewResponse(List.of());
        });
        doAnswer(invocation -> {
            assertThat(sentenceStarted.await(5, TimeUnit.SECONDS)).isTrue();
            return invocation.callRealMethod();
        }).when(matchService).preview(any());

        String body = textInput(RESUME_TEXT).replace(
                "\"jdText\":", "\"jdUrl\":\"https://www.wanted.co.kr/wd/400228\",\"jdText\":"
        );
        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.match.result.matchingScore").isNumber())
                .andExpect(jsonPath("$.data.sentence.result.edits").isArray());
        assertNoAnalysisRecords();
    }

    @Test
    void quotaRejectionOccursBeforeCallingProviders() throws Exception {
        when(sentenceService.preview(any())).thenReturn(new SentencePreviewResponse(List.of()));
        for (int attempt = 0; attempt < 2; attempt++) {
            mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                            .content(textInput(RESUME_TEXT)))
                    .andExpect(status().isOk());
        }
        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(textInput(RESUME_TEXT)))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error.metadata.remaining").value(0))
                .andExpect(jsonPath("$.error.metadata.limit").value(2))
                .andExpect(jsonPath("$.error.metadata.resetAt").isString());
        verify(matchService, times(2)).preview(any());
        verify(sentenceService, times(2)).preview(any());
        verifyNoInteractions(atsService);
        assertNoAnalysisRecords();
    }

    @Test
    void invalidInputsAndUnauthenticatedRequestsDoNotUseQuota() throws Exception {
        mockMvc.perform(post(ANALYSIS_PATH).contentType(MediaType.APPLICATION_JSON).content(textInput(RESUME_TEXT)))
                .andExpect(status().isUnauthorized());
        for (String resume : new String[]{"", "a".repeat(49), "a".repeat(10_001)}) {
            mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                            .content(textInput(resume)))
                    .andExpect(status().isBadRequest());
        }
        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(textInput(RESUME_TEXT).replace(JD_TEXT, "short JD")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("JD_TEXT_TOO_SHORT"));
        verifyNoInteractions(matchService, sentenceService, atsService);
        assertThat(count("ai_usage_quota")).isZero();
        assertNoAnalysisRecords();
    }

    @Test
    void oldClientsCannotCreateRetryOrWriteFeedback() throws Exception {
        for (String path : new String[]{HISTORY_PATH, HISTORY_PATH + "/file", HISTORY_PATH + "/old/retry",
                HISTORY_PATH + "/old/feedback"}) {
            mockMvc.perform(post(path).session(session).contentType(MediaType.APPLICATION_JSON).content("{}"))
                    .andExpect(status().isGone())
                    .andExpect(jsonPath("$.error.code").value("ANALYSIS_HISTORY_WRITE_DISABLED"));
        }
        assertNoAnalysisRecords();
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void earlierHistoryRemainsAccessibleAndDeletableOnlyByItsOwner(boolean legacyFields) throws Exception {
        String snapshotId = UUID.randomUUID().toString();
        String historyId = UUID.randomUUID().toString();
        jdbc.update("""
                INSERT INTO analysis_input_snapshot (snapshot_id, user_id, resume_text, jd_input_type, jd_text, created_at)
                VALUES (?, ?, ?, 'TEXT', ?, CURRENT_TIMESTAMP)
                """, snapshotId, userId, RESUME_TEXT, JD_TEXT);
        String diagnosis = legacyFields
                ? "{\"score\":84,\"summary\":\"Diagnosis\",\"ats\":{\"atsScore\":72}}"
                : "{\"score\":84,\"summary\":\"Diagnosis\"}";
        String match = legacyFields
                ? """
                  {"matchingScore":79,"missingKeywords":["Kubernetes"],"keyword":{"extra":true},
                   "analysisQuality":{"score":96,"evaluatorVersion":"quality-v1"}}
                  """
                : "{\"matchingScore\":79}";
        jdbc.update("""
                INSERT INTO analysis_history (
                    history_id, user_id, snapshot_id, status, diagnosis_json, match_json, created_at, updated_at
                ) VALUES (?, ?, ?, 'SUCCEEDED', ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, historyId, userId, snapshotId, diagnosis, match);
        mockMvc.perform(get(HISTORY_PATH).session(session))
                .andExpect(jsonPath("$.data[0].id").value(historyId))
                .andExpect(jsonPath("$.data[0].summary").value("Diagnosis"));
        mockMvc.perform(get(HISTORY_PATH + "/" + historyId).session(session))
                .andExpect(jsonPath("$.data.input.resumeText").value(RESUME_TEXT))
                .andExpect(jsonPath("$.data.result.diagnosis.score").value(84))
                .andExpect(jsonPath("$.data.result.match.matchingScore").value(79))
                .andExpect(jsonPath("$.data.result.diagnosis.ats").doesNotHaveJsonPath())
                .andExpect(jsonPath("$.data.result.match.keyword").doesNotHaveJsonPath())
                .andExpect(jsonPath("$.data.result.match.analysisQuality").doesNotHaveJsonPath());
        assertThat(jdbc.queryForObject("SELECT diagnosis_json FROM analysis_history WHERE history_id = ?",
                String.class, historyId)).isEqualTo(diagnosis);
        assertThat(jdbc.queryForObject("SELECT match_json FROM analysis_history WHERE history_id = ?",
                String.class, historyId)).isEqualTo(match);
        var anotherUser = authenticatedSession(createUser(jdbc));
        mockMvc.perform(get(HISTORY_PATH).session(anotherUser))
                .andExpect(jsonPath("$.data").isEmpty());
        mockMvc.perform(get(HISTORY_PATH + "/" + historyId).session(anotherUser))
                .andExpect(status().isNotFound());
        mockMvc.perform(delete(HISTORY_PATH + "/" + historyId).session(anotherUser))
                .andExpect(status().isNotFound());
        mockMvc.perform(delete(HISTORY_PATH + "/" + historyId).session(session))
                .andExpect(status().isNoContent());
        assertNoAnalysisRecords();
    }

    private String textInput(String resume) {
        return """
                {"resumeText":"%s","jdText":"%s"}
                """.formatted(resume, JD_TEXT);
    }

    private MockMultipartFile resumeFile(boolean pdf, String text) throws Exception {
        return pdf
                ? new MockMultipartFile("resumeFile", "resume.pdf", "application/pdf",
                        TestResumeSamples.createPdfBytes(text))
                : new MockMultipartFile("resumeFile", "resume.docx", DOCX_CONTENT_TYPE,
                        TestResumeSamples.createDocxBytes(text));
    }

    private void assertFileCheckError(MockMultipartFile file, ErrorCode errorCode) throws Exception {
        mockMvc.perform(multipart(FILE_CHECK_PATH).file(file).session(session))
                .andExpect(status().is(errorCode.status().value()))
                .andExpect(jsonPath("$.error.code").value(errorCode.name()));
    }

    private void assertUnusedAnalysis() {
        verifyNoInteractions(matchService, sentenceService, atsService);
        assertThat(count("ai_usage_quota")).isZero();
        assertNoAnalysisRecords();
    }

    private void verifyDefaultAnalysis() {
        verify(matchService).preview(any());
        verify(sentenceService).preview(any());
        verifyNoInteractions(atsService);
        assertThat(count("ai_usage_quota")).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT used_count FROM ai_usage_quota WHERE user_id = ?", Integer.class, userId))
                .isEqualTo(1);
        assertNoAnalysisRecords();
    }

    private int count(String table) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM " + table + " WHERE user_id = ?", Integer.class, userId);
    }

    private void assertNoAnalysisRecords() {
        for (String table : new String[]{"analysis_history", "analysis_input_snapshot", "analysis_feedback", "ai_usage_ledger"}) {
            assertThat(count(table)).as(table).isZero();
        }
    }
}
