package com.jdsnack.analysis;

import com.jdsnack.ats.AtsPreviewRequest;
import com.jdsnack.ats.AtsPreviewService;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.DiagnoseService;
import com.jdsnack.diagnose.ResumeExtractionService;
import com.jdsnack.match.MatchPreviewRequest;
import com.jdsnack.match.MatchPreviewService;
import com.jdsnack.sentence.SentencePreviewRequest;
import com.jdsnack.sentence.SentencePreviewService;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.util.function.Supplier;

@Service
public class AnalysisService {

    private final DiagnoseService diagnoseService;
    private final ResumeExtractionService resumeExtractionService;
    private final MatchPreviewService matchService;
    private final AtsPreviewService atsService;
    private final SentencePreviewService sentenceService;
    private final AiUsageQuotaService quotaService;

    public AnalysisService(
            DiagnoseService diagnoseService,
            ResumeExtractionService resumeExtractionService,
            MatchPreviewService matchService,
            AtsPreviewService atsService,
            SentencePreviewService sentenceService,
            AiUsageQuotaService quotaService
    ) {
        this.diagnoseService = diagnoseService;
        this.resumeExtractionService = resumeExtractionService;
        this.matchService = matchService;
        this.atsService = atsService;
        this.sentenceService = sentenceService;
        this.quotaService = quotaService;
    }

    public AnalysisResponse analyze(String userId, AnalysisRequest request) {
        validate(request);
        return analyze(userId, request, "TEXT", diagnoseService.validate(request.resumeText()));
    }

    public AnalysisResponse analyzeFile(String userId, AnalysisRequest request, MultipartFile file) {
        validate(request);
        return analyze(userId, request, "FILE", diagnoseService.validate(resumeExtractionService.extractText(file)));
    }

    private void validate(AnalysisRequest request) {
        if (request == null || request.options() == null || !request.options().hasSelection()) {
            throw new ApiException(ErrorCode.INVALID_ANALYSIS_INPUT);
        }
        MatchPreviewService.validateJd(request.jdText(), request.jdUrl());
    }

    private AnalysisResponse analyze(String userId, AnalysisRequest request, String type, String resumeText) {
        quotaService.consume(userId, "/api/analysis");
        var options = request.options();
        String jdText = request.jdText().trim();
        String jdUrl = request.jdUrl();
        return new AnalysisResponse(
                resumeText,
                run(options.jdMatch() || options.keyword(), () -> matchService.preview(
                        new MatchPreviewRequest(new MatchPreviewRequest.ResumeSource(type, resumeText), jdText, jdUrl)
                )),
                run(options.ats(), () -> atsService.preview(
                        new AtsPreviewRequest(new AtsPreviewRequest.ResumeSource(type, resumeText), jdText, jdUrl)
                )),
                run(options.sentence(), () -> sentenceService.preview(
                        new SentencePreviewRequest(new SentencePreviewRequest.ResumeSource(type, resumeText), jdText, jdUrl)
                ))
        );
    }

    private <T> AnalysisResponse.Task<T> run(boolean selected, Supplier<T> analysis) {
        if (!selected) {
            return null;
        }
        try {
            return new AnalysisResponse.Task<>(analysis.get(), null);
        } catch (ApiException exception) {
            return new AnalysisResponse.Task<>(null, exception.errorCode().toDetail());
        } catch (RuntimeException exception) {
            return new AnalysisResponse.Task<>(null, ErrorCode.INTERNAL_ERROR.toDetail());
        }
    }
}
