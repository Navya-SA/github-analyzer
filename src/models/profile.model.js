'use strict';

const { query, queryOne, transaction } = require('../config/database');

// ──────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────
const toDateOrNull = (val) => (val ? new Date(val) : null);

const mapGitHubProfile = (gh) => ({
  github_id:          gh.id,
  username:           gh.login,
  name:               gh.name || null,
  email:              gh.email || null,
  bio:                gh.bio || null,
  avatar_url:         gh.avatar_url || null,
  html_url:           gh.html_url || null,
  company:            gh.company || null,
  location:           gh.location || null,
  blog:               gh.blog || null,
  twitter_username:   gh.twitter_username || null,
  account_type:       gh.type || 'User',
  is_site_admin:      gh.site_admin ? 1 : 0,
  hireable:           gh.hireable === null ? null : (gh.hireable ? 1 : 0),
  public_repos:       gh.public_repos || 0,
  public_gists:       gh.public_gists || 0,
  followers:          gh.followers || 0,
  following:          gh.following || 0,
  github_created_at:  toDateOrNull(gh.created_at),
  github_updated_at:  toDateOrNull(gh.updated_at),
});

// ──────────────────────────────────────────────
// Profile CRUD
// ──────────────────────────────────────────────

const findByUsername = (username) =>
  queryOne('SELECT * FROM github_profiles WHERE username = ?', [username.toLowerCase()]);

const findById = (id) =>
  queryOne('SELECT * FROM github_profiles WHERE id = ?', [id]);

const upsertProfile = async (ghData) => {
  const p = mapGitHubProfile(ghData);

  const sql = `
    INSERT INTO github_profiles
      (github_id, username, name, email, bio, avatar_url, html_url,
       company, location, blog, twitter_username, account_type, is_site_admin,
       hireable, public_repos, public_gists, followers, following,
       github_created_at, github_updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      name = VALUES(name), email = VALUES(email), bio = VALUES(bio),
      avatar_url = VALUES(avatar_url), html_url = VALUES(html_url),
      company = VALUES(company), location = VALUES(location),
      blog = VALUES(blog), twitter_username = VALUES(twitter_username),
      account_type = VALUES(account_type), is_site_admin = VALUES(is_site_admin),
      hireable = VALUES(hireable), public_repos = VALUES(public_repos),
      public_gists = VALUES(public_gists), followers = VALUES(followers),
      following = VALUES(following), github_updated_at = VALUES(github_updated_at),
      updated_at = CURRENT_TIMESTAMP
  `;

  const values = [
    p.github_id, p.username, p.name, p.email, p.bio,
    p.avatar_url, p.html_url, p.company, p.location, p.blog,
    p.twitter_username, p.account_type, p.is_site_admin, p.hireable,
    p.public_repos, p.public_gists, p.followers, p.following,
    p.github_created_at, p.github_updated_at,
  ];

  const result = await query(sql, values);
  // After upsert, fetch the full row
  return findByUsername(p.username);
};

/**
 * List all stored profiles with their latest insights, with optional filters.
 */
