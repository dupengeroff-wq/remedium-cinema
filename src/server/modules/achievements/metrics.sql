WITH intervals AS MATERIALIZED (
  SELECT slot,watch_session_id,CASE WHEN user_a_id=$1 THEN user_b_id ELSE user_a_id END AS partner
  FROM shared_watch_intervals WHERE user_a_id=$1 OR user_b_id=$1
), slots AS MATERIALIZED (
  SELECT DISTINCT ON (slot) slot,watch_session_id FROM intervals ORDER BY slot,watch_session_id
), windows AS (
  SELECT count(*) OVER (ORDER BY slot RANGE BETWEEN 8639 PRECEDING AND CURRENT ROW) AS n FROM slots
), local_slots AS (
  SELECT s.watch_session_id,to_timestamp(s.slot*5) AT TIME ZONE coalesce(c.watch_zone,calendar.historical_zone) AS local_time
  FROM slots s CROSS JOIN achievement_calendar calendar
  LEFT JOIN watch_credits c ON c.user_id=$1 AND c.slot=s.slot AND c.watch_session_id=s.watch_session_id
), sessions AS (
  SELECT local_time::date AS day,watch_session_id,count(*) AS n,
    count(*) FILTER (WHERE local_time::time < time '05:00') AS night
  FROM local_slots GROUP BY 1,2
), days AS (
  SELECT day,sum(n) AS total,max(n) AS longest FROM sessions GROUP BY day
), qualifying AS (
  SELECT day,'daily' AS kind FROM days WHERE total>=360
  UNION ALL SELECT day,'single' FROM days WHERE longest>=360
), runs AS (
  SELECT kind,day-row_number() OVER (PARTITION BY kind ORDER BY day)::int AS start_day FROM qualifying
), streaks AS (
  SELECT kind,count(*) AS n FROM runs GROUP BY kind,start_day
), finished AS (
  SELECT w.id,w.movie_id,r.owner_id,sp.id AS spin,
    CASE WHEN f.a=$1 THEN f.b ELSE f.a END AS partner
  FROM achievement_finishes f JOIN watch_sessions w ON w.id=f.watch_session_id
  JOIN cinema_rooms r ON r.id=w.room_id
  LEFT JOIN achievement_spins sp ON sp.room_id=w.room_id AND sp.playback_key=w.playback_key AND sp.movie_id=w.movie_id
  WHERE f.a=$1 OR f.b=$1
)
SELECT
  (SELECT count(*)*5 FROM slots) AS seconds,
  (SELECT count(DISTINCT slot)*5 FROM intervals GROUP BY partner ORDER BY 1 DESC LIMIT 1) AS "pairSeconds",
  (SELECT max(n)*5 FROM windows) AS "windowSeconds",
  (SELECT sum(night)*5 FROM sessions) AS "nightSeconds",
  (SELECT max(n) FROM streaks WHERE kind='daily') AS "dayStreak",
  (SELECT max(n) FROM streaks WHERE kind='single') AS "sessionStreak",
  (SELECT count(*) FROM achievement_friends WHERE a=$1 OR b=$1) AS friends,
  (SELECT count(*) FROM achievement_chat m WHERE m.user_id=$1 AND EXISTS (
    SELECT 1 FROM shared_watch_intervals i JOIN watch_sessions w ON w.id=i.watch_session_id
    WHERE i.slot=m.slot AND (i.user_a_id=$1 OR i.user_b_id=$1) AND w.room_id=m.room_id
      AND (m.playback_key=w.playback_key OR (m.playback_key IS NULL AND w.playback_key IS NULL))
  )) AS messages,
  count(DISTINCT id) AS completed,
  count(DISTINCT movie_id) AS films,
  count(DISTINCT id) FILTER (WHERE owner_id=$1) AS hosted,
  count(DISTINCT movie_id) FILTER (WHERE spin IS NOT NULL) AS "rouletteFilms",
  (SELECT count(DISTINCT movie_id) FROM finished GROUP BY partner ORDER BY 1 DESC LIMIT 1) AS "pairFilms"
FROM finished
