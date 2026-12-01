CREATE TABLE api_access_tokens (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    role VARCHAR(16) NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    token_hash CHAR(64) NOT NULL,
    expires_at DATETIME NOT NULL,
    revoked_at DATETIME NULL DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_api_access_tokens_token_hash (token_hash),
    KEY idx_api_access_tokens_owner (role, user_id),
    KEY idx_api_access_tokens_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
