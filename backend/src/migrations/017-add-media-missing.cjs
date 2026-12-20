module.exports = {
  async up(queryInterface) {
    // Set when a file can't be found in storage (e.g. it was on a server disk
    // that a redeploy wiped). The station and screens skip such items until the
    // file is replaced; their place in playlists is kept.
    await queryInterface.sequelize.query(`ALTER TABLE media_files ADD COLUMN IF NOT EXISTS missing_at TIMESTAMPTZ NULL;`);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`ALTER TABLE media_files DROP COLUMN IF EXISTS missing_at;`);
  },
};
