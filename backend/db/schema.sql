-- This module's own tables. No migrations, ever - this file is the single
-- source of truth for this module's schema, edited directly. Every table is
-- prefixed with module.manifest.json's tablePrefix ("ccp4cloud_").

-- The setup page's settings, saved in MFF (never edited by hand in files).
-- name: a ccp4cloud-setup option such as "fe-port" or "nc1-capacity", or a
-- "meta." value of this module. Values are text, as in ccp4cloud-setup.cfg.
CREATE TABLE IF NOT EXISTS ccp4cloud_settings (
  name VARCHAR(100) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- The folders CCP4 Cloud users can browse ("cloud mounts" in the front end's
-- config, written to fe-custom.json). path may contain $LOGIN.
CREATE TABLE IF NOT EXISTS ccp4cloud_mounts (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  path VARCHAR(1024) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  UNIQUE KEY uq_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One row per MFF user whose CCP4 Cloud account the module keeps. The random
-- CCP4 Cloud password is NOT here: it is in core's encrypted module secrets
-- (key "pwd.<user_id>") and never leaves the backend except to sign the
-- person in.
CREATE TABLE IF NOT EXISTS ccp4cloud_accounts (
  user_id BIGINT PRIMARY KEY,
  login VARCHAR(100) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  password_set_at TIMESTAMP NULL,
  last_signin_at TIMESTAMP NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
