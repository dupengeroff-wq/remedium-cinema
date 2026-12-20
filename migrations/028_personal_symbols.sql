-- NULL preserves pre-collection room badges. Empty text is an explicit opt-out.
ALTER TABLE users
  ADD COLUMN cinema_symbol text CHECK (octet_length(cinema_symbol) <= 32),
  ADD COLUMN cinema_symbol_revision integer NOT NULL DEFAULT 0 CHECK (cinema_symbol_revision >= 0);
