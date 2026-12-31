-- One row per player for each week, and one with week 0 for their best ever.
CREATE TABLE IF NOT EXISTS scores (
  player TEXT NOT NULL,      -- hash of a random code made on the player's phone; not linked to a person
  week INTEGER NOT NULL,
  name TEXT NOT NULL,
  score INTEGER NOT NULL,
  dist INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (player, week)
);
CREATE INDEX IF NOT EXISTS top_scores ON scores (week, score DESC);
