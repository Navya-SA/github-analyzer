'use strict';

/**
 * Tests for GitHub Profile Analyzer API
 * Uses supertest to hit the Express app without DB (mocked).
 */

const request = require('supertest');

// ─── Mock dependencies that require MySQL ────────────────────────────────────
jest.mock('../src/config/database', () => ({
  testConnection: jest.fn().mockResolvedValue(true),
  query:    jest.fn(),
  queryOne: jest.fn(),
  transaction: jest.fn(),
}));

jest.mock('../src/config/migrate', () => ({
  migrate: jest.fn().mockResolvedValue(true),
}));

jest.mock('../src/services/github.service');
jest.mock('../src/models/profile.model');

const db         = require('../src/config/database');
const github     = require('../src/services/github.service');
const Profile    = require('../src/models/profile.model');
const app        = require('../src/app');

// ─── Fixtures ────────────────────────────────────────────────────────────────
const mockGhUser = {
  id: 583231, login: 'octocat', name: 'The Octocat',
  email: 'octocat@github.com', bio: 'A cool cat', avatar_url: 'https://avatars.githubusercontent.com/u/583231',
  html_url: 'https://github.com/octocat', company: '@github', location: 'San Francisco, CA',
  blog: 'https://github.blog', twitter_username: null, type: 'User',
  site_admin: false, hireable: null, public_repos: 8, public_gists: 8,
  followers: 14000, following: 9, created_at: '2011-01-25T18:44:36Z',
  updated_at: '2023-09-26T00:00:00Z',
};

const mockRepos = [
  { name: 'Hello-World', language: 'JavaScript', stargazers_count: 2000, forks_count: 300, watchers_count: 2000,
    open_issues_count: 5, size: 1024, fork: false, archived: false, topics: ['demo'] },
  { name: 'linguist', language: 'Ruby', stargazers_count: 11000, forks_count: 4000, watchers_count: 11000,
    open_issues_count: 12, size: 5120, fork: false, archived: false, topics: ['language', 'detection'] },
];

const mockProfileRow = {
  id: 1, github_id: 583231, username: 'octocat', name: 'The Octocat',
  followers: 14000, public_repos: 8, created_at: new Date(), updated_at: new Date(),
};

const mockDetail = {
  ...mockProfileRow,
  insights: [{ id: 1, total_stars_received: 13000, influence_score: 72.5, languages_used: {}, top_topics: [] }],
  history:  [{ id: 1, status: 'success', repos_fetched: 2, duration_ms: 400 }],
};

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('GET /', () => {
  it('returns welcome message', async () => {
    const res = await request(app).get('/');
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toMatch(/GitHub Profile Analyzer/);
  });
});

describe('GET /api/health', () => {
  it('returns health status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.statusCode).toBe(200);
    expect(res.body.data.status).toBe('ok');
  });
});

describe('POST /api/profiles/analyze/:username', () => {
  beforeEach(() => {
    github.fetchUserProfile.mockResolvedValue(mockGhUser);
    github.fetchUserRepos.mockResolvedValue(mockRepos);
    Profile.upsertProfile.mockResolvedValue(mockProfileRow);
    Profile.insertInsights.mockResolvedValue([{ insertId: 1 }]);
    Profile.insertHistory.mockResolvedValue();
    Profile.getProfileDetail.mockResolvedValue(mockDetail);
  });

  it('analyzes a valid username and returns 201', async () => {
    const res = await request(app).post('/api/profiles/analyze/octocat');
    expect(res.statusCode).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.username).toBe('octocat');
  });

  it('returns 404 when GitHub user not found', async () => {
    github.fetchUserProfile.mockRejectedValue({ statusCode: 404, message: "GitHub user 'nobody' not found." });
    const res = await request(app).post('/api/profiles/analyze/nobody');
    expect(res.statusCode).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('returns 422 for invalid username', async () => {
    const res = await request(app).post('/api/profiles/analyze/invalid--username!!');
    expect(res.statusCode).toBe(422);
  });

  it('returns 429 when GitHub rate limit is hit', async () => {
    github.fetchUserProfile.mockRejectedValue({ statusCode: 429, message: 'GitHub API rate limit exceeded.' });
    const res = await request(app).post('/api/profiles/analyze/octocat');
    expect(res.statusCode).toBe(429);
  });
});

describe('GET /api/profiles', () => {
  it('lists profiles with pagination', async () => {
    Profile.listProfiles.mockResolvedValue({
      data: [mockProfileRow],
      pagination: { total: 1, page: 1, limit: 20, totalPages: 1 },
    });
    const res = await request(app).get('/api/profiles');
    expect(res.statusCode).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.pagination.total).toBe(1);
  });

  it('accepts valid query parameters', async () => {
    Profile.listProfiles.mockResolvedValue({ data: [], pagination: { total: 0, page: 2, limit: 10, totalPages: 0 } });
    const res = await request(app).get('/api/profiles?page=2&limit=10&sort=followers&order=DESC&search=cat');
    expect(res.statusCode).toBe(200);
  });

  it('rejects invalid sort field', async () => {
    const res = await request(app).get('/api/profiles?sort=invalid_field');
    expect(res.statusCode).toBe(422);
  });
});

