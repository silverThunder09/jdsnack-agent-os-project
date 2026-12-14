package com.jdsnack.agentinbox;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.auth.GoogleAuthService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class AgentInboxControllerTest {

    private static final String POSTINGS_PATH = "/api/agent-inbox/postings";
    private static final String KEY_PATH = "/api/agent-inbox/key";
    private static final String AGENT_KEY_HEADER = "X-Agent-Key";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void unauthenticatedRequestCannotReadOrChangeInbox() throws Exception {
        for (String path : new String[]{POSTINGS_PATH, KEY_PATH, POSTINGS_PATH + "/posting-1/import"}) {
            mockMvc.perform(get(path))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_REQUIRED"));
        }

        mockMvc.perform(post(POSTINGS_PATH + "/posting-1/import"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_REQUIRED"));
        mockMvc.perform(delete(POSTINGS_PATH + "/posting-1"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_REQUIRED"));
        mockMvc.perform(delete(KEY_PATH))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_REQUIRED"));
    }

    @Test
    void ingestWithoutKeyIsRejectedBeforeTouchingInbox() throws Exception {
        mockMvc.perform(post(POSTINGS_PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(posting("백엔드 신입", "https://example.com/jobs/1"))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AGENT_INBOX_KEY_REQUIRED"));

        mockMvc.perform(post(POSTINGS_PATH)
                        .header(AGENT_KEY_HEADER, "jds_invalid-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(posting("백엔드 신입", "https://example.com/jobs/1"))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AGENT_INBOX_KEY_INVALID"));
    }

    @Test
    void issuedKeyIsReturnedOnceAndStoredAsHash() throws Exception {
        String userId = createUser();
        MockHttpSession session = session(userId);

        mockMvc.perform(get(KEY_PATH).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasKey").value(false));

        String body = mockMvc.perform(post(KEY_PATH).session(session))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.key").isNotEmpty())
                .andExpect(jsonPath("$.data.prefix").isNotEmpty())
                .andReturn().getResponse().getContentAsString();
        String rawKey = objectMapper.readTree(body).path("data").path("key").asText();
        String prefix = objectMapper.readTree(body).path("data").path("prefix").asText();

        assertThat(rawKey).startsWith(AgentInboxKeyService.KEY_PREFIX_MARKER);
        assertThat(prefix).isEqualTo(rawKey.substring(0, 12));
        assertThat(jdbcTemplate.queryForObject(
                "SELECT key_hash FROM agent_inbox_key WHERE user_id = ?", String.class, userId
        )).hasSize(64).isNotEqualTo(rawKey);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM agent_inbox_key WHERE user_id = ? AND key_hash = ?", Integer.class, userId, rawKey
        )).isZero();

        mockMvc.perform(get(KEY_PATH).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasKey").value(true))
                .andExpect(jsonPath("$.data.prefix").value(prefix));
    }

    @Test
    void ingestStoresPostingAndListsNewestFirst() throws Exception {
        String userId = createUser();
        String key = issueKey(userId);
        MockHttpSession session = session(userId);

        mockMvc.perform(post(POSTINGS_PATH)
                        .header(AGENT_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(posting("첫 번째 공고", "https://example.com/jobs/1"))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.duplicate").value(false))
                .andExpect(jsonPath("$.data.posting.title").value("첫 번째 공고"))
                .andExpect(jsonPath("$.data.posting.status").value("NEW"));
        mockMvc.perform(post(POSTINGS_PATH)
                        .header(AGENT_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(posting("두 번째 공고", "https://example.com/jobs/2"))))
                .andExpect(status().isCreated());

        String body = mockMvc.perform(get(POSTINGS_PATH).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2))
                .andReturn().getResponse().getContentAsString();
        JsonNode postings = objectMapper.readTree(body).path("data");

        assertThat(postings.get(0).path("createdAt").asText())
                .isGreaterThanOrEqualTo(postings.get(1).path("createdAt").asText());
    }

    @Test
    void sameUserAndSourceUrlIsKeptOnce() throws Exception {
        String userId = createUser();
        String key = issueKey(userId);
        MockHttpSession session = session(userId);
        String url = "https://example.com/jobs/duplicate";

        mockMvc.perform(post(POSTINGS_PATH).header(AGENT_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(posting("처음 제목", url))))
                .andExpect(status().isCreated());
        mockMvc.perform(post(POSTINGS_PATH).header(AGENT_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(posting("고친 제목", url))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.duplicate").value(true))
                .andExpect(jsonPath("$.data.posting.title").value("고친 제목"));

        Map<String, Object> sparse = new HashMap<>();
        sparse.put("title", "제목만 다시 보냄");
        sparse.put("sourceUrl", url);
        mockMvc.perform(post(POSTINGS_PATH).header(AGENT_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(sparse)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.duplicate").value(true))
                .andExpect(jsonPath("$.data.posting.companyName").value("JDSnack"))
                .andExpect(jsonPath("$.data.posting.deadline").value("2026-12-31"));

        mockMvc.perform(get(POSTINGS_PATH).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].title").value("제목만 다시 보냄"))
                .andExpect(jsonPath("$.data[0].companyName").value("JDSnack"));
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM agent_job_posting WHERE user_id = ?", Integer.class, userId
        )).isEqualTo(1);
    }

    @Test
    void ingestRejectsInvalidPosting() throws Exception {
        String key = issueKey(createUser());

        assertIngestRejected(key, posting(null, "https://example.com/jobs/1"));
        assertIngestRejected(key, posting("   ", "https://example.com/jobs/1"));
        assertIngestRejected(key, posting("제목", null));
        assertIngestRejected(key, posting("제목", "ftp://example.com/jobs/1"));
        assertIngestRejected(key, posting("제목", "/jobs/1"));
        assertIngestRejected(key, posting("제목", "https://user:pass@example.com/jobs/1"));
        assertIngestRejected(key, posting("가".repeat(301), "https://example.com/jobs/1"));

        Map<String, Object> longDescription = posting("제목", "https://example.com/jobs/1");
        longDescription.put("description", "가".repeat(5_001));
        assertIngestRejected(key, longDescription);
    }

    @Test
    void otherUserCannotSeeOrChangePostings() throws Exception {
        String ownerId = createUser();
        String otherId = createUser();
        String key = issueKey(ownerId);

        String body = mockMvc.perform(post(POSTINGS_PATH).header(AGENT_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(posting("내 공고", "https://example.com/jobs/mine"))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String postingId = objectMapper.readTree(body).path("data").path("posting").path("id").asText();

        MockHttpSession otherSession = session(otherId);
        mockMvc.perform(get(POSTINGS_PATH).session(otherSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(0));
        mockMvc.perform(post(POSTINGS_PATH + "/" + postingId + "/import").session(otherSession))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("AGENT_POSTING_NOT_FOUND"));
        mockMvc.perform(delete(POSTINGS_PATH + "/" + postingId).session(otherSession))
                .andExpect(status().isNotFound());
        mockMvc.perform(get(POSTINGS_PATH).session(session(ownerId)))
                .andExpect(jsonPath("$.data.length()").value(1));
    }

    @Test
    void importMarksPostingAndRepeatsIdempotently() throws Exception {
        String userId = createUser();
        String postingId = ingest(userId, "가져갈 공고", "https://example.com/jobs/import");
        MockHttpSession session = session(userId);

        mockMvc.perform(post(POSTINGS_PATH + "/" + postingId + "/import").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("IMPORTED"))
                .andExpect(jsonPath("$.data.importedAt").isNotEmpty());
        String importedAt = jdbcTemplate.queryForObject(
                "SELECT imported_at FROM agent_job_posting WHERE posting_id = ?", java.sql.Timestamp.class, postingId
        ).toInstant().toString();

        mockMvc.perform(post(POSTINGS_PATH + "/" + postingId + "/import").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("IMPORTED"));
        assertThat(jdbcTemplate.queryForObject(
                "SELECT imported_at FROM agent_job_posting WHERE posting_id = ?", java.sql.Timestamp.class, postingId
        ).toInstant().toString()).isEqualTo(importedAt);
    }

    @Test
    void duplicateIngestKeepsImportedState() throws Exception {
        String userId = createUser();
        String postingId = ingest(userId, "가져간 공고", "https://example.com/jobs/imported");
        mockMvc.perform(post(POSTINGS_PATH + "/" + postingId + "/import").session(session(userId)))
                .andExpect(status().isOk());

        String key = issueKey(userId);
        mockMvc.perform(post(POSTINGS_PATH).header(AGENT_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(posting("가져간 공고", "https://example.com/jobs/imported"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.duplicate").value(true))
                .andExpect(jsonPath("$.data.posting.status").value("IMPORTED"));
    }

    @Test
    void deleteRemovesOnlyOwnPosting() throws Exception {
        String userId = createUser();
        String postingId = ingest(userId, "지울 공고", "https://example.com/jobs/delete");
        MockHttpSession session = session(userId);

        mockMvc.perform(delete(POSTINGS_PATH + "/" + postingId).session(session))
                .andExpect(status().isNoContent());
        mockMvc.perform(get(POSTINGS_PATH).session(session))
                .andExpect(jsonPath("$.data.length()").value(0));
        mockMvc.perform(delete(POSTINGS_PATH + "/" + postingId).session(session))
                .andExpect(status().isNotFound());
    }

    @Test
    void reissuedOrRevokedKeyStopsIngest() throws Exception {
        String userId = createUser();
        String firstKey = issueKey(userId);
        String secondKey = issueKey(userId);

        mockMvc.perform(post(POSTINGS_PATH).header(AGENT_KEY_HEADER, firstKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(posting("재발급 전", "https://example.com/jobs/old-key"))))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post(POSTINGS_PATH).header(AGENT_KEY_HEADER, secondKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(posting("재발급 후", "https://example.com/jobs/new-key"))))
                .andExpect(status().isCreated());
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM agent_inbox_key WHERE user_id = ? AND revoked_at IS NULL", Integer.class, userId
        )).isEqualTo(1);

        mockMvc.perform(delete(KEY_PATH).session(session(userId)))
                .andExpect(status().isNoContent());
        mockMvc.perform(post(POSTINGS_PATH).header(AGENT_KEY_HEADER, secondKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(posting("연결 해제 후", "https://example.com/jobs/revoked"))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AGENT_INBOX_KEY_INVALID"));
        mockMvc.perform(get(KEY_PATH).session(session(userId)))
                .andExpect(jsonPath("$.data.hasKey").value(false));
    }

    @Test
    void ingestFillsDefaultAgentNameAndRecordsLastUse() throws Exception {
        String userId = createUser();
        String key = issueKey(userId);

        mockMvc.perform(post(POSTINGS_PATH).header(AGENT_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(posting("기본 이름", "https://example.com/jobs/default"))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.posting.agentName").value(AgentJobPostingDraft.DEFAULT_AGENT_NAME))
                .andExpect(jsonPath("$.data.posting.companyName").value("JDSnack"));

        assertThat(jdbcTemplate.queryForObject(
                "SELECT last_used_at FROM agent_inbox_key WHERE user_id = ? AND revoked_at IS NULL",
                java.sql.Timestamp.class,
                userId
        )).isNotNull();
    }

    private void assertIngestRejected(String key, Map<String, Object> body) throws Exception {
        mockMvc.perform(post(POSTINGS_PATH)
                        .header(AGENT_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(body)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_AGENT_POSTING"));
    }

    private String ingest(String userId, String title, String sourceUrl) throws Exception {
        String key = issueKey(userId);
        String body = mockMvc.perform(post(POSTINGS_PATH).header(AGENT_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(posting(title, sourceUrl))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();

        return objectMapper.readTree(body).path("data").path("posting").path("id").asText();
    }

    private String issueKey(String userId) throws Exception {
        String body = mockMvc.perform(post(KEY_PATH).session(session(userId)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();

        return objectMapper.readTree(body).path("data").path("key").asText();
    }

    private Map<String, Object> posting(String title, String sourceUrl) {
        Map<String, Object> body = new HashMap<>();
        body.put("title", title);
        body.put("companyName", "JDSnack");
        body.put("sourceUrl", sourceUrl);
        body.put("deadline", "2026-12-31");
        body.put("description", "Spring Boot 기반 API 개발");
        return body;
    }

    private String json(Map<String, Object> body) throws Exception {
        return objectMapper.writeValueAsString(body);
    }

    private MockHttpSession session(String userId) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(GoogleAuthService.SESSION_USER_ID, userId);
        return session;
    }

    private String createUser() {
        String id = UUID.randomUUID().toString();
        jdbcTemplate.update(
                "INSERT INTO app_user (user_id, provider, provider_subject, email, display_name, created_at, updated_at) "
                        + "VALUES (?, 'google', ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
                id,
                "subject-" + id,
                id + "@example.com",
                "에이전트 추천함 테스트"
        );
        return id;
    }
}
