CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'author',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'author',
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS authors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  twitter TEXT NOT NULL DEFAULT '',
  instagram TEXT NOT NULL DEFAULT '',
  linkedin TEXT NOT NULL DEFAULT ''
);

-- Curated Meet the Team page (About). Separate from article authors / admin users.
CREATE TABLE IF NOT EXISTS team_page_members (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  role_title TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  twitter TEXT NOT NULL DEFAULT '',
  instagram TEXT NOT NULL DEFAULT '',
  linkedin TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_team_page_sort ON team_page_members(sort_order);

CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  excerpt TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  featured_image TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'formula-1',
  content_type TEXT NOT NULL DEFAULT 'news',
  tags_json TEXT NOT NULL DEFAULT '[]',
  author TEXT NOT NULL DEFAULT '',
  author_id TEXT NOT NULL DEFAULT '',
  editor TEXT NOT NULL DEFAULT '',
  editor_id TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT NOT NULL DEFAULT '',
  reviewed_by_id TEXT NOT NULL DEFAULT '',
  reviewed_at INTEGER,
  status TEXT NOT NULL DEFAULT 'draft', -- draft | ready_for_review | published | scheduled
  featured INTEGER NOT NULL DEFAULT 0,
  scheduled_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER,
  -- Set only when a story first goes live and Slack announcing is on.
  slack_pending INTEGER NOT NULL DEFAULT 0,
  slack_claimed_at INTEGER,
  slack_notified_at INTEGER,
  -- Set only when a story first goes live and Discord announcing is on.
  discord_pending INTEGER NOT NULL DEFAULT 0,
  discord_claimed_at INTEGER,
  discord_notified_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_articles_status ON articles(status);
CREATE INDEX IF NOT EXISTS idx_articles_category ON articles(category);
CREATE INDEX IF NOT EXISTS idx_articles_published_at ON articles(published_at);
CREATE INDEX IF NOT EXISTS idx_articles_status_published_at ON articles(status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_articles_created_at ON articles(created_at);

-- Previous slugs, so a renamed article 301s from the URL Google already knows.
CREATE TABLE IF NOT EXISTS article_slug_redirects (
  slug TEXT PRIMARY KEY,
  article_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS article_versions (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  edited_by TEXT NOT NULL DEFAULT '',
  edited_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_versions_article ON article_versions(article_id, edited_at DESC);

CREATE TABLE IF NOT EXISTS games_content (
  id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS quizzes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'formula-1',
  featured_image TEXT NOT NULL DEFAULT '',
  questions_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  alt TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  created_by TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_media_created ON media(created_at DESC);

CREATE TABLE IF NOT EXISTS newsletters (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  preview_text TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  edition TEXT NOT NULL DEFAULT 'all',
  status TEXT NOT NULL DEFAULT 'draft',
  recipient_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  sent_at INTEGER,
  created_by TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS newsletter_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  preview_text TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  created_by TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL DEFAULT 'footer',
  edition TEXT NOT NULL DEFAULT 'all',
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS contact_submissions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  found_us TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS team_applications (
  id TEXT PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT NOT NULL,
  instagram TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL,
  why TEXT NOT NULL,
  portfolio_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS page_views (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  article_slug TEXT NOT NULL DEFAULT '',
  referrer TEXT NOT NULL DEFAULT '',     -- legacy rows only; newer rows use source
  visitor_id TEXT NOT NULL DEFAULT '',   -- GA-style client ID (one per browser)
  session_id TEXT NOT NULL DEFAULT '',   -- ends after 30 minutes of inactivity
  source TEXT NOT NULL DEFAULT '',       -- session source: utm_source, referrer host, or (direct)
  country TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT '',
  day TEXT NOT NULL,                     -- Europe/Dublin calendar day (UTC for legacy rows)
  hour INTEGER,                          -- Europe/Dublin hour; NULL for legacy rows
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_page_views_day ON page_views(day);
CREATE INDEX IF NOT EXISTS idx_page_views_created ON page_views(created_at);
CREATE INDEX IF NOT EXISTS idx_page_views_path ON page_views(path);
CREATE INDEX IF NOT EXISTS idx_page_views_slug ON page_views(article_slug);

-- Shared staff stats result. Recomputed at most every 6 hours instead of scanning page_views per visit.
CREATE TABLE IF NOT EXISTS stats_snapshots (
  cache_key TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  stored_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS article_likes (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(article_id, visitor_id)
);

CREATE INDEX IF NOT EXISTS idx_article_likes_article ON article_likes(article_id);

CREATE TABLE IF NOT EXISTS article_comments (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_email TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected
  visitor_id TEXT NOT NULL DEFAULT '',
  parent_id TEXT NOT NULL DEFAULT '',     -- top-level comment this replies to; '' for top-level
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  reviewed_by TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_article_comments_article ON article_comments(article_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_article_comments_status ON article_comments(status, created_at);

CREATE TABLE IF NOT EXISTS article_shares (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT '',
  visitor_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_article_shares_article ON article_shares(article_id);

CREATE TABLE IF NOT EXISTS ads (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  placement TEXT NOT NULL DEFAULT 'article-sidebar',
  image_url TEXT NOT NULL DEFAULT '',
  target_url TEXT NOT NULL DEFAULT '',
  html TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  starts_at INTEGER,
  ends_at INTEGER,
  impressions INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ads_placement ON ads(placement, active);

CREATE TABLE IF NOT EXISTS seo_overrides (
  article_id TEXT PRIMARY KEY,
  meta_title TEXT NOT NULL DEFAULT '',
  meta_description TEXT NOT NULL DEFAULT '',
  focus_keyphrase TEXT NOT NULL DEFAULT '',
  no_index INTEGER NOT NULL DEFAULT 0
);

-- Last-good race calendar snapshot (Worker cron + /api/schedule)
CREATE TABLE IF NOT EXISTS schedule_snapshot (
  id TEXT PRIMARY KEY,
  events_json TEXT NOT NULL DEFAULT '[]',
  sources_json TEXT NOT NULL DEFAULT '{}',
  synced_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_password_resets_email ON password_resets(email);

CREATE TABLE IF NOT EXISTS polls (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'formula-1',
  kind TEXT NOT NULL DEFAULT 'poll',
  featured_image TEXT NOT NULL DEFAULT '',
  questions_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft',
  closes_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_polls_status_kind ON polls(status, kind, updated_at DESC);

CREATE TABLE IF NOT EXISTS poll_votes (
  id TEXT PRIMARY KEY,
  poll_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  option_id TEXT NOT NULL,
  other_text TEXT NOT NULL DEFAULT '',
  other_key TEXT NOT NULL DEFAULT '',
  voter_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(poll_id, question_id, voter_id)
);

CREATE INDEX IF NOT EXISTS idx_poll_votes_poll ON poll_votes(poll_id, question_id, option_id);

CREATE TABLE IF NOT EXISTS poll_hidden_writeins (
  poll_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  other_key TEXT NOT NULL,
  PRIMARY KEY (poll_id, question_id, other_key)
);

CREATE TABLE IF NOT EXISTS poll_vote_requests (
  voter_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_poll_vote_requests_voter ON poll_vote_requests(voter_id, created_at);

INSERT OR IGNORE INTO polls (id, title, slug, description, category, kind, featured_image, questions_json, status, closes_at, created_at, updated_at)
VALUES (
  'seed-wheel-to-wheel',
  'Which series delivers the best wheel-to-wheel racing right now?',
  'best-wheel-to-wheel',
  'Cast your vote and see what other fans think.',
  'other',
  'poll',
  '',
  '[{"id":"series","prompt":"Which series delivers the best wheel-to-wheel racing right now?","options":[{"id":"f1","label":"Formula 1"},{"id":"indycar","label":"IndyCar"},{"id":"fe","label":"Formula E"},{"id":"feeder","label":"Feeder Series (F2/F3)"}]}]',
  'published',
  NULL,
  1704067200000,
  1704067200000
);
