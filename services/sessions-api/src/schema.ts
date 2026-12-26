export const SCHEMA_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS draft_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id TEXT NOT NULL DEFAULT 'public-demo' CONSTRAINT chk_draft_sessions_workspace_id CHECK (btrim(workspace_id) = workspace_id AND workspace_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  title TEXT NOT NULL CONSTRAINT chk_draft_sessions_title CHECK (char_length(title) BETWEEN 1 AND 120 AND btrim(title) <> ''),
  opponent_id TEXT NOT NULL CONSTRAINT chk_draft_sessions_opponent_id CHECK (char_length(opponent_id) BETWEEN 1 AND 32 AND btrim(opponent_id) <> ''),
  patch_window TEXT NOT NULL CONSTRAINT chk_draft_sessions_patch_window CHECK (char_length(patch_window) BETWEEN 1 AND 32 AND btrim(patch_window) <> ''),
  coach_notes TEXT NOT NULL DEFAULT '' CONSTRAINT chk_draft_sessions_coach_notes CHECK (char_length(coach_notes) <= 2000),
  game_number SMALLINT NOT NULL CONSTRAINT chk_draft_sessions_game_number CHECK (game_number BETWEEN 1 AND 5),
  team_a_wins SMALLINT NOT NULL CONSTRAINT chk_draft_sessions_team_a_wins CHECK (team_a_wins BETWEEN 0 AND 3),
  team_b_wins SMALLINT NOT NULL CONSTRAINT chk_draft_sessions_team_b_wins CHECK (team_b_wins BETWEEN 0 AND 3),
  fearless_lockout_count SMALLINT NOT NULL CONSTRAINT chk_draft_sessions_lockout_count CHECK (fearless_lockout_count BETWEEN 0 AND 50),
  series_completed BOOLEAN NOT NULL DEFAULT FALSE,
  state_json JSONB NOT NULL CONSTRAINT chk_draft_sessions_state_json CHECK (jsonb_typeof(state_json) = 'object' AND state_json->>'format' = 'BO5'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_draft_sessions_total_wins CHECK (team_a_wins + team_b_wins <= 5),
  CONSTRAINT chk_draft_sessions_completed_matches_wins CHECK (series_completed = (GREATEST(team_a_wins, team_b_wins) = 3)),
  CONSTRAINT chk_draft_sessions_lockouts_match_wins CHECK (fearless_lockout_count = (team_a_wins + team_b_wins) * 10),
  CONSTRAINT chk_draft_sessions_game_matches_wins CHECK ((series_completed AND game_number = team_a_wins + team_b_wins) OR (NOT series_completed AND game_number = team_a_wins + team_b_wins + 1))
);
`;

export const SCHEMA_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS idx_draft_sessions_workspace_updated_at
  ON draft_sessions (workspace_id, updated_at DESC);
`;
