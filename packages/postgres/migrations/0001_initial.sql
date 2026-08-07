CREATE TABLE IF NOT EXISTS relay_migrations (
  name text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tasks (
  id text PRIMARY KEY,
  task_key text NOT NULL,
  version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_key, version)
);

CREATE TABLE IF NOT EXISTS runs (
  id text PRIMARY KEY,
  task_id text NOT NULL REFERENCES tasks(id),
  status text NOT NULL CHECK (status IN ('queued', 'running', 'retrying', 'review_required', 'succeeded', 'failed', 'cancelled')),
  input jsonb NOT NULL,
  output jsonb,
  failure jsonb,
  idempotency_key text,
  prompt_id text,
  prompt_version text,
  review_reason text,
  trace_id text,
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_expires_at timestamptz,
  worker_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  UNIQUE (task_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS runs_claim_idx
  ON runs (available_at, created_at)
  WHERE status IN ('queued', 'retrying');
CREATE INDEX IF NOT EXISTS runs_status_created_idx ON runs (status, created_at DESC);
CREATE INDEX IF NOT EXISTS runs_task_created_idx ON runs (task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS runs_expired_lease_idx
  ON runs (lease_expires_at)
  WHERE status = 'running';

CREATE TABLE IF NOT EXISTS attempts (
  id text PRIMARY KEY,
  run_id text NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  provider text,
  model text,
  status text NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'timed_out', 'validation_failed')),
  failure_kind text CHECK (failure_kind IS NULL OR failure_kind IN ('provider_error', 'rate_limit', 'timeout', 'schema_validation', 'evaluation_failure', 'application_error', 'cancelled')),
  error jsonb,
  latency_ms integer,
  input_tokens integer,
  output_tokens integer,
  cached_input_tokens integer,
  estimated_cost numeric(18, 10),
  provider_request_id text,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (run_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS attempts_run_idx ON attempts (run_id, attempt_number);
CREATE INDEX IF NOT EXISTS attempts_provider_model_idx ON attempts (provider, model);

CREATE TABLE IF NOT EXISTS evaluations (
  id text PRIMARY KEY,
  run_id text NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  attempt_id text NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  passed boolean NOT NULL,
  score double precision,
  reason text,
  review_required boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS review_events (
  id text PRIMARY KEY,
  run_id text NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('requested', 'approved', 'rejected')),
  actor text,
  output jsonb,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS review_events_run_idx ON review_events (run_id, created_at);
