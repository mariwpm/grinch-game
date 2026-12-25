# REST API — справочник

Спецификация REST API приложения «Гринч крадёт Новый год». Реализация: `server/index.js`, `server/routes/*.js`, `server/middleware/*.js`, `server/gameRules.js`.

- **Базовый URL:** `http://localhost:3000/api`
- **Формат:** JSON (UTF-8), `Content-Type: application/json; charset=utf-8`
- **Размер тела запроса:** не более 16 КБ
- **Аутентификация:** Access JWT в HttpOnly-cookie `grinch_access` либо заголовок `Authorization: Bearer <access_token>`; Refresh JWT в HttpOnly-cookie `grinch_refresh`
- **Ошибки:** всегда JSON вида `{ "error": "текст для пользователя", "code": "КОД" }`

## Содержание

1. [Сводная таблица методов](#сводная-таблица-методов)
2. [Аутентификация и сессии](#аутентификация-и-сессии)
3. [Методы](#методы)
   - [GET /health](#get-health)
   - [POST /auth/register](#post-authregister)
   - [POST /auth/login](#post-authlogin)
   - [POST /auth/refresh](#post-authrefresh)
   - [POST /auth/logout](#post-authlogout)
   - [GET /auth/me](#get-authme)
   - [GET /levels](#get-levels)
   - [GET /progress](#get-progress)
   - [POST /results/start](#post-resultsstart)
   - [POST /results](#post-results)
   - [GET /stats](#get-stats)
   - [GET /leaderboard](#get-leaderboard)
4. [Коды ошибок](#коды-ошибок)
5. [Правила проверки результатов](#правила-проверки-результатов)
6. [Ограничение частоты запросов](#ограничение-частоты-запросов)
7. [Примеры запросов](#примеры-запросов)

---

## Сводная таблица методов

| Метод | Путь | Доступ | Назначение |
|-------|------|--------|------------|
| `GET` | `/api/health` | все | Состояние сервера и PostgreSQL |
| `POST` | `/api/auth/register` | все | Регистрация игрока, выдача cookie |
| `POST` | `/api/auth/login` | все | Вход по имени и паролю, выдача cookie |
| `POST` | `/api/auth/refresh` | Refresh cookie | Обновление пары токенов |
| `POST` | `/api/auth/logout` | все | Отзыв сессии, очистка cookie |
| `GET` | `/api/auth/me` | все | Текущий игрок и прогресс (`user: null` для гостя) |
| `GET` | `/api/levels` | все | Список уровней из БД с правилами и признаком открытия |
| `GET` | `/api/progress` | игрок | Прогресс игрока |
| `POST` | `/api/results/start` | игрок | Старт забега: выдача подписанного `run_token` |
| `POST` | `/api/results` | игрок | Сохранение результата с проверкой и пересчётом очков |
| `GET` | `/api/stats` | игрок | Личная статистика |
| `GET` | `/api/leaderboard` | все | Таблица рекордов |

«игрок» — требуется валидная cookie `grinch_access` (или `Authorization: Bearer`) и активная серверная сессия; иначе `401 NO_AUTH` или `401 ACCESS_REQUIRED`.
«все» — метод доступен и гостю; если cookie есть, ответ учитывает игрока.

---

## Аутентификация и сессии

### Access Token и Refresh Token

При регистрации и входе сервер создаёт строку в `grinch_game.user_sessions` и выдаёт две cookie:

| Cookie | Срок по умолчанию | Назначение |
|---|---|---|
| `grinch_access` | 900 секунд | Доступ к API |
| `grinch_refresh` | 7 дней (абсолютный срок сессии) | Получение новой пары |

Обе имеют HttpOnly, SameSite=Lax, Path=/api и Secure при HTTPS (либо COOKIE_SECURE=true).
API не возвращает токены в JSON. В JWT используются поля sub (ID пользователя), sid (UUID сессии), typ (access/refresh), jti, iat, exp. Подпись HS256 проверяется с ограничением алгоритма. В базе хранится SHA-256-хэш актуального Refresh JWT, не сам JWT. При каждом обновлении хэш заменяется в транзакции; попытка использования старого подписанного токена отзывает всю сессию. Каждый запрос с Access JWT проверяет срок и активность сессии в PostgreSQL.

Если Access Token отсутствует или недействителен, но присутствует Refresh cookie, сервер возвращает 401 ACCESS_REQUIRED до выполнения обработчика. Клиент вызывает refresh, затем повторяет запрос один раз. Для гостя без cookie защищённые методы возвращают 401 NO_AUTH. Повторный вход необходим после истечения или отзыва сессии. Запросы изменения состояния с чужим Origin / Sec-Fetch-Site: cross-site отклоняются (403 BAD_ORIGIN). Ответы API не кэшируются.

### Токен забега (`run_token`)

Выдаётся методом `POST /api/results/start`, одноразовый, живёт 45 минут:

```json
{ "sub": 12, "lid": 1, "typ": "run", "nonce": "9f4c2a7b1e6d8c0a55aa11bb", "iat": 1798120000, "exp": 1798122700 }
```

- `sub` — id игрока, `lid` — id уровня, `nonce` — одноразовый идентификатор забега;
- при сохранении результата токен проверяется на подпись, срок, соответствие игроку и уровню;
- повторная отправка с тем же `nonce` и тем же результатом в течение 3 минут возвращает уже сохранённый ответ (`200`, `"duplicate": true`) и не начисляет очки повторно; иная попытка с использованным токеном — `409 RUN_ALREADY_USED`.

### Пароли

Хранятся только как bcrypt-хеш (10 раундов, пакет `bcryptjs`). Требования: 6–72 символа. Имя игрока: 3–24 символа, буквы (включая кириллицу), цифры, `_` и `-`; уникально без учёта регистра.

---

## Методы

### GET /health

Проверка сервера и базы данных. Не требует входа.

**200 OK**

```json
{ "ok": true, "db": "ok", "time": "2026-12-24T14:23:34.030Z" }
```

**503 Service Unavailable** (PostgreSQL недоступен)

```json
{
  "ok": false,
  "db": "unavailable",
  "error": "База данных недоступна",
  "details": "connect ECONNREFUSED 127.0.0.1:5432",
  "time": "2026-12-24T14:23:34.030Z"
}
```

`details` присутствует только при `NODE_ENV !== 'production'`.

---

### POST /auth/register

Регистрация нового игрока. Создаёт запись в `users` и `player_progress` (`unlocked_level = 1`, `total_score = 0`) и сразу выдаёт cookie.

**Запрос**

```json
{ "username": "Grinch_77", "password": "secret123" }
```

**201 Created** + две cookie `grinch_access` и `grinch_refresh`

```json
{
  "user": { "id": 12, "username": "Grinch_77", "created_at": "2026-12-24T14:30:00.000Z" },
  "progress": { "unlocked_level": 1, "total_score": 0, "updated_at": "2026-12-24T14:30:00.000Z" }
}
```

**Ошибки:** `400 BAD_USERNAME`, `400 BAD_PASSWORD`, `409 USERNAME_TAKEN` (имя занято, в том числе в другом регистре), `429 RATE_LIMIT`, `503 DB_UNAVAILABLE`.

---

### POST /auth/login

Вход по имени и паролю (регистр имени не важен). Создаёт новую серверную сессию и выдаёт две cookie.

**Запрос**

```json
{ "username": "grinch_77", "password": "secret123" }
```

**200 OK** + две cookie `grinch_access` и `grinch_refresh`

```json
{
  "user": { "id": 12, "username": "Grinch_77", "created_at": "2026-12-24T14:30:00.000Z" },
  "progress": { "unlocked_level": 2, "total_score": 330, "updated_at": "2026-12-24T14:41:10.000Z" }
}
```

**Ошибки:** `400 BAD_CREDENTIALS` (не передано имя или пароль), `401 INVALID_LOGIN` (неверное имя или пароль — с задержкой ~300 мс), `429 RATE_LIMIT`, `503 DB_UNAVAILABLE`.

---

### POST /auth/refresh

Тело не требуется. Использует `grinch_refresh`; успешный ответ: **200 OK** `{"ok":true}` и две новые cookie. Сессия сохраняет первоначальный срок действия. Ошибки: 401 REFRESH_INVALID (невалидный, отсутствующий или просроченный JWT), 401 SESSION_INACTIVE (сессия отозвана или истекла), 401 REFRESH_REUSED (повтор старого токена; вся сессия отзывается), 429 RATE_LIMIT, 503 DB_UNAVAILABLE.

---

### POST /auth/logout

Отзывает текущую сессию по подписанному Refresh или Access Token, очищает обе cookie. Тело не требуется. Работает и с истекшим Access Token; при ошибке БД не сообщает об успешном выходе.

**200 OK**

```json
{ "ok": true }
```

---

### GET /auth/me

Текущий игрок и прогресс. Для гостя без действительной сессии и без Refresh cookie возвращает `200` с `null`. При наличии Refresh cookie и отсутствии действительного Access JWT возвращает `401 ACCESS_REQUIRED`.

**200 OK (игрок)**

```json
{
  "user": { "id": 12, "username": "Grinch_77", "created_at": "2026-12-24T14:30:00.000Z" },
  "progress": { "unlocked_level": 2, "total_score": 330, "updated_at": "2026-12-24T14:41:10.000Z" }
}
```

**200 OK (гость)**

```json
{ "user": null, "progress": null }
```

Если аккаунт из токена удалён, cookie очищается и возвращается `{ "user": null, "progress": null }`.

---

### GET /levels

Список уровней из таблицы `levels`, дополненный правилами из `server/gameRules.js`. Для авторизованного игрока учитывается его `unlocked_level`; гостю открыт только первый уровень. Поля `bag_capacity`, `gift_counts`, `max_score` и остальные правила берутся из `server/gameRules.js`.

**200 OK**

```json
{
  "levels": [
    {
      "id": 1,
      "name": "Тихий городок",
      "difficulty": "Лёгкий",
      "gifts_required": 10,
      "time_limit": null,
      "unlocked": true,
      "bag_capacity": 5,
      "gift_counts": { "common": 7, "gold": 2, "rare": 1 },
      "max_score": 330,
      "gold_gift": 30,
      "rare_gift": 50,
      "no_detection_bonus": 150,
      "capture_penalty": 20,
      "max_captures": 3
    },
    {
      "id": 2,
      "name": "Рождественская площадь",
      "difficulty": "Средний",
      "gifts_required": 20,
      "time_limit": null,
      "unlocked": false,
      "bag_capacity": 6,
      "gift_counts": { "common": 13, "gold": 4, "rare": 3 },
      "max_score": 550,
      "gold_gift": 30,
      "rare_gift": 50,
      "no_detection_bonus": 150,
      "capture_penalty": 20,
      "max_captures": 3
    },
    {
      "id": 3,
      "name": "Последний подарок",
      "difficulty": "Сложный",
      "gifts_required": 30,
      "time_limit": 270,
      "unlocked": false,
      "bag_capacity": 8,
      "gift_counts": { "common": 19, "gold": 6, "rare": 5 },
      "max_score": 770,
      "gold_gift": 30,
      "rare_gift": 50,
      "no_detection_bonus": 150,
      "capture_penalty": 20,
      "max_captures": 3
    }
  ],
  "unlocked_level": 1,
  "scoring": {
    "common": 10,
    "gold": 30,
    "rare": 50,
    "no_detection_bonus": 150,
    "capture_penalty": 20,
    "max_captures": 3
  }
}
```

**Ошибки:** `503 DB_UNAVAILABLE`.

---

### GET /progress

Требует входа.

**200 OK**

```json
{
  "progress": { "unlocked_level": 2, "total_score": 330, "updated_at": "2026-12-24T14:41:10.000Z" },
  "total_levels": 3
}
```

**Ошибки:** `401 NO_AUTH`, `503 DB_UNAVAILABLE`.

---

### POST /results/start

Регистрирует начало забега и выдаёт одноразовый `run_token` (см. выше), по которому сервер потом сверит время прохождения. Закрытый уровень начать нельзя.

**Запрос**

```json
{ "level_id": 1 }
```

**201 Created**

```json
{
  "run_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "nonce": "9f4c2a7b1e6d8c0a55aa11bb",
  "level_id": 1,
  "started_at": "2026-12-24T14:45:00.000Z",
  "time_limit": null
}
```

**Ошибки:** `400 BAD_LEVEL`, `401 NO_AUTH`, `403 LEVEL_LOCKED`, `404 LEVEL_NOT_FOUND`, `429 RATE_LIMIT`, `503 DB_UNAVAILABLE`.

---

### POST /results

Сохраняет результат забега. Сервер **не доверяет** присланным очкам: проверяет данные и пересчитывает `score` сам. В ответе — сохранённая запись, расшифровка очков, обновлённый прогресс и номер открытого уровня.

**Запрос**

| Поле | Тип | Обязательно | Описание |
|------|-----|-------------|----------|
| `run_token` | string | да | токен из `POST /results/start` |
| `level_id` | integer | да | 1–3 |
| `completed` | boolean | да | уровень пройден (все подарки сданы в тайник) |
| `common` | integer | да | сдано обычных подарков |
| `gold` | integer | да | сдано золотых подарков |
| `rare` | integer | да | сдано редких подарков |
| `gifts_collected` | integer | да | всего сдано; должно равняться `common + gold + rare` |
| `detections` | integer | да | сколько раз эльфы переходили в погоню (0–200) |
| `captures` | integer | да | поимки Гринча (0–3) |
| `completion_time` | integer | да | время прохождения, секунд |
| `score` | integer | нет | если передано — должно совпасть с расчётом сервера |

```json
{
  "run_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "level_id": 1,
  "completed": true,
  "common": 7,
  "gold": 2,
  "rare": 1,
  "gifts_collected": 10,
  "detections": 0,
  "captures": 0,
  "completion_time": 78,
  "score": 330
}
```

**201 Created**

```json
{
  "result": {
    "id": 41,
    "level_id": 1,
    "score": 330,
    "gifts_collected": 10,
    "completion_time": 78,
    "completed": true,
    "detections": 0,
    "captures": 0,
    "created_at": "2026-12-24T14:46:20.000Z"
  },
  "breakdown": { "common": 7, "gold": 2, "rare": 1, "no_detection_bonus": 150, "capture_penalty": 0 },
  "progress": { "unlocked_level": 2, "total_score": 330, "updated_at": "2026-12-24T14:46:20.000Z" },
  "newly_unlocked_level": 2
}
```

- `newly_unlocked_level` — номер только что открытого уровня или `null`.
- `progress.total_score` — сумма очков за все сохранённые забеги; `unlocked_level` не уменьшается и не превышает 3.

**200 OK (повторная отправка того же запроса в течение 3 минут)**

```json
{ "result": { "…": "…" }, "breakdown": { "…": "…" }, "progress": { "…": "…" }, "newly_unlocked_level": 2, "duplicate": true }
```

**Ошибки:** `400 BAD_LEVEL`, `400 RUN_REQUIRED`, `400 RUN_INVALID`, `400 RUN_EXPIRED`, `400 RUN_MISMATCH`, `400 INVALID_RESULT` (текст описывает причину), `401 NO_AUTH`, `403 LEVEL_LOCKED`, `404 LEVEL_NOT_FOUND`, `409 RUN_ALREADY_USED`, `429 RATE_LIMIT`, `503 DB_UNAVAILABLE`.

---

### GET /stats

Требует входа. Личная статистика игрока.

**200 OK**

```json
{
  "user": { "id": 12, "username": "Grinch_77", "created_at": "2026-12-24T14:30:00.000Z" },
  "progress": { "unlocked_level": 3, "total_score": 1330, "updated_at": "2026-12-24T15:02:00.000Z" },
  "totals": {
    "games_played": 3,
    "games_completed": 3,
    "best_score": 600,
    "total_score": 1330,
    "total_gifts": 60,
    "stolen_gifts": 60,
    "total_detections": 3,
    "total_captures": 1,
    "total_time": 125,
    "fastest_time": 8
  },
  "levels": [
    { "level_id": 1, "name": "Тихий городок", "best_score": 330, "best_time": 8, "completed": true, "attempts": 1 },
    { "level_id": 2, "name": "Рождественская площадь", "best_score": 400, "best_time": 16, "completed": true, "attempts": 1 },
    { "level_id": 3, "name": "Последний подарок", "best_score": 600, "best_time": 25, "completed": true, "attempts": 1 }
  ],
  "recent": [
    {
      "id": 43,
      "level_id": 3,
      "level_name": "Последний подарок",
      "score": 600,
      "gifts_collected": 30,
      "completion_time": 25,
      "completed": true,
      "detections": 2,
      "captures": 1,
      "created_at": "2026-12-24T15:02:00.000Z"
    }
  ]
}
```

- `levels[].best_time` = `null`, если уровень ещё не пройден.
- `recent` — последние 12 забегов (новые первыми).
- `totals.total_time`, `fastest_time` считаются по пройденным уровням.

**Ошибки:** `401 NO_AUTH`, `503 DB_UNAVAILABLE`.

---

### GET /leaderboard

Публичная таблица рекордов (представление `leaderboard_view`). В таблицу попадают только игроки с аккаунтом, у которых есть хотя бы один забег с ненулевым счётом или пройденный уровень.

**Параметры запроса**

| Параметр | Тип | По умолчанию | Описание |
|----------|-----|--------------|----------|
| `limit` | integer | 50 | Сколько строк вернуть (1–100) |

**200 OK**

```json
{
  "leaderboard": [
    { "place": 1, "user_id": 14, "username": "tester_ab12cd", "best_score": 600, "gifts_stolen": 60, "levels_passed": 3 },
    { "place": 2, "user_id": 12, "username": "Grinch_77", "best_score": 330, "gifts_stolen": 10, "levels_passed": 1 }
  ],
  "current_user_id": 12
}
```

- Сортировка: `best_score` по убыванию, затем `gifts_stolen` по убыванию, затем кто раньше впервые прошёл уровень.
- `gifts_stolen` — сумма сданных подарков в пройденных уровнях; `levels_passed` — число разных пройденных уровней (0–3).
- `current_user_id` — id текущего игрока или `null` для гостя (чтобы клиент подсветил свою строку).

**Ошибки:** `503 DB_UNAVAILABLE`.

---

## Коды ошибок

| HTTP | Код | Когда возникает |
|------|-----|-----------------|
| 400 | `BAD_USERNAME` | имя игрока не прошло проверку формата |
| 400 | `BAD_PASSWORD` | пароль короче 6 или длиннее 72 символов |
| 400 | `BAD_CREDENTIALS` | при входе не передано имя или пароль |
| 400 | `BAD_LEVEL` | `level_id` не число или такого уровня нет в правилах |
| 400 | `BAD_JSON` | тело запроса не является корректным JSON |
| 400 | `RUN_REQUIRED` | не передан `run_token` |
| 400 | `RUN_INVALID` | подпись или структура токена забега неверны |
| 400 | `RUN_EXPIRED` | срок действия токена забега истёк (45 минут) |
| 400 | `RUN_MISMATCH` | токен выдан другому игроку или для другого уровня |
| 400 | `INVALID_RESULT` | результат не прошёл проверку; `error` содержит конкретную причину |
| 401 | `ACCESS_REQUIRED` | требуется обновление Access Token |
| 401 | `REFRESH_INVALID` | недействительный Refresh Token |
| 401 | `SESSION_INACTIVE` | сессия отсутствует, истекла или отозвана |
| 401 | `REFRESH_REUSED` | повторное использование Refresh Token, отзыв сессии |
| 403 | `BAD_ORIGIN` | запрос изменения состояния с другого источника |
| 401 | `NO_AUTH` | метод требует входа, а cookie нет или она недействительна |
| 401 | `INVALID_LOGIN` | неверное имя или пароль |
| 403 | `LEVEL_LOCKED` | попытка играть или сохранить результат по закрытому уровню |
| 404 | `LEVEL_NOT_FOUND` | уровень отсутствует в таблице `levels` |
| 404 | `NOT_FOUND` | неизвестный метод API |
| 409 | `USERNAME_TAKEN` | имя игрока уже занято |
| 409 | `RUN_ALREADY_USED` | токен забега уже использован для другого результата |
| 413 | `TOO_LARGE` | тело запроса больше 16 КБ |
| 429 | `RATE_LIMIT` | превышен лимит запросов (заголовок `Retry-After` — через сколько секунд повторить) |
| 500 | `INTERNAL` | непредвиденная ошибка сервера (подробности — в консоли сервера) |
| 503 | `DB_UNAVAILABLE` | PostgreSQL недоступен или неверны параметры подключения |

Пример ответа с ошибкой:

```json
{ "error": "Уровень «Рождественская площадь» ещё закрыт. Пройдите предыдущие уровни.", "code": "LEVEL_LOCKED" }
```

---

## Правила проверки результатов

Проверки выполняет `server/gameRules.js` (`validateResult`). Ограничения по уровням:

| Уровень | Всего подарков | Обычных | Золотых | Редких | Лимит времени | Мешок |
|---------|----------------|---------|---------|--------|---------------|-------|
| 1 | 10 | 7 | 2 | 1 | нет | 5 |
| 2 | 20 | 13 | 4 | 3 | нет | 6 |
| 3 | 30 | 19 | 6 | 5 | 270 с | 8 |

Проверки:

1. **Типы и диапазоны.** `common`, `gold`, `rare`, `gifts_collected`, `detections`, `captures`, `completion_time` — целые числа; количество подарков каждого типа не больше, чем есть на карте.
2. **Сумма.** `gifts_collected = common + gold + rare` и не больше общего числа подарков уровня.
3. **Пройденный уровень.** `completed: true` допустим только при `gifts_collected = gifts_required` (все подарки сданы) и `captures ≤ 2` (третья поимка — поражение).
4. **Незавершённый забег.** `completed: false` принимается только как поражение: либо `captures = 3`, либо (на уровне с лимитом) `completion_time ≥ time_limit − 2`.
5. **Время.** Минимум `max(3, floor(0.8 × gifts_required))` секунд для пройденного уровня (уровень 1 — 8 с, уровень 2 — 16 с, уровень 3 — 24 с); для уровня 3 — не больше `time_limit`; для незавершённого забега — не больше `time_limit + 2`.
6. **Сверка с часами сервера.** `completion_time ≤ (сейчас − время выдачи run_token) + 3` секунды: нельзя заявить время больше, чем реально прошло с момента старта забега. Токен старше 45 минут отклоняется.
7. **Очки.**
   `score = 10 × common + 30 × gold + 50 × rare + (completed и detections = 0 ? 150 : 0) − 20 × captures`, минимум `0`.
   Если клиент передал `score`, оно должно совпасть с расчётом, иначе `400 INVALID_RESULT`.
8. **Прогресс.** `total_score` увеличивается на `score`; при `completed: true` `unlocked_level = max(unlocked_level, min(level_id + 1, 3))`. Запись результата и обновление прогресса выполняются в одной транзакции с блокировкой строки прогресса (`SELECT … FOR UPDATE`).

---

## Ограничение частоты запросов

Счётчик ведётся в памяти процесса по IP-адресу (окно — фиксированное):

| Метод | Лимит | Окно |
|-------|-------|------|
| `POST /api/auth/register` | 40 запросов | 10 минут |
| `POST /api/auth/login` | 80 запросов | 10 минут |
| `POST /api/auth/refresh` | 60 запросов | 1 минута |
| `POST /api/results` | 60 запросов | 1 минута |

При превышении — `429 RATE_LIMIT` и заголовок `Retry-After: <секунд>`.

---

## Примеры запросов

### curl (Linux, macOS, Git Bash)

```bash
# Регистрация, cookie сохраняется в cookies.txt
curl -i -c cookies.txt -H "Content-Type: application/json" \
  -d '{"username":"Grinch_77","password":"secret123"}' \
  http://localhost:3000/api/auth/register

# Кто я
curl -b cookies.txt http://localhost:3000/api/auth/me

# Список уровней
curl -b cookies.txt http://localhost:3000/api/levels

# Старт забега на уровне 1
curl -b cookies.txt -H "Content-Type: application/json" \
  -d '{"level_id":1}' http://localhost:3000/api/results/start

# Сохранение результата (подставьте run_token из предыдущего ответа)
curl -b cookies.txt -H "Content-Type: application/json" \
  -d '{"run_token":"<RUN_TOKEN>","level_id":1,"completed":true,"common":7,"gold":2,"rare":1,"gifts_collected":10,"detections":0,"captures":0,"completion_time":78}' \
  http://localhost:3000/api/results

# Рекорды и статистика
curl http://localhost:3000/api/leaderboard?limit=10
curl -b cookies.txt http://localhost:3000/api/stats

# Выход
curl -b cookies.txt -c cookies.txt -X POST -H "Content-Type: application/json" -d '{}' \
  http://localhost:3000/api/auth/logout
```

### PowerShell

```powershell
$base = 'http://localhost:3000/api'

# Регистрация: -SessionVariable сохранит cookie в переменную $s
Invoke-RestMethod -Method Post -Uri "$base/auth/register" -ContentType 'application/json' `
  -SessionVariable s -Body '{"username":"Grinch_77","password":"secret123"}'

# Текущий игрок и уровни
Invoke-RestMethod "$base/auth/me" -WebSession $s
(Invoke-RestMethod "$base/levels" -WebSession $s).levels | Format-Table id, name, gifts_required, time_limit, unlocked

# Старт забега
$start = Invoke-RestMethod -Method Post -Uri "$base/results/start" -ContentType 'application/json' `
  -WebSession $s -Body '{"level_id":1}'
$start.run_token

# Сохранение результата
$body = @{
  run_token = $start.run_token; level_id = 1; completed = $true
  common = 7; gold = 2; rare = 1; gifts_collected = 10
  detections = 0; captures = 0; completion_time = 78
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$base/results" -ContentType 'application/json' -WebSession $s -Body $body

# Рекорды
Invoke-RestMethod "$base/leaderboard?limit=10"
```

### Проверка ошибок

```bash
# Без cookie: 401 NO_AUTH
curl -i -H "Content-Type: application/json" -d '{"level_id":1}' http://localhost:3000/api/results/start

# Закрытый уровень: 403 LEVEL_LOCKED
# Неверный пароль: 401 INVALID_LOGIN
# Неизвестный метод: 404 NOT_FOUND
curl -i http://localhost:3000/api/unknown
```

Автоматическую проверку всех методов и правил античита выполняет `npm run smoke` (`scripts/smoke-api.js`) — 40 проверок против запущенного сервера.
