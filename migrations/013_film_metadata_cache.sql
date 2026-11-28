CREATE TABLE IF NOT EXISTS film_metadata_cache (
 title text NOT NULL,
 release_year integer NOT NULL,
 metadata jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(title,release_year)
);
