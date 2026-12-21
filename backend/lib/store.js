// The module's database: settings, folder list, account bookkeeping.
async function withConn(pool, fn) {
  const conn = await pool.getConnection();
  try {
    return await fn(conn);
  } finally {
    conn.release();
  }
}

function createStore(pool) {
  return {
    // --- settings (name -> text) ---
    getSettings: () => withConn(pool, async (c) => {
      const rows = await c.query('SELECT name, value FROM ccp4cloud_settings');
      const out = {};
      for (const r of rows) out[r.name] = r.value;
      return out;
    }),
    setSetting: (name, value) => withConn(pool, (c) => c.query(
      'INSERT INTO ccp4cloud_settings (name, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)',
      [name, value]
    )),
    deleteSetting: (name) => withConn(pool, (c) => c.query('DELETE FROM ccp4cloud_settings WHERE name = ?', [name])),

    // --- folder list ---
    listMounts: () => withConn(pool, (c) => c.query(
      'SELECT id, name, path, sort_order FROM ccp4cloud_mounts ORDER BY sort_order, id'
    )),
    addMount: ({ name, path }) => withConn(pool, async (c) => {
      const [{ n }] = await c.query('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM ccp4cloud_mounts');
      const r = await c.query('INSERT INTO ccp4cloud_mounts (name, path, sort_order) VALUES (?, ?, ?)', [name, path, n]);
      return r.insertId;
    }),
    updateMount: (id, { name, path }) => withConn(pool, (c) => c.query(
      'UPDATE ccp4cloud_mounts SET name = ?, path = ? WHERE id = ?', [name, path, id]
    )),
    deleteMount: (id) => withConn(pool, (c) => c.query('DELETE FROM ccp4cloud_mounts WHERE id = ?', [id])),

    // --- accounts ---
    getAccount: (userId) => withConn(pool, async (c) => {
      const rows = await c.query('SELECT user_id, login, created_at, password_set_at, last_signin_at FROM ccp4cloud_accounts WHERE user_id = ?', [userId]);
      return rows[0] || null;
    }),
    saveAccount: (userId, login, { passwordSet = false } = {}) => withConn(pool, (c) => c.query(
      `INSERT INTO ccp4cloud_accounts (user_id, login, password_set_at) VALUES (?, ?, ${passwordSet ? 'NOW()' : 'NULL'})
       ON DUPLICATE KEY UPDATE login = VALUES(login)${passwordSet ? ', password_set_at = NOW()' : ''}`,
      [userId, login]
    )),
    // Accounts kept in all, and how many were made between two times.
    accountCounts: (from, to) => withConn(pool, async (c) => {
      const rows = await c.query(
        'SELECT COUNT(*) AS total, COALESCE(SUM(created_at >= ? AND created_at < ?), 0) AS made FROM ccp4cloud_accounts', [from, to]
      );
      return { total: Number(rows[0].total), made: Number(rows[0].made) };
    }),
    touchSignin: (userId) => withConn(pool, (c) => c.query('UPDATE ccp4cloud_accounts SET last_signin_at = NOW() WHERE user_id = ?', [userId]))
  };
}

module.exports = { createStore };
