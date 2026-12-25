/* ==========================================================================
   «Гринч крадёт Новый год» — игрок (Гринч): движение, коллизии, мешок, отрисовка
   ========================================================================== */
(function (root) {
  'use strict';

  var Levels = root.Levels;
  var TILE = Levels.TILE;
  var clamp = Levels.clamp;

  function Player(world, options) {
    this.world = world;
    this.radius = 13;
    this.baseSpeed = 208;
    this.bagCapacity = options.bagCapacity;
    this.dashDuration = 0.17;
    this.dashSpeed = 590;
    this.dashCooldownTotal = 1.7;

    this.x = world.playerStart.x;
    this.y = world.playerStart.y;
    this.vx = 0;
    this.vy = 0;
    this.facing = 'down';
    this.walkPhase = 0;
    this.moving = false;
    this.speedNow = 0;

    this.bag = [];
    this.dashTime = 0;
    this.dashCooldown = 0;
    this.dashDirX = 0;
    this.dashDirY = -1;
    this.stun = 0;
    this.invulnerable = 0;
    this.hidden = false;
    this.deliveredValue = 0;
  }

  /** Возвращает Гринча на старт (новый уровень или новая попытка). */
  Player.prototype.reset = function () {
    this.x = this.world.playerStart.x;
    this.y = this.world.playerStart.y;
    this.vx = 0;
    this.vy = 0;
    this.facing = 'down';
    this.walkPhase = 0;
    this.moving = false;
    this.speedNow = 0;
    this.bag = [];
    this.dashTime = 0;
    this.dashCooldown = 0;
    this.stun = 0;
    this.invulnerable = 0;
    this.hidden = false;
  };

  Player.prototype.bagCount = function () {
    return this.bag.length;
  };

  Player.prototype.bagValue = function () {
    var sum = 0;
    for (var i = 0; i < this.bag.length; i++) sum += Levels.GIFT_TYPES[this.bag[i]].points;
    return sum;
  };

  Player.prototype.bagIsFull = function () {
    return this.bag.length >= this.bagCapacity;
  };

  Player.prototype.addToBag = function (type) {
    if (this.bag.length >= this.bagCapacity) return false;
    this.bag.push(type);
    return true;
  };

  /** Гринч теряет часть мешка: возвращает массив типов потерянных подарков. */
  Player.prototype.dropHalf = function () {
    var lostCount = Math.ceil(this.bag.length / 2);
    if (lostCount <= 0) return [];
    return this.bag.splice(this.bag.length - lostCount, lostCount);
  };

  /** Опустошает мешок (подарки сданы в тайник). */
  Player.prototype.emptyBag = function () {
    var items = this.bag.slice();
    this.bag = [];
    return items;
  };

  /** Запускает рывок в направлении ввода (или в сторону взгляда). */
  Player.prototype.tryDash = function (inputDx, inputDy) {
    if (this.dashCooldown > 0 || this.dashTime > 0 || this.stun > 0) return false;
    var dx = inputDx;
    var dy = inputDy;
    if (!dx && !dy) {
      dx = this.facing === 'left' ? -1 : this.facing === 'right' ? 1 : 0;
      dy = this.facing === 'up' ? -1 : this.facing === 'down' ? 1 : 0;
    }
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    this.dashDirX = dx / len;
    this.dashDirY = dy / len;
    this.dashTime = this.dashDuration;
    this.dashCooldown = this.dashCooldownTotal;
    return true;
  };

  Player.prototype.update = function (dt, input) {
    if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (this.invulnerable > 0) this.invulnerable = Math.max(0, this.invulnerable - dt);

    var inputX = 0;
    var inputY = 0;
    var stunned = this.stun > 0;

    if (stunned) {
      this.stun = Math.max(0, this.stun - dt);
    } else {
      inputX = input.dx;
      inputY = input.dy;
      var inLen = Math.sqrt(inputX * inputX + inputY * inputY);
      if (inLen > 1) {
        inputX /= inLen;
        inputY /= inLen;
      }
      if (input.dash) {
        // Рывок запускает игра (чтобы проиграть звук и проверить условия),
        // но направление берём из текущего ввода.
        input.dash = false;
      }
    }

    var targetVx = 0;
    var targetVy = 0;
    var accel = 16;

    if (this.dashTime > 0) {
      this.dashTime = Math.max(0, this.dashTime - dt);
      var dashK = 0.55 + 0.45 * (this.dashTime / this.dashDuration);
      targetVx = this.dashDirX * this.dashSpeed * dashK;
      targetVy = this.dashDirY * this.dashSpeed * dashK;
      accel = 40;
    } else if (!stunned) {
      var speed = this.baseSpeed;
      // С полным мешком Гринч чуть медленнее — это создаёт риск при возвращении к тайнику
      if (this.bagIsFull()) speed *= 0.94;
      targetVx = inputX * speed;
      targetVy = inputY * speed;
    }

    var k = Math.min(1, accel * dt);
    this.vx += (targetVx - this.vx) * k;
    this.vy += (targetVy - this.vy) * k;

    // Дробим перемещение на мелкие шаги, чтобы на рывке не «проскочить» сквозь препятствие
    var moveLen = Math.sqrt(this.vx * this.vx + this.vy * this.vy) * dt;
    var subSteps = Math.max(1, Math.min(6, Math.ceil(moveLen / 9)));
    var wedged = false;
    for (var si = 0; si < subSteps; si++) {
      this.x += (this.vx * dt) / subSteps;
      this.y += (this.vy * dt) / subSteps;
      if (this.resolveCollisions() > 1.2) wedged = true;
    }
    if (wedged) {
      // Гринч застрял между двумя препятствиями — переносим его в центр ближайшей свободной клетки
      var free = Levels.nearestFreeTile(this.world, Math.floor(this.x / TILE), Math.floor(this.y / TILE));
      this.x = (free.tx + 0.5) * TILE;
      this.y = (free.ty + 0.5) * TILE;
      this.vx = 0;
      this.vy = 0;
    }

    var sp = Math.sqrt(this.vx * this.vx + this.vy * this.vy);
    this.speedNow = sp;
    this.moving = sp > 25;

    if (this.moving && this.stun <= 0) {
      if (Math.abs(this.vx) > Math.abs(this.vy) * 1.08) {
        this.facing = this.vx > 0 ? 'right' : 'left';
      } else {
        this.facing = this.vy > 0 ? 'down' : 'up';
      }
      this.walkPhase += dt * (6 + sp * 0.03);
    } else {
      // Плавно останавливаем анимацию шага
      this.walkPhase += dt * 2;
    }

    this.hidden = Levels.isCoverAt(this.world, this.x, this.y);
  };

  /**
   * Выталкивание круга игрока из прямоугольников и окружностей препятствий.
   * Возвращает максимальную оставшуюся глубину проникновения (в пикселях):
   * если она заметна, значит игрока зажало между препятствиями.
   */
  Player.prototype.resolveCollisions = function () {
    var solids = this.world.solids;
    var r = this.radius;
    var i, s, penetration;

    for (var pass = 0; pass < 3; pass++) {
      for (var i = 0; i < solids.length; i++) {
        var s = solids[i];
        if (s.type === 'circle') {
          var cdx = this.x - s.x;
          var cdy = this.y - s.y;
          var minDist = r + s.r;
          var d2 = cdx * cdx + cdy * cdy;
          if (d2 < minDist * minDist) {
            var d = Math.sqrt(d2);
            if (d < 0.0001) {
              cdx = 0;
              cdy = 1;
              d = 1;
            }
            var push = minDist - d;
            this.x += (cdx / d) * push;
            this.y += (cdy / d) * push;
          }
        } else {
          var nx = clamp(this.x, s.x, s.x + s.w);
          var ny = clamp(this.y, s.y, s.y + s.h);
          var dx = this.x - nx;
          var dy = this.y - ny;
          var dist2 = dx * dx + dy * dy;
          if (dist2 < r * r) {
            if (dist2 > 0.0001) {
              var dist = Math.sqrt(dist2);
              var p = r - dist;
              this.x += (dx / dist) * p;
              this.y += (dy / dist) * p;
            } else {
              var left = this.x - s.x;
              var right = s.x + s.w - this.x;
              var top = this.y - s.y;
              var bottom = s.y + s.h - this.y;
              var min = Math.min(left, right, top, bottom);
              if (min === left) this.x = s.x - r;
              else if (min === right) this.x = s.x + s.w + r;
              else if (min === top) this.y = s.y - r;
              else this.y = s.y + s.h + r;
            }
          }
        }
      }

      // Границы мира
      if (this.x < r) this.x = r;
      if (this.y < r) this.y = r;
      if (this.x > this.world.worldW - r) this.x = this.world.worldW - r;
      if (this.y > this.world.worldH - r) this.y = this.world.worldH - r;
    }

    // Проверяем, не остался ли Гринч внутри какого-либо препятствия
    var maxPen = 0;
    for (i = 0; i < solids.length; i++) {
      s = solids[i];
      if (s.type === 'circle') {
        var pdx = this.x - s.x;
        var pdy = this.y - s.y;
        penetration = r + s.r - Math.sqrt(pdx * pdx + pdy * pdy);
      } else {
        var qx = clamp(this.x, s.x, s.x + s.w);
        var qy = clamp(this.y, s.y, s.y + s.h);
        penetration = r - Math.sqrt((this.x - qx) * (this.x - qx) + (this.y - qy) * (this.y - qy));
      }
      if (penetration > maxPen) maxPen = penetration;
    }
    return maxPen;
  };

  // ==========================================================================
  //  Отрисовка Гринча (векторная мультяшная графика, вид сверху-сбоку)
  // ==========================================================================
  var COLORS = {
    fur: '#6d8c45',
    furDark: '#53702f',
    furLight: '#8ca95e',
    coat: '#8e2c39',
    coatDark: '#6d1f2a',
    trim: '#e9e2cf',
    belt: '#1c1c19',
    buckle: '#b03a4d',
    sack: '#8a6a45',
    sackDark: '#64492c',
    rope: '#c9b287',
    boot: '#7c2632',
    eye: '#f2d568',
    eyeDark: '#17150f',
  };

  function roundedRectPath(ctx, x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  var GIFT_BOX_COLORS = ['#8f3340', '#2f6a4b', '#c9c0a6', '#2d5c66'];

  /** Мешок с подарками. r — размер мешка, bag — массив типов подарков. */
  function drawSack(ctx, cx, cy, r, bag) {
    ctx.save();
    ctx.translate(cx, cy);

    // Подарки, торчащие из горловины
    var show = Math.min(bag.length, 4);
    for (var i = 0; i < show; i++) {
      var type = bag[i];
      var ang = -0.9 + (i / Math.max(1, show - 1 || 1)) * 1.8 + (show === 1 ? 0.2 : 0);
      var gx = Math.sin(ang) * r * 0.55;
      var gy = -r * 0.95 - Math.abs(Math.cos(ang)) * r * 0.25;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(ang * 0.5);
      var size = r * 0.52;
      ctx.fillStyle = type === 'gold' ? '#b89a5a' : type === 'rare' ? '#9a2f3f' : GIFT_BOX_COLORS[i % GIFT_BOX_COLORS.length];
      roundedRectPath(ctx, -size / 2, -size / 2, size, size, size * 0.18);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.28)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = type === 'rare' ? '#e59aa8' : '#efe6cf';
      ctx.fillRect(-size * 0.09, -size / 2, size * 0.18, size);
      ctx.fillRect(-size / 2, -size * 0.09, size, size * 0.18);
      ctx.restore();
    }

    // Горловина
    ctx.fillStyle = COLORS.sackDark;
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.72, r * 0.42, r * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();

    // Тело мешка
    var grad = ctx.createRadialGradient(-r * 0.3, -r * 0.1, r * 0.1, 0, r * 0.1, r * 1.25);
    grad.addColorStop(0, '#9a7a52');
    grad.addColorStop(0.6, COLORS.sack);
    grad.addColorStop(1, COLORS.sackDark);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-r * 0.42, -r * 0.74);
    ctx.bezierCurveTo(-r * 1.25, -r * 0.5, -r * 1.15, r * 0.9, 0, r * 0.95);
    ctx.bezierCurveTo(r * 1.15, r * 0.9, r * 1.25, -r * 0.5, r * 0.42, -r * 0.74);
    ctx.closePath();
    ctx.fill();

    // Швы и складки
    ctx.strokeStyle = 'rgba(40,26,12,.35)';
    ctx.lineWidth = Math.max(1, r * 0.06);
    ctx.beginPath();
    ctx.moveTo(-r * 0.25, -r * 0.45);
    ctx.quadraticCurveTo(-r * 0.45, 0, -r * 0.2, r * 0.5);
    ctx.moveTo(r * 0.3, -r * 0.4);
    ctx.quadraticCurveTo(r * 0.5, r * 0.1, r * 0.25, r * 0.55);
    ctx.stroke();

    // Верёвка на горловине
    ctx.strokeStyle = COLORS.rope;
    ctx.lineWidth = Math.max(2, r * 0.13);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.44, -r * 0.64);
    ctx.quadraticCurveTo(0, -r * 0.46, r * 0.44, -r * 0.64);
    ctx.stroke();

    ctx.restore();
  }

  /**
   * Рисует Гринча. (x, y) — точка опоры (подошвы) на земле.
   * @param {CanvasRenderingContext2D} ctx
   * @param {Player} p
   * @param {number} time — игровое время в секундах (для анимации покоя)
   */
  function drawGrinch(ctx, p, time) {
    var phase = p.walkPhase;
    var moving = p.moving && p.stun <= 0;
    var step = moving ? Math.sin(phase) : 0;
    var bob = moving ? Math.abs(Math.cos(phase)) * 2.2 : Math.sin(time * 2.2) * 0.8;
    var side = p.facing === 'left' || p.facing === 'right';
    var up = p.facing === 'up';
    var down = p.facing === 'down';
    var mirror = p.facing === 'left' ? -1 : 1;
    var look = 0;
    if (side) look = 1;
    else if (up) look = 0;
    var bagCount = p.bag.length;
    var sackVisible = bagCount > 0;
    var sackR = 11 + Math.min(bagCount, 7) * 1.15;

    var alpha = 1;
    if (p.hidden) alpha = 0.66;
    if (p.invulnerable > 0 && Math.floor(time * 14) % 2 === 0) alpha *= 0.5;

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.globalAlpha = alpha;

    // Тень
    ctx.fillStyle = 'rgba(0,0,0,.34)';
    ctx.beginPath();
    ctx.ellipse(0, 1, 17, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Мешок за спиной (виден при взгляде вниз/в сторону)
    if (sackVisible && !up) {
      var behindX = side ? -mirror * 13 : -10;
      var behindY = -24 - bob * 0.5;
      drawSack(ctx, behindX, behindY, sackR, p.bag);
    }

    ctx.save();
    ctx.scale(mirror, 1);

    var bodyY = -bob;

    // ---- Ноги и ботинки ----
    var legAX = side ? 2 + step * 4.2 : -7;
    var legBX = side ? 2 - step * 4.2 : 7;
    var liftA = !side || !moving ? 0 : Math.max(0, step) * 2.2;
    var liftB = !side || !moving ? 0 : Math.max(0, -step) * 2.2;
    if (!side) {
      // при движении вверх/вниз ноги чуть переставляются по вертикали
      legAX += 0;
      legBX += 0;
    }

    function drawLeg(fx, lift, back) {
      // зелёная штанина
      ctx.strokeStyle = back ? COLORS.furDark : COLORS.fur;
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(fx * 0.7, -14 + bodyY);
      ctx.lineTo(fx, -5 - lift);
      ctx.stroke();
      // меховой отворот
      ctx.fillStyle = COLORS.trim;
      ctx.beginPath();
      ctx.ellipse(fx, -5.5 - lift, 5.2, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
      // красный башмак с загнутым носком
      ctx.fillStyle = back ? COLORS.coatDark : COLORS.boot;
      ctx.beginPath();
      ctx.moveTo(fx - 5, -4.5 - lift);
      ctx.quadraticCurveTo(fx - 7, 1.5 - lift, fx - 1, 2.4 - lift);
      ctx.quadraticCurveTo(fx + 6, 3 - lift, fx + 5.5, -2.5 - lift);
      ctx.quadraticCurveTo(fx + 5, -5 - lift, fx - 5, -4.5 - lift);
      ctx.fill();
      // золотой бубенчик на носке
      ctx.fillStyle = COLORS.buckle;
      ctx.beginPath();
      ctx.arc(fx - 5.6, 0.2 - lift, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // При взгляде вниз/вверх шагаем поочерёдно, поднимая ногу
    if (!side && moving) {
      drawLeg(legAX, Math.max(0, step) * 2.2, step < 0);
      drawLeg(legBX, Math.max(0, -step) * 2.2, step > 0);
    } else {
      drawLeg(legAX, liftA, false);
      drawLeg(legBX, liftB, true);
    }

    // ---- Туловище: шуба Санты ----
    var coatGrad = ctx.createLinearGradient(-16, -44 + bodyY, 16, -8 + bodyY);
    coatGrad.addColorStop(0, '#9b3240');
    coatGrad.addColorStop(1, COLORS.coatDark);
    ctx.fillStyle = coatGrad;
    ctx.beginPath();
    ctx.moveTo(-11, -42 + bodyY);
    ctx.bezierCurveTo(-22, -36 + bodyY, -21, -16 + bodyY, -15, -10 + bodyY);
    ctx.quadraticCurveTo(0, -5 + bodyY, 15, -10 + bodyY);
    ctx.bezierCurveTo(21, -16 + bodyY, 22, -36 + bodyY, 11, -42 + bodyY);
    ctx.closePath();
    ctx.fill();

    // Меховая опушка по низу шубы
    ctx.fillStyle = COLORS.trim;
    ctx.beginPath();
    ctx.moveTo(-15.5, -12.5 + bodyY);
    ctx.quadraticCurveTo(-13, -8.5 + bodyY, -9.5, -12 + bodyY);
    ctx.quadraticCurveTo(-6, -7.5 + bodyY, -2.5, -11 + bodyY);
    ctx.quadraticCurveTo(1.5, -6.8 + bodyY, 5, -10.8 + bodyY);
    ctx.quadraticCurveTo(8.5, -7.2 + bodyY, 12, -11.2 + bodyY);
    ctx.quadraticCurveTo(15, -8.4 + bodyY, 16, -12.5 + bodyY);
    ctx.quadraticCurveTo(0, -5.5 + bodyY, -15.5, -12.5 + bodyY);
    ctx.closePath();
    ctx.fill();

    // Пояс
    ctx.fillStyle = COLORS.belt;
    roundedRectPath(ctx, -16.2, -27 + bodyY, 32.4, 5.6, 2.4);
    ctx.fill();
    ctx.fillStyle = COLORS.buckle;
    roundedRectPath(ctx, -4.2, -28.2 + bodyY, 8.4, 8, 1.8);
    ctx.fill();
    ctx.fillStyle = COLORS.belt;
    roundedRectPath(ctx, -1.9, -25.9 + bodyY, 3.8, 3.4, 1);
    ctx.fill();

    // Пуговицы
    ctx.fillStyle = COLORS.buckle;
    ctx.beginPath();
    ctx.arc(0, -35 + bodyY, 1.5, 0, Math.PI * 2);
    ctx.arc(0, -31 + bodyY, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // ---- Руки ----
    var armSwing = moving ? step * 3.2 : Math.sin(time * 2.2) * 0.6;
    var armUp = p.stun > 0 ? -8 : 0;
    function drawArm(sx, swingDir, back) {
      var hx = sx * 22 + (side ? look * 5 * Math.sign(sx) * 0 : 0);
      var hy = -27 + bodyY + swingDir * armSwing * 0.7 + armUp - (side ? 2 : 0);
      // рукав шубы
      ctx.strokeStyle = back ? COLORS.coatDark : COLORS.coat;
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx * 13, -36 + bodyY);
      ctx.quadraticCurveTo(sx * 21, -33 + bodyY, hx, hy);
      ctx.stroke();
      // меховая манжета
      ctx.fillStyle = COLORS.trim;
      ctx.beginPath();
      ctx.ellipse(hx, hy - 1.5, 4.4, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      // зелёная кисть с пальцами
      ctx.fillStyle = COLORS.furLight;
      var fingerSpread = side ? 1 : 0.55;
      for (var f = -1; f <= 1; f++) {
        ctx.beginPath();
        ctx.ellipse(hx + f * 2.6 * fingerSpread, hy + 4.2, 1.9, 4.2, f * 0.28 * (side ? 1 : 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.ellipse(hx, hy + 1.2, 4.6, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(40,60,20,.4)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(hx - 2.5, hy + 3.5);
      ctx.lineTo(hx - 3.2, hy + 6.5);
      ctx.moveTo(hx, hy + 4);
      ctx.lineTo(hx, hy + 7.4);
      ctx.moveTo(hx + 2.5, hy + 3.5);
      ctx.lineTo(hx + 3.2, hy + 6.5);
      ctx.stroke();
    }
    drawArm(-1, 1, true);
    drawArm(1, -1, false);

    // ---- Голова ----
    var headY = -50 + bodyY + (side ? 1 : 0);
    var headX = side ? 3.5 : 0;

    // Уши
    ctx.fillStyle = COLORS.fur;
    ctx.beginPath();
    ctx.moveTo(headX - 10, headY - 2);
    ctx.lineTo(headX - 16.5, headY - 7.5);
    ctx.lineTo(headX - 9.5, headY - 8.5);
    ctx.closePath();
    ctx.moveTo(headX + 10, headY - 2);
    ctx.lineTo(headX + 16.5, headY - 7.5);
    ctx.lineTo(headX + 9.5, headY - 8.5);
    ctx.closePath();
    ctx.fill();

    // Голова
    var headGrad = ctx.createRadialGradient(headX - 3, headY - 4, 2, headX, headY, 14);
    headGrad.addColorStop(0, COLORS.furLight);
    headGrad.addColorStop(0.65, COLORS.fur);
    headGrad.addColorStop(1, COLORS.furDark);
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.ellipse(headX, headY, 12.5, 11.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Щёки-брыли (лёгкие дуги)
    ctx.strokeStyle = 'rgba(40,58,22,.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(headX - 7, headY + 3, 4, 0.2, 1.9);
    ctx.stroke();

    if (!up) {
      // Глаза
      var eyeShift = side ? 4 : down ? 0 : 0;
      var eyeSquint = p.stun > 0 ? 0.25 : 1;
      ctx.fillStyle = COLORS.eye;
      ctx.beginPath();
      ctx.ellipse(headX - 4.6 + eyeShift, headY - 2.4, 3.5, 3.8 * eyeSquint, 0, 0, Math.PI * 2);
      ctx.ellipse(headX + 4.6 + eyeShift, headY - 2.4, 3.5, 3.8 * eyeSquint, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,38,14,.6)';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Зрачки
      ctx.fillStyle = COLORS.eyeDark;
      var pupilX = side ? 1.6 : 0;
      var pupilY = down ? 0.9 : up ? -0.8 : 0;
      if (p.stun > 0) {
        // «пьяные» зрачки при потере подарков
        ctx.beginPath();
        ctx.arc(headX - 4.6 + eyeShift, headY - 2.4, 1.3, 0, Math.PI * 2);
        ctx.arc(headX + 4.6 + eyeShift, headY - 2.4, 1.3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(headX - 4.4 + eyeShift + pupilX, headY - 2.2 + pupilY, 1.65, 0, Math.PI * 2);
        ctx.arc(headX + 4.8 + eyeShift + pupilX, headY - 2.2 + pupilY, 1.65, 0, Math.PI * 2);
        ctx.fill();
      }

      // Хитрые брови
      ctx.strokeStyle = '#2e3d1a';
      ctx.lineWidth = 1.7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(headX - 8 + eyeShift, headY - 6.6);
      ctx.quadraticCurveTo(headX - 4.5 + eyeShift, headY - 8.2, headX - 1.5 + eyeShift, headY - 6.2);
      ctx.moveTo(headX + 8 + eyeShift, headY - 6.6);
      ctx.quadraticCurveTo(headX + 4.5 + eyeShift, headY - 8.2, headX + 1.5 + eyeShift, headY - 6.2);
      ctx.stroke();

      // Ухмылка
      var mouthX = headX + eyeShift * 0.9;
      var mouthW = p.stun > 0 ? 5.5 : 7;
      ctx.strokeStyle = '#20300f';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      if (p.stun > 0) {
        // огорчённый рот
        ctx.moveTo(mouthX - mouthW, headY + 5.4);
        ctx.quadraticCurveTo(mouthX, headY + 2.6, mouthX + mouthW, headY + 5.4);
      } else {
        ctx.moveTo(mouthX - mouthW, headY + 3.4);
        ctx.quadraticCurveTo(mouthX, headY + 8.4, mouthX + mouthW, headY + 2.6);
      }
      ctx.stroke();
      // кончик носа
      ctx.fillStyle = '#4c6a2c';
      ctx.beginPath();
      ctx.ellipse(mouthX, headY + 1.2, 1.8, 1.4, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Вид со спины: показываем затылок и ухо
      ctx.fillStyle = 'rgba(40,58,22,.45)';
      ctx.beginPath();
      ctx.ellipse(headX, headY + 3, 6, 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // ---- Шапка Санты с загнутым кончиком ----
    var hatDir = side ? 1 : -1;
    var tipX = headX + hatDir * 18;
    var tipY = headY - 9.5;
    ctx.fillStyle = COLORS.coat;
    ctx.beginPath();
    ctx.moveTo(headX - 12, headY - 6.8);
    ctx.quadraticCurveTo(headX - 6, headY - 19, headX + 2, headY - 19.5);
    ctx.quadraticCurveTo(headX + hatDir * 12, headY - 20, tipX, tipY);
    ctx.quadraticCurveTo(headX + hatDir * 10, headY - 12, headX + 12, headY - 6.8);
    ctx.closePath();
    ctx.fill();
    // блик на шапке
    ctx.strokeStyle = 'rgba(255,255,255,.12)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(headX - 6, headY - 12);
    ctx.quadraticCurveTo(headX, headY - 16.5, headX + 6, headY - 15.5);
    ctx.stroke();

    // Меховая опушка шапки
    ctx.fillStyle = COLORS.trim;
    ctx.beginPath();
    ctx.ellipse(headX, headY - 6.8, 12.6, 3.9, 0, 0, Math.PI * 2);
    ctx.fill();
    // Помпон
    ctx.fillStyle = '#f4efe1';
    ctx.beginPath();
    ctx.arc(tipX, tipY, 3.3, 0, Math.PI * 2);
    ctx.fill();
    // Бубенчик на помпоне
    ctx.fillStyle = COLORS.buckle;
    ctx.beginPath();
    ctx.arc(tipX, tipY, 1.1, 0, Math.PI * 2);
    ctx.fill();

    // ---- Мешок поверх спины при движении вверх ----
    if (sackVisible && up) {
      drawSack(ctx, 0, -44 + bodyY * 0.6, sackR, p.bag);
    }

    // Звёздочки над головой при оглушении
    if (p.stun > 0) {
      ctx.fillStyle = '#f2b5bf';
      for (var s = 0; s < 3; s++) {
        var a = time * 6 + (s * Math.PI * 2) / 3;
        var sx = Math.cos(a) * 13;
        var sy = -68 + Math.sin(a) * 4;
        ctx.beginPath();
        ctx.arc(sx, sy, 1.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
    ctx.restore();
  }

  root.Player = Player;
  root.GrinchArt = {
    drawGrinch: drawGrinch,
    drawSack: drawSack,
    roundedRectPath: roundedRectPath,
    COLORS: COLORS,
    GIFT_BOX_COLORS: GIFT_BOX_COLORS,
  };
})(typeof self !== 'undefined' ? self : this);
