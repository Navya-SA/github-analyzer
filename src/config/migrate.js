require('dotenv').config();
const mysql = require('mysql2/promise');
const logger = require('../utils/logger');

const SCHEMA = `
-- ============================================================
-- GitHub Profile Analyzer - Database Schema
-- ============================================================

CREATE DATABASE IF NOT EXISTS \`github_analyzer\`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE \`github_analyzer\`;

-- --------------------------------------------------------
-- Table: github_profiles
-- Core profile snapshot from the GitHub API
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS \`github_profiles\` (
  \`id\`                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  \`github_id\`           BIGINT UNSIGNED NOT NULL UNIQUE COMMENT 'GitHub numeric user ID',
  \`username\`            VARCHAR(39)  NOT NULL UNIQUE COMMENT 'GitHub login handle',
  \`name\`                VARCHAR(255) DEFAULT NULL,
  \`email\`               VARCHAR(255) DEFAULT NULL,
  \`bio\`                 TEXT         DEFAULT NULL,
  \`avatar_url\`          VARCHAR(500) DEFAULT NULL,
  \`html_url\`            VARCHAR(500) DEFAULT NULL,
  \`company\`             VARCHAR(255) DEFAULT NULL,
  \`location\`            VARCHAR(255) DEFAULT NULL,
  \`blog\`                VARCHAR(500) DEFAULT NULL,
  \`twitter_username\`    VARCHAR(50)  DEFAULT NULL,
  \`account_type\`        ENUM('User','Organization') NOT NULL DEFAULT 'User',
  \`is_site_admin\`       TINYINT(1)   NOT NULL DEFAULT 0,
  \`hireable\`            TINYINT(1)   DEFAULT NULL,
  \`public_repos\`        INT UNSIGNED NOT NULL DEFAULT 0,
  \`public_gists\`        INT UNSIGNED NOT NULL DEFAULT 0,
  \`followers\`           INT UNSIGNED NOT NULL DEFAULT 0,
  \`following\`           INT UNSIGNED NOT NULL DEFAULT 0,
  \`github_created_at\`   DATETIME     DEFAULT NULL COMMENT 'When the GitHub account was created',
  \`github_updated_at\`   DATETIME     DEFAULT NULL COMMENT 'Last GitHub profile update',
  \`created_at\`          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'First analyzed',
  \`updated_at\`          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  INDEX \`idx_username\`    (\`username\`),
  INDEX \`idx_github_id\`   (\`github_id\`),
  INDEX \`idx_followers\`   (\`followers\`),
  INDEX \`idx_public_repos\`(\`public_repos\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table: profile_insights
-- Computed/derived analytics stored per analysis run
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS \`profile_insights\` (
  \`id\`                        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  \`profile_id\`                INT UNSIGNED NOT NULL,
  \`analyzed_at\`               DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- Activity metrics
  \`total_stars_received\`      INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Sum of stargazers across all public repos',
  \`total_forks_received\`      INT UNSIGNED NOT NULL DEFAULT 0,
  \`total_watchers\`            INT UNSIGNED NOT NULL DEFAULT 0,
  \`total_open_issues\`         INT UNSIGNED NOT NULL DEFAULT 0,

  -- Language insights
  \`primary_language\`          VARCHAR(100) DEFAULT NULL COMMENT 'Most used language by repo count',
  \`languages_used\`            JSON         DEFAULT NULL COMMENT 'Map of language -> repo count',
  \`language_diversity_score\`  DECIMAL(5,2) DEFAULT NULL COMMENT '0-100 score based on unique languages',

  -- Repository insights
  \`avg_repo_size_kb\`          DECIMAL(12,2) DEFAULT NULL,
  \`most_starred_repo\`         VARCHAR(255) DEFAULT NULL,
  \`most_starred_repo_stars\`   INT UNSIGNED DEFAULT 0,
  \`most_forked_repo\`          VARCHAR(255) DEFAULT NULL,
  \`most_forked_repo_forks\`    INT UNSIGNED DEFAULT 0,
  \`forked_repos_count\`        INT UNSIGNED NOT NULL DEFAULT 0,
  \`original_repos_count\`      INT UNSIGNED NOT NULL DEFAULT 0,
  \`archived_repos_count\`      INT UNSIGNED NOT NULL DEFAULT 0,

  -- Engagement & influence
  \`follower_following_ratio\`  DECIMAL(10,4) DEFAULT NULL COMMENT 'followers / following',
  \`stars_per_repo\`            DECIMAL(10,4) DEFAULT NULL,
  \`influence_score\`           DECIMAL(8,2)  DEFAULT NULL COMMENT 'Composite score 0-100',

  -- Account health
  \`account_age_days\`          INT UNSIGNED DEFAULT NULL,
  \`has_blog\`                  TINYINT(1)   NOT NULL DEFAULT 0,
  \`has_email\`                 TINYINT(1)   NOT NULL DEFAULT 0,
  \`has_bio\`                   TINYINT(1)   NOT NULL DEFAULT 0,
  \`profile_completeness_pct\`  DECIMAL(5,2) DEFAULT NULL COMMENT 'How filled-out the profile is (0-100)',

  -- Topics & recent activity
  \`top_topics\`                JSON DEFAULT NULL COMMENT 'Array of most common repo topics',

  PRIMARY KEY (\`id\`),
  CONSTRAINT \`fk_insights_profile\`
    FOREIGN KEY (\`profile_id\`) REFERENCES \`github_profiles\`(\`id\`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX \`idx_profile_analyzed\` (\`profile_id\`, \`analyzed_at\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table: analysis_history
-- Lightweight audit trail — one row per analysis run
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS \`analysis_history\` (
  \`id\`            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  \`profile_id\`    INT UNSIGNED NOT NULL,
  \`username\`      VARCHAR(39)  NOT NULL,
  \`status\`        ENUM('success','failed','partial') NOT NULL DEFAULT 'success',
  \`error_message\` TEXT         DEFAULT NULL,
  \`repos_fetched\` INT UNSIGNED DEFAULT 0,
  \`duration_ms\`   INT UNSIGNED DEFAULT NULL,
  \`analyzed_at\`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  CONSTRAINT \`fk_history_profile\`
    FOREIGN KEY (\`profile_id\`) REFERENCES \`github_profiles\`(\`id\`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX \`idx_history_profile\` (\`profile_id\`),
  INDEX \`idx_history_date\`    (\`analyzed_at\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

async function migrate() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
  });

  try {
    logger.info('Running database migrations...');
    await connection.query(SCHEMA);
    logger.info('✅ Migrations completed successfully.');
  } catch (err) {
    logger.error(`Migration failed: ${err.message}`);
    throw err;
  } finally {
    await connection.end();
  }
}

// Export schema SQL for documentation
const SCHEMA_EXPORT = SCHEMA;

if (require.main === module) {
  migrate()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}

module.exports = { migrate, SCHEMA_EXPORT };
