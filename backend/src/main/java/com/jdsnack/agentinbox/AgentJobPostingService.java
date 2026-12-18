package com.jdsnack.agentinbox;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URISyntaxException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

@Service
public class AgentJobPostingService {

    private static final int MAX_AGENT_NAME_LENGTH = 64;
    private static final int MAX_TITLE_LENGTH = 300;
    private static final int MAX_COMPANY_NAME_LENGTH = 200;
    private static final int MAX_SOURCE_URL_LENGTH = 512;
    private static final int MAX_DEADLINE_LENGTH = 64;
    private static final int MAX_DESCRIPTION_LENGTH = 5_000;
    private static final int MAX_LOCATION_LENGTH = 200;
    private static final int MAX_CAREER_LENGTH = 200;
    private static final int MAX_EMPLOYMENT_TYPE_LENGTH = 100;
    private static final int MAX_DETAIL_ITEMS = 30;
    private static final int MAX_TECH_STACK_ITEMS = 50;
    private static final int MAX_DETAIL_ITEM_LENGTH = 500;
    private static final int MAX_TECH_STACK_ITEM_LENGTH = 100;
    private static final int MAX_SEARCH_LENGTH = 100;
    private static final int MAX_BULK_SIZE = 100;

    /** 목록 기본 페이지 크기. 화면은 30건씩 이어서 불러온다. */
    static final int DEFAULT_PAGE_SIZE = 30;
    static final int MAX_PAGE_SIZE = 100;

    private final AgentJobPostingRepository repository;

    public AgentJobPostingService(AgentJobPostingRepository repository) {
        this.repository = repository;
    }

    /**
     * 로그인한 사용자의 추천함 목록 한 페이지. 최신 수신 순(`created_at DESC, posting_id DESC`)이며
     * 다른 사용자의 공고는 포함하지 않는다.
     */
    public AgentPostingPage list(String userId, String status, String q, String cursor, String limit) {
        AgentPostingListQuery query = new AgentPostingListQuery(
                parseStatus(status),
                parseSearch(q),
                AgentPostingCursor.decode(cursor),
                parseLimit(limit)
        );

        List<AgentJobPosting> fetched = repository.findPage(userId, query, query.limit() + 1);
        boolean hasMore = fetched.size() > query.limit();
        List<AgentJobPosting> page = hasMore ? fetched.subList(0, query.limit()) : fetched;

        String nextCursor = null;
        if (hasMore && !page.isEmpty()) {
            AgentJobPosting last = page.get(page.size() - 1);
            nextCursor = new AgentPostingCursor(last.createdAt(), last.id()).encode();
        }

        return new AgentPostingPage(
                page.stream().map(AgentJobPostingListItem::from).toList(),
                nextCursor,
                repository.summarize(userId, today())
        );
    }

    /** 공고 한 건의 전체 값. 다른 사용자의 공고는 404로 숨긴다. */
    public AgentJobPosting detail(String userId, String postingId) {
        return repository.findByIdAndUserId(postingId, userId)
                .orElseThrow(() -> new ApiException(ErrorCode.AGENT_POSTING_NOT_FOUND));
    }

    /**
     * 에이전트가 보낸 공고를 저장한다. 사용자·공고 주소가 같으면 새 행을 만들지 않고 최신 내용으로
     * 갱신해 재전송이 목록을 늘리지 않게 한다.
     */
    public AgentInboxIngestResponse ingest(String userId, AgentJobPostingIngestRequest request) {
        AgentJobPostingDraft draft = toDraft(request);

        Optional<AgentJobPosting> existing = repository.findByUserIdAndSourceUrl(userId, draft.sourceUrl());
        if (existing.isPresent()) {
            return new AgentInboxIngestResponse(true, AgentJobPostingResponse.from(repository.update(existing.get(), merge(existing.get(), draft))));
        }

        try {
            return new AgentInboxIngestResponse(false, AgentJobPostingResponse.from(repository.insert(userId, draft)));
        } catch (DuplicateKeyException exception) {
            AgentJobPosting concurrent = repository.findByUserIdAndSourceUrl(userId, draft.sourceUrl())
                    .orElseThrow(() -> exception);
            return new AgentInboxIngestResponse(true, AgentJobPostingResponse.from(repository.update(concurrent, merge(concurrent, draft))));
        }
    }

