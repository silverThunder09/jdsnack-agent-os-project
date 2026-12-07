package com.jdsnack.analysis;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.common.ErrorDetail;
import com.jdsnack.diagnose.DiagnosisResultResponse;
import com.jdsnack.match.MatchPreviewResponse;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;


@Service
public class AnalysisHistoryService {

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
        String label = snapshot.sourceSite() == null ? "직접 입력 JD" : snapshot.sourceSite();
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
                            : readStoredResult(history.diagnosisJson(), DiagnosisResultResponse.class),
                    history.matchJson() == null
                            ? null
                            : readStoredResult(history.matchJson(), MatchPreviewResponse.class)
            );
        } catch (JsonProcessingException exception) {
            throw new ApiException(ErrorCode.INTERNAL_ERROR, exception);
        }
    }

    private <T> T readStoredResult(String json, Class<T> resultType) throws JsonProcessingException {
        return objectMapper.readerFor(resultType)
                .without(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
                .readValue(json);
    }

    private ErrorDetail failure(AnalysisHistory history) {
        if (history.failureCode() == null) {
            return null;
        }
        return new ErrorDetail(history.failureCode(), history.failureMessage());
    }

}
