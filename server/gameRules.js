'use strict';

/**
 * Правила игры, которым доверяет сервер.
 * Клиент показывает те же значения, но при сохранении результата
 * сервер пересчитывает очки самостоятельно и сверяет статистику с правилами.
 *
 * ВАЖНО: при изменении карт в client/js/levels.js обновите и этот файл.
 */
const GIFT_VALUES = { common: 10, gold: 30, rare: 50 };
const NO_DETECTION_BONUS = 150;
const CAPTURE_PENALTY = 20;
const MAX_CAPTURES = 3; // третья поимка — поражение
const MAX_RUN_SECONDS = 60 * 45;

const LEVEL_RULES = {
  1: {
    gifts: { common: 7, gold: 2, rare: 1 },
    total: 10,
    bagCapacity: 5,
    timeLimit: null,
    minSecondsPerGift: 0.8,
  },
  2: {
    gifts: { common: 13, gold: 4, rare: 3 },
    total: 20,
    bagCapacity: 6,
    timeLimit: null,
    minSecondsPerGift: 0.8,
  },
  3: {
    gifts: { common: 19, gold: 6, rare: 5 },
    total: 30,
    bagCapacity: 8,
    timeLimit: 270,
    minSecondsPerGift: 0.8,
  },
};

const TOTAL_LEVELS = Object.keys(LEVEL_RULES).length;

function maxScoreFor(levelId) {
  const r = LEVEL_RULES[levelId];
  if (!r) return 0;
  return (
    r.gifts.common * GIFT_VALUES.common +
    r.gifts.gold * GIFT_VALUES.gold +
    r.gifts.rare * GIFT_VALUES.rare +
    NO_DETECTION_BONUS
  );
}

function calcScore({ common, gold, rare, detections, captures, completed }) {
  let score =
    common * GIFT_VALUES.common +
    gold * GIFT_VALUES.gold +
    rare * GIFT_VALUES.rare +
    (completed && detections === 0 ? NO_DETECTION_BONUS : 0) -
    captures * CAPTURE_PENALTY;
  if (score < 0) score = 0;
  return score;
}

function toInt(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return NaN;
  if (typeof value === 'string' && value.trim() === '') return NaN;
  const n = Number(value);
  return Number.isInteger(n) ? n : NaN;
}

/**
 * Проверяет результат, присланный клиентом.
 * @param {number} levelId
 * @param {object} body — тело запроса
 * @param {number} serverElapsed — сколько секунд прошло с выдачи run-токена (по часам сервера)
 * @returns {{ok: true, data: object} | {ok: false, error: string}}
 */
function validateResult(levelId, body, serverElapsed) {
  const rules = LEVEL_RULES[levelId];
  if (!rules) return { ok: false, error: 'Неизвестный уровень' };

  if (typeof body.completed !== 'boolean') {
    return { ok: false, error: 'Некорректный признак завершения' };
  }
  const completed = body.completed;
  const common = toInt(body.common);
  const gold = toInt(body.gold);
  const rare = toInt(body.rare);
  const gifts = toInt(body.gifts_collected);
  const detections = toInt(body.detections);
  const captures = toInt(body.captures);
  const time = toInt(body.completion_time);

  if ([common, gold, rare, gifts, detections, captures, time].some(Number.isNaN)) {
    return { ok: false, error: 'Некорректный формат результата' };
  }

  if (common < 0 || gold < 0 || rare < 0) return { ok: false, error: 'Отрицательное количество подарков' };
  if (common > rules.gifts.common || gold > rules.gifts.gold || rare > rules.gifts.rare) {
    return { ok: false, error: 'Подарков больше, чем есть на уровне' };
  }
  if (gifts !== common + gold + rare) return { ok: false, error: 'Счётчик подарков не сходится' };
  if (gifts > rules.total) return { ok: false, error: 'Превышено количество подарков на уровне' };

  if (captures < 0) return { ok: false, error: 'Некорректный счётчик поимок' };

  if (completed) {
    if (gifts !== rules.total) return { ok: false, error: 'Уровень нельзя завершить, не собрав все подарки' };
    if (captures > MAX_CAPTURES - 1) return { ok: false, error: 'Пройденный уровень не может содержать столько поимок' };
  } else {
    if (captures > MAX_CAPTURES) return { ok: false, error: 'Слишком много поимок' };
    // Поражение возможно только по исчерпании попыток или времени
    const lostByTime = rules.timeLimit != null && time >= rules.timeLimit - 2;
    const lostByCaptures = captures >= MAX_CAPTURES;
    if (!lostByTime && !lostByCaptures) {
      return { ok: false, error: 'Незавершённый забег должен заканчиваться поражением' };
    }
    if (rules.timeLimit == null && !lostByCaptures) return { ok: false, error: 'Незавершённый забег без причины' };
  }

  if (detections < 0 || detections > 200) return { ok: false, error: 'Некорректный счётчик обнаружений' };

  if (completed) {
    const minTime = Math.max(3, Math.floor(rules.total * rules.minSecondsPerGift));
    if (time < minTime) return { ok: false, error: 'Невозможно пройти уровень так быстро' };
    if (rules.timeLimit != null && time > rules.timeLimit) return { ok: false, error: 'Лимит времени превышен' };
  } else if (rules.timeLimit != null && time > rules.timeLimit + 2) {
    return { ok: false, error: 'Время вышло за лимит уровня' };
  }
  if (time < 0) return { ok: false, error: 'Некорректное время прохождения' };
  if (time > MAX_RUN_SECONDS) return { ok: false, error: 'Слишком долгий забег' };

  // Сверка с часами сервера: клиент не мог пройти уровень быстрее, чем шло реальное время
  if (typeof serverElapsed === 'number') {
    if (serverElapsed > MAX_RUN_SECONDS + 60) return { ok: false, error: 'Забег просрочен, начните уровень заново' };
    if (time > serverElapsed + 3) return { ok: false, error: 'Время прохождения расходится с часами сервера' };
  }

  const score = calcScore({ common, gold, rare, detections, captures, completed });

  // Если клиент прислал очки — они должны совпадать с пересчитанными (защита от рассинхрона версий)
  if (body.score !== undefined && body.score !== null) {
    const clientScore = toInt(body.score);
    if (Number.isNaN(clientScore) || clientScore !== score) {
      return { ok: false, error: 'Очки не совпадают с расчётом сервера' };
    }
  }

  return {
    ok: true,
    data: { levelId, completed, common, gold, rare, gifts, detections, captures, time, score },
  };
}

module.exports = {
  GIFT_VALUES,
  NO_DETECTION_BONUS,
  CAPTURE_PENALTY,
  MAX_CAPTURES,
  MAX_RUN_SECONDS,
  LEVEL_RULES,
  TOTAL_LEVELS,
  maxScoreFor,
  calcScore,
  validateResult,
};