    /** 추천함의 공고를 `가져감`으로 표시한다. 이미 가져간 공고를 다시 요청해도 같은 결과를 준다. */
    public AgentJobPosting markImported(String userId, String postingId) {
        return repository.markImported(postingId, userId)
                .orElseThrow(() -> new ApiException(ErrorCode.AGENT_POSTING_NOT_FOUND));
    }

    /** 고른 공고를 한 번에 `분석함`으로 옮긴다. 다른 사용자의 공고가 섞이면 아무것도 바꾸지 않고 거절한다. */
    public AgentPostingBulkResult markImportedAll(String userId, AgentPostingBulkRequest request) {
        List<String> postingIds = requireOwnedIds(userId, request);
        return new AgentPostingBulkResult(repository.markImportedAll(postingIds, userId));
    }

    public void delete(String userId, String postingId) {
        if (!repository.deleteByIdAndUserId(postingId, userId)) {
            throw new ApiException(ErrorCode.AGENT_POSTING_NOT_FOUND);
        }
    }

    /** 고른 공고를 한 번에 지운다. 다른 사용자의 공고가 섞이면 아무것도 지우지 않고 거절한다. */
    public AgentPostingBulkResult deleteAll(String userId, AgentPostingBulkRequest request) {
        List<String> postingIds = requireOwnedIds(userId, request);
        return new AgentPostingBulkResult(repository.deleteAllByIds(postingIds, userId));
    }

    /** 마감일이 지난 내 공고를 한 번에 지운다. 마감일을 읽지 못한 공고는 남긴다. */
    public AgentPostingBulkResult deleteExpired(String userId) {
        return new AgentPostingBulkResult(repository.deleteExpired(userId, today()));
    }

    private List<String> requireOwnedIds(String userId, AgentPostingBulkRequest request) {
        if (request == null || request.postingIds() == null) {
            throw new ApiException(ErrorCode.INVALID_AGENT_INBOX_QUERY);
        }
        LinkedHashSet<String> unique = new LinkedHashSet<>();
        for (String raw : request.postingIds()) {
            String id = trimToNull(raw);
            if (id == null || id.length() > 64) {
                throw new ApiException(ErrorCode.INVALID_AGENT_INBOX_QUERY);
            }
            unique.add(id);
        }
        List<String> postingIds = new ArrayList<>(unique);
        if (postingIds.isEmpty() || postingIds.size() > MAX_BULK_SIZE) {
            throw new ApiException(ErrorCode.INVALID_AGENT_INBOX_QUERY);
        }
        if (repository.countOwned(postingIds, userId) != postingIds.size()) {
            throw new ApiException(ErrorCode.AGENT_POSTING_NOT_FOUND);
        }
        return postingIds;
    }

