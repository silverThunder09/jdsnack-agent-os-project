package com.jdsnack.resume;

import com.jdsnack.auth.GoogleAuthService;
import com.jdsnack.common.ApiResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

@RestController
@RequestMapping("/api/saved-resumes")
public class SavedResumeController {
    private final SavedResumeService service;

    SavedResumeController(SavedResumeService service) {
        this.service = service;
    }

    @GetMapping
    public ApiResponse<List<SavedResumeSummary>> list(@SessionAttribute(GoogleAuthService.SESSION_USER_ID) String userId) {
        return ApiResponse.success(service.list(userId));
    }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<SavedResumeSummary> saveText(
            @SessionAttribute(GoogleAuthService.SESSION_USER_ID) String userId,
            @RequestBody SaveTextRequest request
    ) {
        return ApiResponse.success(service.saveText(userId, request.name(), request.resumeText()));
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<SavedResumeSummary> saveFile(
            @SessionAttribute(GoogleAuthService.SESSION_USER_ID) String userId,
            @RequestParam(value = "name", required = false) String name,
            @RequestPart(value = "resumeFile", required = false) MultipartFile file
    ) {
        return ApiResponse.success(service.saveFile(userId, name, file));
    }

    @PatchMapping("/{resumeId}")
    public ApiResponse<SavedResumeSummary> rename(
            @SessionAttribute(GoogleAuthService.SESSION_USER_ID) String userId,
            @PathVariable String resumeId,
            @RequestBody RenameRequest request
    ) {
        return ApiResponse.success(service.rename(userId, resumeId, request.name()));
    }

    @DeleteMapping("/{resumeId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(
            @SessionAttribute(GoogleAuthService.SESSION_USER_ID) String userId,
            @PathVariable String resumeId
    ) {
        service.delete(userId, resumeId);
    }

    public record SaveTextRequest(String name, String resumeText) {
    }

    public record RenameRequest(String name) {
    }
}
