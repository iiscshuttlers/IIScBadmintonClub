-- Result and start pushes say what happens next, in words players know.
-- Before: "The result for your match MS_RD1_05 has been recorded." for everyone.
-- Now:
--   winner → "You won R1 #5. Next: Round of 16 #3 vs Asha Rao."
--   loser with a second chance (repechage draw) → "Second chance: you're in
--     Repechage #3 vs Loser of R1 #6. Lose there and you're out."
--   loser who is out → "Result recorded for R1 #5. Thanks for playing!"
-- Match names are "<round name> #<number>", never the internal match code.

BEGIN;

CREATE OR REPLACE FUNCTION public.match_display_name(p_round_name text, p_match_number integer, p_match_code text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN NULLIF(BTRIM(p_round_name), '') IS NOT NULL AND p_match_number IS NOT NULL
      THEN BTRIM(p_round_name) || ' #' || p_match_number
    ELSE COALESCE(NULLIF(BTRIM(p_round_name), ''), p_match_code, 'your match')
  END;
$function$;

-- "Winner of MS_PI_07" → "Winner of Play-in #7", as lib/slotLabel friendlySlotLabel does.
CREATE OR REPLACE FUNCTION public.friendly_slot_label(p_label text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_label ~ '^(Winner|Loser) of \S+?_(RD1|REP|PI|KO\d+|R\d+|QF|SF|F)_(\d+)$' THEN
      (regexp_match(p_label, '^(Winner|Loser) of '))[1] || ' of ' ||
      CASE (regexp_match(p_label, '_(RD1|REP|PI|KO\d+|R\d+|QF|SF|F)_(\d+)$'))[1]
        WHEN 'RD1' THEN 'R1' WHEN 'REP' THEN 'Repechage' WHEN 'PI' THEN 'Play-in'
        WHEN 'QF' THEN 'QF' WHEN 'SF' THEN 'SF' WHEN 'F' THEN 'Final'
        ELSE (regexp_match(p_label, '_(RD1|REP|PI|KO\d+|R\d+|QF|SF|F)_(\d+)$'))[1]
      END || ' #' || ((regexp_match(p_label, '_(\d+)$'))[1])::int
    ELSE COALESCE(NULLIF(BTRIM(p_label), ''), 'opponent to be decided')
  END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_tournament_match_notifications()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_name TEXT;
  v_winners UUID[];
  v_losers UUID[];
  v_next RECORD;
  v_title TEXT;
  v_body TEXT;
  v_opp TEXT;
  recipient UUID;
BEGIN
  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  v_name := public.match_display_name(NEW.round_name, NEW.match_number, NEW.match_code);

  IF NEW.status = 'live' THEN
    FOREACH recipient IN ARRAY ARRAY(
      SELECT DISTINCT pid FROM unnest(ARRAY[NEW.player1_id, NEW.player2_id, NEW.player3_id, NEW.player4_id]) pid
       WHERE pid IS NOT NULL) LOOP
      INSERT INTO public.notification_queue (player_id, title, body)
      VALUES (recipient, '🏸 Match Started!', 'Your match ' || v_name || ' has started on court. Good luck!');
    END LOOP;
    RETURN NEW;
  END IF;

  IF NEW.status <> 'completed' THEN
    RETURN NEW;
  END IF;

  IF NEW.winner_side NOT IN (1, 2) THEN
    -- Unknown winner: the plain message, as before.
    FOREACH recipient IN ARRAY ARRAY(
      SELECT DISTINCT pid FROM unnest(ARRAY[NEW.player1_id, NEW.player2_id, NEW.player3_id, NEW.player4_id]) pid
       WHERE pid IS NOT NULL) LOOP
      INSERT INTO public.notification_queue (player_id, title, body)
      VALUES (recipient, '🏅 Match Completed', 'The result for ' || v_name || ' has been recorded.');
    END LOOP;
    RETURN NEW;
  END IF;

  v_winners := ARRAY(SELECT DISTINCT pid FROM unnest(
    CASE WHEN NEW.winner_side = 1 THEN ARRAY[NEW.player1_id, NEW.player3_id] ELSE ARRAY[NEW.player2_id, NEW.player4_id] END) pid
    WHERE pid IS NOT NULL);
  v_losers := ARRAY(SELECT DISTINCT pid FROM unnest(
    CASE WHEN NEW.winner_side = 1 THEN ARRAY[NEW.player2_id, NEW.player4_id] ELSE ARRAY[NEW.player1_id, NEW.player3_id] END) pid
    WHERE pid IS NOT NULL);

  -- Winners: where they go next.
  v_title := '🏅 You won ' || v_name || '!';
  v_body := 'Well played.';
  IF NEW.advances_to_match IS NOT NULL THEN
    SELECT m.round_name, m.match_number, m.match_code, m.team1_label, m.team2_label INTO v_next
      FROM public.tournament_matches m
     WHERE m.tournament_id = NEW.tournament_id AND m.match_code = NEW.advances_to_match
     LIMIT 1;
    IF FOUND THEN
      v_opp := public.friendly_slot_label(CASE WHEN NEW.advances_to_position = 1 THEN v_next.team2_label ELSE v_next.team1_label END);
      v_body := 'Next: ' || public.match_display_name(v_next.round_name, v_next.match_number, v_next.match_code) || ' vs ' || v_opp || '.';
    END IF;
  ELSE
    v_body := 'Well played: that was the last match of the draw.';
  END IF;
  FOREACH recipient IN ARRAY v_winners LOOP
    INSERT INTO public.notification_queue (player_id, title, body) VALUES (recipient, v_title, v_body);
  END LOOP;

  -- Losers: a second chance (repechage) or the end of the road.
  IF NEW.advances_to_match_loser IS NOT NULL THEN
    SELECT m.round_name, m.match_number, m.match_code, m.team1_label, m.team2_label INTO v_next
      FROM public.tournament_matches m
     WHERE m.tournament_id = NEW.tournament_id AND m.match_code = NEW.advances_to_match_loser
     LIMIT 1;
  END IF;
  IF NEW.advances_to_match_loser IS NOT NULL AND FOUND THEN
    v_opp := public.friendly_slot_label(CASE WHEN NEW.advances_to_position_loser = 1 THEN v_next.team2_label ELSE v_next.team1_label END);
    v_title := '🔁 Second chance: you''re still in';
    v_body := 'You lost ' || v_name || ', but you play on in '
      || public.match_display_name(v_next.round_name, v_next.match_number, v_next.match_code)
      || ' vs ' || v_opp || '. Win it to rejoin the knockout.';
  ELSE
    v_title := '🏅 Match Completed';
    v_body := 'Result recorded for ' || v_name || '. Thanks for playing!';
  END IF;
  FOREACH recipient IN ARRAY v_losers LOOP
    INSERT INTO public.notification_queue (player_id, title, body) VALUES (recipient, v_title, v_body);
  END LOOP;

  RETURN NEW;
END;
$function$;

COMMIT;
