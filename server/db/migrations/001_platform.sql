BEGIN;

CREATE TABLE IF NOT EXISTS cbw_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cbw_project_versions (
  project_id TEXT NOT NULL,
  project_version TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  document JSONB NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  PRIMARY KEY (project_id, project_version),
  CHECK (updated_at >= created_at)
);

CREATE TABLE IF NOT EXISTS cbw_model_versions (
  model_id TEXT NOT NULL,
  model_version TEXT NOT NULL,
  project_id TEXT NOT NULL,
  project_version TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  document JSONB NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  PRIMARY KEY (model_id, model_version),
  CONSTRAINT cbw_model_versions_project_version_fk FOREIGN KEY (project_id, project_version)
    REFERENCES cbw_project_versions(project_id, project_version) ON DELETE RESTRICT,
  CHECK (updated_at >= created_at)
);

CREATE TABLE IF NOT EXISTS cbw_tasks (
  task_id TEXT PRIMARY KEY,
  root_task_id TEXT NOT NULL,
  parent_task_id TEXT,
  attempt INTEGER NOT NULL CHECK (attempt >= 1),
  project_id TEXT NOT NULL,
  project_version TEXT NOT NULL,
  model_id TEXT NOT NULL,
  model_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'paused', 'cancelled', 'succeeded', 'failed')),
  random_seed BIGINT NOT NULL,
  requested_trials BIGINT NOT NULL CHECK (requested_trials >= 1),
  completed_trials BIGINT NOT NULL DEFAULT 0 CHECK (completed_trials >= 0),
  error_count BIGINT NOT NULL DEFAULT 0 CHECK (error_count >= 0),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  task_record JSONB NOT NULL CHECK (jsonb_typeof(task_record) = 'object'),
  CONSTRAINT cbw_tasks_project_version_fk FOREIGN KEY (project_id, project_version)
    REFERENCES cbw_project_versions(project_id, project_version) ON DELETE RESTRICT,
  CONSTRAINT cbw_tasks_model_version_fk FOREIGN KEY (model_id, model_version)
    REFERENCES cbw_model_versions(model_id, model_version) ON DELETE RESTRICT,
  CONSTRAINT cbw_tasks_parent_task_fk FOREIGN KEY (parent_task_id) REFERENCES cbw_tasks(task_id) ON DELETE RESTRICT,
  CHECK (completed_trials <= requested_trials),
  CHECK (error_count <= completed_trials),
  CHECK (updated_at >= created_at)
);

CREATE TABLE IF NOT EXISTS cbw_task_audit (
  event_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL CONSTRAINT cbw_task_audit_task_fk REFERENCES cbw_tasks(task_id) ON DELETE RESTRICT,
  root_task_id TEXT NOT NULL,
  attempt INTEGER NOT NULL CHECK (attempt >= 1),
  action TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  actor_id TEXT,
  event_record JSONB NOT NULL CHECK (jsonb_typeof(event_record) = 'object')
);

CREATE TABLE IF NOT EXISTS cbw_task_queue (
  task_id TEXT PRIMARY KEY CONSTRAINT cbw_task_queue_task_fk REFERENCES cbw_tasks(task_id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('queued', 'leased', 'completed', 'cancelled')),
  enqueued_at TIMESTAMPTZ NOT NULL,
  available_at TIMESTAMPTZ NOT NULL,
  lease_worker_id TEXT,
  lease_token TEXT,
  lease_acquired_at TIMESTAMPTZ,
  lease_expires_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  CHECK (
    (status = 'leased' AND lease_worker_id IS NOT NULL AND lease_token IS NOT NULL
      AND lease_acquired_at IS NOT NULL AND lease_expires_at IS NOT NULL
      AND lease_expires_at > lease_acquired_at)
    OR
    (status <> 'leased' AND lease_worker_id IS NULL AND lease_token IS NULL
      AND lease_acquired_at IS NULL AND lease_expires_at IS NULL)
  ),
  CHECK ((status = 'completed' AND completed_at IS NOT NULL) OR status <> 'completed'),
  CHECK ((status = 'cancelled' AND cancelled_at IS NOT NULL) OR status <> 'cancelled')
);

CREATE TABLE IF NOT EXISTS cbw_simulation_results (
  task_id TEXT PRIMARY KEY CONSTRAINT cbw_simulation_results_task_fk REFERENCES cbw_tasks(task_id) ON DELETE RESTRICT,
  model_id TEXT NOT NULL,
  model_version TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  result_record JSONB NOT NULL CHECK (jsonb_typeof(result_record) = 'object')
);

CREATE TABLE IF NOT EXISTS cbw_idempotency (
  scope TEXT NOT NULL CHECK (scope IN ('project', 'model', 'task', 'audit')),
  idempotency_key TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('reserved', 'completed')),
  request_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMPTZ,
  result JSONB,
  PRIMARY KEY (scope, idempotency_key),
  CHECK ((state = 'completed' AND completed_at IS NOT NULL AND result IS NOT NULL) OR state = 'reserved')
);

CREATE INDEX IF NOT EXISTS cbw_tasks_root_attempt_idx ON cbw_tasks(root_task_id, attempt);
CREATE INDEX IF NOT EXISTS cbw_tasks_project_updated_idx ON cbw_tasks(project_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS cbw_tasks_status_updated_idx ON cbw_tasks(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS cbw_task_audit_task_time_idx ON cbw_task_audit(task_id, occurred_at, event_id);
CREATE INDEX IF NOT EXISTS cbw_task_audit_root_time_idx ON cbw_task_audit(root_task_id, occurred_at, event_id);
CREATE INDEX IF NOT EXISTS cbw_task_queue_claim_idx ON cbw_task_queue(status, available_at, enqueued_at);
CREATE INDEX IF NOT EXISTS cbw_task_queue_lease_expiry_idx ON cbw_task_queue(lease_expires_at) WHERE status = 'leased';
CREATE INDEX IF NOT EXISTS cbw_simulation_results_model_idx ON cbw_simulation_results(model_id, model_version, created_at DESC);

REVOKE UPDATE, DELETE ON cbw_project_versions, cbw_model_versions, cbw_task_audit FROM PUBLIC;

INSERT INTO cbw_schema_migrations(version)
VALUES ('001_platform')
ON CONFLICT (version) DO NOTHING;

COMMIT;
