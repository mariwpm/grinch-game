'use strict';
// CI only: creates a brand-new isolated database; never touches existing user schemas.
const { Client } = require('pg');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const name = 'grinch_migration_ci';
async function main() {
  if (process.env.CI !== 'true') throw Error('This test is intended for a disposable CI PostgreSQL instance only.');
  const admin = new Client({ database: 'postgres' });
  await admin.connect();
  try { await admin.query('CREATE DATABASE ' + name); } finally { await admin.end(); }
  const client = new Client({ database: name });
  await client.connect();
  try {
    let source = fs.readFileSync(path.join(__dirname, '../database/schema.sql'), 'utf8');
    // Simulate the original schema, omitting only the additive sessions DDL.
    source = source.replace(/CREATE TABLE IF NOT EXISTS user_sessions \([\s\S]*?CREATE INDEX IF NOT EXISTS user_sessions_expiry_idx ON user_sessions \(expires_at\);/, '');
    assert.ok(!source.includes('CREATE TABLE IF NOT EXISTS user_sessions'));
    await client.query(source);
    const u = await client.query("INSERT INTO grinch_game.users (username,password_hash) VALUES ('migration_test','test_hash') RETURNING id");
    await client.query('INSERT INTO grinch_game.player_progress (user_id,unlocked_level,total_score) VALUES ($1,2,330)', [u.rows[0].id]);
    await client.query('INSERT INTO grinch_game.game_results (user_id,level_id,score,gifts_collected,completion_time,completed) VALUES ($1,1,330,10,20,true)', [u.rows[0].id]);
    const snapshot = async () => {
      const result = {};
      for (const t of ['users','levels','player_progress','game_results']) result[t] = (await client.query('SELECT * FROM grinch_game.' + t + ' ORDER BY id')).rows;
      return result;
    };
    const before = await snapshot();
    const migration = fs.readFileSync(path.join(__dirname, '../database/migrations/001_user_sessions.sql'), 'utf8');
    await client.query(migration); await client.query(migration);
    assert.deepEqual(await snapshot(), before);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM grinch_game.user_sessions')).rows[0].n, 0);
    console.log('OK: migration twice, pre-existing users, levels, results and progress unchanged.');
  } finally { await client.end(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