const listProfiles = async ({ page = 1, limit = 20, sort = 'updated_at', order = 'DESC', search = '' } = {}) => {
  const offset = (page - 1) * limit;
  const allowedSorts = ['updated_at', 'created_at', 'username', 'followers', 'public_repos'];
  const sortCol = allowedSorts.includes(sort) ? sort : 'updated_at';
  const sortDir = order.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  let whereClause = '';
  const params = [];

  if (search) {
    whereClause = 'WHERE p.username LIKE ? OR p.name LIKE ? OR p.location LIKE ?';
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  const countSql = `SELECT COUNT(*) AS total FROM github_profiles p ${whereClause}`;
  const [{ total }] = await query(countSql, params);

  const dataSql = `
    SELECT
      p.*,
      i.total_stars_received,
      i.total_forks_received,
      i.primary_language,
      i.influence_score,
      i.profile_completeness_pct,
      i.analyzed_at AS last_analyzed_at
    FROM github_profiles p
    LEFT JOIN profile_insights i
      ON i.id = (
        SELECT id FROM profile_insights
        WHERE profile_id = p.id
        ORDER BY analyzed_at DESC LIMIT 1
      )
    ${whereClause}
    ORDER BY p.${sortCol} ${sortDir}
    LIMIT ? OFFSET ?
  `;

  const rows = await query(dataSql, [...params, limit, offset]);

  return {
    data: rows,
    pagination: {
      total: parseInt(total),
      page: parseInt(page),
      limit: parseInt(limit),
      totalPages: Math.ceil(total / limit),
    },
  };
};

/**
 * Get a single profile + all its insights + history.
 */
const getProfileDetail = async (username) => {
  const profile = await findByUsername(username);
  if (!profile) return null;

  const insights = await query(
    'SELECT * FROM profile_insights WHERE profile_id = ? ORDER BY analyzed_at DESC LIMIT 5',
    [profile.id]
  );

  const history = await query(
    'SELECT * FROM analysis_history WHERE profile_id = ? ORDER BY analyzed_at DESC LIMIT 10',
    [profile.id]
  );

  // Parse JSON fields
  const parsedInsights = insights.map((ins) => ({
    ...ins,
    languages_used: safeJsonParse(ins.languages_used),
    top_topics:     safeJsonParse(ins.top_topics),
  }));

  return { ...profile, insights: parsedInsights, history };
};

// ──────────────────────────────────────────────
// Insights
// ──────────────────────────────────────────────

const insertInsights = (profileId, insightsData) => {
  const cols = Object.keys(insightsData);
  const placeholders = cols.map(() => '?').join(', ');
  const values = cols.map((c) => insightsData[c]);

  const sql = `
    INSERT INTO profile_insights (profile_id, ${cols.join(', ')})
    VALUES (?, ${placeholders})
  `;
  return query(sql, [profileId, ...values]);
};

// ──────────────────────────────────────────────
// Analysis History
// ──────────────────────────────────────────────

const insertHistory = (historyData) => {
  const { profile_id, username, status, error_message, repos_fetched, duration_ms } = historyData;
  return query(
    `INSERT INTO analysis_history (profile_id, username, status, error_message, repos_fetched, duration_ms)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [profile_id, username, status, error_message || null, repos_fetched || 0, duration_ms || null]
  );
};

// ──────────────────────────────────────────────
// Stats
// ──────────────────────────────────────────────
const getStats = async () => {
  const [totals] = await query(`
    SELECT
      COUNT(*) AS total_profiles,
      SUM(followers) AS total_followers_tracked,
      SUM(public_repos) AS total_repos_tracked,
      MAX(updated_at) AS last_updated
    FROM github_profiles
  `);

  const topByStars = await query(`
    SELECT p.username, p.name, p.avatar_url, i.total_stars_received, i.influence_score
    FROM github_profiles p
    JOIN profile_insights i ON i.profile_id = p.id
    WHERE i.analyzed_at = (
      SELECT MAX(analyzed_at) FROM profile_insights WHERE profile_id = p.id
    )
    ORDER BY i.total_stars_received DESC
    LIMIT 5
  `);

  const topByFollowers = await query(`
    SELECT username, name, avatar_url, followers
    FROM github_profiles
    ORDER BY followers DESC
    LIMIT 5
  `);

  return { ...totals, top_by_stars: topByStars, top_by_followers: topByFollowers };
};

const safeJsonParse = (val) => {
  if (!val) return null;
  if (typeof val === 'object') return val;
  try { return JSON.parse(val); } catch { return val; }
};

module.exports = {
  findByUsername,
  findById,
  upsertProfile,
  listProfiles,
  getProfileDetail,
  insertInsights,
  insertHistory,
  getStats,
};
