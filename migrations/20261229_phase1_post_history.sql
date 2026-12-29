-- SocioFlow — Phase 1 (data): post history caption/media/creator, account type, feedback
-- Non-destructive: only ADDs nullable columns, one new table, backfills and replaces procedures.
-- Apply with: mysql -u root -p... -D SocioFlow < migrations/20261229_phase1_post_history.sql

-- ---------------------------------------------------------------------------
-- 1. Post history: save caption + media on the job (queued AND scheduled)
-- ---------------------------------------------------------------------------
ALTER TABLE publish_jobs
  ADD COLUMN caption TEXT NULL,
  ADD COLUMN media_url VARCHAR(1000) NULL,
  ADD COLUMN media_type VARCHAR(30) NULL,
  ADD COLUMN thumbnail_url VARCHAR(1000) NULL,
  ADD COLUMN created_by_user_id CHAR(36) NULL;

-- ---------------------------------------------------------------------------
-- 2. Connections: page / profile / channel
-- ---------------------------------------------------------------------------
ALTER TABLE social_accounts
  ADD COLUMN account_type ENUM('Profile','Page','Channel') NOT NULL DEFAULT 'Profile';

-- ---------------------------------------------------------------------------
-- 3. Feedback endpoint (Phase 2)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS feedback (
  feedback_id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id   CHAR(36) NULL,
  user_id     CHAR(36) NULL,
  message     VARCHAR(2000) NOT NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT (utc_timestamp(3)),
  KEY ix_feedback_tenant (tenant_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ---------------------------------------------------------------------------
-- 4. Backfill existing jobs from the request that is already stored
--    (rows without data simply stay NULL — nothing is deleted)
-- ---------------------------------------------------------------------------
UPDATE publish_jobs
SET caption   = NULLIF(TRIM(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(request_json, '$.content')), '')), ''),
    media_url = NULLIF(JSON_UNQUOTE(JSON_EXTRACT(request_json, '$.mediaUrls[0]')), '')
WHERE request_json IS NOT NULL AND caption IS NULL;

UPDATE publish_jobs j
LEFT JOIN media_files mf
       ON mf.media_id = JSON_UNQUOTE(JSON_EXTRACT(j.request_json, '$.mediaIds[0]'))
SET j.media_type = COALESCE(
      CASE WHEN LOWER(COALESCE(j.media_url, '')) LIKE '%.mp4' THEN 'video/mp4'
           WHEN LOWER(COALESCE(j.media_url, '')) LIKE '%.jpg%'  THEN 'image/jpeg'
           WHEN LOWER(COALESCE(j.media_url, '')) LIKE '%.jpeg%' THEN 'image/jpeg' END,
      mf.content_type)
WHERE j.request_json IS NOT NULL AND j.media_type IS NULL;

-- images double as their own thumbnail; videos have none yet
UPDATE publish_jobs
SET thumbnail_url = media_url
WHERE thumbnail_url IS NULL AND media_type LIKE 'image/%' AND media_url IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 5. Backfill account type
-- ---------------------------------------------------------------------------
UPDATE social_accounts
SET account_type = CASE platform
      WHEN 'YouTube'  THEN 'Channel'
      WHEN 'Facebook' THEN 'Page'
      ELSE 'Profile' END;

-- ---------------------------------------------------------------------------
-- 6. sp_job_add — also stores caption / media / creator
-- ---------------------------------------------------------------------------
DELIMITER //
DROP PROCEDURE IF EXISTS `sp_job_add` //
CREATE PROCEDURE `sp_job_add`(IN p_job_id CHAR(36), IN p_tenant_id CHAR(36), IN p_status VARCHAR(20),
  IN p_publish_at DATETIME(3), IN p_request TEXT, IN p_caption TEXT,
  IN p_media_url VARCHAR(1000), IN p_media_type VARCHAR(30), IN p_created_by CHAR(36))
BEGIN
  DECLARE v_status VARCHAR(30); DECLARE v_month DATE; DECLARE v_count INT UNSIGNED;
  DECLARE v_max_month INT UNSIGNED; DECLARE v_max_sched INT UNSIGNED;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
  START TRANSACTION;
  SELECT status, usage_month, posts_this_month, max_posts_per_month, max_scheduled_posts
    INTO v_status, v_month, v_count, v_max_month, v_max_sched
  FROM tenants WHERE tenant_id=p_tenant_id FOR UPDATE;
  IF v_status IS NULL OR v_status <> 'Active' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TENANT_INACTIVE'; END IF;
  IF p_publish_at IS NULL THEN
    IF v_month IS NULL OR v_month <> DATE_FORMAT(UTC_TIMESTAMP(3),'%Y-%m-01') THEN
      UPDATE tenants SET usage_month=DATE_FORMAT(UTC_TIMESTAMP(3),'%Y-%m-01'), posts_this_month=0 WHERE tenant_id=p_tenant_id;
      SET v_count=0;
    END IF;
    IF v_count >= v_max_month THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='POST_QUOTA_EXCEEDED'; END IF;
    UPDATE tenants SET posts_this_month = posts_this_month + 1 WHERE tenant_id=p_tenant_id;
  ELSE
    IF (SELECT COUNT(*) FROM publish_jobs WHERE tenant_id=p_tenant_id AND status='Scheduled') >= v_max_sched THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SCHEDULE_LIMIT_REACHED';
    END IF;
  END IF;
  INSERT INTO publish_jobs (job_id,tenant_id,status,publish_at,request_json,created_at,updated_at,
                            caption,media_url,media_type,created_by_user_id)
  VALUES (p_job_id,p_tenant_id,p_status,p_publish_at,p_request,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3),
          p_caption,p_media_url,p_media_type,p_created_by);
  COMMIT;
END //
DELIMITER ;

