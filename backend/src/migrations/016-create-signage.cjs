module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      -- The media library also holds images, PDF documents and web pages (a URL, no file).
      ALTER TABLE media_files DROP CONSTRAINT IF EXISTS media_files_kind_check;
      ALTER TABLE media_files ADD CONSTRAINT media_files_kind_check
        CHECK (kind IN ('audio', 'video', 'image', 'document', 'webpage'));
      ALTER TABLE media_files ADD COLUMN IF NOT EXISTS url TEXT NULL;

      -- Advert playlists for screens, separate from the music station's playlists.
      CREATE TABLE IF NOT EXISTS signage_playlists (
        id SERIAL PRIMARY KEY,
        name VARCHAR(80) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS signage_playlist_items (
        id SERIAL PRIMARY KEY,
        playlist_id INTEGER NOT NULL REFERENCES signage_playlists(id) ON DELETE CASCADE,
        media_id INTEGER NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        -- Seconds on screen; NULL plays a video to its end.
        duration_seconds INTEGER NULL CHECK (duration_seconds BETWEEN 1 AND 3600)
      );
      CREATE INDEX IF NOT EXISTS signage_playlist_items_order ON signage_playlist_items (playlist_id, position);

      -- A screen starts as 'pending' when a display opens the player and shows a
      -- pairing code; an admin entering that code makes it 'paired'. The device
      -- proves who it is with a random key; only its SHA-256 hash is stored.
      CREATE TABLE IF NOT EXISTS screens (
        id SERIAL PRIMARY KEY,
        name VARCHAR(80) NULL,
        status VARCHAR(8) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paired')),
        pairing_code VARCHAR(8) NULL,
        code_expires_at TIMESTAMPTZ NULL,
        device_key_hash CHAR(64) NOT NULL UNIQUE,
        default_playlist_id INTEGER NULL REFERENCES signage_playlists(id) ON DELETE SET NULL,
        last_seen_at TIMESTAMPTZ NULL,
        paired_at TIMESTAMPTZ NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS screens_pending_code ON screens (pairing_code) WHERE status = 'pending';

      -- Which advert playlist plays when. The first matching rule (lowest
      -- position) wins; outside every rule a screen plays its default playlist.
      -- screen_ids NULL means every screen. end_minute < start_minute runs past midnight.
      CREATE TABLE IF NOT EXISTS signage_schedules (
        id SERIAL PRIMARY KEY,
        playlist_id INTEGER NOT NULL REFERENCES signage_playlists(id) ON DELETE CASCADE,
        screen_ids INTEGER[] NULL,
        days SMALLINT[] NOT NULL,
        start_minute SMALLINT NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
        end_minute SMALLINT NOT NULL CHECK (end_minute BETWEEN 1 AND 1440),
        position INTEGER NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CHECK (start_minute <> end_minute)
      );`);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      DROP TABLE IF EXISTS signage_schedules;
      DROP TABLE IF EXISTS screens;
      DROP TABLE IF EXISTS signage_playlist_items;
      DROP TABLE IF EXISTS signage_playlists;
      DELETE FROM media_files WHERE kind NOT IN ('audio', 'video');
      ALTER TABLE media_files DROP COLUMN IF EXISTS url;
      ALTER TABLE media_files DROP CONSTRAINT IF EXISTS media_files_kind_check;
      ALTER TABLE media_files ADD CONSTRAINT media_files_kind_check CHECK (kind IN ('audio', 'video'));`);
  },
};
