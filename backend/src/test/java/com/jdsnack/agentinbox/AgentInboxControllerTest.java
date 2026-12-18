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

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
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

    @Autowired
    private AgentJobPostingService postingService;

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
                .andExpect(jsonPath("$.data.items.length()").value(2))
                .andReturn().getResponse().getContentAsString();
        JsonNode postings = objectMapper.readTree(body).path("data").path("items");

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
                .andExpect(jsonPath("$.data.items.length()").value(1))
                .andExpect(jsonPath("$.data.items[0].title").value("제목만 다시 보냄"))
                .andExpect(jsonPath("$.data.items[0].companyName").value("JDSnack"));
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
                .andExpect(jsonPath("$.data.items.length()").value(0));
        mockMvc.perform(post(POSTINGS_PATH + "/" + postingId + "/import").session(otherSession))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("AGENT_POSTING_NOT_FOUND"));
        mockMvc.perform(delete(POSTINGS_PATH + "/" + postingId).session(otherSession))
                .andExpect(status().isNotFound());
        mockMvc.perform(get(POSTINGS_PATH).session(session(ownerId)))
                .andExpect(jsonPath("$.data.items.length()").value(1));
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
                .andExpect(jsonPath("$.data.items.length()").value(0));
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

    /**
     * AC-01 / TC-01: 공고 100건이 쌓인 사용자의 목록 첫 응답은 30건이고, 다음 커서로 나머지를 같은 순서로
     * 받는다. 목록 항목에는 description과 상세 항목이 없다.
     */
    @Test
    void listPagesHundredPostingsByThirtyWithoutDescription() throws Exception {
        String userId = createUser();
        for (int index = 1; index <= 100; index++) {
            postingService.ingest(userId, toRequest(request("공고 " + index, "https://example.com/jobs/page-" + index)));
        }
        MockHttpSession session = session(userId);

        List<JsonNode> collected = new ArrayList<>();
        String cursor = null;
        int pages = 0;
        do {
            String path = POSTINGS_PATH + (cursor == null ? "" : "?cursor=" + cursor);
            String body = mockMvc.perform(get(path).session(session))
                    .andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString();
            JsonNode data = objectMapper.readTree(body).path("data");
            JsonNode items = data.path("items");
            assertThat(items.size()).isLessThanOrEqualTo(30);
            assertThat(items.get(0).has("description")).isFalse();
            assertThat(items.get(0).has("duties")).isFalse();
            assertThat(items.get(0).has("requirements")).isFalse();
            assertThat(items.get(0).has("techStack")).isFalse();
            items.forEach(collected::add);
            cursor = data.path("nextCursor").isNull() ? null : data.path("nextCursor").asText();
            pages++;
        } while (cursor != null && pages < 10);

        assertThat(pages).isEqualTo(4);
        assertThat(collected).hasSize(100);
        assertThat(collected.stream().map(node -> node.path("id").asText()).distinct().count()).isEqualTo(100);
        assertNewestFirst(collected);
    }

    /**
     * AC-02 / TC-02: 상세 API는 구조화 필드를 그대로 돌려주고, 필드 없이 보낸 기존 형식 공고는
     * 설명 원문만 돌려준다.
     */
    @Test
    void detailReturnsStructuredFieldsAndFallsBackToDescription() throws Exception {
        String userId = createUser();
        MockHttpSession session = session(userId);

        Map<String, Object> structured = request("구조화 공고", "https://example.com/jobs/structured");
        structured.put("location", "서울 강남구");
        structured.put("career", "신입");
        structured.put("employmentType", "정규직");
        structured.put("duties", List.of("Spring Boot API 개발", "배포 자동화"));
        structured.put("requirements", List.of("Java 17 이해"));
        structured.put("preferred", List.of("Docker 경험"));
        structured.put("techStack", List.of("Java", "Spring Boot", "PostgreSQL"));
        String structuredId = postingService.ingest(userId, toRequest(structured)).posting().id();

        mockMvc.perform(get(POSTINGS_PATH + "/" + structuredId).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.location").value("서울 강남구"))
                .andExpect(jsonPath("$.data.career").value("신입"))
                .andExpect(jsonPath("$.data.employmentType").value("정규직"))
                .andExpect(jsonPath("$.data.duties.length()").value(2))
                .andExpect(jsonPath("$.data.duties[0]").value("Spring Boot API 개발"))
                .andExpect(jsonPath("$.data.requirements[0]").value("Java 17 이해"))
                .andExpect(jsonPath("$.data.preferred[0]").value("Docker 경험"))
                .andExpect(jsonPath("$.data.techStack.length()").value(3))
                .andExpect(jsonPath("$.data.hasStructuredDetails").value(true))
                .andExpect(jsonPath("$.data.description").value("Spring Boot 기반 API 개발"));

        String legacyId = ingest(userId, "기존 형식 공고", "https://example.com/jobs/legacy");
        mockMvc.perform(get(POSTINGS_PATH + "/" + legacyId).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.duties.length()").value(0))
                .andExpect(jsonPath("$.data.techStack.length()").value(0))
                .andExpect(jsonPath("$.data.hasStructuredDetails").value(false))
                .andExpect(jsonPath("$.data.description").value("Spring Boot 기반 API 개발"));
    }

    /**
     * AC-03 / TC-03: 날짜로 읽히는 마감일만 deadline_date를 채우고, `상시`나 빈 값은 비운다.
     * 연도가 없는 마감일은 그 공고를 받은 해로 채운다.
     */
    @Test
    void deadlineVariantsFillDeadlineDate() throws Exception {
        String userId = createUser();
        MockHttpSession session = session(userId);
        int thisYear = LocalDate.now(DeadlineParser.SERVICE_ZONE).getYear();

        assertDeadlineDate(userId, session, "iso", "2026-12-22", "2026-12-22");
        assertDeadlineDate(userId, session, "dotted", "2026.12.22", "2026-12-22");
        assertDeadlineDate(userId, session, "slash", "12/22", thisYear + "-12-22");
        assertDeadlineDate(userId, session, "always", "상시", null);
        assertDeadlineDate(userId, session, "blank", "  ", null);
    }

    /**
     * AC-04 / TC-04: 다른 사용자의 공고 id로 상세·일괄 처리를 요청하면 거부되고, 원래 사용자의 공고는
     * 그대로 남는다.
     */
    @Test
    void otherUserCannotReadDetailOrBulkChange() throws Exception {
        String ownerId = createUser();
        String otherId = createUser();
        String postingId = ingest(ownerId, "내 공고", "https://example.com/jobs/bulk-mine");
        MockHttpSession otherSession = session(otherId);

        mockMvc.perform(get(POSTINGS_PATH + "/" + postingId).session(otherSession))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("AGENT_POSTING_NOT_FOUND"));
        mockMvc.perform(post(POSTINGS_PATH + "/bulk-import").session(otherSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(Map.<String, Object>of("postingIds", List.of(postingId)))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("AGENT_POSTING_NOT_FOUND"));
        mockMvc.perform(post(POSTINGS_PATH + "/bulk-delete").session(otherSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(Map.<String, Object>of("postingIds", List.of(postingId)))))
                .andExpect(status().isNotFound());

        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM agent_job_posting WHERE posting_id = ?", String.class, postingId
        )).isEqualTo("NEW");
        mockMvc.perform(get(POSTINGS_PATH).session(session(ownerId)))
                .andExpect(jsonPath("$.data.items.length()").value(1));
    }

    /**
     * AC-05 / TC-05: 상태 필터·검색이 동작하고, 개수 요약은 필터와 관계없이 사용자 전체를 센다.
     */
    @Test
    void listFiltersByStatusAndSearchWithWholeInboxSummary() throws Exception {
        String userId = createUser();
        MockHttpSession session = session(userId);

        Map<String, Object> first = request("백엔드 신입", "https://example.com/jobs/filter-1");
        first.put("companyName", "토스");
        Map<String, Object> second = request("프론트엔드 신입", "https://example.com/jobs/filter-2");
        second.put("companyName", "당근");
        Map<String, Object> expired = request("지난 공고", "https://example.com/jobs/filter-3");
        expired.put("deadline", "2020-01-01");

        String firstId = postingService.ingest(userId, toRequest(first)).posting().id();
        postingService.ingest(userId, toRequest(second));
        String expiredId = postingService.ingest(userId, toRequest(expired)).posting().id();
        mockMvc.perform(post(POSTINGS_PATH + "/" + firstId + "/import").session(session))
                .andExpect(status().isOk());

        mockMvc.perform(get(POSTINGS_PATH + "?status=NEW").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items.length()").value(2))
                .andExpect(jsonPath("$.data.summary.total").value(3))
                .andExpect(jsonPath("$.data.summary.newCount").value(2))
                .andExpect(jsonPath("$.data.summary.importedCount").value(1))
                .andExpect(jsonPath("$.data.summary.expiredCount").value(1));
        mockMvc.perform(get(POSTINGS_PATH + "?status=IMPORTED").session(session))
                .andExpect(jsonPath("$.data.items.length()").value(1))
                .andExpect(jsonPath("$.data.items[0].id").value(firstId))
                .andExpect(jsonPath("$.data.summary.total").value(3));
        mockMvc.perform(get(POSTINGS_PATH + "?q=토스").session(session))
                .andExpect(jsonPath("$.data.items.length()").value(1))
                .andExpect(jsonPath("$.data.items[0].id").value(firstId));
        mockMvc.perform(get(POSTINGS_PATH + "?q=프론트").session(session))
                .andExpect(jsonPath("$.data.items.length()").value(1))
                .andExpect(jsonPath("$.data.items[0].title").value("프론트엔드 신입"));

        mockMvc.perform(post(POSTINGS_PATH + "/purge-expired").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.affected").value(1));
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM agent_job_posting WHERE posting_id = ?", Integer.class, expiredId
        )).isZero();
    }

    /**
     * AC-06 / TC-06: 고른 공고를 한 번에 분석함으로 옮기고 지운다. 이미 분석함인 공고는 가져간 시각을
     * 유지하며 다시 세지 않는다.
     */
    @Test
    void bulkActionsAffectOnlySelectedOwnPostings() throws Exception {
        String userId = createUser();
        MockHttpSession session = session(userId);
        String firstId = ingest(userId, "일괄 1", "https://example.com/jobs/bulk-1");
        String secondId = ingest(userId, "일괄 2", "https://example.com/jobs/bulk-2");
        String thirdId = ingest(userId, "일괄 3", "https://example.com/jobs/bulk-3");

        mockMvc.perform(post(POSTINGS_PATH + "/bulk-import").session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(Map.<String, Object>of("postingIds", List.of(firstId, secondId)))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.affected").value(2));
        mockMvc.perform(post(POSTINGS_PATH + "/bulk-import").session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(Map.<String, Object>of("postingIds", List.of(firstId)))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.affected").value(0));

        mockMvc.perform(post(POSTINGS_PATH + "/bulk-delete").session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(Map.<String, Object>of("postingIds", List.of(secondId, thirdId)))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.affected").value(2));

        mockMvc.perform(get(POSTINGS_PATH).session(session))
                .andExpect(jsonPath("$.data.items.length()").value(1))
                .andExpect(jsonPath("$.data.items[0].id").value(firstId))
                .andExpect(jsonPath("$.data.items[0].status").value("IMPORTED"));
    }

    /** AC-07 / TC-07: 목록 조건이 잘못되면 400 INVALID_AGENT_INBOX_QUERY로 거절한다. */
    @Test
    void invalidListQueryIsRejected() throws Exception {
        String userId = createUser();
        for (String query : new String[]{
                "?status=BOGUS",
                "?limit=0",
                "?limit=101",
                "?limit=abc",
                "?cursor=not-a-cursor",
                // Base64와 구분자는 맞지만 정렬 키가 시각이 아닌 값. 예전에는 DateTimeParseException이
                // catch를 빠져나가 500과 오류 로그가 남았다.
                "?cursor=" + cursorOf("hello|abc"),
                "?cursor=" + cursorOf("2026-12-01T00:00:00Z|"),
                "?cursor=" + cursorOf("2026-12-01T00:00:00Z"),
                "?cursor=" + cursorOf("|posting-1"),
                "?cursor=" + cursorOf("2026-12-01T00:00:00Z|posting-1").substring(0, 6),
                "?cursor=" + Base64.getUrlEncoder().withoutPadding().encodeToString("가|".getBytes(StandardCharsets.UTF_8))
        }) {
            mockMvc.perform(get(POSTINGS_PATH + query).session(session(userId)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("INVALID_AGENT_INBOX_QUERY"));
        }
    }

    /** AC-07: 커서가 비어 있으면 첫 페이지로 본다(값이 없다는 뜻이므로 400이 아니다). */
    @Test
    void blankCursorReadsTheFirstPage() throws Exception {
        String userId = createUser();
        postingService.ingest(userId, toRequest(request("커서 없음", "https://example.com/jobs/blank-cursor")));

        mockMvc.perform(get(POSTINGS_PATH + "?cursor=").session(session(userId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items.length()").value(1))
                .andExpect(jsonPath("$.data.nextCursor").value(org.hamcrest.Matchers.nullValue()));
    }

    private static String cursorOf(String raw) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(raw.getBytes(StandardCharsets.UTF_8));
    }

    /** AC-08 / TC-08: 상세 항목도 항목 수·길이 상한을 넘으면 인입을 거절한다. */
    @Test
    void ingestRejectsTooManyOrTooLongDetailItems() throws Exception {
        String key = issueKey(createUser());

        Map<String, Object> tooMany = posting("제목", "https://example.com/jobs/detail-many");
        tooMany.put("duties", java.util.Collections.nCopies(31, "업무"));
        assertIngestRejected(key, tooMany);

        Map<String, Object> tooLong = posting("제목", "https://example.com/jobs/detail-long");
        tooLong.put("techStack", List.of("가".repeat(101)));
        assertIngestRejected(key, tooLong);

        Map<String, Object> tooLongCareer = posting("제목", "https://example.com/jobs/career-long");
        tooLongCareer.put("career", "가".repeat(201));
        assertIngestRejected(key, tooLongCareer);
    }

    /** AC-09 / TC-09: 기존 에이전트(피클) 요청 형식은 새 필드 없이도 201·200으로 그대로 처리된다. */
    @Test
    void legacyAgentRequestFormatKeepsWorking() throws Exception {
        String userId = createUser();
        String key = issueKey(userId);
        Map<String, Object> legacy = new HashMap<>();
        legacy.put("agentName", "피클");
        legacy.put("title", "레거시 요청 공고");
        legacy.put("companyName", "JDSnack");
        legacy.put("sourceUrl", "https://example.com/jobs/legacy-format");
        legacy.put("deadline", "상시");
        legacy.put("description", "설명만 있는 기존 형식");

        mockMvc.perform(post(POSTINGS_PATH).header(AGENT_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(legacy)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.posting.deadlineDate").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.data.posting.duties.length()").value(0));
        mockMvc.perform(post(POSTINGS_PATH).header(AGENT_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(legacy)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.duplicate").value(true));
    }

    private void assertDeadlineDate(
            String userId, MockHttpSession session, String slug, String deadline, String expected
    ) throws Exception {
        Map<String, Object> body = request("마감 " + slug, "https://example.com/jobs/deadline-" + slug);
        body.put("deadline", deadline);
        String postingId = postingService.ingest(userId, toRequest(body)).posting().id();

        var request = get(POSTINGS_PATH + "/" + postingId).session(session);
        var result = mockMvc.perform(request).andExpect(status().isOk());
        if (expected == null) {
            result.andExpect(jsonPath("$.data.deadlineDate").value(org.hamcrest.Matchers.nullValue()));
        } else {
            result.andExpect(jsonPath("$.data.deadlineDate").value(expected));
        }
    }

    private void assertNewestFirst(List<JsonNode> items) {
        for (int index = 1; index < items.size(); index++) {
            Instant previous = Instant.parse(items.get(index - 1).path("createdAt").asText());
            Instant current = Instant.parse(items.get(index).path("createdAt").asText());
            assertThat(current.isAfter(previous)).isFalse();
            if (current.equals(previous)) {
                assertThat(items.get(index).path("id").asText())
                        .isLessThan(items.get(index - 1).path("id").asText());
            }
        }
    }

    /** 새 필드 없이 보내는 기존 에이전트 요청 본문. */
    private Map<String, Object> request(String title, String sourceUrl) {
        Map<String, Object> body = new HashMap<>();
        body.put("title", title);
        body.put("companyName", "JDSnack");
        body.put("sourceUrl", sourceUrl);
        body.put("deadline", "2026-12-31");
        body.put("description", "Spring Boot 기반 API 개발");
        return body;
    }

    @SuppressWarnings("unchecked")
    private AgentJobPostingIngestRequest toRequest(Map<String, Object> body) {
        return new AgentJobPostingIngestRequest(
                (String) body.get("agentName"),
                (String) body.get("title"),
                (String) body.get("companyName"),
                (String) body.get("sourceUrl"),
                (String) body.get("deadline"),
                (String) body.get("description"),
                (String) body.get("location"),
                (String) body.get("career"),
                (String) body.get("employmentType"),
                (List<String>) body.getOrDefault("duties", List.of()),
                (List<String>) body.getOrDefault("requirements", List.of()),
                (List<String>) body.getOrDefault("preferred", List.of()),
                (List<String>) body.getOrDefault("techStack", List.of())
        );
    }
}
