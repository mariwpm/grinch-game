/* eslint-disable no-console */
/**
 * Проверка карт уровней и согласованности правил клиента и сервера.
 * Запуск:  npm run validate:levels
 *
 * Проверяется:
 *   — длины строк карты и допустимые символы;
 *   — количество подарков каждого типа совпадает с описанием уровня;
 *   — старт, тайник и все подарки достижимы от старта;
 *   — точки патруля эльфов стоят на проходимых клетках и соединены путём;
 *   — правила в client/js/levels.js совпадают с server/gameRules.js.
 */
'use strict';

const path = require('path');
const Levels = require(path.join(__dirname, '..', 'client', 'js', 'levels.js'));
const rules = require(path.join(__dirname, '..', 'server', 'gameRules.js'));

let failed = 0;

for (const level of Levels.LEVELS) {
  const errors = Levels.validateLevel(level);
  const width = level.map[0].length;
  const height = level.map.length;
  console.log(`\nУровень ${level.id} «${level.name}» — ${width}×${height} клеток, подарков: ${level.giftsRequired}, эльфов: ${level.elves.length}, мешок: ${level.bagCapacity}, лимит: ${level.timeLimit ? level.timeLimit + ' с' : 'нет'}`);

  // Сверка с серверными правилами
  const sr = rules.LEVEL_RULES[level.id];
  if (!sr) {
    errors.push('Уровень отсутствует в server/gameRules.js');
  } else {
    if (sr.total !== level.giftsRequired) errors.push(`giftsRequired (${level.giftsRequired}) ≠ server total (${sr.total})`);
    if (sr.bagCapacity !== level.bagCapacity) errors.push(`bagCapacity (${level.bagCapacity}) ≠ server (${sr.bagCapacity})`);
    if ((sr.timeLimit || null) !== (level.timeLimit || null)) errors.push(`timeLimit (${level.timeLimit}) ≠ server (${sr.timeLimit})`);
    for (const kind of ['common', 'gold', 'rare']) {
      if (sr.gifts[kind] !== level.giftCounts[kind]) errors.push(`giftCounts.${kind} (${level.giftCounts[kind]}) ≠ server (${sr.gifts[kind]})`);
    }
    const maxScore = rules.maxScoreFor(level.id);
    console.log(`  Максимальный счёт уровня: ${maxScore}`);
  }

  if (errors.length) {
    failed += errors.length;
    errors.forEach((e) => console.log('  ✗ ' + e));
  } else {
    console.log('  ✓ карта и правила корректны');
  }
}

console.log(failed ? `\nНайдено ошибок: ${failed}` : '\nВсе уровни в порядке.');
process.exit(failed ? 1 : 0);
