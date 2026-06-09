const axios = require('axios');
const logger = require('../utils/logger');

const BASE_URL = 'https://api.github.com';

const buildHeaders = () => {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (process.env.GITHUB_TOKEN) {
    headers['Authorization'] = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
};

const githubClient = axios.create({
  baseURL: BASE_URL,
  timeout: 10000,
  headers: buildHeaders(),
});

// Intercept to log rate-limit headers
githubClient.interceptors.response.use(
  (response) => {
    const remaining = response.headers['x-ratelimit-remaining'];
    const limit = response.headers['x-ratelimit-limit'];
    if (remaining !== undefined) {
      logger.debug(`GitHub API rate limit: ${remaining}/${limit} remaining`);
    }
    return response;
  },
  (error) => {
    const status = error.response?.status;
    const msg = error.response?.data?.message || error.message;
    if (status === 403 && msg.toLowerCase().includes('rate limit')) {
      const reset = error.response.headers['x-ratelimit-reset'];
      const resetTime = reset ? new Date(reset * 1000).toISOString() : 'unknown';
      logger.warn(`GitHub API rate limit hit. Resets at ${resetTime}`);
    }
    return Promise.reject(error);
  }
);

/**
 * Fetch a GitHub user's public profile.
 * @param {string} username
 * @returns {Object} GitHub user object
 */
const fetchUserProfile = async (username) => {
  try {
    const { data } = await githubClient.get(`/users/${username}`);
    return data;
  } catch (error) {
    const status = error.response?.status;
    if (status === 404) throw { statusCode: 404, message: `GitHub user '${username}' not found.` };
    if (status === 403) throw { statusCode: 429, message: 'GitHub API rate limit exceeded. Try again later.' };
    if (status === 401) throw { statusCode: 401, message: 'Invalid GitHub token.' };
    throw { statusCode: 502, message: `GitHub API error: ${error.response?.data?.message || error.message}` };
  }
};

/**
 * Fetch all public repositories for a user (handles pagination).
 * @param {string} username
 * @param {number} maxPages - Safety cap (default 10 = up to 1000 repos)
 * @returns {Array}
 */
const fetchUserRepos = async (username, maxPages = 10) => {
  const repos = [];
  let page = 1;

  while (page <= maxPages) {
    try {
      const { data } = await githubClient.get(`/users/${username}/repos`, {
        params: { per_page: 100, page, sort: 'updated', type: 'all' },
      });

      if (!data.length) break;
      repos.push(...data);
      if (data.length < 100) break; // Last page
      page++;
    } catch (error) {
      const status = error.response?.status;
      if (status === 404) throw { statusCode: 404, message: `GitHub user '${username}' not found.` };
      if (status === 403) throw { statusCode: 429, message: 'GitHub API rate limit exceeded.' };
      // Non-fatal: return what we have
      logger.warn(`Error fetching repos page ${page} for ${username}: ${error.message}`);
      break;
    }
  }

  logger.debug(`Fetched ${repos.length} repos for ${username}`);
  return repos;
};

/**
 * Fetch pinned / public events (for recent activity insights).
 * @param {string} username
 * @returns {Array}
 */
const fetchUserEvents = async (username) => {
  try {
    const { data } = await githubClient.get(`/users/${username}/events/public`, {
      params: { per_page: 30 },
    });
    return data;
  } catch (error) {
    logger.warn(`Could not fetch events for ${username}: ${error.message}`);
    return [];
  }
};

module.exports = { fetchUserProfile, fetchUserRepos, fetchUserEvents };