describe('GET /api/profiles/:username', () => {
  it('returns a stored profile', async () => {
    Profile.getProfileDetail.mockResolvedValue(mockDetail);
    const res = await request(app).get('/api/profiles/octocat');
    expect(res.statusCode).toBe(200);
    expect(res.body.data.username).toBe('octocat');
    expect(res.body.data.insights).toBeDefined();
  });

  it('returns 404 for unknown profile', async () => {
    Profile.getProfileDetail.mockResolvedValue(null);
    const res = await request(app).get('/api/profiles/unknownxyz');
    expect(res.statusCode).toBe(404);
  });
});

describe('GET /api/profiles/stats/overview', () => {
  it('returns aggregate stats', async () => {
    Profile.getStats.mockResolvedValue({
      total_profiles: 5, total_followers_tracked: 50000,
      top_by_stars: [], top_by_followers: [],
    });
    const res = await request(app).get('/api/profiles/stats/overview');
    expect(res.statusCode).toBe(200);
    expect(res.body.data.total_profiles).toBe(5);
  });
});

describe('DELETE /api/profiles/:username', () => {
  it('deletes an existing profile', async () => {
    Profile.findByUsername.mockResolvedValue(mockProfileRow);
    db.query.mockResolvedValue([{ affectedRows: 1 }]);
    const res = await request(app).delete('/api/profiles/octocat');
    expect(res.statusCode).toBe(200);
    expect(res.body.data.username).toBe('octocat');
  });

  it('returns 404 when deleting non-existent profile', async () => {
    Profile.findByUsername.mockResolvedValue(null);
    const res = await request(app).delete('/api/profiles/ghost123');
    expect(res.statusCode).toBe(404);
  });
});

describe('404 handler', () => {
  it('returns 404 for unknown routes', async () => {
    const res = await request(app).get('/api/nonexistent');
    expect(res.statusCode).toBe(404);
    expect(res.body.success).toBe(false);
  });
});

// ─── Unit: analyzer.service ───────────────────────────────────────────────────
describe('Analyzer Service - computeInsights', () => {
  const { computeInsights } = require('../src/services/analyzer.service');

  it('computes correct total stars', () => {
    const insights = computeInsights(mockGhUser, mockRepos);
    expect(insights.total_stars_received).toBe(13000);
  });

  it('identifies correct primary language', () => {
    const insights = computeInsights(mockGhUser, mockRepos);
    // linguist (Ruby) and Hello-World (JS) — tied; first alphabetically wins by sort
    expect(['JavaScript', 'Ruby']).toContain(insights.primary_language);
  });

  it('handles empty repos gracefully', () => {
    const insights = computeInsights(mockGhUser, []);
    expect(insights.total_stars_received).toBe(0);
    expect(insights.primary_language).toBeNull();
    expect(insights.influence_score).toBeGreaterThanOrEqual(0);
  });

  it('computes influence_score in range 0-100', () => {
    const insights = computeInsights(mockGhUser, mockRepos);
    expect(insights.influence_score).toBeGreaterThanOrEqual(0);
    expect(insights.influence_score).toBeLessThanOrEqual(100);
  });

  it('computes follower/following ratio', () => {
    const insights = computeInsights(mockGhUser, mockRepos);
    // 14000 / 9 ≈ 1555.5556
    expect(insights.follower_following_ratio).toBeCloseTo(14000 / 9, 2);
  });

  it('counts forked vs original repos', () => {
    const reposWithFork = [...mockRepos, { ...mockRepos[0], fork: true, name: 'forked-repo' }];
    const insights = computeInsights(mockGhUser, reposWithFork);
    expect(insights.forked_repos_count).toBe(1);
    expect(insights.original_repos_count).toBe(2);
  });
});
