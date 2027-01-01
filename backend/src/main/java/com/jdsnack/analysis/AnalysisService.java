package com.jdsnack.analysis;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.DiagnoseService;
import com.jdsnack.diagnose.ResumeExtractionService;
import com.jdsnack.diagnose.ResumeExtractionService.ExtractedResume;
import com.jdsnack.match.MatchPreviewRequest;
import com.jdsnack.match.MatchPreviewService;
import com.jdsnack.sentence.SentencePreviewRequest;
import com.jdsnack.sentence.SentencePreviewResponse;
import com.jdsnack.sentence.SentencePreviewService;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.util.function.Supplier;

@Service
public class AnalysisService {

    static final String ANALYSIS_ENDPOINT = "/api/analysis";
    static final String SENTENCE_ENDPOINT = "/api/analysis/sentence";

    private final DiagnoseService diagnoseService;
    private final ResumeExtractionService resumeExtractionService;
    private final MatchPreviewService matchService;
    private final SentencePreviewService sentenceService;
    private final AiUsageQuotaService quotaService;
    private final SentenceContinuationRegistry continuation;

    public AnalysisService(
            DiagnoseService diagnoseService,
            ResumeExtractionService resumeExtractionService,
            MatchPreviewService matchService,
            SentencePreviewService sentenceService,
            AiUsageQuotaService quotaService,
            SentenceContinuationRegistry continuation
    ) {
        this.diagnoseService = diagnoseService;
        this.resumeExtractionService = resumeExtractionService;
        this.matchService = matchService;
        this.sentenceService = sentenceService;
        this.quotaService = quotaService;
        this.continuation = continuation;
    }

    public AnalysisResponse analyze(String userId, AnalysisRequest request) {
        validate(request);
        return analyze(userId, request, "TEXT", diagnoseService.validate(request.resumeText()));
    }

    public AnalysisResponse analyzeFile(String userId, AnalysisRequest request, MultipartFile file) {
        validate(request);
        return analyze(userId, request, "FILE", extractAndValidateResume(file).text());
    }

    /**
     * 문장 첨삭은 분석 응답에서 빼고 사용자가 '문장 첨삭'을 열 때만 부른다. 같은 분석에서 이어 부르는 요청이면
     * 일일 한도를 다시 쓰지 않고, 이미 만든 결과가 있으면 AI를 다시 호출하지 않는다.
     */
    public SentencePreviewResponse previewSentence(String userId, SentenceAnalysisRequest request) {
        if (request == null) {
            throw new ApiException(ErrorCode.INVALID_ANALYSIS_INPUT);
        }
        String resumeText = diagnoseService.validate(request.resumeText());
        MatchPreviewService.validateJd(request.jdText(), request.jdUrl());
        String jdText = request.jdText().trim();

        synchronized (continuation.lockFor(userId)) {
            SentencePreviewResponse cached = continuation.cachedResult(userId, resumeText, jdText);
            if (cached != null) {
                return cached;
            }
            if (!continuation.hasEntitlement(userId, resumeText, jdText)) {
                quotaService.reserveAnalysis(userId, SENTENCE_ENDPOINT);
            }
            SentencePreviewResponse result = sentenceService.preview(new SentencePreviewRequest(
                    new SentencePreviewRequest.ResumeSource("TEXT", resumeText), jdText, request.jdUrl()
            ));
            continuation.cache(userId, resumeText, jdText, result);
            return result;
        }
    }

    public ResumeFileCheckResponse checkResumeFile(MultipartFile file) {
        try {
            ExtractedResume resume = extractAndValidateResume(file);
            return new ResumeFileCheckResponse(
                    ResumeFileCheckResponse.Status.READY, resume.text().length(), resume.pageCount());
        } catch (ApiException exception) {
            return switch (exception.errorCode()) {
                case EMPTY_RESUME, TEXT_TOO_SHORT ->
                        new ResumeFileCheckResponse(ResumeFileCheckResponse.Status.LOW_EXTRACTABLE_TEXT, null, null);
                default -> throw exception;
            };
        }
    }

    private ExtractedResume extractAndValidateResume(MultipartFile file) {
        ExtractedResume resume = resumeExtractionService.extract(file);
        return new ExtractedResume(diagnoseService.validate(resume.text()), resume.pageCount());
    }

    private void validate(AnalysisRequest request) {
        if (request == null) {
            throw new ApiException(ErrorCode.INVALID_ANALYSIS_INPUT);
        }
        MatchPreviewService.validateJd(request.jdText(), request.jdUrl());
    }

    private AnalysisResponse analyze(String userId, AnalysisRequest request, String type, String resumeText) {
        quotaService.reserveAnalysis(userId, ANALYSIS_ENDPOINT);
        String jdText = request.jdText().trim();
        String jdUrl = request.jdUrl();
        continuation.register(userId, resumeText, jdText);
        return new AnalysisResponse(
                resumeText,
                run(() -> matchService.preview(
                        new MatchPreviewRequest(new MatchPreviewRequest.ResumeSource(type, resumeText), jdText, jdUrl)
                ))
        );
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
