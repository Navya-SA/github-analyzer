'use strict';

const { fetchUserProfile, fetchUserRepos } = require('../services/github.service');
const { computeInsights } = require('../services/analyzer.service');
const ProfileModel = require('../models/profile.model');
const { successResponse, errorResponse, paginatedResponse } = require('../utils/response');
const logger = require('../utils/logger');

// ──────────────────────────────────────────────────────────────────────────────
// POST /api/profiles/analyze/:username
// Fetch from GitHub, compute insights, upsert to DB
// ──────────────────────────────────────────────────────────────────────────────
const analyzeProfile = async (req, res) => {
  const { username } = req.params;
  const startTime = Date.now();

  logger.info(`Analysis requested for: ${username}`);

  let profileRow = null;

  try {
    // 1. Fetch from GitHub
    const [ghProfile, ghRepos] = await Promise.all([
      fetchUserProfile(username),
      fetchUserRepos(username),
    ]);

    // 2. Upsert core profile
    profileRow = await ProfileModel.upsertProfile(ghProfile);

    // 3. Compute insights
    const insights = computeInsights(ghProfile, ghRepos);

    // 4. Store insights
    await ProfileModel.insertInsights(profileRow.id, insights);

    // 5. Log history
    await ProfileModel.insertHistory({
      profile_id:    profileRow.id,
      username:      profileRow.username,
      status:        'success',
      repos_fetched: ghRepos.length,
      duration_ms:   Date.now() - startTime,
    });

    // 6. Return enriched response
    const detail = await ProfileModel.getProfileDetail(profileRow.username);
    const duration = Date.now() - startTime;
    logger.info(`Analysis completed for ${username} in ${duration}ms`);

    return successResponse(res, detail, `Successfully analyzed GitHub profile: ${username}`, 201);
  } catch (err) {
    const duration = Date.now() - startTime;

    // Log failed analysis if we have a profile row
    if (profileRow) {
      await ProfileModel.insertHistory({
        profile_id:    profileRow.id,
        username:      profileRow.username,
        status:        'failed',
        error_message: err.message,
        duration_ms:   duration,
      }).catch(() => {});
    }

    logger.error(`Analysis failed for ${username}: ${err.message}`);

    if (err.statusCode) {
      return errorResponse(res, err.message, err.statusCode);
    }
    return errorResponse(res, 'Failed to analyze GitHub profile.', 500);
  }
};

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/profiles
// List all stored profiles with pagination + search
// ──────────────────────────────────────────────────────────────────────────────
const listProfiles = async (req, res) => {
  try {
    const { page = 1, limit = 20, sort = 'updated_at', order = 'DESC', search = '' } = req.query;

    const parsedLimit = Math.min(parseInt(limit) || 20, 100);
    const parsedPage  = Math.max(parseInt(page) || 1, 1);

    const { data, pagination } = await ProfileModel.listProfiles({
      page: parsedPage,
      limit: parsedLimit,
      sort,
      order,
      search,
    });

    return paginatedResponse(res, data, pagination, 'Profiles retrieved successfully');
  } catch (err) {
    logger.error(`listProfiles error: ${err.message}`);
    return errorResponse(res, 'Failed to retrieve profiles.', 500);
  }
};

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/profiles/:username
// Fetch a single stored profile with insights & history
// ──────────────────────────────────────────────────────────────────────────────
const getProfile = async (req, res) => {
  try {
    const { username } = req.params;
    const profile = await ProfileModel.getProfileDetail(username);

    if (!profile) {
      return errorResponse(
        res,
        `Profile '${username}' not found. Use POST /api/profiles/analyze/${username} to analyze it first.`,
        404
      );
    }

    return successResponse(res, profile, 'Profile retrieved successfully');
  } catch (err) {
    logger.error(`getProfile error: ${err.message}`);
    return errorResponse(res, 'Failed to retrieve profile.', 500);
  }
};

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/profiles/stats/overview
// Aggregate stats across all stored profiles
// ──────────────────────────────────────────────────────────────────────────────
const getStats = async (req, res) => {
  try {
    const stats = await ProfileModel.getStats();
    return successResponse(res, stats, 'Stats retrieved successfully');
  } catch (err) {
    logger.error(`getStats error: ${err.message}`);
    return errorResponse(res, 'Failed to retrieve stats.', 500);
  }
};

// ──────────────────────────────────────────────────────────────────────────────
// DELETE /api/profiles/:username
// Remove a profile and all associated data
// ──────────────────────────────────────────────────────────────────────────────
const deleteProfile = async (req, res) => {
  try {
    const { username } = req.params;
    const profile = await ProfileModel.findByUsername(username);

    if (!profile) {
      return errorResponse(res, `Profile '${username}' not found.`, 404);
    }

    const { query } = require('../config/database');
    await query('DELETE FROM github_profiles WHERE id = ?', [profile.id]);

    logger.info(`Profile deleted: ${username}`);
    return successResponse(res, { username }, 'Profile deleted successfully');
  } catch (err) {
    logger.error(`deleteProfile error: ${err.message}`);
    return errorResponse(res, 'Failed to delete profile.', 500);
  }
};

module.exports = { analyzeProfile, listProfiles, getProfile, getStats, deleteProfile };
