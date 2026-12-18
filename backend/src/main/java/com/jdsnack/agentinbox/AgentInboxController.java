package com.jdsnack.agentinbox;

import com.jdsnack.auth.GoogleAuthService;
import com.jdsnack.common.ApiResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * AI 에이전트 추천함 API.
 *
 * <p>목록·상세·가져오기·삭제·여러 건 처리·키 관리는 로그인 세션이 필요하고, 공고 인입만 에이전트 연결 키
 * ({@value #AGENT_KEY_HEADER})로 인증한다. 인입 키는 사용자 한 명에게 귀속되므로 다른 사용자의
 * 추천함에 쓸 수 없다.
 */
@RestController
public class AgentInboxController {

    static final String AGENT_KEY_HEADER = "X-Agent-Key";

    private final AgentJobPostingService postingService;
    private final AgentInboxKeyService keyService;

    public AgentInboxController(AgentJobPostingService postingService, AgentInboxKeyService keyService) {
        this.postingService = postingService;
        this.keyService = keyService;
    }

    @PostMapping("/api/agent-inbox/postings")
    public ResponseEntity<ApiResponse<AgentInboxIngestResponse>> ingest(
            @RequestHeader(name = AGENT_KEY_HEADER, required = false) String agentKey,
            @RequestBody(required = false) AgentJobPostingIngestRequest request
    ) {
        String userId = keyService.verify(agentKey);
        AgentInboxIngestResponse result = postingService.ingest(userId, request);
        HttpStatus status = result.duplicate() ? HttpStatus.OK : HttpStatus.CREATED;

        return ResponseEntity.status(status).body(ApiResponse.success(result));
    }

    @GetMapping("/api/agent-inbox/postings")
    public ApiResponse<AgentPostingPage> list(
            @RequestParam(name = "status", required = false) String status,
            @RequestParam(name = "q", required = false) String q,
            @RequestParam(name = "cursor", required = false) String cursor,
            @RequestParam(name = "limit", required = false) String limit,
            HttpSession session
    ) {
        return ApiResponse.success(postingService.list(userId(session), status, q, cursor, limit));
    }

    @GetMapping("/api/agent-inbox/postings/{postingId}")
    public ApiResponse<AgentJobPostingResponse> detail(@PathVariable String postingId, HttpSession session) {
        return ApiResponse.success(AgentJobPostingResponse.from(postingService.detail(userId(session), postingId)));
    }

    @PostMapping("/api/agent-inbox/postings/{postingId}/import")
    public ApiResponse<AgentJobPostingResponse> importPosting(
            @PathVariable String postingId,
            HttpSession session
    ) {
        return ApiResponse.success(AgentJobPostingResponse.from(
                postingService.markImported(userId(session), postingId)
        ));
    }

    @PostMapping("/api/agent-inbox/postings/bulk-import")
    public ApiResponse<AgentPostingBulkResult> importPostings(
            @RequestBody(required = false) AgentPostingBulkRequest request,
            HttpSession session
    ) {
        return ApiResponse.success(postingService.markImportedAll(userId(session), request));
    }

    @PostMapping("/api/agent-inbox/postings/bulk-delete")
    public ApiResponse<AgentPostingBulkResult> deletePostings(
            @RequestBody(required = false) AgentPostingBulkRequest request,
            HttpSession session
    ) {
        return ApiResponse.success(postingService.deleteAll(userId(session), request));
    }

    @PostMapping("/api/agent-inbox/postings/purge-expired")
    public ApiResponse<AgentPostingBulkResult> purgeExpired(HttpSession session) {
        return ApiResponse.success(postingService.deleteExpired(userId(session)));
    }

    @DeleteMapping("/api/agent-inbox/postings/{postingId}")
    public ResponseEntity<Void> delete(@PathVariable String postingId, HttpSession session) {
        postingService.delete(userId(session), postingId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/api/agent-inbox/key")
    public ApiResponse<AgentInboxKeyStatusResponse> keyStatus(HttpSession session) {
        return ApiResponse.success(keyService.status(userId(session)));
    }

    @PostMapping("/api/agent-inbox/key")
    public ResponseEntity<ApiResponse<AgentInboxKeyCreateResponse>> issueKey(HttpSession session) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success(keyService.issue(userId(session))));
    }

    @DeleteMapping("/api/agent-inbox/key")
    public ResponseEntity<Void> revokeKey(HttpSession session) {
        keyService.revoke(userId(session));
        return ResponseEntity.noContent().build();
    }

    private String userId(HttpSession session) {
        return (String) session.getAttribute(GoogleAuthService.SESSION_USER_ID);
    }
}
