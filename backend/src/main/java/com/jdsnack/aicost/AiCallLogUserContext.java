package com.jdsnack.aicost;

import com.jdsnack.auth.GoogleAuthService;
import jakarta.servlet.http.HttpSession;
import org.springframework.core.task.TaskDecorator;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * 호출 로그에 남길 내부 user_id를 찾는다. 요청 스레드에서는 세션에서 읽고,
 * 분석 executor 스레드에서는 {@link #propagatingDecorator()}가 넘겨준 값을 쓴다.
 */
public final class AiCallLogUserContext {

    private static final ThreadLocal<String> PROPAGATED_USER_ID = new ThreadLocal<>();

    private AiCallLogUserContext() {
    }

    public static String currentUserId() {
        String propagated = PROPAGATED_USER_ID.get();
        if (propagated != null) {
            return propagated;
        }
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        if (!(attributes instanceof ServletRequestAttributes servletAttributes)) {
            return null;
        }
        HttpSession session = servletAttributes.getRequest().getSession(false);
        if (session == null) {
            return null;
        }
        Object userId = session.getAttribute(GoogleAuthService.SESSION_USER_ID);
        return userId instanceof String value ? value : null;
    }

    /** 작업을 제출한 스레드의 user_id를 executor 작업 스레드로 넘긴다. */
    public static TaskDecorator propagatingDecorator() {
        return task -> {
            String userId = safeCurrentUserId();
            return () -> {
                String previous = PROPAGATED_USER_ID.get();
                if (userId == null) {
                    PROPAGATED_USER_ID.remove();
                } else {
                    PROPAGATED_USER_ID.set(userId);
                }
                try {
                    task.run();
                } finally {
                    if (previous == null) {
                        PROPAGATED_USER_ID.remove();
                    } else {
                        PROPAGATED_USER_ID.set(previous);
                    }
                }
            };
        };
    }

    static String safeCurrentUserId() {
        try {
            return currentUserId();
        } catch (RuntimeException exception) {
            return null;
        }
    }
}
