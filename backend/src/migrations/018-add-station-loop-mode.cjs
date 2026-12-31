module.exports = {
  async up(queryInterface) {
    // How the day's programme repeats: 'all' loops the whole queue (the
    // behaviour so far), 'one' repeats a single playlist item, and 'off' plays
    // the queue once and then goes off air. repeat_item_id is the item 'one'
    // repeats; if it's deleted, the first item of the day repeats instead.
    await queryInterface.sequelize.query(`
      ALTER TABLE station_state
        ADD COLUMN IF NOT EXISTS loop_mode VARCHAR(8) NOT NULL DEFAULT 'all',
        ADD COLUMN IF NOT EXISTS repeat_item_id INTEGER NULL REFERENCES playlist_items(id) ON DELETE SET NULL;
      DO $$ BEGIN
        ALTER TABLE station_state ADD CONSTRAINT station_state_loop_mode_check CHECK (loop_mode IN ('all', 'one', 'off'));
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE station_state
        DROP CONSTRAINT IF EXISTS station_state_loop_mode_check,
        DROP COLUMN IF EXISTS repeat_item_id,
        DROP COLUMN IF EXISTS loop_mode;`);
  },
};
