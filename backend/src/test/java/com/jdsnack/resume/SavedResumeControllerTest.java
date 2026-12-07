package com.jdsnack.resume;

import com.jayway.jsonpath.JsonPath;
import com.jdsnack.auth.GoogleAuthService;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class SavedResumeControllerTest {

    private static final String PATH = "/api/saved-resumes";
    private static final String RESUME_TEXT =
            "Experienced backend engineer with Spring Boot REST API development, validation handling, and test automation delivery across projects.";
    private static final String JD_TEXT =
            "Spring Boot 기반 REST API 개발과 운영 경험, 테스트 자동화와 배포 경험을 요구합니다. 협업과 장애 대응 경험도 중요합니다.";

    @Autowired private MockMvc mockMvc;
    @Autowired private JdbcTemplate jdbc;
    private String userId;
    private MockHttpSession session;

    @BeforeEach
    void login() {
        userId = createUser();
        session = sessionFor(userId);
    }

    @Test
    void savesTextListsNewestFirstRenamesAndDeletesWithoutUsingQuota() throws Exception {
        String firstId = saveText(session, "백엔드 이력서", RESUME_TEXT);
        String secondId = saveText(session, "  플랫폼 이력서  ", RESUME_TEXT + " Kubernetes");
        jdbc.update("UPDATE saved_resume SET created_at = TIMESTAMP '2026-01-01 00:00:00' WHERE resume_id = ?", firstId);

        mockMvc.perform(get(PATH).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2))
                .andExpect(jsonPath("$.data[0].id").value(secondId))
                .andExpect(jsonPath("$.data[0].name").value("플랫폼 이력서"))
                .andExpect(jsonPath("$.data[0].resumeText").doesNotExist())
                .andExpect(jsonPath("$.data[1].id").value(firstId));

        mockMvc.perform(patch(PATH + "/" + firstId).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"새 이름\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(firstId))
                .andExpect(jsonPath("$.data.name").value("새 이름"));

        mockMvc.perform(delete(PATH + "/" + firstId).session(session))
                .andExpect(status().isNoContent());
        mockMvc.perform(get(PATH).session(session))
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].id").value(secondId));
        assertThat(countFor("ai_usage_quota", userId)).isZero();
    }

    @Test
    void savesOnlyExtractedTextFromAnUploadedFile() throws Exception {
        byte[] resume;
        try (var document = new XWPFDocument(); var output = new ByteArrayOutputStream()) {
            document.createParagraph().createRun().setText(RESUME_TEXT);
            document.write(output);
            resume = output.toByteArray();
        }
        var file = new MockMultipartFile("resumeFile", "resume.docx",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document", resume);

        var result = mockMvc.perform(multipart(PATH).file(file).param("name", "파일 이력서").session(session))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.name").value("파일 이력서"))
                .andReturn();
        String id = JsonPath.read(result.getResponse().getContentAsString(), "$.data.id");

        assertThat(jdbc.queryForObject("SELECT resume_text FROM saved_resume WHERE resume_id = ?", String.class, id))
                .isEqualTo(RESUME_TEXT);
    }

    @Test
    void rejectsInvalidNamesTextAndFiles() throws Exception {
        for (String name : new String[]{"", "   ", "a".repeat(101)}) {
            mockMvc.perform(post(PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                            .content(textBody(name, RESUME_TEXT)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("INVALID_SAVED_RESUME_NAME"));
        }
        mockMvc.perform(post(PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(textBody("짧은 이력서", "short")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("TEXT_TOO_SHORT"));
        var textFile = new MockMultipartFile("resumeFile", "resume.txt", "text/plain",
                RESUME_TEXT.getBytes(StandardCharsets.UTF_8));
        mockMvc.perform(multipart(PATH).file(textFile).param("name", "텍스트 파일").session(session))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("UNSUPPORTED_FILE_TYPE"));
        assertThat(countFor("saved_resume", userId)).isZero();
    }

    @Test
    void rejectsSavingBeyondTheLimitOfFive() throws Exception {
        for (int index = 1; index <= 5; index++) {
            saveText(session, "이력서 " + index, RESUME_TEXT);
        }

        mockMvc.perform(post(PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(textBody("여섯 번째", RESUME_TEXT)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("SAVED_RESUME_LIMIT_REACHED"))
                .andExpect(jsonPath("$.error.message").value(org.hamcrest.Matchers.containsString("5개")));
        assertThat(countFor("saved_resume", userId)).isEqualTo(5);

        // 다른 사용자의 상한은 독립적이다.
        saveText(sessionFor(createUser()), "다른 사용자", RESUME_TEXT);
    }

    @Test
    void otherUsersCannotListRenameDeleteOrAnalyzeWithMyResume() throws Exception {
        String resumeId = saveText(session, "내 이력서", RESUME_TEXT);
        String otherUser = createUser();
        var other = sessionFor(otherUser);

        mockMvc.perform(get(PATH).session(other))
                .andExpect(jsonPath("$.data.length()").value(0));
        mockMvc.perform(patch(PATH + "/" + resumeId).session(other).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"탈취\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("SAVED_RESUME_NOT_FOUND"));
        mockMvc.perform(delete(PATH + "/" + resumeId).session(other))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("SAVED_RESUME_NOT_FOUND"));
        mockMvc.perform(post("/api/analysis").session(other).contentType(MediaType.APPLICATION_JSON)
                        .content(analysisBody(resumeId)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("SAVED_RESUME_NOT_FOUND"));

        assertThat(countFor("ai_usage_quota", otherUser)).isZero();
        assertThat(jdbc.queryForObject("SELECT name FROM saved_resume WHERE resume_id = ?", String.class, resumeId))
                .isEqualTo("내 이력서");
    }

    @Test
    void unauthenticatedRequestsAreRejected() throws Exception {
        mockMvc.perform(get(PATH)).andExpect(status().isUnauthorized());
        mockMvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(textBody("이름", RESUME_TEXT)))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(patch(PATH + "/any").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"이름\"}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(delete(PATH + "/any")).andExpect(status().isUnauthorized());
    }

    @Test
    void analysisUsesTheSavedResumeTextById() throws Exception {
        String resumeId = saveText(session, "분석용", RESUME_TEXT);

        mockMvc.perform(post("/api/analysis").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(analysisBody(resumeId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.resumeText").value(RESUME_TEXT))
                .andExpect(jsonPath("$.data.ats.result.atsScore").isNumber());
        assertThat(jdbc.queryForObject("SELECT used_count FROM ai_usage_quota WHERE user_id = ?", Integer.class, userId))
                .isEqualTo(1);
    }

    @Test
    void analysisRejectsAmbiguousOrMissingSavedResumeBeforeUsingQuota() throws Exception {
        String resumeId = saveText(session, "분석용", RESUME_TEXT);
        String both = """
                {"resumeText":"%s","savedResumeId":"%s","jdText":"%s","options":{"jdMatch":false,"ats":true,"sentence":false}}
                """.formatted(RESUME_TEXT, resumeId, JD_TEXT);
        mockMvc.perform(post("/api/analysis").session(session).contentType(MediaType.APPLICATION_JSON).content(both))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ANALYSIS_INPUT"));
        mockMvc.perform(post("/api/analysis").session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(analysisBody(UUID.randomUUID().toString())))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("SAVED_RESUME_NOT_FOUND"));
        var file = new MockMultipartFile("resumeFile", "resume.pdf", "application/pdf", new byte[]{1});
        var input = new MockMultipartFile("input", "input.json", MediaType.APPLICATION_JSON_VALUE,
                analysisBody(resumeId).getBytes(StandardCharsets.UTF_8));
        mockMvc.perform(multipart("/api/analysis").file(file).file(input).session(session))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_ANALYSIS_INPUT"));
        assertThat(countFor("ai_usage_quota", userId)).isZero();
    }

    @Test
    void deletingASavedResumeKeepsEarlierHistoryDetail() throws Exception {
        String resumeId = saveText(session, "삭제 대상", RESUME_TEXT);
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

        mockMvc.perform(delete(PATH + "/" + resumeId).session(session))
                .andExpect(status().isNoContent());

        assertThat(countFor("saved_resume", userId)).isZero();
        mockMvc.perform(get("/api/analysis-histories/" + historyId).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.input.resumeText").value(RESUME_TEXT));
    }

    private String saveText(MockHttpSession owner, String name, String text) throws Exception {
        var result = mockMvc.perform(post(PATH).session(owner).contentType(MediaType.APPLICATION_JSON)
                        .content(textBody(name, text)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.id").isString())
                .andReturn();
        return JsonPath.read(result.getResponse().getContentAsString(), "$.data.id");
    }

    private String textBody(String name, String text) {
        return "{\"name\":\"%s\",\"resumeText\":\"%s\"}".formatted(name, text);
    }

    private String analysisBody(String resumeId) {
        return """
                {"savedResumeId":"%s","jdText":"%s","options":{"jdMatch":false,"ats":true,"sentence":false}}
                """.formatted(resumeId, JD_TEXT);
    }

    private String createUser() {
        String id = UUID.randomUUID().toString();
        jdbc.update(
                "INSERT INTO app_user (user_id, provider, provider_subject, email, display_name, created_at, updated_at) "
                        + "VALUES (?, 'google', ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
                id, "subject-" + id, id + "@example.com", "Test User"
        );
        return id;
    }

    private static MockHttpSession sessionFor(String userId) {
        var session = new MockHttpSession();
        session.setAttribute(GoogleAuthService.SESSION_USER_ID, userId);
        return session;
    }

    private int countFor(String table, String owner) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM " + table + " WHERE user_id = ?", Integer.class, owner);
    }
}
