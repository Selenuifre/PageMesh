export const SCHEMA_VERSION = 7

export const MIGRATIONS: Record<number, string> = {
  1: `
CREATE TABLE notebooks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_opened_at INTEGER,
  settings TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE pages (
  id TEXT PRIMARY KEY,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  name_norm TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_opened_at INTEGER,
  merged_into TEXT REFERENCES pages(id) ON DELETE SET NULL,
  meta TEXT NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX ux_pages_name ON pages(notebook_id, name_norm) WHERE merged_into IS NULL;
CREATE INDEX ix_pages_notebook ON pages(notebook_id);

CREATE TABLE page_aliases (
  id TEXT PRIMARY KEY,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  alias TEXT NOT NULL,
  alias_norm TEXT NOT NULL,
  UNIQUE(notebook_id, alias_norm)
);

CREATE TABLE facets (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  format TEXT NOT NULL CHECK (format IN
    ('markdown','image','video','docx','pptx','pdf','chat','mindmap','overview')),
  content_ref TEXT,
  content_inline TEXT,
  mime TEXT,
  title TEXT,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX ix_facets_page ON facets(page_id);

CREATE TABLE relations (
  id TEXT PRIMARY KEY,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  from_page TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  to_page TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('reference','annotation')),
  excerpt_id TEXT,
  created_at INTEGER NOT NULL,
  meta TEXT NOT NULL DEFAULT '{}',
  CHECK (from_page <> to_page)
);
CREATE UNIQUE INDEX ux_relations ON relations
  (notebook_id, from_page, to_page, kind, COALESCE(excerpt_id, ''));

CREATE TABLE excerpts (
  id TEXT PRIMARY KEY,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  source_page TEXT NOT NULL,
  source_facet TEXT NOT NULL,
  annotation_page TEXT,
  annotation_facet TEXT,
  kind TEXT NOT NULL,
  selector TEXT NOT NULL,
  text TEXT,
  snapshot_asset TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  sha256 TEXT NOT NULL UNIQUE,
  rel_path TEXT NOT NULL,
  mime TEXT,
  bytes INTEGER,
  width INTEGER,
  height INTEGER,
  original_name TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE layouts (
  id TEXT PRIMARY KEY,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  is_builtin INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX ux_layouts_notebook_name ON layouts(notebook_id, name);

CREATE TABLE ai_providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  base_url TEXT,
  model TEXT,
  key_enc BLOB,
  params TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE TABLE ai_threads (
  id TEXT PRIMARY KEY,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  page_id TEXT,
  facet_id TEXT,
  title TEXT NOT NULL DEFAULT '',
  provider_id TEXT,
  params TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE ai_messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES ai_threads(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  tokens_in INTEGER,
  tokens_out INTEGER,
  meta TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX ix_ai_messages_thread ON ai_messages(thread_id);

CREATE TABLE ai_requests (
  id TEXT PRIMARY KEY,
  thread_id TEXT,
  provider TEXT,
  model TEXT,
  excerpt_id TEXT,
  status TEXT NOT NULL,
  error TEXT,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  tokens_in INTEGER,
  tokens_out INTEGER
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`,
  // v2：引用方向的语义修正为「来源 → 引用者」，把已存的 reference 边翻转一次。
  2: `
CREATE TABLE relations_migrate AS
SELECT id, notebook_id, from_page, to_page, kind, excerpt_id, created_at, meta
FROM relations WHERE 0;

INSERT INTO relations_migrate (id, notebook_id, from_page, to_page, kind, excerpt_id, created_at, meta)
SELECT id, notebook_id, to_page, from_page, kind, excerpt_id, created_at, meta
FROM relations WHERE kind = 'reference';

DELETE FROM relations WHERE kind = 'reference';

INSERT INTO relations (id, notebook_id, from_page, to_page, kind, excerpt_id, created_at, meta)
SELECT id, notebook_id, from_page, to_page, kind, excerpt_id, created_at, meta
FROM relations_migrate;

DROP TABLE relations_migrate;
`,
  // v3：资产从「必定拷贝」扩展为「拷贝 / 本地链接 / 网络 URL」。
  3: `
ALTER TABLE assets ADD COLUMN storage TEXT NOT NULL DEFAULT 'copy';
ALTER TABLE assets ADD COLUMN source_path TEXT;
`,
  // v4：新增 web（出版方长文 / 书签）与 embed（平台官方播放器）内容页。
  4: `
ALTER TABLE facets RENAME TO facets_old;

CREATE TABLE facets (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  format TEXT NOT NULL CHECK (format IN
    ('markdown','image','video','docx','pptx','pdf','chat','mindmap','overview','web','embed')),
  content_ref TEXT,
  content_inline TEXT,
  mime TEXT,
  title TEXT,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

INSERT INTO facets (id, page_id, format, content_ref, content_inline, mime, title, meta, created_at, updated_at)
SELECT id, page_id, format, content_ref, content_inline, mime, title, meta, created_at, updated_at
FROM facets_old;

DROP TABLE facets_old;

CREATE INDEX ix_facets_page ON facets(page_id);
`,
  // v5：密码管理器。密码只以系统凭据（Windows DPAPI）加密后的 BLOB 存在本地。
  5: `
CREATE TABLE credentials (
  id TEXT PRIMARY KEY,
  origin TEXT NOT NULL,
  site TEXT NOT NULL DEFAULT '',
  username TEXT NOT NULL,
  password_enc BLOB NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE UNIQUE INDEX ux_credentials_origin_username ON credentials(origin, username);
CREATE INDEX ix_credentials_origin ON credentials(origin);
`,
  6: `
ALTER TABLE pages ADD COLUMN deleted_at INTEGER;
CREATE INDEX ix_pages_trash ON pages(notebook_id, deleted_at) WHERE deleted_at IS NOT NULL;
`,
  7: `
ALTER TABLE facets ADD COLUMN sort_key TEXT;
`
}
