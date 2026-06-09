'use strict';

/**
 * Compute derived insights from a GitHub profile + repositories.
 */

/**
 * Calculate language distribution across repos.
 * @param {Array} repos
 * @returns {{ map: Object, primary: string|null, diversityScore: number }}
 */
const computeLanguageInsights = (repos) => {
  const languageMap = {};

  for (const repo of repos) {
    if (repo.language) {
      languageMap[repo.language] = (languageMap[repo.language] || 0) + 1;
    }
  }

  const totalWithLang = Object.values(languageMap).reduce((a, b) => a + b, 0);
  if (totalWithLang === 0) return { map: {}, primary: null, diversityScore: 0 };

  // Primary = most used by repo count
  const primary = Object.entries(languageMap).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  // Diversity score: Shannon entropy normalized to 0-100
  const uniqueLangs = Object.keys(languageMap).length;
  let entropy = 0;
  for (const count of Object.values(languageMap)) {
    const p = count / totalWithLang;
    entropy -= p * Math.log2(p);
  }
  const maxEntropy = uniqueLangs > 1 ? Math.log2(uniqueLangs) : 1;
  const diversityScore = parseFloat(((entropy / maxEntropy) * 100).toFixed(2));

  return { map: languageMap, primary, diversityScore };
};

/**
 * Compute top topics across all repos.
 * @param {Array} repos
 * @returns {string[]}
 */
const computeTopTopics = (repos) => {
  const topicCounts = {};
  for (const repo of repos) {
    for (const topic of repo.topics || []) {
      topicCounts[topic] = (topicCounts[topic] || 0) + 1;
    }
  }
  return Object.entries(topicCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([topic]) => topic);
};

/**
 * Compute a composite influence score (0–100) based on stars, followers, forks.
 */
const computeInfluenceScore = ({ totalStars, followers, totalForks, publicRepos }) => {
  if (publicRepos === 0 && followers === 0) return 0;

  // Logarithmic scaling to prevent astronomical values dominating
  const starScore = Math.min(Math.log10(totalStars + 1) * 20, 40);         // max 40
  const followerScore = Math.min(Math.log10(followers + 1) * 20, 35);      // max 35
  const forkScore = Math.min(Math.log10(totalForks + 1) * 10, 25);         // max 25

  return parseFloat((starScore + followerScore + forkScore).toFixed(2));
};

/**
 * Profile completeness: percentage of optional profile fields filled in.
 */
const computeProfileCompleteness = (profile) => {
  const fields = ['name', 'email', 'bio', 'company', 'location', 'blog', 'twitter_username', 'hireable'];
  const filled = fields.filter((f) => profile[f] !== null && profile[f] !== '' && profile[f] !== undefined).length;
  return parseFloat(((filled / fields.length) * 100).toFixed(2));
};

/**
 * Main entry point — compute all insights for a profile + repos.
 * @param {Object} profile  Raw GitHub API user object
 * @param {Array}  repos    Array of repo objects
 * @returns {Object} Insights ready to be stored
 */
const computeInsights = (profile, repos) => {
  const originalRepos = repos.filter((r) => !r.fork);
  const forkedRepos   = repos.filter((r) => r.fork);
  const archivedRepos = repos.filter((r) => r.archived);

  const totalStars  = repos.reduce((s, r) => s + (r.stargazers_count || 0), 0);
  const totalForks  = repos.reduce((s, r) => s + (r.forks_count || 0), 0);
  const totalWatchers = repos.reduce((s, r) => s + (r.watchers_count || 0), 0);
  const totalOpenIssues = repos.reduce((s, r) => s + (r.open_issues_count || 0), 0);

  const sortedByStars = [...repos].sort((a, b) => b.stargazers_count - a.stargazers_count);
  const sortedByForks = [...repos].sort((a, b) => b.forks_count - a.forks_count);

  const mostStarred = sortedByStars[0];
  const mostForked  = sortedByForks[0];

  const totalSizeKb = repos.reduce((s, r) => s + (r.size || 0), 0);
  const avgRepoSizeKb = repos.length > 0 ? parseFloat((totalSizeKb / repos.length).toFixed(2)) : 0;

  const { map: languageMap, primary: primaryLanguage, diversityScore } = computeLanguageInsights(repos);
  const topTopics = computeTopTopics(repos);

  const followers  = profile.followers || 0;
  const following  = profile.following || 0;
  const ffRatio    = following > 0 ? parseFloat((followers / following).toFixed(4)) : followers;
  const starsPerRepo = repos.length > 0 ? parseFloat((totalStars / repos.length).toFixed(4)) : 0;

  const influenceScore = computeInfluenceScore({
    totalStars, followers, totalForks, publicRepos: repos.length,
  });

  const profileCompleteness = computeProfileCompleteness(profile);

  const accountCreated = profile.created_at ? new Date(profile.created_at) : null;
  const accountAgeDays = accountCreated
    ? Math.floor((Date.now() - accountCreated.getTime()) / 86400000)
    : null;

  return {
    total_stars_received:      totalStars,
    total_forks_received:      totalForks,
    total_watchers:            totalWatchers,
    total_open_issues:         totalOpenIssues,
    primary_language:          primaryLanguage,
    languages_used:            JSON.stringify(languageMap),
    language_diversity_score:  diversityScore,
    avg_repo_size_kb:          avgRepoSizeKb,
    most_starred_repo:         mostStarred?.name || null,
    most_starred_repo_stars:   mostStarred?.stargazers_count || 0,
    most_forked_repo:          mostForked?.name || null,
    most_forked_repo_forks:    mostForked?.forks_count || 0,
    forked_repos_count:        forkedRepos.length,
    original_repos_count:      originalRepos.length,
    archived_repos_count:      archivedRepos.length,
    follower_following_ratio:  ffRatio,
    stars_per_repo:            starsPerRepo,
    influence_score:           influenceScore,
    account_age_days:          accountAgeDays,
    has_blog:                  profile.blog ? 1 : 0,
    has_email:                 profile.email ? 1 : 0,
    has_bio:                   profile.bio ? 1 : 0,
    profile_completeness_pct:  profileCompleteness,
    top_topics:                JSON.stringify(topTopics),
  };
};

module.exports = { computeInsights };
