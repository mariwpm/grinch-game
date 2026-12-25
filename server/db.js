'use strict';

/**
 * Подключение к PostgreSQL через пул соединений пакета `pg`.
 * Параметры берутся из .env (DATABASE_URL либо PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE).
 */
const path = require('path');
const { Pool } = require('pg');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const useUrl = Boolean(process.env.DATABASE_URL);

/** Схема, в которой живут таблицы игры (создаётся database/schema.sql). */
const rawSchema = process.env.PGSCHEMA === undefined ? 'grinch_game' : String(process.env.PGSCHEMA).trim();
const schema = /^[A-Za-z_][A-Za-z0-9_]*$/.test(rawSchema) ? rawSchema : '';

const poolConfig = useUrl
  ? { connectionString: process.env.DATABASE_URL }
  : {
      host: process.env.PGHOST || 'localhost',
      port: Number(process.env.PGPORT || 5432),
      user: process.env.PGUSER || 'postgres',
      password: process.env.PGPASSWORD || 'postgres',
      database: process.env.PGDATABASE || 'postgres',
    };

// search_path подставляет нужную схему для всех запросов пула
const poolOptions = schema ? { options: '-c search_path=' + schema + ',public' } : {};

const pool = new Pool({
  ...poolConfig,
  ...poolOptions,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 4000,
});

pool.on('error', (err) => {
  console.error('[db] Ошибка простаивающего соединения:', err.message);
});

async function query(text, params) {
  return pool.query(text, params);
}

async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {
      /* соединение уже разорвано */
    }
    throw err;
  } finally {
    client.release();
  }
}

async function ping() {
  const res = await pool.query('SELECT 1 AS ok');
  return res.rows[0] && res.rows[0].ok === 1;
}

/** Ошибки, означающие, что база данных недоступна (а не ошибку в запросе). */
function isDbUnavailable(err) {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return (
    code === 'ECONNREFUSED' ||
    code === 'ETIMEDOUT' ||
    code === 'ENOTFOUND' ||
    code === 'EHOSTUNREACH' ||
    code === 'ECONNRESET' ||
    code === '57P01' ||
    code === '57P02' ||
    code === '57P03' ||
    code === '3D000' ||
    code === '28P01' ||
    code.startsWith('08') ||
    /timeout expired|Connection terminated|connect ECONNREFUSED/i.test(msg)
  );
}

function describeTarget() {
  const base = useUrl ? 'DATABASE_URL' : `${poolConfig.host}:${poolConfig.port}/${poolConfig.database}`;
  return schema ? base + ' (схема ' + schema + ')' : base;
}

async function close() {
  await pool.end();
}

module.exports = { pool, query, withTransaction, ping, isDbUnavailable, describeTarget, close };
