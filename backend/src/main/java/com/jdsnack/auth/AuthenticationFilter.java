package com.jdsnack.auth;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.common.ApiResponse;
import com.jdsnack.common.ErrorCode;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

@Component
public class AuthenticationFilter extends OncePerRequestFilter {

    private static final String API_PREFIX = "/api/";
    private static final String GOOGLE_START_PATH = "/api/auth/google/start";
    private static final String GOOGLE_CALLBACK_PATH = "/api/auth/google/callback";
    private static final String SESSION_PATH = "/api/auth/session";
    private static final String HEALTH_PATH = "/api/health";
    private static final String AGENT_INGEST_PATH = "/api/agent-inbox/postings";
    private static final String POST_METHOD = "POST";

    private final ObjectMapper objectMapper;

    public AuthenticationFilter(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String contextPath = request.getContextPath();
        String path = request.getRequestURI();
        if (!contextPath.isEmpty() && path.startsWith(contextPath)) {
            path = path.substring(contextPath.length());
        }

        return !path.startsWith(API_PREFIX)
                || GOOGLE_START_PATH.equals(path)
                || GOOGLE_CALLBACK_PATH.equals(path)
                || SESSION_PATH.equals(path)
                || HEALTH_PATH.equals(path)
                || isAgentIngest(path, request)
                || "OPTIONS".equalsIgnoreCase(request.getMethod());
    }

    /**
     * 공고 인입은 로그인 세션 대신 에이전트 연결 키로 인증한다. 같은 경로라도 목록 조회(GET)나
     * 다른 메서드는 세션 검사를 그대로 받는다.
     */
    private boolean isAgentIngest(String path, HttpServletRequest request) {
        return AGENT_INGEST_PATH.equals(path) && POST_METHOD.equalsIgnoreCase(request.getMethod());
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        response.setHeader("Cache-Control", "no-store");
        HttpSession session = request.getSession(false);
        if (session == null || session.getAttribute(GoogleAuthService.SESSION_USER_ID) == null) {
            writeAuthenticationRequired(response);
            return;
        }

        filterChain.doFilter(request, response);
    }

    private void writeAuthenticationRequired(HttpServletResponse response) throws IOException {
        ErrorCode errorCode = ErrorCode.AUTHENTICATION_REQUIRED;
        response.setStatus(HttpStatus.UNAUTHORIZED.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        objectMapper.writeValue(response.getWriter(), ApiResponse.failure(errorCode.toDetail()));
    }
}
