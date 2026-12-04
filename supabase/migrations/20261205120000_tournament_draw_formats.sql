-- Draw format per category of an individual tournament, e.g.
-- {"XD": "repechage", "MS": "knockout"}. Chosen on the admin Participants
-- tab before the draw is made; once a draw exists its match codes decide
-- (lib/repechageBracket isRepechageDraw). Additive and nullable-safe: the
-- client falls back to a per-device choice when the column is missing.

ALTER TABLE public.tournaments
  ADD COLUMN IF NOT EXISTS draw_formats jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.tournaments.draw_formats IS
  'Per-category draw format chosen before the draw: {"<category>": "knockout" | "repechage"}.';
