package com.jdsnack.resume;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.DiagnoseService;
import com.jdsnack.diagnose.ResumeExtractionService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.UUID;

@Service
public class SavedResumeService {
    private static final int MAX_RESUMES = 5;
    private static final int MAX_NAME_LENGTH = 100;

    private final SavedResumeRepository repository;
    private final DiagnoseService diagnoseService;
    private final ResumeExtractionService extractionService;

    SavedResumeService(
            SavedResumeRepository repository,
            DiagnoseService diagnoseService,
            ResumeExtractionService extractionService
    ) {
        this.repository = repository;
        this.diagnoseService = diagnoseService;
        this.extractionService = extractionService;
    }

    public List<SavedResumeSummary> list(String userId) {
        return repository.list(userId);
    }

    @Transactional
    public SavedResumeSummary saveText(String userId, String name, String text) {
        return save(userId, validateName(name), diagnoseService.validate(text));
    }

    @Transactional
    public SavedResumeSummary saveFile(String userId, String name, MultipartFile file) {
        return save(userId, validateName(name), diagnoseService.validate(extractionService.extractText(file)));
    }

    public String getText(String userId, String resumeId) {
        return repository.findText(userId, resumeId)
                .orElseThrow(() -> new ApiException(ErrorCode.SAVED_RESUME_NOT_FOUND));
    }

    public SavedResumeSummary rename(String userId, String resumeId, String name) {
        var summary = new SavedResumeSummary(resumeId, validateName(name));
        if (!repository.rename(userId, summary)) {
            throw new ApiException(ErrorCode.SAVED_RESUME_NOT_FOUND);
        }
        return summary;
    }

    public void delete(String userId, String resumeId) {
        if (!repository.delete(userId, resumeId)) {
            throw new ApiException(ErrorCode.SAVED_RESUME_NOT_FOUND);
        }
    }

    private SavedResumeSummary save(String userId, String name, String text) {
        // Serialize the count and insert for this owner, including across server instances.
        if (!repository.lockOwner(userId)) {
            throw new ApiException(ErrorCode.AUTHENTICATION_REQUIRED);
        }
        if (repository.count(userId) >= MAX_RESUMES) {
            throw new ApiException(ErrorCode.SAVED_RESUME_LIMIT_REACHED);
        }
        var summary = new SavedResumeSummary(UUID.randomUUID().toString(), name);
        repository.insert(userId, summary, text);
        return summary;
    }

    private String validateName(String name) {
        String normalized = name == null ? "" : name.strip();
        if (normalized.isEmpty() || normalized.length() > MAX_NAME_LENGTH) {
            throw new ApiException(ErrorCode.INVALID_SAVED_RESUME_NAME);
        }
        return normalized;
    }
}
