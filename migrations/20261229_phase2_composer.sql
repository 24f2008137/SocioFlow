-- ===========================================================================
-- Phase 2 · composer drawer: drafts must not consume the monthly post quota
--
-- sp_job_add (from 20261229_phase1_post_history.sql) treats every job with a
-- NULL publish_at as an immediate post and increments posts_this_month. A
-- draft also has publish_at NULL, so saving a draft would spend quota and
-- could fail with POST_QUOTA_EXCEEDED. Quota is now checked by status:
--   Draft      → saved only, no quota, no schedule limit
--   publish_at NULL (Queued) → monthly quota, as before
--   publish_at set (Scheduled) → scheduled-post limit, as before
--
-- Applied: 2026-12-29 (no data is deleted; only the procedure is replaced)
-- ===========================================================================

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
  IF p_status = 'Draft' THEN
    -- a draft is saved for later: no quota is spent and no schedule slot is used
    SET v_status = v_status;
  ELSEIF p_publish_at IS NULL THEN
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
