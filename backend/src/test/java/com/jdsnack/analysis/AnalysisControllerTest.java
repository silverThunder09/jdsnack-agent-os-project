package com.jdsnack.analysis;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.match.MatchPreviewService;
import com.jdsnack.sentence.SentencePreviewResponse;
import com.jdsnack.sentence.SentencePreviewService;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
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

import java.io.ByteArrayOutputStream;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static com.jdsnack.analysis.AnalysisHistoryTestSupport.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = "jdsnack.ai.usage.daily-limit=2")
@AutoConfigureMockMvc
@Transactional
class AnalysisControllerTest {

    private static final String ANALYSIS_PATH = "/api/analysis";
    private static final String HISTORY_PATH = "/api/analysis-histories";

    @Autowired private MockMvc mockMvc;
    @Autowired private JdbcTemplate jdbc;
    @MockitoBean private SentencePreviewService sentenceService;
    @MockitoSpyBean private MatchPreviewService matchService;
    private String userId;
    private MockHttpSession session;

    @BeforeEach
    void login() {
        userId = createUser(jdbc);
        session = authenticatedSession(userId);
    }

    @Test
    void textAnalysisReturnsSelectedResultsAndWritesOnlyTheDailyCount() throws Exception {
        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(input(RESUME_TEXT, false)))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.data.resumeText").value(RESUME_TEXT))
                .andExpect(jsonPath("$.data.match.result.matchingScore").isNumber())
                .andExpect(jsonPath("$.data.ats.result.atsScore").isNumber())
                .andExpect(jsonPath("$.data.sentence").isEmpty());
        assertThat(count("ai_usage_quota")).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT used_count FROM ai_usage_quota WHERE user_id = ?", Integer.class, userId))
                .isEqualTo(1);
        assertNoAnalysisRecords();
        verifyNoInteractions(sentenceService);
    }

    @Test
    void multipartAnalysisReturnsSuccessfulTasksWhenAnotherTaskFails() throws Exception {
        when(sentenceService.preview(any())).thenThrow(new ApiException(ErrorCode.GEMINI_API_REQUEST_FAILED));
        byte[] resume;
        try (var document = new XWPFDocument(); var output = new ByteArrayOutputStream()) {
            document.createParagraph().createRun().setText(RESUME_TEXT);
            document.write(output);
            resume = output.toByteArray();
        }
        var file = new MockMultipartFile("resumeFile", "resume.docx",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document", resume);
        var request = new MockMultipartFile("input", "input.json", MediaType.APPLICATION_JSON_VALUE,
                input("", true).getBytes(java.nio.charset.StandardCharsets.UTF_8));

        mockMvc.perform(multipart(ANALYSIS_PATH).file(file).file(request).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.resumeText").value(RESUME_TEXT))
                .andExpect(jsonPath("$.data.ats.result.atsScore").isNumber())
                .andExpect(jsonPath("$.data.sentence.error.code").value("GEMINI_API_REQUEST_FAILED"));
        assertNoAnalysisRecords();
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

        String body = input(RESUME_TEXT, true).replace(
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
        for (int attempt = 0; attempt < 2; attempt++) {
            mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                            .content(input(RESUME_TEXT, false)))
                    .andExpect(status().isOk());
        }
        mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(input(RESUME_TEXT, true)))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error.metadata.remaining").value(0))
                .andExpect(jsonPath("$.error.metadata.limit").value(2))
                .andExpect(jsonPath("$.error.metadata.resetAt").isString());
        verifyNoInteractions(sentenceService);
        assertNoAnalysisRecords();
    }

    @Test
    void invalidInputsAndUnauthenticatedRequestsDoNotUseQuota() throws Exception {
        mockMvc.perform(post(ANALYSIS_PATH).contentType(MediaType.APPLICATION_JSON).content(input(RESUME_TEXT, false)))
                .andExpect(status().isUnauthorized());
        for (String resume : new String[]{"", "a".repeat(49), "a".repeat(10_001)}) {
            mockMvc.perform(post(ANALYSIS_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                            .content(input(resume, false)))
                    .andExpect(status().isBadRequest());
        }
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

    @Test
    void earlierHistoryRemainsAccessibleAndDeletableOnlyByItsOwner() throws Exception {
        String snapshotId = UUID.randomUUID().toString();
        String historyId = UUID.randomUUID().toString();
        jdbc.update("""
                INSERT INTO analysis_input_snapshot (snapshot_id, user_id, resume_text, jd_input_type, jd_text, created_at)
                VALUES (?, ?, ?, 'TEXT', ?, CURRENT_TIMESTAMP)
                """, snapshotId, userId, RESUME_TEXT, JD_TEXT);
        jdbc.update("""
                INSERT INTO analysis_history (history_id, user_id, snapshot_id, status, created_at, updated_at)
                VALUES (?, ?, ?, 'SUCCEEDED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, historyId, userId, snapshotId);
        mockMvc.perform(get(HISTORY_PATH).session(session))
                .andExpect(jsonPath("$.data[0].id").value(historyId));
        mockMvc.perform(get(HISTORY_PATH + "/" + historyId).session(session))
                .andExpect(jsonPath("$.data.input.resumeText").value(RESUME_TEXT));
        var anotherUser = authenticatedSession(createUser(jdbc));
        mockMvc.perform(get(HISTORY_PATH + "/" + historyId).session(anotherUser))
                .andExpect(status().isNotFound());
        mockMvc.perform(delete(HISTORY_PATH + "/" + historyId).session(anotherUser))
                .andExpect(status().isNotFound());
        mockMvc.perform(delete(HISTORY_PATH + "/" + historyId).session(session))
                .andExpect(status().isNoContent());
        assertNoAnalysisRecords();
    }

    private String input(String resume, boolean sentence) {
        return """
                {"resumeText":"%s","jdText":"%s","options":{"jdMatch":true,"ats":true,"sentence":%s}}
                """.formatted(resume, JD_TEXT, sentence);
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
