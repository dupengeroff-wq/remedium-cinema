-- Only the canonical VK identity and a validated player address. No account data.
CREATE TABLE vk_source_reviews (
  video_key text PRIMARY KEY CHECK (video_key ~ '^-?[1-9][0-9]{0,15}_[1-9][0-9]{0,15}$'),
  embed text NOT NULL CHECK (length(embed)<=512 AND embed LIKE 'https://vkvideo.ru/video_ext.php?%'),
  approved_at timestamptz NOT NULL DEFAULT now()
);
