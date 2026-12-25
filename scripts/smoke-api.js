/* eslint-disable no-console */
/**
 * Дымовой тест REST API: регистрация, вход, запуск забегов, сохранение результатов,
 * проверки античита, рекорды и статистика.
 *
 * Требует запущенный сервер:  npm start
 * Запуск:  node scripts/smoke-api.js [http://localhost:3000]
 *
 * Тест идёт около минуты: сервер сверяет время прохождения с реальными часами,
 * поэтому перед отправкой корректных результатов тест выжидает минимально
 * допустимое время уровня.
 */
'use strict';

const BASE = process.argv[2] || 'http://localhost:3000';

let passed = 0;
let failed = 0;

function check(name, condition, details) {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${name}${details ? ' — ' + String(details).slice(0, 200) : ''}`);
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeClient() {
  const cookies = new Map();
  return async function call(method, path, body) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookies.size) headers.Cookie = [...cookies].map(([k,v]) => k + '=' + v).join('; ');
    const res = await fetch(BASE + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    for (const value of (res.headers.getSetCookie ? res.headers.getSetCookie() : (res.headers.get('set-cookie') || '').split(/,(?=\s*[\w-]+=)/)).filter(Boolean)) {
      const pair = value.trim().split(';')[0];
      const at = pair.indexOf('=');
      const key = pair.slice(0, at), val = pair.slice(at + 1);
      if (!val || /Max-Age=0(?:;|$)/i.test(value)) cookies.delete(key);
      else cookies.set(key, val);
    }
    let data = null;
    const text = await res.text();
    try {
      data = text ? JSON.parse(text) : null;
    } catch (_) {
      data = text;
    }
    return { status: res.status, data };
  };
}

async function main() {
  const call = makeClient();
  const username = 'tester_' + Math.random().toString(36).slice(2, 8);
  const password = 'secret123';

  console.log(`\nБазовый адрес: ${BASE}\nПользователь: ${username}\n`);

  console.log('1. Health и уровни');
  let r = await call('GET', '/api/health');
  check('GET /api/health → 200 ok', r.status === 200 && r.data && r.data.ok === true);
  r = await call('GET', '/api/levels');
  check('GET /api/levels → 3 уровня', r.status === 200 && Array.isArray(r.data.levels) && r.data.levels.length === 3);
  check('гостю открыт только уровень 1', r.data.levels[0].unlocked === true && r.data.levels[1].unlocked === false);

  console.log('\n2. Регистрация и сессия');
  r = await call('POST', '/api/auth/register', { username, password });
  check('POST /api/auth/register → 201', r.status === 201 && r.data.user && r.data.user.username === username, JSON.stringify(r.data));
  r = await call('POST', '/api/auth/register', { username: username.toUpperCase(), password });
  check('повторная регистрация (другой регистр) → 409', r.status === 409);
  r = await call('POST', '/api/auth/register', { username: 'x', password: '123' });
  check('регистрация с коротким именем/паролем → 400', r.status === 400);
  r = await call('GET', '/api/auth/me');
  check('GET /api/auth/me → 200', r.status === 200 && r.data.user.username === username);
  check('новый игрок: unlocked_level = 1', r.data.progress.unlocked_level === 1);

  console.log('\n3. Уровень 1: запуск забега и античит');
  r = await call('POST', '/api/results/start', { level_id: 2 });
  check('старт закрытого уровня 2 → 403 LEVEL_LOCKED', r.status === 403 && r.data.code === 'LEVEL_LOCKED', JSON.stringify(r.data));

  r = await call('POST', '/api/results/start', { level_id: 1 });
  check('старт уровня 1 → 201 + run_token', r.status === 201 && typeof r.data.run_token === 'string');
  const token1 = r.data.run_token;
  const t0 = Date.now();
  const level1 = { common: 7, gold: 2, rare: 1, gifts_collected: 10 };

  r = await call('POST', '/api/results', { ...level1, run_token: token1, level_id: 1, completed: true, detections: 0, captures: 0, completion_time: 30, score: 330 });
  check('время 30 с при реальных ~1 с → 400 (расхождение с часами сервера)', r.status === 400, JSON.stringify(r.data));

  r = await call('POST', '/api/results', { run_token: token1, level_id: 1, completed: true, common: 9, gold: 2, rare: 1, gifts_collected: 10, detections: 0, captures: 0, completion_time: 8 });
  check('неверный состав подарков → 400', r.status === 400, JSON.stringify(r.data));

  r = await call('POST', '/api/results', { ...level1, run_token: token1, level_id: 1, completed: true, detections: 0, captures: 0, completion_time: 2, score: 330 });
  check('completion_time = 2 с (меньше минимума) → 400', r.status === 400, JSON.stringify(r.data));

  r = await call('POST', '/api/results', { ...level1, run_token: token1, level_id: 1, completed: true, detections: 0, captures: 0, completion_time: 4, score: 999 });
  check('подделанные очки → 400', r.status === 400, JSON.stringify(r.data));

  r = await call('POST', '/api/results', { ...level1, level_id: 1, completed: true, detections: 0, captures: 0, completion_time: 8 });
  check('без run_token → 400', r.status === 400, JSON.stringify(r.data));

  const wait1 = Math.max(0, 8600 - (Date.now() - t0));
  console.log(`  … ждём ${(wait1 / 1000).toFixed(1)} с, чтобы время забега было правдоподобным`);
  await wait(wait1);

  const good1 = { ...level1, run_token: token1, level_id: 1, completed: true, detections: 0, captures: 0, completion_time: 8, score: 330 };
  r = await call('POST', '/api/results', good1);
  check('корректный результат уровня 1 → 201, score = 330', r.status === 201 && r.data.result && r.data.result.score === 330, JSON.stringify(r.data));
  check('прогресс обновлён: unlocked 2, total 330', r.data.progress && r.data.progress.unlocked_level === 2 && r.data.progress.total_score === 330);
  check('newly_unlocked_level = 2', r.data.newly_unlocked_level === 2);
  check('бонус за скрытность учтён в breakdown', r.data.breakdown && r.data.breakdown.no_detection_bonus === 150);

  r = await call('POST', '/api/results', good1);
  check('повторная отправка того же токена идемпотентна (duplicate: true)', r.status === 200 && r.data.duplicate === true, JSON.stringify(r.data));
  check('повтор не начислил очки дважды', r.data.progress.total_score === 330);

  console.log('\n4. Уровень 2 и уровень 3');
  r = await call('POST', '/api/results/start', { level_id: 2 });
  check('старт уровня 2 открыт', r.status === 201);
  const token2 = r.data.run_token;
  const t2 = Date.now();
  const wait2 = Math.max(0, 16600 - (Date.now() - t2));
  console.log(`  … ждём ${(wait2 / 1000).toFixed(1)} с`);
  await wait(wait2);

  r = await call('POST', '/api/results', { run_token: token2, level_id: 2, completed: true, common: 13, gold: 4, rare: 2, gifts_collected: 19, detections: 1, captures: 0, completion_time: 16 });
  check('уровень 2 без части подарков → 400', r.status === 400, JSON.stringify(r.data));
  r = await call('POST', '/api/results', { run_token: token2, level_id: 2, completed: true, common: 13, gold: 4, rare: 3, gifts_collected: 20, detections: 1, captures: 0, completion_time: 16 });
  check('уровень 2 пройден → 201, score = 400 (без бонуса за скрытность)', r.status === 201 && r.data.result.score === 400, JSON.stringify(r.data));
  check('открыт уровень 3', r.data.newly_unlocked_level === 3);

  r = await call('POST', '/api/results/start', { level_id: 3 });
  const token3 = r.data.run_token;
  check('старт уровня 3 → 201, лимит 270 с', r.status === 201 && r.data.time_limit === 270);
  const t3 = Date.now();
  const wait3 = Math.max(0, 24600 - (Date.now() - t3));
  console.log(`  … ждём ${(wait3 / 1000).toFixed(1)} с`);
  await wait(wait3);

  r = await call('POST', '/api/results', { run_token: token3, level_id: 3, completed: true, common: 19, gold: 6, rare: 5, gifts_collected: 30, detections: 2, captures: 3, completion_time: 24 });
  check('пройденный уровень с 3 поимками → 400', r.status === 400, JSON.stringify(r.data));
  r = await call('POST', '/api/results', { run_token: token3, level_id: 3, completed: true, common: 19, gold: 6, rare: 5, gifts_collected: 30, detections: 2, captures: 1, completion_time: 24 });
  check('уровень 3 пройден → 201, score = 600', r.status === 201 && r.data.result.score === 600, JSON.stringify(r.data));

  console.log('\n5. Рекорды, статистика, выход и вход');
  r = await call('GET', '/api/leaderboard');
  const entry = (r.data.leaderboard || []).find((row) => row.username === username);
  check('игрок есть в таблице рекордов', r.status === 200 && Boolean(entry), JSON.stringify(r.data).slice(0, 160));
  check('лучший результат 600, подарков 60, уровней 3', entry && entry.best_score === 600 && entry.gifts_stolen === 60 && entry.levels_passed === 3);

  r = await call('GET', '/api/stats');
  check('GET /api/stats → 200, побед 3', r.status === 200 && r.data.totals && r.data.totals.games_completed === 3, JSON.stringify(r.data).slice(0, 160));
  check('статистика: лучший счёт 600, три уровня в разрезе', r.data.totals.best_score === 600 && r.data.levels.length === 3);
  check('общий счёт = 1330 (330 + 400 + 600)', r.data.totals.total_score === 1330);

  r = await call('POST', '/api/auth/logout', {});
  check('POST /api/auth/logout → 200', r.status === 200);
  r = await call('GET', '/api/auth/me');
  check('после выхода /api/auth/me → 200 { user: null }', r.status === 200 && r.data && r.data.user === null, JSON.stringify(r.data));
  r = await call('POST', '/api/results/start', { level_id: 1 });
  check('гостю старт забега → 401', r.status === 401);

  r = await call('POST', '/api/auth/login', { username, password: 'wrong-password' });
  check('неверный пароль → 401', r.status === 401);
  r = await call('POST', '/api/auth/login', { username: username.toUpperCase(), password });
  check('вход по имени в другом регистре → 200', r.status === 200 && r.data.user.username === username);
  r = await call('GET', '/api/stats');
  check('после входа статистика снова доступна', r.status === 200 && r.data.totals.games_completed === 3);

  console.log('\n6. Обработка ошибок');
  r = await call('GET', '/api/unknown-endpoint');
  check('неизвестный метод API → 404 JSON', r.status === 404 && r.data && r.data.code === 'NOT_FOUND', JSON.stringify(r.data));

  console.log(`\nИтого: ${passed} успешно, ${failed} с ошибками.`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error('Тест прерван:', err);
  process.exit(1);
});
