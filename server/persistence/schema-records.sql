-- Migration 6: the boards of the RECORDS page. One row per board and player; `player` is a hash, never the career identity.
CREATE TABLE IF NOT EXISTS vb_records (
  board text NOT NULL CHECK (board ~ '^[a-z][a-z-]{1,40}$'),
  player text NOT NULL CHECK (player ~ '^[a-f0-9]{32}$'),
  entry jsonb NOT NULL CHECK (jsonb_typeof(entry) = 'object'),
  PRIMARY KEY (board, player)
);
