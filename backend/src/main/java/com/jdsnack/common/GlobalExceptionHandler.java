package com.jdsnack.common;

import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(ApiException.class)
    public ResponseEntity<ApiResponse<Void>> handleApiException(ApiException exception) {
        ErrorCode errorCode = exception.errorCode();

        return ResponseEntity
                .status(errorCode.status())
                .body(ApiResponse.failure(exception.toDetail()));
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ApiResponse<Void>> handleNoResourceFound(NoResourceFoundException exception) {
        ErrorCode errorCode = ErrorCode.NOT_FOUND;

        return ResponseEntity
                .status(errorCode.status())
                .body(ApiResponse.failure(errorCode.toDetail()));
    }

    @ExceptionHandler({MaxUploadSizeExceededException.class, MultipartException.class})
    public ResponseEntity<ApiResponse<Void>> handleMultipartException(MultipartException exception) {
        ErrorCode errorCode = ErrorCode.FILE_TEXT_EXTRACTION_FAILED;

        return ResponseEntity
                .status(errorCode.status())
                .body(ApiResponse.failure(errorCode.toDetail()));
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ApiResponse<Void>> handleMethodNotSupported(
            HttpRequestMethodNotSupportedException exception, HttpServletRequest request) {
        ErrorCode errorCode = ErrorCode.METHOD_NOT_ALLOWED;
        log.warn("Method not allowed {} {}", request.getMethod(), request.getRequestURI());

        return ResponseEntity
                .status(errorCode.status())
                .headers(exception.getHeaders())
                .body(ApiResponse.failure(errorCode.toDetail()));
    }

    @ExceptionHandler({
            HttpMessageNotReadableException.class,
            HttpMediaTypeNotSupportedException.class,
            MissingServletRequestPartException.class
    })
    public ResponseEntity<ApiResponse<Void>> handleInvalidRequest(Exception exception, HttpServletRequest request) {
        ErrorCode errorCode = ErrorCode.INVALID_REQUEST;
        log.warn("Invalid request {} {}: {}", request.getMethod(), request.getRequestURI(), exception.getClass().getSimpleName());

        return ResponseEntity
                .status(errorCode.status())
                .body(ApiResponse.failure(errorCode.toDetail()));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResponse<Void>> handleException(Exception exception, HttpServletRequest request) {
        ErrorCode errorCode = ErrorCode.INTERNAL_ERROR;
        log.error("Unhandled exception on {} {}", request.getMethod(), request.getRequestURI(), exception);

        return ResponseEntity
                .status(errorCode.status())
                .body(ApiResponse.failure(errorCode.toDetail()));
    }
}
