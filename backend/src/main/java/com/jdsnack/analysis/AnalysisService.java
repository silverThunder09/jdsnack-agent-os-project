package com.jdsnack.analysis;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.DiagnoseService;
import com.jdsnack.diagnose.ResumeExtractionService;
import com.jdsnack.match.MatchPreviewRequest;
import com.jdsnack.match.MatchPreviewService;
import com.jdsnack.sentence.SentencePreviewRequest;
import com.jdsnack.sentence.SentencePreviewResponse;
import com.jdsnack.sentence.SentencePreviewService;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.function.Supplier;

@Service
public class AnalysisService {

    private final DiagnoseService diagnoseService;
    private final ResumeExtractionService resumeExtractionService;
    private final MatchPreviewService matchService;
    private final SentencePreviewService sentenceService;
    private final AiUsageQuotaService quotaService;
    private final Executor analysisExecutor;

    public AnalysisService(
            DiagnoseService diagnoseService,
            ResumeExtractionService resumeExtractionService,
            MatchPreviewService matchService,
            SentencePreviewService sentenceService,
            AiUsageQuotaService quotaService,
            @Qualifier("analysisExecutor") Executor analysisExecutor
    ) {
        this.diagnoseService = diagnoseService;
        this.resumeExtractionService = resumeExtractionService;
        this.matchService = matchService;
        this.sentenceService = sentenceService;
        this.quotaService = quotaService;
        this.analysisExecutor = analysisExecutor;
    }

    public AnalysisResponse analyze(String userId, AnalysisRequest request) {
        validate(request);
        return analyze(userId, request, "TEXT", diagnoseService.validate(request.resumeText()));
    }

    public AnalysisResponse analyzeFile(String userId, AnalysisRequest request, MultipartFile file) {
        validate(request);
        return analyze(userId, request, "FILE", extractAndValidateResume(file));
    }

    public ResumeFileCheckResponse checkResumeFile(MultipartFile file) {
        try {
            String resumeText = extractAndValidateResume(file);
            return new ResumeFileCheckResponse(ResumeFileCheckResponse.Status.READY, resumeText.length());
        } catch (ApiException exception) {
            return switch (exception.errorCode()) {
                case EMPTY_RESUME, TEXT_TOO_SHORT ->
                        new ResumeFileCheckResponse(ResumeFileCheckResponse.Status.LOW_EXTRACTABLE_TEXT, null);
                default -> throw exception;
            };
        }
    }

    private String extractAndValidateResume(MultipartFile file) {
        return diagnoseService.validate(resumeExtractionService.extractText(file));
    }

    private void validate(AnalysisRequest request) {
        if (request == null) {
            throw new ApiException(ErrorCode.INVALID_ANALYSIS_INPUT);
        }
        MatchPreviewService.validateJd(request.jdText(), request.jdUrl());
    }

    private AnalysisResponse analyze(String userId, AnalysisRequest request, String type, String resumeText) {
        quotaService.reserveAnalysis(userId, "/api/analysis");
        String jdText = request.jdText().trim();
        String jdUrl = request.jdUrl();
        Supplier<AnalysisResponse.Task<SentencePreviewResponse>> sentence = () -> run(
                () -> sentenceService.preview(new SentencePreviewRequest(
                        new SentencePreviewRequest.ResumeSource(type, resumeText), jdText, jdUrl
                )));
        var pendingSentence = submitSentence(sentence);
        return new AnalysisResponse(
                resumeText,
                run(() -> matchService.preview(
                        new MatchPreviewRequest(new MatchPreviewRequest.ResumeSource(type, resumeText), jdText, jdUrl)
                )),
                pendingSentence == null ? sentence.get() : pendingSentence.join()
        );
    }

    private CompletableFuture<AnalysisResponse.Task<SentencePreviewResponse>> submitSentence(
            Supplier<AnalysisResponse.Task<SentencePreviewResponse>> sentence
    ) {
        try {
            return CompletableFuture.supplyAsync(sentence, analysisExecutor);
        } catch (RejectedExecutionException exception) {
            // Process this task on the request thread when all analysis workers are busy.
            return null;
        }
    }

    private <T> AnalysisResponse.Task<T> run(Supplier<T> analysis) {
        try {
            return new AnalysisResponse.Task<>(analysis.get(), null);
        } catch (ApiException exception) {
            return new AnalysisResponse.Task<>(null, exception.errorCode().toDetail());
        } catch (RuntimeException exception) {
            return new AnalysisResponse.Task<>(null, ErrorCode.INTERNAL_ERROR.toDetail());
        }
    }
}
