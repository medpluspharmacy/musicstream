module.exports = {
  async up(queryInterface) {
    // Blocked email domains (e.g. "example.com", which also covers its
    // subdomains) and blocked email addresses. Listeners matching an entry
    // can't sign up, sign in or ask for a password reset. Admin accounts are
    // never affected.
    await queryInterface.sequelize.query(`
      CREATE TABLE IF NOT EXISTS blocklist_entries (
        id SERIAL PRIMARY KEY,
        kind VARCHAR(8) NOT NULL CHECK (kind IN ('domain', 'email')),
        value VARCHAR(254) NOT NULL,
        reason VARCHAR(200) NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_by_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
        UNIQUE (kind, value)
      );`);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`DROP TABLE IF EXISTS blocklist_entries;`);
  },
};
