/* ==========================================================================
   «Гринч крадёт Новый год» — уровни, правила и разбор карт
   Файл работает и в браузере (window.Levels), и в Node.js (require) — это
   используется скриптом проверки карт scripts/validate-levels.js.
   ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Levels = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Размер клетки карты в мировых пикселях. */
  var TILE = 48;

  /** Типы подарков и их стоимость. */
  var GIFT_TYPES = {
    common: { key: 'common', label: 'Обычный подарок', points: 10, radius: 13 },
    gold: { key: 'gold', label: 'Золотой подарок', points: 30, radius: 14 },
    rare: { key: 'rare', label: 'Редкий подарок', points: 50, radius: 15 },
  };

  /** Общие правила начисления очков (те же значения проверяет сервер). */
  var SCORING = {
    common: 10,
    gold: 30,
    rare: 50,
    noDetectionBonus: 150,
    capturePenalty: 20,
    maxCaptures: 3,
  };

  /**
   * Легенда карт (каждый символ — клетка TILE×TILE):
   *   .  снег (проходимо)
   *   #  дом (стена, непроходимо)
   *   =  забор (непроходимо)
   *   T  ёлка (непроходимо)
   *   S  снеговик (непроходимо)
   *   B  сугроб с кустами — укрытие (проходимо, скрывает от эльфов)
   *   g  обычный подарок,  G  золотой подарок,  R  редкий подарок
   *   P  старт Гринча
   *   H  левый верхний угол тайника (зона 2×2 клетки)
   */
  var LEVELS = [
    {
      id: 1,
      name: 'Тихий городок',
      difficulty: 'Лёгкий',
      difficultyKey: 'easy',
      description: 'Небольшая заснеженная окраина. Один эльф лениво обходит центр, поэтому почти все подарки можно собрать без шума.',
      tip: 'Сначала обнесите левую часть городка, затем берите подарки справа от патруля.',
      giftsRequired: 10,
      bagCapacity: 5,
      timeLimit: null,
      giftCounts: { common: 7, gold: 2, rare: 1 },
      elfCount: 1,
      estimatedSeconds: 75,
      elf: { patrolSpeed: 92, chaseSpeed: 134, visionRange: 200, visionHalfAngle: 0.72, alertTime: 0.85 },
      elves: [
        { waypoints: [[14, 5], [12, 6], [12, 11], [16, 10], [19, 11]] },
      ],
      map: [
        'TT..........T.........TT',
        '...###...g........###...',
        '...###.T..........###R..',
        'T...........G.....###...',
        '......====.......====...',
        '..g...=..........=...g..',
        '......=..........=......',
        '....BB.........BB.......',
        '....BB.....P...BB.......',
        '.......g...........g....',
        '..g..................G..',
        '.....S..............S...',
        '........###...####......',
        '.H......###...####......',
        '........###...####....g.',
        'TT....T.........T.....TT',
      ],
    },
    {
      id: 2,
      name: 'Рождественская площадь',
      difficulty: 'Средний',
      difficultyKey: 'medium',
      description: 'Просторная площадь с огромной ёлкой в центре. Два эльфа ходят навстречу друг другу, но вокруг достаточно сугробов, чтобы переждать.',
      tip: 'Прячьтесь в сугробы, когда эльф проходит рядом: внутри укрытия вас не видно.',
      giftsRequired: 20,
      bagCapacity: 6,
      timeLimit: null,
      giftCounts: { common: 13, gold: 4, rare: 3 },
      elfCount: 2,
      estimatedSeconds: 150,
      elf: { patrolSpeed: 98, chaseSpeed: 146, visionRange: 212, visionHalfAngle: 0.72, alertTime: 0.8 },
      elves: [
        { waypoints: [[12, 8], [17, 8], [21, 10], [17, 12], [12, 12], [8, 10]] },
        { waypoints: [[2, 7], [6, 5], [12, 5], [21, 5], [27, 8], [28, 12], [28, 15], [22, 17], [13, 17], [4, 12], [2, 9]] },
      ],
      map: [
        'TT........T........T........TT',
        '..###........g...g......###...',
        '..###.............T.....###...',
        '..###......G......T.....###...',
        '.......====........====.......',
        '..g....=............=....g....',
        '.......=............=.......G.',
        'R...BB........T..........BB...',
        '....BB...T....TT....T....BB...',
        '....BB.g.....TTTT.....g..BB...',
        '...........S.TTTT.S...........',
        '.........T....TT....T.........',
        '..BB..g................g..BB..',
        '..BB......................BB.R',
        '....====..............====....',
        '....=....g........g....=......',
        '....=..........P......=.......',
        '..g......G.......G.......g....',
        '.H.........###...###.....S....',
        '...T.....R.........T.......g..',
      ],
    },
    {
      id: 3,
      name: 'Последний подарок',
      difficulty: 'Сложный',
      difficultyKey: 'hard',
      description: 'Запутанные кварталы, узкие проходы и три быстрых эльфа. Времени мало: городок вот-вот проснётся и заметит пропажу.',
      tip: 'Не набивайте мешок до отказа вдали от тайника: делайте короткие рейды и чаще прячьтесь.',
      giftsRequired: 30,
      bagCapacity: 8,
      timeLimit: 270,
      giftCounts: { common: 19, gold: 6, rare: 5 },
      elfCount: 3,
      estimatedSeconds: 165,
      elf: { patrolSpeed: 104, chaseSpeed: 158, visionRange: 222, visionHalfAngle: 0.74, alertTime: 0.85 },
      elves: [
        { waypoints: [[12, 6], [19, 6], [23, 8], [19, 12], [12, 11], [12, 8]] },
        { waypoints: [[21, 4], [31, 4], [34, 7], [34, 12], [24, 12], [24, 6]] },
        { waypoints: [[11, 15], [18, 15], [23, 17], [17, 19], [11, 19]] },
      ],
      map: [], // заполняется ниже функцией setLevel3Map()
    },
  ];

  // ------------------------------------------------------------------
  //  Карта третьего уровня записана блоками по 6 клеток — так проще
  //  проверять длину строк (36 клеток = 6 блоков).
  // ------------------------------------------------------------------
  (function setLevel3Map() {
    var rows = [];
    function row() {
      var blocks = Array.prototype.slice.call(arguments);
      rows.push(blocks.join(''));
    }
    row('TT....', '..T...', '....T.', '...T..', '....T.', '.....T');
    row('..###.', '.g....', '..###.', '...g..', '..###.', '...g..');
    row('..###.', '..R...', '..###.', '......', '..###.', '......');
    row('..###.', '..T...', '..###.', '....T.', '..###.', '..T...');
    row('.g....', '......', '.G....', '......', '....g.', '......');
    row('.====.', '......', '.===..', '...R..', '.====.', '......');
    row('......', '..BB..', '......', '..BB..', '......', '..BB..');
    row('..g...', '..BB..', '..T...', '..BB..', '....G.', '..BB..');
    row('.g....', '..T...', '......', '....T.', '...G..', '..T...');
    row('.H....', '......', '..###.', '......', '..###.', '......');
    row('......', '..g...', '..###.', '...g..', '..###.', '..G...');
    row('..###.', '....R.', '..###.', '......', '..###.', '......');
    row('..###.', '..g...', '......', '..G...', '......', '..g...');
    row('..###.', '.===..', '......', '..===.', '..BB..', '..BB..');
    row('.====.', '......', '..g...', '......', '..BB..', '..BB..');
    row('......', '..T...', '......', '...T..', '......', '..T...');
    row('..###.', '.g....', '..###.', '...g..', '..###.', '...g..');
    row('..###.', '......', '..###.', '......', '..###.', '......');
    row('..###.', '..g...', '..###.', '..R...', '..###.', '...P..');
    row('......', '......', '..g...', '......', '......', '....g.');
    row('TT....', '..T...', '....g.', '...T..', '...R..', '..G...');
    row('TT....', '......', '......', '..T...', '......', 'TT....');
    LEVELS[2].map = rows;
  })();

  // ------------------------------------------------------------------
  //  Утилиты
  // ------------------------------------------------------------------
  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  /** Детерминированный «случайный» шум 0..1 по координатам клетки. */
  function hash2(x, y) {
    var n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  }

  function getLevelMeta(id) {
    for (var i = 0; i < LEVELS.length; i++) {
      if (LEVELS[i].id === id) return LEVELS[i];
    }
    return null;
  }

  var CHAR_HOUSE = '#';
  var CHAR_FENCE = '=';
  var CHAR_TREE = 'T';
  var CHAR_SNOWMAN = 'S';
  var CHAR_COVER = 'B';
  var CHAR_GIFT_COMMON = 'g';
  var CHAR_GIFT_GOLD = 'G';
  var CHAR_GIFT_RARE = 'R';
  var CHAR_PLAYER = 'P';
  var CHAR_STASH = 'H';

  function isSolidChar(ch) {
    return ch === CHAR_HOUSE || ch === CHAR_FENCE || ch === CHAR_TREE || ch === CHAR_SNOWMAN;
  }

  /**
   * Превращает описание уровня в готовый мир для игры:
   * сетку клеток, коллизии, декор, подарки, точки старта, поля BFS для патрулей.
   */
  function parseLevel(level) {
    var rows = level.map.map(function (r) {
      return String(r).replace(/\s+/g, '');
    });
    var height = rows.length;
    var width = 0;
    rows.forEach(function (r) {
      if (r.length > width) width = r.length;
    });
    var grid = rows.map(function (r) {
      var padded = r;
      while (padded.length < width) padded += '.';
      return padded;
    });

    var worldW = width * TILE;
    var worldH = height * TILE;
    var blocked = new Uint8Array(width * height);
    var cover = new Uint8Array(width * height);
    var chars = new Array(width * height);

    var solids = []; // коллизии: {type:'rect'|'circle', ...}
    var gifts = [];
    var covers = [];
    var trees = [];
    var snowmen = [];
    var fences = [];
    var houses = [];
    var playerStart = null;
    var stashAnchor = null;

    var tx, ty, x, y, ch, idx;

    for (ty = 0; ty < height; ty++) {
      for (tx = 0; tx < width; tx++) {
        ch = grid[ty].charAt(tx);
        idx = ty * width + tx;
        chars[idx] = ch;
        x = tx * TILE;
        y = ty * TILE;

        if (ch === CHAR_HOUSE) {
          blocked[idx] = 1;
          solids.push({ type: 'rect', x: x, y: y, w: TILE, h: TILE, kind: 'house' });
        } else if (ch === CHAR_FENCE) {
          blocked[idx] = 1;
        } else if (ch === CHAR_TREE) {
          blocked[idx] = 1;
          var tr = 20;
          solids.push({ type: 'circle', x: x + TILE / 2, y: y + TILE / 2, r: tr, kind: 'tree' });
          trees.push({ x: x + TILE / 2, y: y + TILE / 2, seed: hash2(tx, ty), tileX: tx, tileY: ty });
        } else if (ch === CHAR_SNOWMAN) {
          blocked[idx] = 1;
          solids.push({ type: 'circle', x: x + TILE / 2, y: y + TILE / 2 + 2, r: 12, kind: 'snowman' });
          snowmen.push({ x: x + TILE / 2, y: y + TILE / 2, seed: hash2(tx, ty) });
        } else if (ch === CHAR_COVER) {
          cover[idx] = 1;
          covers.push({ x: x, y: y, w: TILE, h: TILE, seed: hash2(tx, ty), tileX: tx, tileY: ty });
        } else if (ch === CHAR_GIFT_COMMON) {
          gifts.push({ x: x + TILE / 2, y: y + TILE / 2, type: 'common', variant: Math.floor(hash2(tx + 7, ty + 3) * 4) });
        } else if (ch === CHAR_GIFT_GOLD) {
          gifts.push({ x: x + TILE / 2, y: y + TILE / 2, type: 'gold', variant: 0 });
        } else if (ch === CHAR_GIFT_RARE) {
          gifts.push({ x: x + TILE / 2, y: y + TILE / 2, type: 'rare', variant: 0 });
        } else if (ch === CHAR_PLAYER) {
          playerStart = { x: x + TILE / 2, y: y + TILE / 2, tileX: tx, tileY: ty };
        } else if (ch === CHAR_STASH) {
          stashAnchor = { tileX: tx, tileY: ty };
        }
      }
    }

    // Заборы: определяем ориентацию по соседям и строим тонкие коллизии
    for (ty = 0; ty < height; ty++) {
      for (tx = 0; tx < width; tx++) {
        if (grid[ty].charAt(tx) !== CHAR_FENCE) continue;
        var left = tx > 0 && grid[ty].charAt(tx - 1) === CHAR_FENCE;
        var right = tx < width - 1 && grid[ty].charAt(tx + 1) === CHAR_FENCE;
        var up = ty > 0 && grid[ty - 1].charAt(tx) === CHAR_FENCE;
        var down = ty < height - 1 && grid[ty + 1].charAt(tx) === CHAR_FENCE;
        var vertical = (up || down) && !(left || right);
        var fx = tx * TILE;
        var fy = ty * TILE;
        var rect;
        if (vertical) {
          rect = { type: 'rect', x: fx + TILE / 2 - 8, y: fy + 1, w: 16, h: TILE - 2, kind: 'fence', vertical: true };
        } else {
          rect = { type: 'rect', x: fx + 1, y: fy + TILE / 2 - 8, w: TILE - 2, h: 16, kind: 'fence', vertical: false };
        }
        solids.push(rect);
        fences.push({ x: fx, y: fy, tx: tx, ty: ty, vertical: vertical, left: left, right: right, up: up, down: down });
      }
    }

    // Дома: объединяем соседние клетки «#» в связные области (для отрисовки крыш)
    var visited = new Uint8Array(width * height);
    for (ty = 0; ty < height; ty++) {
      for (tx = 0; tx < width; tx++) {
        idx = ty * width + tx;
        if (grid[ty].charAt(tx) !== CHAR_HOUSE || visited[idx]) continue;
        var stack = [idx];
        visited[idx] = 1;
        var tiles = [];
        var minX = tx;
        var maxX = tx;
        var minY = ty;
        var maxY = ty;
        while (stack.length) {
          var cur = stack.pop();
          var cx = cur % width;
          var cy = Math.floor(cur / width);
          tiles.push({ tx: cx, ty: cy });
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;
          var neighbours = [
            [cx + 1, cy],
            [cx - 1, cy],
            [cx, cy + 1],
            [cx, cy - 1],
          ];
          for (var k = 0; k < neighbours.length; k++) {
            var nx = neighbours[k][0];
            var ny = neighbours[k][1];
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            var nidx = ny * width + nx;
            if (!visited[nidx] && grid[ny].charAt(nx) === CHAR_HOUSE) {
              visited[nidx] = 1;
              stack.push(nidx);
            }
          }
        }
        var cols = maxX - minX + 1;
        var rws = maxY - minY + 1;
        houses.push({
          x: minX * TILE,
          y: minY * TILE,
          w: cols * TILE,
          h: rws * TILE,
          cols: cols,
          rows: rws,
          seed: hash2(minX * 3 + 11, minY * 5 + 7),
          tiles: tiles,
        });
      }
    }

    if (!playerStart) throw new Error('На карте уровня ' + level.id + ' нет старта игрока (P)');
    if (!stashAnchor) throw new Error('На карте уровня ' + level.id + ' нет тайника (H)');

    var stash = {
      x: stashAnchor.tileX * TILE,
      y: stashAnchor.tileY * TILE,
      w: TILE * 2,
      h: TILE * 2,
      cx: stashAnchor.tileX * TILE + TILE,
      cy: stashAnchor.tileY * TILE + TILE,
      tileX: stashAnchor.tileX,
      tileY: stashAnchor.tileY,
    };

    // Зона тайника должна быть свободна
    for (var sy = 0; sy < 2; sy++) {
      for (var sx = 0; sx < 2; sx++) {
        var stx = stashAnchor.tileX + sx;
        var sty = stashAnchor.tileY + sy;
        if (stx >= width || sty >= height || blocked[sty * width + stx]) {
          throw new Error('Зона тайника уровня ' + level.id + ' перекрыта препятствием');
        }
      }
    }

    var world = {
      levelId: level.id,
      tile: TILE,
      width: width,
      height: height,
      worldW: worldW,
      worldH: worldH,
      grid: grid,
      chars: chars,
      blocked: blocked,
      cover: cover,
      solids: solids,
      covers: covers,
      trees: trees,
      snowmen: snowmen,
      fences: fences,
      houses: houses,
      gifts: gifts,
      playerStart: playerStart,
      stash: stash,
      patrolFields: {}, // ключ «tx,ty» → Int32Array (кэш полей BFS для патрулей)
    };

    // Стартовые поля патрулей считаем заранее
    for (var e = 0; e < level.elves.length; e++) {
      var wps = level.elves[e].waypoints;
      for (var w = 0; w < wps.length; w++) {
        getPatrolField(world, wps[w][0], wps[w][1]);
      }
    }

    return world;
  }

  /** Ближайшая свободная клетка (поиск по расширяющемуся кольцу). */
  function nearestFreeTile(world, tx, ty) {
    tx = clamp(Math.round(tx), 0, world.width - 1);
    ty = clamp(Math.round(ty), 0, world.height - 1);
    if (!world.blocked[ty * world.width + tx]) return { tx: tx, ty: ty };
    for (var r = 1; r < Math.max(world.width, world.height); r++) {
      for (var dy = -r; dy <= r; dy++) {
        for (var dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          var nx = tx + dx;
          var ny = ty + dy;
          if (nx < 0 || ny < 0 || nx >= world.width || ny >= world.height) continue;
          if (!world.blocked[ny * world.width + nx]) return { tx: nx, ty: ny };
        }
      }
    }
    return { tx: tx, ty: ty };
  }

  /**
   * Волновое поле кратчайших расстояний (BFS) от целевой клетки.
   * Возвращает Int32Array длиной width*height: -1 — недостижимо.
   */
  function computeField(blocked, width, height, startTx, startTy) {
    var dist = new Int32Array(width * height);
    dist.fill(-1);
    var sx = clamp(startTx, 0, width - 1);
    var sy = clamp(startTy, 0, height - 1);
    if (blocked[sy * width + sx]) {
      var found = null;
      for (var r = 1; r <= 4 && !found; r++) {
        for (var dy = -r; dy <= r && !found; dy++) {
          for (var dx = -r; dx <= r && !found; dx++) {
            var nx = sx + dx;
            var ny = sy + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            if (!blocked[ny * width + nx]) found = { x: nx, y: ny };
          }
        }
      }
      if (!found) return dist;
      sx = found.x;
      sy = found.y;
    }
    var queue = new Int32Array(width * height);
    var head = 0;
    var tail = 0;
    var start = sy * width + sx;
    dist[start] = 0;
    queue[tail++] = start;
    while (head < tail) {
      var cur = queue[head++];
      var cx = cur % width;
      var cy = (cur - cx) / width;
      var d = dist[cur] + 1;
      if (cx > 0) {
        var li = cur - 1;
        if (dist[li] === -1 && !blocked[li]) {
          dist[li] = d;
          queue[tail++] = li;
        }
      }
      if (cx < width - 1) {
        var ri = cur + 1;
        if (dist[ri] === -1 && !blocked[ri]) {
          dist[ri] = d;
          queue[tail++] = ri;
        }
      }
      if (cy > 0) {
        var ui = cur - width;
        if (dist[ui] === -1 && !blocked[ui]) {
          dist[ui] = d;
          queue[tail++] = ui;
        }
      }
      if (cy < height - 1) {
        var di = cur + width;
        if (dist[di] === -1 && !blocked[di]) {
          dist[di] = d;
          queue[tail++] = di;
        }
      }
    }
    return dist;
  }

  /** Поле BFS до точки патруля (кэшируется в мире). */
  function getPatrolField(world, tx, ty) {
    var key = tx + ',' + ty;
    if (!world.patrolFields[key]) {
      world.patrolFields[key] = computeField(world.blocked, world.width, world.height, tx, ty);
    }
    return world.patrolFields[key];
  }

  /** Клетка по мировым координатам. */
  function tileAt(world, wx, wy) {
    return {
      tx: clamp(Math.floor(wx / TILE), 0, world.width - 1),
      ty: clamp(Math.floor(wy / TILE), 0, world.height - 1),
    };
  }

  /** Есть ли препятствие в точке мира (для проверки линии обзора). */
  function isBlockedAt(world, wx, wy) {
    if (wx < 0 || wy < 0 || wx >= world.worldW || wy >= world.worldH) return true;
    var tx = Math.floor(wx / TILE);
    var ty = Math.floor(wy / TILE);
    return world.blocked[ty * world.width + tx] === 1;
  }

  /** Находится ли точка в укрытии (сугроб с кустами). */
  function isCoverAt(world, wx, wy) {
    if (wx < 0 || wy < 0 || wx >= world.worldW || wy >= world.worldH) return false;
    var tx = Math.floor(wx / TILE);
    var ty = Math.floor(wy / TILE);
    return world.cover[ty * world.width + tx] === 1;
  }

  /** Прямая видимость между двумя точками (стены, дома, ёлки и заборы мешают). */
  function lineOfSight(world, x1, y1, x2, y2) {
    var dx = x2 - x1;
    var dy = y2 - y1;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < 1) return true;
    var steps = Math.ceil(dist / 10);
    for (var i = 1; i < steps; i++) {
      var t = i / steps;
      if (isBlockedAt(world, x1 + dx * t, y1 + dy * t)) return false;
    }
    return true;
  }

  /**
   * Проверка карты уровня (используется скриптом validate-levels и при загрузке).
   * Возвращает массив строк-ошибок; пустой массив — всё в порядке.
   */
  function validateLevel(level) {
    var errors = [];
    var width = 0;
    var rows = level.map.map(function (r) {
      return String(r).replace(/\s+/g, '');
    });
    rows.forEach(function (r, i) {
      if (r.length > width) width = r.length;
    });
    rows.forEach(function (r, i) {
      if (r.length !== width) errors.push('Строка ' + i + ' имеет длину ' + r.length + ' вместо ' + width);
    });

    var allowed = /^[.#=TSBgGRPH]+$/;
    var counts = { common: 0, gold: 0, rare: 0 };
    var players = 0;
    var stashes = 0;
    rows.forEach(function (r, y) {
      for (var x = 0; x < r.length; x++) {
        var ch = r.charAt(x);
        if (!allowed.test(ch)) errors.push('Недопустимый символ «' + ch + '» в строке ' + y + ', столбец ' + x);
        if (ch === 'g') counts.common++;
        if (ch === 'G') counts.gold++;
        if (ch === 'R') counts.rare++;
        if (ch === 'P') players++;
        if (ch === 'H') stashes++;
      }
    });

    if (players !== 1) errors.push('Старт игрока (P) должен встречаться ровно один раз, найдено: ' + players);
    if (stashes !== 1) errors.push('Тайник (H) должен встречаться ровно один раз, найдено: ' + stashes);

    var gc = level.giftCounts;
    if (counts.common !== gc.common || counts.gold !== gc.gold || counts.rare !== gc.rare) {
      errors.push(
        'Подарки на карте (' + counts.common + '/' + counts.gold + '/' + counts.rare +
          ') не совпадают с описанием (' + gc.common + '/' + gc.gold + '/' + gc.rare + ')'
      );
    }
    if (counts.common + counts.gold + counts.rare !== level.giftsRequired) {
      errors.push('Всего подарков ' + (counts.common + counts.gold + counts.rare) + ', а требуется ' + level.giftsRequired);
    }
    if (level.elves.length !== (level.elfCount || level.elves.length)) {
      errors.push('Количество эльфов не совпадает');
    }

    if (errors.length) return errors;

    var world;
    try {
      world = parseLevel(level);
    } catch (err) {
      errors.push(err.message);
      return errors;
    }

    // Достижимость подарков и тайника от старта
    var field = computeField(world.blocked, world.width, world.height, world.playerStart.tileX, world.playerStart.tileY);
    function reachable(tx, ty) {
      if (tx < 0 || ty < 0 || tx >= world.width || ty >= world.height) return false;
      return field[ty * world.width + tx] >= 0;
    }
    if (!reachable(world.stash.tileX, world.stash.tileY)) errors.push('Тайник недостижим от старта');
    if (!reachable(world.stash.tileX + 1, world.stash.tileY + 1)) errors.push('Зона тайника недостижима от старта');
    world.gifts.forEach(function (g) {
      var t = tileAt(world, g.x, g.y);
      if (!reachable(t.tx, t.ty)) {
        errors.push('Подарок ' + g.type + ' в клетке (' + t.tx + ',' + t.ty + ') недостижим от старта');
      }
    });

    // Маршруты эльфов: точки на проходимых клетках и каждая достижима с предыдущей
    level.elves.forEach(function (elf, ei) {
      if (!elf.waypoints || elf.waypoints.length < 2) {
        errors.push('У эльфа #' + (ei + 1) + ' меньше двух точек патруля');
        return;
      }
      elf.waypoints.forEach(function (wp, wi) {
        var tx = wp[0];
        var ty = wp[1];
        if (tx < 0 || ty < 0 || tx >= world.width || ty >= world.height) {
          errors.push('Эльф #' + (ei + 1) + ': точка ' + wi + ' вне карты');
          return;
        }
        if (world.blocked[ty * world.width + tx]) {
          errors.push('Эльф #' + (ei + 1) + ': точка ' + wi + ' (' + tx + ',' + ty + ') стоит на препятствии');
          return;
        }
        var pf = getPatrolField(world, tx, ty);
        var prev = elf.waypoints[(wi + elf.waypoints.length - 1) % elf.waypoints.length];
        if (prev && prev[0] >= 0 && prev[0] < world.width && prev[1] >= 0 && prev[1] < world.height && !world.blocked[prev[1] * world.width + prev[0]]) {
          if (pf[prev[1] * world.width + prev[0]] < 0) {
            errors.push('Эльф #' + (ei + 1) + ': между точками ' + ((wi + elf.waypoints.length - 1) % elf.waypoints.length) + ' и ' + wi + ' нет пути');
          }
        }
      });
    });

    return errors;
  }

  return {
    TILE: TILE,
    GIFT_TYPES: GIFT_TYPES,
    SCORING: SCORING,
    LEVELS: LEVELS,
    getLevelMeta: getLevelMeta,
    parseLevel: parseLevel,
    computeField: computeField,
    getPatrolField: getPatrolField,
    nearestFreeTile: nearestFreeTile,
    tileAt: tileAt,
    isBlockedAt: isBlockedAt,
    isCoverAt: isCoverAt,
    lineOfSight: lineOfSight,
    validateLevel: validateLevel,
    clamp: clamp,
    hash2: hash2,
  };
});
