package com.jdsnack.agentinbox;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
import java.util.Optional;

@Service
public class AgentJobPostingService {

    private static final int MAX_AGENT_NAME_LENGTH = 64;
    private static final int MAX_TITLE_LENGTH = 300;
    private static final int MAX_COMPANY_NAME_LENGTH = 200;
    private static final int MAX_SOURCE_URL_LENGTH = 512;
    private static final int MAX_DEADLINE_LENGTH = 64;
    private static final int MAX_DESCRIPTION_LENGTH = 5_000;

    private final AgentJobPostingRepository repository;

    public AgentJobPostingService(AgentJobPostingRepository repository) {
        this.repository = repository;
    }

    /** 로그인한 사용자의 추천함 목록. 최신 수신 순서이며 다른 사용자의 공고는 포함하지 않는다. */
    public List<AgentJobPosting> list(String userId) {
        return repository.findAllByUserId(userId);
    }

    /**
     * 에이전트가 보낸 공고를 저장한다. 사용자·공고 주소가 같으면 새 행을 만들지 않고 최신 내용으로
     * 갱신해 재전송이 목록을 늘리지 않게 한다.
     */
    public AgentInboxIngestResponse ingest(String userId, AgentJobPostingIngestRequest request) {
        AgentJobPostingDraft draft = toDraft(request);

        Optional<AgentJobPosting> existing = repository.findByUserIdAndSourceUrl(userId, draft.sourceUrl());
        if (existing.isPresent()) {
            return new AgentInboxIngestResponse(true, AgentJobPostingResponse.from(repository.refresh(existing.get(), draft)));
        }

        try {
            return new AgentInboxIngestResponse(false, AgentJobPostingResponse.from(repository.insert(userId, draft)));
        } catch (DuplicateKeyException exception) {
            AgentJobPosting concurrent = repository.findByUserIdAndSourceUrl(userId, draft.sourceUrl())
                    .orElseThrow(() -> exception);
            return new AgentInboxIngestResponse(true, AgentJobPostingResponse.from(repository.refresh(concurrent, draft)));
        }
    }

    /** 추천함의 공고를 `가져감`으로 표시한다. 이미 가져간 공고를 다시 요청해도 같은 결과를 준다. */
    public AgentJobPosting markImported(String userId, String postingId) {
        return repository.markImported(postingId, userId)
                .orElseThrow(() -> new ApiException(ErrorCode.AGENT_POSTING_NOT_FOUND));
    }

    public void delete(String userId, String postingId) {
        if (!repository.deleteByIdAndUserId(postingId, userId)) {
            throw new ApiException(ErrorCode.AGENT_POSTING_NOT_FOUND);
        }
    }

    private AgentJobPostingDraft toDraft(AgentJobPostingIngestRequest request) {
        if (request == null) {
            throw new ApiException(ErrorCode.INVALID_AGENT_POSTING);
        }
        String title = trimToNull(request.title());
        String sourceUrl = trimToNull(request.sourceUrl());
        if (title == null || sourceUrl == null) {
            throw new ApiException(ErrorCode.INVALID_AGENT_POSTING);
        }
        if (title.length() > MAX_TITLE_LENGTH || !isHttpUrl(sourceUrl)) {
            throw new ApiException(ErrorCode.INVALID_AGENT_POSTING);
        }

        String agentName = trimToNull(request.agentName());
        String companyName = trimToNull(request.companyName());
        String deadline = trimToNull(request.deadline());
        String description = trimToNull(request.description());

        if (exceeds(agentName, MAX_AGENT_NAME_LENGTH)
                || exceeds(companyName, MAX_COMPANY_NAME_LENGTH)
                || exceeds(deadline, MAX_DEADLINE_LENGTH)
                || exceeds(description, MAX_DESCRIPTION_LENGTH)) {
            throw new ApiException(ErrorCode.INVALID_AGENT_POSTING);
        }

        return new AgentJobPostingDraft(
                agentName,
                title,
                companyName,
                sourceUrl,
                deadline,
                description
        );
    }

    /**
     * 저장만 하는 주소라도 http(s) 형식과 호스트가 있어야 목록에서 원본 공고로 열 수 있다.
     * 사용자 정보({@code user:pass@})가 붙은 주소는 받지 않는다.
     */
    private boolean isHttpUrl(String value) {
        if (value.length() > MAX_SOURCE_URL_LENGTH) {
            return false;
        }
        try {
            URI uri = new URI(value);
            String scheme = uri.getScheme();
            if (scheme == null || !(scheme.equalsIgnoreCase("http") || scheme.equalsIgnoreCase("https"))) {
                return false;
            }
            return uri.getHost() != null && !uri.getHost().isBlank() && uri.getUserInfo() == null;
        } catch (URISyntaxException exception) {
            return false;
        }
    }

    private boolean exceeds(String value, int maxLength) {
        return value != null && value.length() > maxLength;
    }

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
