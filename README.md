# GitHub Profile Analyzer API

A production-ready backend service that fetches public GitHub profile data, computes rich analytics, and persists results in a MySQL database.

---

## Features

| Feature | Details |
|---|---|
| **Analyze any GitHub user** | `POST /api/profiles/analyze/:username` — fetches profile + all public repos |
| **Rich computed insights** | Stars, forks, language distribution, diversity score, influence score, profile completeness |
| **Paginated profile list** | Search, sort, and page through all stored profiles |
| **Single profile detail** | Full profile with up to 5 insight snapshots and 10 analysis runs |
| **Aggregate stats** | Top profiles by stars / followers, totals across the database |
| **Delete profile** | Removes a profile and all associated data (cascade) |
| **Re-analysis** | Calling analyze again refreshes the stored data and appends a new insight snapshot |
| **Security** | Helmet, CORS, rate limiting, input validation |
| **Logging** | Winston (console + rotating file logs) |

---

## Tech Stack

- **Runtime**: Node.js 18+
- **Framework**: Express.js 4
- **Database**: MySQL 8+ (via `mysql2` promise pool)
- **External API**: GitHub REST API v3
- **Testing**: Jest + Supertest (21 tests, all mocked — no DB needed)

---

## Getting Started

### Prerequisites

- Node.js ≥ 18
- MySQL 8+
- (Optional) A GitHub Personal Access Token for higher rate limits

### 1. Clone & Install

```bash
git clone https://github.com/YOUR_USERNAME/github-profile-analyzer.git
cd github-profile-analyzer
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env`:

```env
PORT=3000
NODE_ENV=development

DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=github_analyzer

# Optional but strongly recommended (unauthenticated = 60 req/hr, authenticated = 5000 req/hr)
GITHUB_TOKEN=ghp_xxxxxxxxxxxxxxxxxxxx

RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX=100
```

### 3. Set up the database

The server auto-runs migrations on startup (`CREATE IF NOT EXISTS`). You can also run them manually:

```bash
npm run db:migrate
```

### 4. Start the server

```bash
# Development (auto-restart)
npm run dev

# Production
npm start
```

### 5. Run tests

```bash
npm test
```

---

## API Reference

### Base URL
```
http://localhost:3000
```

---

### `POST /api/profiles/analyze/:username`

Fetch a GitHub profile + repositories, compute insights, and store everything.

**Parameters**

| Name | In | Type | Required | Description |
|---|---|---|---|---|
| `username` | path | string | ✅ | GitHub username (1-39 chars, alphanumeric + hyphens) |

**Responses**

| Status | Meaning |
|---|---|
| `201` | Analysis complete. Returns full profile + latest insights. |
| `404` | GitHub user not found. |
| `422` | Invalid username format. |
| `429` | GitHub API rate limit exceeded. |

**Example**
```bash
curl -X POST http://localhost:3000/api/profiles/analyze/torvalds
```

```json
{
  "success": true,
  "message": "Successfully analyzed GitHub profile: torvalds",
  "data": {
    "id": 1,
    "username": "torvalds",
    "name": "Linus Torvalds",
    "followers": 220000,
    "public_repos": 7,
    "insights": [
      {
        "total_stars_received": 225000,
        "primary_language": "C",
        "influence_score": 99.8,
        "profile_completeness_pct": 75.0,
        "languages_used": { "C": 4, "Python": 1 },
        "top_topics": []
      }
    ]
  }
}
```

---

### `GET /api/profiles`

List all stored profiles with pagination, search, and sorting.

**Query Parameters**

| Param | Type | Default | Description |
|---|---|---|---|
| `page` | int | `1` | Page number |
| `limit` | int | `20` | Results per page (max 100) |
| `sort` | string | `updated_at` | One of: `updated_at`, `created_at`, `username`, `followers`, `public_repos` |
| `order` | string | `DESC` | `ASC` or `DESC` |
| `search` | string | — | Partial match on `username`, `name`, or `location` |

**Example**
```bash
curl "http://localhost:3000/api/profiles?sort=followers&order=DESC&limit=5"
```

---

### `GET /api/profiles/:username`

