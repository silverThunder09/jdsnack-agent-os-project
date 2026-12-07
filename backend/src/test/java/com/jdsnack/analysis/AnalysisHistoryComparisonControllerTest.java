package com.jdsnack.analysis;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.diagnose.DiagnoseService;
import com.jdsnack.match.MatchPreviewResponse;
import com.jdsnack.match.MatchPreviewService;
import com.jdsnack.sentence.SentencePreviewService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static com.jdsnack.analysis.AnalysisHistoryTestSupport.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasSize;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class AnalysisHistoryComparisonControllerTest {

    private static final String COMPARE_PATH = "/api/analysis-histories/compare";
    private static final String TABLES_SQL = "SELECT (SELECT COUNT(*) FROM ai_call_log) + (SELECT COUNT(*) FROM ai_usage_quota)"
            + " + (SELECT COUNT(*) FROM ai_usage_ledger) + (SELECT COUNT(*) FROM analysis_history)"
            + " + (SELECT COUNT(*) FROM analysis_input_snapshot)";

    @Autowired private MockMvc mockMvc;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ObjectMapper objectMapper;
    @MockitoBean private MatchPreviewService matchService;
    @MockitoBean private SentencePreviewService sentenceService;
    @MockitoBean private DiagnoseService diagnosisService;
    private String userId;
    private MockHttpSession session;

    @BeforeEach
    void login() {
        userId = createUser(jdbc);
        session = authenticatedSession(userId);
    }

    @Test
    void comparesStoredResultsInRequestOrderWithoutAiCallsOrWrites() throws Exception {
        String first = insertHistory(RESUME_TEXT, "회사: 스낵랩\n직무: 백엔드 개발자\n" + JD_TEXT, "wanted",
                match(82, List.of("Kafka 운영", "Kubernetes", "모니터링", "대용량 트래픽"), List.of("Kafka", "Kubernetes")));
        String second = insertHistory(RESUME_TEXT, JD_TEXT, null, null);
        int rowsBefore = jdbc.queryForObject(TABLES_SQL, Integer.class);
        List<Map<String, Object>> quotaBefore = quota();

        mockMvc.perform(get(COMPARE_PATH).session(session).param("historyIds", second, first))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.differentResumes").value(false))
                .andExpect(jsonPath("$.data.items", hasSize(2)))
                .andExpect(jsonPath("$.data.items[0].id").value(second))
                .andExpect(jsonPath("$.data.items[0].jdLabel").value("직접 입력 JD"))
                .andExpect(jsonPath("$.data.items[0].company").isEmpty())
                .andExpect(jsonPath("$.data.items[0].jobTitle").isEmpty())
                .andExpect(jsonPath("$.data.items[0].matchingScore").isEmpty())
                .andExpect(jsonPath("$.data.items[0].gaps", hasSize(0)))
                .andExpect(jsonPath("$.data.items[0].missingKeywords", hasSize(0)))
                .andExpect(jsonPath("$.data.items[1].id").value(first))
                .andExpect(jsonPath("$.data.items[1].jdLabel").value("wanted"))
                .andExpect(jsonPath("$.data.items[1].company").value("스낵랩"))
                .andExpect(jsonPath("$.data.items[1].jobTitle").value("백엔드 개발자"))
                .andExpect(jsonPath("$.data.items[1].matchingScore").value(82))
                .andExpect(jsonPath("$.data.items[1].gaps", contains("Kafka 운영", "Kubernetes", "모니터링")))
                .andExpect(jsonPath("$.data.items[1].missingKeywords", contains("Kafka", "Kubernetes")))
                .andExpect(jsonPath("$.data.items[1].resumeText").doesNotExist())
                .andExpect(jsonPath("$.data.items[1].jdText").doesNotExist());

        assertThat(jdbc.queryForObject(TABLES_SQL, Integer.class)).isEqualTo(rowsBefore);
        assertThat(quota()).isEqualTo(quotaBefore);
        verifyNoInteractions(matchService, sentenceService, diagnosisService);
    }

    @Test
    void flagsDifferentResumesButStillCompares() throws Exception {
        String a = insertHistory(RESUME_TEXT, JD_TEXT, null, match(70, List.of(), List.of()));
        String sameResumeCopy = insertHistory(RESUME_TEXT, JD_TEXT, null, match(60, List.of(), List.of()));
        String other = insertHistory(RESUME_TEXT + " Kafka 운영 경험 추가", JD_TEXT, null, match(90, List.of(), List.of()));

        mockMvc.perform(get(COMPARE_PATH).session(session).param("historyIds", a, sameResumeCopy))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.differentResumes").value(false));
        mockMvc.perform(get(COMPARE_PATH).session(session).param("historyIds", a, sameResumeCopy, other))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.differentResumes").value(true))
                .andExpect(jsonPath("$.data.items", hasSize(3)));
    }

    @Test
    void rejectsInvalidSelectionSizes() throws Exception {
        String[] ids = new String[5];
        for (int index = 0; index < ids.length; index++) {
            ids[index] = insertHistory(RESUME_TEXT, JD_TEXT, null, null);
        }
        mockMvc.perform(get(COMPARE_PATH).session(session))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ANALYSIS_HISTORY_COMPARISON"));
        for (String[] invalid : new String[][]{
                {ids[0]},
                ids,
                {ids[0], ids[0]},
                {ids[0], " "}
        }) {
            mockMvc.perform(get(COMPARE_PATH).session(session).param("historyIds", invalid))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("INVALID_ANALYSIS_HISTORY_COMPARISON"));
        }
        mockMvc.perform(get(COMPARE_PATH).session(session).param("historyIds", ids[0], ids[1], ids[2], ids[3]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items", hasSize(4)));
    }

    @Test
    void requiresLoginAndOwnership() throws Exception {
        String mine = insertHistory(RESUME_TEXT, JD_TEXT, null, null);
        String alsoMine = insertHistory(RESUME_TEXT, JD_TEXT, null, null);

        mockMvc.perform(get(COMPARE_PATH).param("historyIds", mine, alsoMine))
                .andExpect(status().isUnauthorized());

        var anotherSession = authenticatedSession(createUser(jdbc));
        mockMvc.perform(get(COMPARE_PATH).session(anotherSession).param("historyIds", mine, alsoMine))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("ANALYSIS_HISTORY_NOT_FOUND"));
        mockMvc.perform(get(COMPARE_PATH).session(session).param("historyIds", mine, UUID.randomUUID().toString()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("ANALYSIS_HISTORY_NOT_FOUND"));
    }

    private List<Map<String, Object>> quota() {
        return jdbc.queryForList("SELECT * FROM ai_usage_quota WHERE user_id = ?", userId);
    }

    private MatchPreviewResponse match(int score, List<String> gaps, List<String> missing) {
        return new MatchPreviewResponse(score, "요약", List.of(), gaps, List.of(), List.of(), List.of(), missing);
    }

    private String insertHistory(String resume, String jd, String site, MatchPreviewResponse match) throws Exception {
        String snapshotId = UUID.randomUUID().toString();
        String historyId = UUID.randomUUID().toString();
        jdbc.update("""
                INSERT INTO analysis_input_snapshot
                    (snapshot_id, user_id, resume_text, jd_input_type, jd_text, jd_source_site, created_at)
                VALUES (?, ?, ?, 'TEXT', ?, ?, CURRENT_TIMESTAMP)
                """, snapshotId, userId, resume, jd, site);
        jdbc.update("""
                INSERT INTO analysis_history (history_id, user_id, snapshot_id, status, match_json, created_at, updated_at)
                VALUES (?, ?, ?, 'SUCCEEDED', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, historyId, userId, snapshotId, match == null ? null : objectMapper.writeValueAsString(match));
        return historyId;
    }
}
