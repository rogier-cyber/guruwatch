-- Losse datatests (bv. TipRanks via FMP): één rij per run, resultaat als JSON. Alleen voor intern onderzoek.
CREATE TABLE IF NOT EXISTS probe_results (
  id serial PRIMARY KEY,
  name text NOT NULL,
  ran_at timestamptz NOT NULL DEFAULT now(),
  result jsonb NOT NULL
);
