package com.jdsnack.auth;

/** app_user.role. 관리자 부여는 운영 DB에서 직접 수행한다. */
public enum UserRole {
    USER,
    ADMIN;

    static UserRole fromDatabase(String value) {
        return "ADMIN".equals(value) ? ADMIN : USER;
    }
}
