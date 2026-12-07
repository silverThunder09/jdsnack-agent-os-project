package com.jdsnack.analysis;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.common.ErrorDetail;
import com.jdsnack.diagnose.DiagnosisResultResponse;
import com.jdsnack.match.MatchPreviewResponse;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashSet;
import java.util.List;
import java.util.Set;


@Service
public class AnalysisHistoryService {

    static final int MIN_COMPARISON_SIZE = 2;
    static final int MAX_COMPARISON_SIZE = 4;
    static final int MAX_COMPARISON_GAPS = 3;

    private final AnalysisHistoryRepository historyRepository;
    private final AnalysisFeedbackRepository feedbackRepository;
    private final AnalysisInputSnapshotRepository snapshotRepository;
    private final ObjectMapper objectMapper;

    public AnalysisHistoryService(
            AnalysisHistoryRepository historyRepository,
            AnalysisFeedbackRepository feedbackRepository,
            AnalysisInputSnapshotRepository snapshotRepository,
            ObjectMapper objectMapper
    ) {
        this.historyRepository = historyRepository;
        this.feedbackRepository = feedbackRepository;
        this.snapshotRepository = snapshotRepository;
        this.objectMapper = objectMapper;
    }

    public List<AnalysisHistorySummaryResponse> list(String userId) {
        return historyRepository.findAllByUserId(userId).stream()
                .map(history -> toSummary(history, snapshotFor(history, userId)))
                .toList();
    }

    public AnalysisHistoryResponse get(String userId, String historyId) {
        AnalysisHistory history = findHistory(userId, historyId);
        return toResponse(
                history,
                snapshotFor(history, userId),
                feedbackRepository.findByHistoryIdAndUserId(historyId, userId).orElse(null)
        );
    }

    /**
     * 저장된 결과와 입력 사본만 읽어 비교한다. AI 호출·한도 차감·저장을 하지 않는다.
     */
    @Transactional(readOnly = true)
    public AnalysisHistoryComparisonResponse compare(String userId, List<String> historyIds) {
        validateComparisonIds(historyIds);
        Set<String> resumeTexts = new HashSet<>();
        List<AnalysisHistoryComparisonItemResponse> items = historyIds.stream()
                .map(historyId -> {
                    AnalysisHistory history = findHistory(userId, historyId);
                    AnalysisInputSnapshot snapshot = snapshotFor(history, userId);
                    resumeTexts.add(snapshot.resumeText() == null ? "" : snapshot.resumeText().strip());
                    return toComparisonItem(history, snapshot);
                })
                .toList();
        return new AnalysisHistoryComparisonResponse(resumeTexts.size() > 1, items);
    }

    private void validateComparisonIds(List<String> historyIds) {
        if (historyIds == null
                || historyIds.size() < MIN_COMPARISON_SIZE
                || historyIds.size() > MAX_COMPARISON_SIZE
                || historyIds.stream().anyMatch(id -> id == null || id.isBlank())
                || new HashSet<>(historyIds).size() != historyIds.size()) {
            throw new ApiException(ErrorCode.INVALID_ANALYSIS_HISTORY_COMPARISON);
        }
    }

    private AnalysisHistoryComparisonItemResponse toComparisonItem(
            AnalysisHistory history,
            AnalysisInputSnapshot snapshot
    ) {
        AnalysisHistoryResult result = readResult(history);
        MatchPreviewResponse match = result == null ? null : result.match();
        return new AnalysisHistoryComparisonItemResponse(
                history.id(),
                history.createdAt(),
                jdLabel(snapshot),
                JdLabelExtractor.company(snapshot.jdText()),
                JdLabelExtractor.jobTitle(snapshot.jdText()),
                match == null ? null : match.matchingScore(),
                match == null || match.gaps() == null
                        ? List.of()
                        : match.gaps().stream().limit(MAX_COMPARISON_GAPS).toList(),
                match == null || match.missingKeywords() == null ? List.of() : List.copyOf(match.missingKeywords())
        );
    }

    private String jdLabel(AnalysisInputSnapshot snapshot) {
        return snapshot.sourceSite() == null ? "직접 입력 JD" : snapshot.sourceSite();
    }

    @Transactional
    public void delete(String userId, String historyId) {
        AnalysisHistory history = findHistory(userId, historyId);
        feedbackRepository.deleteByHistoryIdAndUserId(history.id(), userId);
        if (!historyRepository.deleteByIdAndUserId(history.id(), userId)) {
            throw new ApiException(ErrorCode.ANALYSIS_HISTORY_NOT_FOUND);
        }
        if (!snapshotRepository.deleteByIdAndUserId(history.snapshotId(), userId)) {
            throw new ApiException(ErrorCode.ANALYSIS_HISTORY_NOT_FOUND);
        }
    }

    private AnalysisHistory findHistory(String userId, String historyId) {
        return historyRepository.findByIdAndUserId(historyId, userId)
                .orElseThrow(() -> new ApiException(ErrorCode.ANALYSIS_HISTORY_NOT_FOUND));
    }

    private AnalysisInputSnapshot snapshotFor(AnalysisHistory history, String userId) {
        return snapshotRepository.findByIdAndUserId(history.snapshotId(), userId)
                .orElseThrow(() -> new ApiException(ErrorCode.ANALYSIS_HISTORY_NOT_FOUND));
    }

    private AnalysisHistoryResponse toResponse(
            AnalysisHistory history,
            AnalysisInputSnapshot snapshot,
            AnalysisFeedback feedback
    ) {
        return new AnalysisHistoryResponse(
                history.id(),
                history.status(),
                history.createdAt(),
                new AnalysisHistoryInputResponse(
                        snapshot.resumeText(),
                        snapshot.jdInputType(),
                        snapshot.jdText(),
                        snapshot.sourceUrl(),
                        snapshot.sourceSite(),
                        snapshot.fetchMode()
                ),
                readResult(history),
                failure(history),
                feedback == null
                        ? null
                        : new AnalysisHistoryFeedbackResponse(
                                feedback.rating(),
                                feedback.comment(),
                                feedback.updatedAt()
                        )
        );
    }

    private AnalysisHistorySummaryResponse toSummary(AnalysisHistory history, AnalysisInputSnapshot snapshot) {
        AnalysisHistoryResult result = readResult(history);
        String summary = result != null && result.diagnosis() != null
                ? result.diagnosis().summary()
                : history.failureMessage();
        String label = jdLabel(snapshot);
        return new AnalysisHistorySummaryResponse(
                history.id(),
                history.status(),
                history.createdAt(),
                label,
                snapshot.sourceUrl(),
                summary
        );
    }

    private AnalysisHistoryResult readResult(AnalysisHistory history) {
        if (history.diagnosisJson() == null && history.matchJson() == null) {
            return null;
        }

        try {
            return new AnalysisHistoryResult(
                    history.diagnosisJson() == null
                            ? null
                            : objectMapper.readValue(history.diagnosisJson(), DiagnosisResultResponse.class),
                    history.matchJson() == null
                            ? null
                            : objectMapper.readValue(history.matchJson(), MatchPreviewResponse.class)
            );
        } catch (JsonProcessingException exception) {
            throw new ApiException(ErrorCode.INTERNAL_ERROR, exception);
        }
    }

    private ErrorDetail failure(AnalysisHistory history) {
        if (history.failureCode() == null) {
            return null;
        }
        return new ErrorDetail(history.failureCode(), history.failureMessage());
    }

}
