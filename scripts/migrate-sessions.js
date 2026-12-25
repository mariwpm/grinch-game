'use strict';
const fs = require('fs');
const path = require('path');
const db = require('../server/db');
async function main() {
  const schema = process.env.PGSCHEMA || 'grinch_game';
  if (schema !== 'grinch_game') throw Error('Для этой миграции PGSCHEMA должен быть grinch_game. Проверьте .env.');
  const sql = fs.readFileSync(path.join(__dirname, '../database/migrations/001_user_sessions.sql'), 'utf8');
  // Explicit transaction in SQL must use a dedicated connection; release after rollback on failure.
  const client = await db.pool.connect();
  try {
    await client.query(sql);
    console.log('[db:migrate] user_sessions готова. Существующие таблицы и данные не изменены.');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally { client.release(); }
}
main().catch(err => { console.error('[db:migrate]', err.message); process.exitCode = 1; }).finally(() => db.close());