    private AgentJobPostingStatus parseStatus(String status) {
        String value = trimToNull(status);
        if (value == null) {
            return null;
        }
        try {
            return AgentJobPostingStatus.valueOf(value.toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException exception) {
            throw new ApiException(ErrorCode.INVALID_AGENT_INBOX_QUERY);
        }
    }

    private String parseSearch(String q) {
        String value = trimToNull(q);
        if (value == null) {
            return null;
        }
        if (value.length() > MAX_SEARCH_LENGTH) {
            throw new ApiException(ErrorCode.INVALID_AGENT_INBOX_QUERY);
        }
        return value;
    }

    private int parseLimit(String limit) {
        String value = trimToNull(limit);
        if (value == null) {
            return DEFAULT_PAGE_SIZE;
        }
        int parsed;
        try {
            parsed = Integer.parseInt(value);
        } catch (NumberFormatException exception) {
            throw new ApiException(ErrorCode.INVALID_AGENT_INBOX_QUERY);
        }
        if (parsed < 1 || parsed > MAX_PAGE_SIZE) {
            throw new ApiException(ErrorCode.INVALID_AGENT_INBOX_QUERY);
        }
        return parsed;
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
        String location = trimToNull(request.location());
        String career = trimToNull(request.career());
        String employmentType = trimToNull(request.employmentType());

        if (exceeds(agentName, MAX_AGENT_NAME_LENGTH)
                || exceeds(companyName, MAX_COMPANY_NAME_LENGTH)
                || exceeds(deadline, MAX_DEADLINE_LENGTH)
                || exceeds(description, MAX_DESCRIPTION_LENGTH)
                || exceeds(location, MAX_LOCATION_LENGTH)
                || exceeds(career, MAX_CAREER_LENGTH)
                || exceeds(employmentType, MAX_EMPLOYMENT_TYPE_LENGTH)) {
            throw new ApiException(ErrorCode.INVALID_AGENT_POSTING);
        }

        return new AgentJobPostingDraft(
                agentName,
                title,
                companyName,
                sourceUrl,
                deadline,
                DeadlineParser.parse(deadline, today()),
                location,
                career,
                employmentType,
                normalizeItems(request.duties(), MAX_DETAIL_ITEMS, MAX_DETAIL_ITEM_LENGTH),
                normalizeItems(request.requirements(), MAX_DETAIL_ITEMS, MAX_DETAIL_ITEM_LENGTH),
                normalizeItems(request.preferred(), MAX_DETAIL_ITEMS, MAX_DETAIL_ITEM_LENGTH),
                normalizeItems(request.techStack(), MAX_TECH_STACK_ITEMS, MAX_TECH_STACK_ITEM_LENGTH),
                description
        );
    }

    /**
     * 이미 있는 공고에 재전송이 왔을 때, 이번 요청에 담긴 값만 덮어쓰고 빠진 값은 기존 값을 유지한다.
     * {@code deadline}이 담겨 왔는데 날짜로 읽히지 않으면(예: `상시`로 바뀜) 마감일도 비운다.
     */
    private AgentJobPostingDraft merge(AgentJobPosting current, AgentJobPostingDraft draft) {
        return new AgentJobPostingDraft(
                firstNonNull(draft.agentName(), current.agentName()),
                draft.title(),
                firstNonNull(draft.companyName(), current.companyName()),
                current.sourceUrl(),
                firstNonNull(draft.deadline(), current.deadline()),
                draft.deadline() == null ? current.deadlineDate() : draft.deadlineDate(),
                firstNonNull(draft.location(), current.location()),
                firstNonNull(draft.career(), current.career()),
                firstNonNull(draft.employmentType(), current.employmentType()),
                draft.duties().isEmpty() ? current.duties() : draft.duties(),
                draft.requirements().isEmpty() ? current.requirements() : draft.requirements(),
                draft.preferred().isEmpty() ? current.preferred() : draft.preferred(),
                draft.techStack().isEmpty() ? current.techStack() : draft.techStack(),
                firstNonNull(draft.description(), current.description())
        );
    }

    /** 항목 배열에서 빈 값을 떼고 개수·길이 상한을 확인한다. 상한을 넘으면 요청 전체를 거절한다. */
    private List<String> normalizeItems(List<String> values, int maxItems, int maxItemLength) {
        if (values == null || values.isEmpty()) {
            return List.of();
        }
        if (values.size() > maxItems) {
            throw new ApiException(ErrorCode.INVALID_AGENT_POSTING);
        }
        List<String> normalized = new ArrayList<>();
        for (String value : values) {
            String item = trimToNull(value);
            if (item == null) {
                continue;
            }
            if (item.length() > maxItemLength) {
                throw new ApiException(ErrorCode.INVALID_AGENT_POSTING);
            }
            normalized.add(item);
        }
        return List.copyOf(normalized);
    }

    private LocalDate today() {
        return LocalDate.now(DeadlineParser.SERVICE_ZONE);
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

    private String firstNonNull(String candidate, String fallback) {
        return candidate == null ? fallback : candidate;
    }
}
