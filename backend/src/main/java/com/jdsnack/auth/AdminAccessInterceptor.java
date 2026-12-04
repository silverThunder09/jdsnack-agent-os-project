package com.jdsnack.auth;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * {@code /api/admin/**}의 role 판정(REQ-06). 로그인 여부는 {@link AuthenticationFilter}가 먼저 401로 막고,
 * 여기서는 DB의 현재 role이 ADMIN이 아니면 403 ADMIN_FORBIDDEN으로 막는다.
 */
@Component
public class AdminAccessInterceptor implements HandlerInterceptor {

    // @WebMvcTest 슬라이스에는 UserService가 없으므로 지연 조회한다. 없으면 관리자로 보지 않는다.
    private final ObjectProvider<UserService> userService;

    public AdminAccessInterceptor(ObjectProvider<UserService> userService) {
        this.userService = userService;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        HttpSession session = request.getSession(false);
        Object userId = session == null ? null : session.getAttribute(GoogleAuthService.SESSION_USER_ID);
        if (!(userId instanceof String id)) {
            throw new ApiException(ErrorCode.AUTHENTICATION_REQUIRED);
        }
        UserService users = userService.getIfAvailable();
        boolean admin = users != null && users.findById(id).map(UserRecord::isAdmin).orElse(false);
        if (!admin) {
            throw new ApiException(ErrorCode.ADMIN_FORBIDDEN);
        }
        return true;
    }
}
