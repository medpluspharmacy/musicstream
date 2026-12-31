module.exports = {
  async up(queryInterface) {
    // Per-item play settings for the music station:
    //  - trim_start_seconds / trim_end_seconds: the part of the file that plays
    //    (end NULL = to the end of the file);
    //  - after_play: 'next' continues to the next item, 'repeat' plays it
    //    repeat_count times in a row then continues, 'stop' takes the station
    //    off air once it has played.
    await queryInterface.sequelize.query(`
      ALTER TABLE media_files
        ADD COLUMN IF NOT EXISTS trim_start_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS trim_end_seconds DOUBLE PRECISION NULL,
        ADD COLUMN IF NOT EXISTS after_play VARCHAR(8) NOT NULL DEFAULT 'next',
        ADD COLUMN IF NOT EXISTS repeat_count SMALLINT NOT NULL DEFAULT 1;
      DO $$ BEGIN
        ALTER TABLE media_files ADD CONSTRAINT media_files_play_settings_check CHECK (
          trim_start_seconds >= 0
          AND (trim_end_seconds IS NULL OR trim_end_seconds > trim_start_seconds)
          AND after_play IN ('next', 'repeat', 'stop')
          AND repeat_count BETWEEN 1 AND 20);
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE media_files
        DROP CONSTRAINT IF EXISTS media_files_play_settings_check,
        DROP COLUMN IF EXISTS repeat_count,
        DROP COLUMN IF EXISTS after_play,
        DROP COLUMN IF EXISTS trim_end_seconds,
        DROP COLUMN IF EXISTS trim_start_seconds;`);
  },
};