DELIMITER //
-- ---------------------------------------------------------------------------
-- 7. sp_job_list — returns the new fields for the history endpoint
-- ---------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS `sp_job_list` //
CREATE PROCEDURE `sp_job_list`(IN p_tenant_id CHAR(36))
BEGIN
  SELECT job_id AS JobId, status AS Status, result_json AS ResultJson, created_at AS CreatedAt,
         publish_at AS PublishAt, caption AS Caption, media_url AS MediaUrl, media_type AS MediaType,
         thumbnail_url AS ThumbnailUrl, created_by_user_id AS CreatedBy, request_json AS RequestJson
  FROM publish_jobs WHERE tenant_id = p_tenant_id ORDER BY created_at DESC LIMIT 50;
END //
DELIMITER ;

-- ---------------------------------------------------------------------------
-- 8. sp_job_get — same fields for the single-post endpoint
-- ---------------------------------------------------------------------------
DELIMITER //
DROP PROCEDURE IF EXISTS `sp_job_get` //
CREATE PROCEDURE `sp_job_get`(IN p_tenant_id CHAR(36), IN p_job_id CHAR(36))
BEGIN
  SELECT job_id AS JobId, status AS Status, result_json AS ResultJson, created_at AS CreatedAt,
         publish_at AS PublishAt, request_json AS RequestJson, caption AS Caption,
         media_url AS MediaUrl, media_type AS MediaType, thumbnail_url AS ThumbnailUrl,
         created_by_user_id AS CreatedBy
  FROM publish_jobs WHERE tenant_id = p_tenant_id AND job_id = p_job_id;
END //
DELIMITER ;

-- ---------------------------------------------------------------------------
-- 9. sp_social_list_accounts — expose account type (Page / Profile / Channel)
-- ---------------------------------------------------------------------------
DELIMITER //
DROP PROCEDURE IF EXISTS `sp_social_list_accounts` //
CREATE PROCEDURE `sp_social_list_accounts`(IN p_tenant_id CHAR(36))
BEGIN
  SELECT account_id AS AccountId, platform AS Platform, display_name AS DisplayName,
         username AS Username, profile_picture_url AS PictureUrl, account_type AS AccountType,
         parent_account_id AS ParentAccountId, status AS Status,
         token_expiry AS TokenExpiry, connected_at AS ConnectedAt
  FROM social_accounts
  WHERE tenant_id = p_tenant_id AND status <> 'Disconnected'
  ORDER BY platform, display_name;
END //
DELIMITER ;

-- ---------------------------------------------------------------------------
-- 10. sp_social_save_account — store the account type on connect / refresh
-- ---------------------------------------------------------------------------
DELIMITER //
DROP PROCEDURE IF EXISTS `sp_social_save_account` //
CREATE PROCEDURE `sp_social_save_account`(
  IN p_account_id CHAR(36), IN p_tenant_id CHAR(36), IN p_platform VARCHAR(30),
  IN p_external_id VARCHAR(128), IN p_display_name VARCHAR(200), IN p_username VARCHAR(200),
  IN p_picture_url VARCHAR(1000), IN p_parent_account_id CHAR(36),
  IN p_encrypted_token VARBINARY(4096), IN p_key_version INT UNSIGNED,
  IN p_token_expiry DATETIME(3), IN p_scopes TEXT, IN p_user_id CHAR(36),
  IN p_account_type ENUM('Profile','Page','Channel'))
BEGIN
  DECLARE v_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
  DECLARE v_status VARCHAR(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
  DECLARE v_max INT UNSIGNED;
  DECLARE v_used INT DEFAULT 0;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  START TRANSACTION;

  -- lock the business row so two connects at once can't both pass the limit
  SELECT max_social_accounts INTO v_max FROM tenants WHERE tenant_id = p_tenant_id FOR UPDATE;
  IF v_max IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'TENANT_NOT_FOUND';
  END IF;

  SELECT account_id, status INTO v_id, v_status FROM social_accounts
   WHERE tenant_id = p_tenant_id AND platform = p_platform AND external_id = p_external_id;

  SELECT COUNT(*) INTO v_used FROM social_accounts
   WHERE tenant_id = p_tenant_id AND status <> 'Disconnected'
     AND NOT (platform = p_platform AND external_id = p_external_id);

  IF (v_id IS NULL OR v_status = 'Disconnected') AND v_used >= v_max THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ACCOUNT_LIMIT_REACHED';
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO social_accounts (account_id, tenant_id, platform, external_id, display_name,
        username, profile_picture_url, account_type, parent_account_id, encrypted_token, token_key_version,
        token_expiry, granted_scopes, status, connected_by_user_id)
    VALUES (p_account_id, p_tenant_id, p_platform, p_external_id, p_display_name,
        p_username, p_picture_url, p_account_type, p_parent_account_id, p_encrypted_token, p_key_version,
        p_token_expiry, p_scopes, 'Healthy', p_user_id);
    SET v_id = p_account_id;
  ELSE
    UPDATE social_accounts
    SET display_name = p_display_name, username = p_username,
        profile_picture_url = p_picture_url, account_type = p_account_type, parent_account_id = p_parent_account_id,
        encrypted_token = p_encrypted_token, token_key_version = p_key_version,
        token_expiry = p_token_expiry, granted_scopes = p_scopes,
        status = 'Healthy', status_reason = NULL, expiry_notified_at = NULL,
        connected_by_user_id = p_user_id, connected_at = UTC_TIMESTAMP(3),
        disconnected_by_user_id = NULL, disconnected_at = NULL, updated_at = UTC_TIMESTAMP(3)
    WHERE account_id = v_id;
  END IF;

  COMMIT;
  SELECT v_id AS AccountId;
END //
DELIMITER ;