Get a single stored profile with up to 5 insight snapshots and 10 analysis history entries.

```bash
curl http://localhost:3000/api/profiles/torvalds
```

Returns `404` if the profile has never been analyzed.

---

### `GET /api/profiles/stats/overview`

Aggregate statistics across all stored profiles.

```bash
curl http://localhost:3000/api/profiles/stats/overview
```

```json
{
  "data": {
    "total_profiles": 42,
    "total_followers_tracked": 1500000,
    "total_repos_tracked": 3200,
    "top_by_stars": [ ... ],
    "top_by_followers": [ ... ]
  }
}
```

---

### `DELETE /api/profiles/:username`

Remove a profile and all its associated insights and history (cascade delete).

```bash
curl -X DELETE http://localhost:3000/api/profiles/torvalds
```

---

### `GET /api/health`

Service health check.

```bash
curl http://localhost:3000/api/health
```

---

## Computed Insights

Every analysis run stores the following in `profile_insights`:

| Field | Description |
|---|---|
| `total_stars_received` | Sum of stargazers across all public repos |
| `total_forks_received` | Sum of forks |
| `total_watchers` | Sum of watchers |
| `total_open_issues` | Sum of open issues |
| `primary_language` | Most used language (by repo count) |
| `languages_used` | JSON map: `{ "Python": 12, "Go": 3, ... }` |
| `language_diversity_score` | 0–100 normalized Shannon entropy |
| `avg_repo_size_kb` | Average repository size |
| `most_starred_repo` | Name of the most-starred repo |
| `most_forked_repo` | Name of the most-forked repo |
| `forked_repos_count` / `original_repos_count` | Split of fork vs. original work |
| `archived_repos_count` | Number of archived repos |
| `follower_following_ratio` | `followers ÷ following` |
| `stars_per_repo` | Average stars per repository |
| `influence_score` | Composite 0–100 score (log-scaled stars + followers + forks) |
| `account_age_days` | Days since GitHub account creation |
| `profile_completeness_pct` | % of optional profile fields filled in |
| `top_topics` | Top 10 most common repository topics |
| `has_blog` / `has_email` / `has_bio` | Boolean profile health flags |

---

## Database Schema

Three tables with foreign-key cascades:

```
github_profiles      — one row per GitHub user (upserted on re-analysis)
  └─ profile_insights — one row per analysis run (history preserved)
  └─ analysis_history — lightweight audit log per run
```

See [`docs/schema.sql`](docs/schema.sql) for the full DDL.

---

## Project Structure

```
src/
├── app.js                    # Express app setup
├── server.js                 # Entry point (DB connect → migrate → listen)
├── config/
│   ├── database.js           # MySQL pool + query helpers
│   └── migrate.js            # Idempotent schema migrations
├── controllers/
│   └── profile.controller.js # Request handlers
├── middleware/
│   ├── errorHandler.js       # 404 + global error middleware
│   └── validate.js           # express-validator rules
├── models/
│   └── profile.model.js      # All DB operations
├── routes/
│   └── profile.routes.js     # Route definitions
├── services/
│   ├── analyzer.service.js   # Pure insight computation functions
│   └── github.service.js     # GitHub API client
└── utils/
    ├── logger.js              # Winston logger
    └── response.js            # Standard response helpers
tests/
└── api.test.js               # 21 tests (mocked DB + GitHub)
docs/
└── schema.sql                # Exported database schema
```

---

## Environment Variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `PORT` | No | `3000` | HTTP server port |
| `NODE_ENV` | No | `development` | `development` / `production` / `test` |
| `DB_HOST` | Yes | `localhost` | MySQL host |
| `DB_PORT` | No | `3306` | MySQL port |
| `DB_USER` | Yes | `root` | MySQL user |
| `DB_PASSWORD` | Yes | — | MySQL password |
| `DB_NAME` | Yes | `github_analyzer` | Database name |
| `GITHUB_TOKEN` | No | — | GitHub PAT (strongly recommended) |
| `RATE_LIMIT_WINDOW_MS` | No | `900000` | Rate limit window (15 min) |
| `RATE_LIMIT_MAX` | No | `100` | Max requests per window |

---

## License

MIT
