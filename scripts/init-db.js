 
/**
 * Создаёт базу данных (если её ещё нет) и применяет database/schema.sql.
 * Запуск:  npm run db:init
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

function buildConfig(overrides = {}) {
  if (process.env.DATABASE_URL && !overrides.database) {
    return { connectionString: process.env.DATABASE_URL };
  }
  return {
    host: process.env.PGHOST || 'localhost',
    port: Number(process.env.PGPORT || 5432),
    user: process.env.PGUSER || 'postgres',
    password: process.env.PGPASSWORD || 'postgres',
    database: process.env.PGDATABASE || 'postgres',
    ...overrides,
  };
}

function quoteIdent(name) {
  return '"' + String(name).replace(/"/g, '""') + '"';
}

async function main() {
  const targetDb = process.env.PGDATABASE || 'postgres';
    if (process.env.DATABASE_URL) {
    const client = new Client({
      connectionString: process.env.DATABASE_URL
    });

    await client.connect();

    try {
      const schemaPath = path.join(
        __dirname, '..', 'database', 'schema.sql'
      );
      const sql = fs.readFileSync(schemaPath, 'utf8');

      await client.query(sql);
      console.log('[db:init] Схема применена.');
      console.log('[db:init] Готово.');
    } finally {
      await client.end();
    }

    return;
  }
  const adminCfg = buildConfig({ database: 'postgres' });

  console.log(`[db:init] Подключение к PostgreSQL ${adminCfg.host || 'DATABASE_URL'}:${adminCfg.port || ''} ...`);

  const admin = new Client(adminCfg);
  try {
    await admin.connect();
  } catch (err) {
    console.error('\n[db:init] Не удалось подключиться к PostgreSQL.');
    console.error('  ' + err.message);
    console.error('  Проверьте, что служба PostgreSQL запущена, а параметры PGHOST/PGPORT/PGUSER/PGPASSWORD в .env верны.');
    process.exit(1);
  }

  try {
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [targetDb]);
    if (exists.rowCount === 0) {
      await admin.query(`CREATE DATABASE ${quoteIdent(targetDb)} ENCODING 'UTF8'`);
      console.log(`[db:init] Создана база данных «${targetDb}».`);
    } else {
      console.log(`[db:init] База данных «${targetDb}» уже существует.`);
    }
  } finally {
    await admin.end();
  }

  const schemaPath = path.join(__dirname, '..', 'database', 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');

  const client = new Client(buildConfig());
  await client.connect();
  try {
    await client.query(sql);
    const levels = await client.query('SELECT id, name, gifts_required, time_limit FROM levels ORDER BY id');
    console.log('[db:init] Схема применена. Уровни в базе:');
    for (const row of levels.rows) {
      console.log(`  #${row.id} ${row.name} — подарков: ${row.gifts_required}, лимит: ${row.time_limit ? row.time_limit + ' с' : 'нет'}`);
    }
    console.log('[db:init] Готово.');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('[db:init] Ошибка:', err.message);
  process.exit(1);
});
