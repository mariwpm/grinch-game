/* ==========================================================================
   «Гринч крадёт Новый год» — эльфы Санты: патрулирование, зрение, погоня, отрисовка
   ========================================================================== */
(function (root) {
  'use strict';

  var Levels = root.Levels;
  var TILE = Levels.TILE;
  var clamp = Levels.clamp;

  function normAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function angleDiff(a, b) {
    return normAngle(a - b);
  }

  function lerpAngle(from, to, k) {
    return from + angleDiff(to, from) * k;
  }

  /**
   * @param {object} world — результат Levels.parseLevel
   * @param {object} route — { waypoints: [[tx,ty], ...] }
   * @param {object} cfg — { patrolSpeed, chaseSpeed, visionRange, visionHalfAngle, alertTime }
   * @param {number} index
   */
  function Elf(world, route, cfg, index) {
    this.world = world;
    this.index = index;
    this.waypoints = route.waypoints.map(function (w) {
      return { tx: w[0], ty: w[1], x: (w[0] + 0.5) * TILE, y: (w[1] + 0.5) * TILE };
    });
    this.radius = 12;
    this.patrolSpeed = cfg.patrolSpeed;
    this.chaseSpeed = cfg.chaseSpeed;
    this.visionRange = cfg.visionRange;
    this.visionHalfAngle = cfg.visionHalfAngle;
    this.alertTime = cfg.alertTime;
    this.onAlert = null;

    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.angle = 0;
    this.baseAngle = 0;
    this.walkPhase = 0;
    this.moving = false;

    this.state = 'patrol';
    this.alert = 0;
    this.seesPlayer = false;
    this.wpIndex = 1;
    this.waitTimer = 0;
    this.scanTime = 0;
    this.chaseTimer = 0;
    this.loseTimer = 0;
    this.cooldownTimer = 0;
    this.dazedTimer = 0;
    this.iconTimer = 0;
    this.stuckTimer = 0;
    this.lastX = 0;
    this.lastY = 0;
    this.lastKnown = { x: 0, y: 0, tx: 0, ty: 0 };
    this.lastSeenAngle = 0;

    this.reset();
  }

  Elf.prototype.reset = function () {
    var wp = this.waypoints[0];
    this.x = wp.x;
    this.y = wp.y;
    this.vx = 0;
    this.vy = 0;
    this.wpIndex = this.waypoints.length > 1 ? 1 : 0;
    var next = this.waypoints[this.wpIndex];
    this.angle = Math.atan2(next.y - this.y, next.x - this.x);
    this.baseAngle = this.angle;
    this.state = 'patrol';
    this.alert = 0;
    this.seesPlayer = false;
    this.waitTimer = 0.5;
    this.scanTime = 0;
    this.chaseTimer = 0;
    this.loseTimer = 0;
    this.cooldownTimer = 0;
    this.dazedTimer = 0;
    this.iconTimer = 0;
    this.stuckTimer = 0;
    this.lastX = this.x;
    this.lastY = this.y;
    this.lastKnown.x = this.x;
    this.lastKnown.y = this.y;
    this.moving = false;
  };

  /** Оглушение после поимки Гринча: эльф теряет след. */
  Elf.prototype.daze = function (seconds) {
    this.state = 'dazed';
    this.dazedTimer = seconds || 2.2;
    this.alert = 0;
    this.seesPlayer = false;
    this.chaseTimer = 0;
    this.loseTimer = 0;
    this.vx = 0;
    this.vy = 0;
    this.moving = false;
  };

  /** Может ли эльф видеть игрока прямо сейчас (сектор обзора + линия видимости + укрытие). */
  Elf.prototype.canSee = function (player) {
    if (this.state === 'dazed') return false;
    if (player.hidden || player.invulnerable > 0) return false;

    var dx = player.x - this.x;
    var dy = player.y - this.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > this.visionRange) return false;

    if (dist > 40) {
      var ang = Math.atan2(dy, dx);
      if (Math.abs(angleDiff(ang, this.angle)) > this.visionHalfAngle) return false;
    }
    return Levels.lineOfSight(this.world, this.x, this.y - 14, player.x, player.y - 14);
  };

  /** Двигается по волновому полю BFS к цели. */
  Elf.prototype.followField = function (field, targetX, targetY, speed, dt, direct) {
    var world = this.world;
    var w = world.width;
    var tx = clamp(Math.floor(this.x / TILE), 0, w - 1);
    var ty = clamp(Math.floor(this.y / TILE), 0, world.height - 1);
    var cur = field[ty * w + tx];
    var goalX = targetX;
    var goalY = targetY;

    if (!direct && cur > 1) {
      var best = cur;
      var bx = tx;
      var by = ty;
      // Порядок обхода: сначала «прямо», чтобы эльф не петлял на перекрёстках
      var fx = this.vx;
      var fy = this.vy;
      var dirs = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      var order = [0, 1, 2, 3].sort(function (a, b) {
        var da = dirs[a][0] * fx + dirs[a][1] * fy;
        var db = dirs[b][0] * fx + dirs[b][1] * fy;
        return db - da;
      });
      for (var i = 0; i < 4; i++) {
        var d = dirs[order[i]];
        var nx = tx + d[0];
        var ny = ty + d[1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= world.height) continue;
        var v = field[ny * w + nx];
        if (v >= 0 && v < best) {
          best = v;
          bx = nx;
          by = ny;
        }
      }
      if (best < cur) {
        goalX = (bx + 0.5) * TILE;
        goalY = (by + 0.5) * TILE;
      }
    }

    var dx = goalX - this.x;
    var dy = goalY - this.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var dvx = 0;
    var dvy = 0;
    if (dist > 0.5) {
      dvx = (dx / dist) * speed;
      dvy = (dy / dist) * speed;
    }
    var k = Math.min(1, 11 * dt);
    this.vx += (dvx - this.vx) * k;
    this.vy += (dvy - this.vy) * k;
    return Math.sqrt(dx * dx + dy * dy);
  };

  Elf.prototype.resolveCollisions = function () {
    var solids = this.world.solids;
    var r = this.radius;
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (s.type === 'circle') {
        var cdx = this.x - s.x;
        var cdy = this.y - s.y;
        var minDist = r + s.r;
        var d2 = cdx * cdx + cdy * cdy;
        if (d2 < minDist * minDist) {
          var d = Math.sqrt(d2) || 1;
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
    if (this.x < r) this.x = r;
    if (this.y < r) this.y = r;
    if (this.x > this.world.worldW - r) this.x = this.world.worldW - r;
    if (this.y > this.world.worldH - r) this.y = this.world.worldH - r;
  };

  Elf.prototype.enterChase = function (player, emitAlert) {
    var wasChasing = this.state === 'chase';
    this.state = 'chase';
    this.alert = 1;
    this.chaseTimer = 7;
    this.loseTimer = 0;
    this.iconTimer = 1.1;
    this.lastKnown.x = player.x;
    this.lastKnown.y = player.y;
    this.lastKnown.tx = clamp(Math.floor(player.x / TILE), 0, this.world.width - 1);
    this.lastKnown.ty = clamp(Math.floor(player.y / TILE), 0, this.world.height - 1);
    if (!wasChasing && emitAlert) emitAlert(this);
  };

  /**
   * Обновление эльфа за кадр.
   * @param {number} dt
   * @param {object} ctx — { player, chaseField, onAlert(elf), onStep(elf) }
   */
  Elf.prototype.update = function (dt, ctx) {
    var player = ctx.player;
    var world = this.world;
    if (this.iconTimer > 0) this.iconTimer = Math.max(0, this.iconTimer - dt);

    var sees = this.canSee(player);
    this.seesPlayer = sees;

    var speed = 0;
    var direct = false;
    var targetX = this.x;
    var targetY = this.y;
    var wantMove = true;

    if (this.state === 'dazed') {
      this.dazedTimer -= dt;
      this.vx *= 0.8;
      this.vy *= 0.8;
      wantMove = false;
      if (this.dazedTimer <= 0) {
        this.state = 'cooldown';
        this.cooldownTimer = 1.2;
        this.alert = 0;
      }
    } else if (this.state === 'chase') {
      this.chaseTimer -= dt;
      if (sees) {
        this.loseTimer = 0;
        this.lastKnown.x = player.x;
        this.lastKnown.y = player.y;
        this.lastKnown.tx = clamp(Math.floor(player.x / TILE), 0, world.width - 1);
        this.lastKnown.ty = clamp(Math.floor(player.y / TILE), 0, world.height - 1);
      } else {
        this.loseTimer += dt;
      }

      if (this.chaseTimer <= 0 || this.loseTimer > 1.3) {
        // Потеряли след — возвращаемся к патрулю
        this.state = 'cooldown';
        this.cooldownTimer = 1.4;
        this.alert = 0.25;
        this.chaseTimer = 0;
      } else {
        speed = this.chaseSpeed;
        var dx = this.lastKnown.x - this.x;
        var dy = this.lastKnown.y - this.y;
        var distToTarget = Math.sqrt(dx * dx + dy * dy);
        targetX = this.lastKnown.x;
        targetY = this.lastKnown.y;
        if (sees && distToTarget < 170 && Levels.lineOfSight(world, this.x, this.y - 14, player.x, player.y - 14)) {
          direct = true;
        } else if (sees) {
          direct = distToTarget < 70 && Levels.lineOfSight(world, this.x, this.y - 14, player.x, player.y - 14);
        }
        if (direct) {
          // прямое преследование
          speed = this.chaseSpeed * 1.04;
          this.vx += ((dx / (distToTarget || 1)) * speed - this.vx) * Math.min(1, 12 * dt);
          this.vy += ((dy / (distToTarget || 1)) * speed - this.vy) * Math.min(1, 12 * dt);
          wantMove = true;
        } else {
          // поле строится от клетки последней известной позиции игрока
          var usePlayerField = sees && ctx.chaseField;
          var field = usePlayerField
            ? ctx.chaseField
            : Levels.getPatrolField(world, this.lastKnown.tx, this.lastKnown.ty);
          this.followField(field, targetX, targetY, speed, dt, false);
        }
      }
    } else {
      // patrol / suspicious / cooldown
      var rate = 1;
      if (this.state === 'cooldown') {
        this.cooldownTimer -= dt;
        rate = 0.55;
        if (this.cooldownTimer <= 0) {
          this.state = 'patrol';
          this.alert = 0;
        }
      }

      if (sees) {
        this.alert += (dt / this.alertTime) * rate;
        this.lastSeenAngle = Math.atan2(player.y - this.y, player.x - this.x);
      } else {
        this.alert = Math.max(0, this.alert - dt / 1.15);
      }

      if (this.alert >= 1) {
        this.enterChase(player, ctx.onAlert);
        wantMove = false;
      } else {
        if (this.state !== 'cooldown') {
          this.state = this.alert > 0.03 ? 'suspicious' : 'patrol';
        }

        var wp = this.waypoints[this.wpIndex];
        if (this.waitTimer > 0) {
          this.waitTimer -= dt;
          this.scanTime += dt;
          wantMove = false;
          this.vx *= 0.75;
          this.vy *= 0.75;
          // Осматривается по сторонам, а если что-то заподозрил — смотрит в сторону игрока
          if (this.alert > 0.05) {
            this.angle = lerpAngle(this.angle, this.lastSeenAngle, Math.min(1, 5 * dt));
            this.baseAngle = this.angle;
          } else {
            this.angle = this.baseAngle + Math.sin(this.scanTime * 1.7) * 0.62;
          }
          if (this.waitTimer <= 0) {
            this.wpIndex = (this.wpIndex + 1) % this.waypoints.length;
          }
        } else {
          var pSpeed = this.patrolSpeed * (this.state === 'suspicious' ? 0.5 : 1) * (this.state === 'cooldown' ? 0.85 : 1);
          var pField = Levels.getPatrolField(world, wp.tx, wp.ty);
          var left = this.followField(pField, wp.x, wp.y, pSpeed, dt, false);
          if (left < 5) {
            this.waitTimer = 1.15;
            this.scanTime = 0;
            this.baseAngle = this.angle;
          } else if (this.state === 'suspicious' && sees) {
            this.angle = lerpAngle(this.angle, this.lastSeenAngle, Math.min(1, 6 * dt));
          }
        }
      }
    }

    if (wantMove) {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.resolveCollisions();
    }

    var sp = Math.sqrt(this.vx * this.vx + this.vy * this.vy);
    this.moving = sp > 12 && this.state !== 'dazed';
    if (this.moving && (this.state === 'patrol' || this.state === 'cooldown' || this.state === 'chase')) {
      if (!(this.state === 'chase' && direct)) {
        this.angle = lerpAngle(this.angle, Math.atan2(this.vy, this.vx), Math.min(1, 9 * dt));
      } else {
        this.angle = lerpAngle(this.angle, Math.atan2(this.vy, this.vx), Math.min(1, 14 * dt));
      }
      this.walkPhase += dt * (5 + sp * 0.045);
    }

    // Защита от застревания: если эльф «толкается» на месте — переносим в центр ближайшей свободной клетки
    if (wantMove && this.state !== 'dazed' && (this.state !== 'patrol' || this.waitTimer <= 0)) {
      var movedX = this.x - this.lastX;
      var movedY = this.y - this.lastY;
      if (movedX * movedX + movedY * movedY < 0.35) {
        this.stuckTimer += dt;
        if (this.stuckTimer > 0.7) {
          var tile = Levels.nearestFreeTile(world, Math.floor(this.x / TILE), Math.floor(this.y / TILE));
          this.x = (tile.tx + 0.5) * TILE;
          this.y = (tile.ty + 0.5) * TILE;
          this.vx = 0;
          this.vy = 0;
          this.stuckTimer = 0;
        }
      } else {
        this.stuckTimer = 0;
      }
    } else {
      this.stuckTimer = 0;
    }
    this.lastX = this.x;
    this.lastY = this.y;
  };

  Elf.prototype.distanceTo = function (entity) {
    var dx = entity.x - this.x;
    var dy = entity.y - this.y;
    return Math.sqrt(dx * dx + dy * dy);
  };

  // ==========================================================================
  //  Отрисовка эльфа
  // ==========================================================================
  var ELF_COLORS = {
    coat: '#2f6b4a',
    coatDark: '#1f4c34',
    hat: '#8e2c39',
    hatDark: '#6d1f2a',
    skin: '#f0d3b4',
    skinShade: '#d9b591',
    trim: '#e9e2cf',
    belt: '#231f1a',
    gold: '#b03a4d',
    boot: '#5d3a24',
    hair: '#d9a45b',
  };

  /** Значок над головой эльфа: «!» — погоня, «?» — подозрение, звёздочки — оглушение. */
  function drawElfStateIcon(ctx, elf, time, iconY) {
    var chasing = elf.state === 'chase';
    var dazed = elf.state === 'dazed';
    if (chasing) {
      var pulse = 1 + Math.sin(time * 14) * 0.08;
      ctx.save();
      ctx.translate(0, iconY);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = '#8e2c39';
      ctx.beginPath();
      ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fae4e8';
      ctx.font = 'bold 14px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', 0, 0.5);
      ctx.restore();
    } else if (elf.state === 'suspicious') {
      ctx.save();
      ctx.translate(0, iconY);
      ctx.globalAlpha = Math.min(1, 0.35 + elf.alert);
      ctx.fillStyle = 'rgba(16,16,15,.85)';
      ctx.strokeStyle = 'rgba(176,58,77,.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#d2566a';
      ctx.font = 'bold 12px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', 0, 0.5);
      ctx.restore();
    } else if (dazed) {
      ctx.fillStyle = '#f2b5bf';
      for (var s = 0; s < 3; s++) {
        var a = time * 6 + elf.index + (s * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 11, iconY + 6 + Math.sin(a) * 3.5, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Эльф-спрайт (assets/images/elf.png): тень, покачивание при ходьбе, разворот по направлению, значок состояния. */
  function drawElfSprite(ctx, elf, time, img) {
    var flip = Math.cos(elf.angle) < 0 ? -1 : 1;
    var dazed = elf.state === 'dazed';
    var moving = elf.moving && !dazed;
    var bob = moving ? Math.abs(Math.sin(elf.walkPhase)) * 2.2 : Math.sin(time * 2.4 + elf.index * 1.7) * 0.8;
    var sway = moving ? Math.sin(elf.walkPhase) * 0.055 : Math.sin(time * 2.2 + elf.index) * 0.016;
    var height = 43;
    var width = height * (img.width / img.height);

    ctx.save();
    ctx.translate(elf.x, elf.y);

    // Тень
    ctx.fillStyle = 'rgba(0,0,0,.32)';
    ctx.beginPath();
    ctx.ellipse(0, 1, 12, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(0, -bob);
    if (dazed) ctx.rotate(Math.sin(time * 9 + elf.index) * 0.1);
    ctx.rotate(sway * flip);
    ctx.scale(flip, 1);
    ctx.drawImage(img, -width / 2, -height + 1, width, height);
    ctx.restore();

    drawElfStateIcon(ctx, elf, time, -height - 12 - bob);

    ctx.restore();
  }

  function drawElf(ctx, elf, time) {
    var sprite = root.Interface && typeof root.Interface.getSprite === 'function' ? root.Interface.getSprite('elf') : null;
    if (sprite) {
      drawElfSprite(ctx, elf, time, sprite);
      return;
    }

    var left = Math.cos(elf.angle) < 0;
    var mirror = left ? -1 : 1;
    var moving = elf.moving;
    var step = moving ? Math.sin(elf.walkPhase) : 0;
    var bob = moving ? Math.abs(Math.cos(elf.walkPhase)) * 1.8 : Math.sin(time * 2.4 + elf.index * 1.7) * 0.7;
    var dazed = elf.state === 'dazed';
    var chasing = elf.state === 'chase';

    ctx.save();
    ctx.translate(elf.x, elf.y);

    // Тень
    ctx.fillStyle = 'rgba(0,0,0,.32)';
    ctx.beginPath();
    ctx.ellipse(0, 1, 13, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.scale(mirror, 1);
    if (dazed) ctx.rotate(Math.sin(time * 9 + elf.index) * 0.09);

    var bodyY = -bob;

    // Ноги
    ctx.strokeStyle = ELF_COLORS.coatDark;
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4, -10 + bodyY);
    ctx.lineTo(-4.5 - step * 3.6, -2.5);
    ctx.moveTo(4, -10 + bodyY);
    ctx.lineTo(4.5 + step * 3.6, -2.5);
    ctx.stroke();
    // Башмаки с загнутыми носами
    ctx.fillStyle = ELF_COLORS.boot;
    ctx.beginPath();
    ctx.ellipse(-4.5 - step * 3.6, -1.6, 4.4, 2.4, 0, 0, Math.PI * 2);
    ctx.ellipse(4.5 + step * 3.6, -1.6, 4.4, 2.4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Туловище — зелёный кафтанчик
    var coatGrad = ctx.createLinearGradient(-10, -30 + bodyY, 10, -8 + bodyY);
    coatGrad.addColorStop(0, '#3a7f5a');
    coatGrad.addColorStop(1, ELF_COLORS.coatDark);
    ctx.fillStyle = coatGrad;
    ctx.beginPath();
    ctx.moveTo(-8, -31 + bodyY);
    ctx.quadraticCurveTo(-14, -24 + bodyY, -11, -9 + bodyY);
    ctx.quadraticCurveTo(0, -6 + bodyY, 11, -9 + bodyY);
    ctx.quadraticCurveTo(14, -24 + bodyY, 8, -31 + bodyY);
    ctx.closePath();
    ctx.fill();
    // Светлая опушка
    ctx.fillStyle = ELF_COLORS.trim;
    ctx.fillRect(-10.5, -12 + bodyY, 21, 3);
    // Пояс
    ctx.fillStyle = ELF_COLORS.belt;
    ctx.fillRect(-11, -20.5 + bodyY, 22, 3.6);
    ctx.fillStyle = ELF_COLORS.gold;
    ctx.fillRect(-2.4, -21.4 + bodyY, 4.8, 5.4);

    // Руки
    var swing = moving ? step * 2.8 : Math.sin(time * 2.4 + elf.index) * 0.5;
    var armLift = chasing ? -4 : dazed ? 6 : 0;
    ctx.strokeStyle = ELF_COLORS.coat;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-9, -28 + bodyY);
    ctx.lineTo(-14, -19 + bodyY + swing + armLift);
    ctx.moveTo(9, -28 + bodyY);
    ctx.lineTo(14, -19 + bodyY - swing + armLift);
    ctx.stroke();
    ctx.fillStyle = ELF_COLORS.skin;
    ctx.beginPath();
    ctx.arc(-14.4, -17.6 + bodyY + swing + armLift, 2.8, 0, Math.PI * 2);
    ctx.arc(14.4, -17.6 + bodyY - swing + armLift, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Голова
    var headY = -39 + bodyY;
    // Уши (острые, торчат в стороны)
    ctx.fillStyle = ELF_COLORS.skin;
    ctx.beginPath();
    ctx.moveTo(-8, headY - 1);
    ctx.lineTo(-15.5, headY - 5.5);
    ctx.lineTo(-7.5, headY + 3);
    ctx.closePath();
    ctx.moveTo(8, headY - 1);
    ctx.lineTo(15.5, headY - 5.5);
    ctx.lineTo(7.5, headY + 3);
    ctx.closePath();
    ctx.fill();

    var headGrad = ctx.createRadialGradient(-2.5, headY - 3, 1, 0, headY, 11);
    headGrad.addColorStop(0, '#f7dfc6');
    headGrad.addColorStop(1, ELF_COLORS.skinShade);
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.ellipse(0, headY, 9.6, 9.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Волосы-челка
    ctx.fillStyle = ELF_COLORS.hair;
    ctx.beginPath();
    ctx.moveTo(-8.5, headY - 3.5);
    ctx.quadraticCurveTo(-3, headY - 1, 1.5, headY - 3.2);
    ctx.quadraticCurveTo(5, headY - 1.2, 8.6, headY - 3.8);
    ctx.quadraticCurveTo(4, headY - 8.4, -4, headY - 8);
    ctx.closePath();
    ctx.fill();

    // Глаза
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(-3.5, headY, 2.5, 2.8, 0, 0, Math.PI * 2);
    ctx.ellipse(3.5, headY, 2.5, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1c2a1e';
    ctx.beginPath();
    if (dazed) {
      ctx.arc(-3.5, headY, 1, 0, Math.PI * 2);
      ctx.arc(3.5, headY, 1, 0, Math.PI * 2);
    } else {
      ctx.arc(-3 + 1.1, headY + 0.2, 1.25, 0, Math.PI * 2);
      ctx.arc(4 + 1.1, headY + 0.2, 1.25, 0, Math.PI * 2);
    }
    ctx.fill();
    // Брови
    ctx.strokeStyle = ELF_COLORS.hair;
    ctx.lineWidth = 1.3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (chasing) {
      ctx.moveTo(-6.4, headY - 4.2);
      ctx.lineTo(-1.4, headY - 2.6);
      ctx.moveTo(6.4, headY - 4.2);
      ctx.lineTo(1.4, headY - 2.6);
    } else {
      ctx.moveTo(-6, headY - 3.6);
      ctx.lineTo(-1.6, headY - 4.1);
      ctx.moveTo(6, headY - 3.6);
      ctx.lineTo(1.6, headY - 4.1);
    }
    ctx.stroke();
    // Румянец и улыбка
    ctx.fillStyle = 'rgba(210,110,100,.35)';
    ctx.beginPath();
    ctx.arc(-5.8, headY + 3.4, 2, 0, Math.PI * 2);
    ctx.arc(5.8, headY + 3.4, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#7a3a2c';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    if (chasing) {
      ctx.moveTo(-2.8, headY + 5.2);
      ctx.quadraticCurveTo(0, headY + 3.6, 2.8, headY + 5.2);
    } else {
      ctx.moveTo(-2.8, headY + 4.4);
      ctx.quadraticCurveTo(0, headY + 6.6, 2.8, headY + 4.4);
    }
    ctx.stroke();

    // Колпак эльфа
    var hatLean = moving ? -step * 0.12 : Math.sin(time * 2 + elf.index) * 0.05;
    ctx.save();
    ctx.translate(0, headY - 5.5);
    ctx.rotate(hatLean);
    ctx.fillStyle = ELF_COLORS.hat;
    ctx.beginPath();
    ctx.moveTo(-9.4, 0.6);
    ctx.quadraticCurveTo(-5, -11, 1, -17.5);
    ctx.quadraticCurveTo(6.5, -10.5, 9.4, 0.6);
    ctx.closePath();
    ctx.fill();
    // полоса на колпаке
    ctx.strokeStyle = '#e59aa8';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-7.6, -3.6);
    ctx.quadraticCurveTo(0, -5.6, 7.6, -3.6);
    ctx.stroke();
    // меховая опушка
    ctx.fillStyle = ELF_COLORS.trim;
    ctx.beginPath();
    ctx.ellipse(0, 0.6, 10.2, 2.9, 0, 0, Math.PI * 2);
    ctx.fill();
    // бубенчик
    ctx.fillStyle = ELF_COLORS.gold;
    ctx.beginPath();
    ctx.arc(1.5, -18.2, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore(); // mirror

    // Значок состояния над головой
    drawElfStateIcon(ctx, elf, time, -66 + bodyY);

    ctx.restore();
  }

  /** Сектор обзора эльфа (рисуется на земле под персонажами). */
  function drawVisionCone(ctx, elf, _time) {
    if (elf.state === 'dazed') return;
    var range = elf.visionRange;
    var half = elf.visionHalfAngle;
    var chasing = elf.state === 'chase';
    var suspicious = elf.state === 'suspicious';

    ctx.save();
    ctx.translate(elf.x, elf.y - 10);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, range, elf.angle - half, elf.angle + half);
    ctx.closePath();

    var grad = ctx.createRadialGradient(0, 0, 10, 0, 0, range);
    if (chasing) {
      grad.addColorStop(0, 'rgba(196, 84, 92, 0.22)');
      grad.addColorStop(0.6, 'rgba(160, 64, 74, 0.10)');
      grad.addColorStop(1, 'rgba(160, 64, 74, 0)');
    } else if (suspicious) {
      grad.addColorStop(0, 'rgba(232, 160, 172, 0.24)');
      grad.addColorStop(0.6, 'rgba(208, 122, 136, 0.11)');
      grad.addColorStop(1, 'rgba(208, 122, 136, 0)');
    } else {
      grad.addColorStop(0, 'rgba(232, 224, 196, 0.13)');
      grad.addColorStop(0.6, 'rgba(232, 224, 196, 0.06)');
      grad.addColorStop(1, 'rgba(232, 224, 196, 0)');
    }
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();
  }

  root.Elf = Elf;
  root.ElfArt = { drawElf: drawElf, drawVisionCone: drawVisionCone, ELF_COLORS: ELF_COLORS };
})(typeof self !== 'undefined' ? self : this);
