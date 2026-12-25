/* ==========================================================================
   «Гринч крадёт Новый год» — интерфейс: HUD, оверлеи, результаты, звук,
   анимации на Canvas (герой, карточки уровней, легенда), уведомления
   ========================================================================== */
(function (root) {
  'use strict';

  var Levels = root.Levels;
  var TILE = Levels.TILE;
  var SCORING = Levels.SCORING;
  var TYPES = Levels.GIFT_TYPES;

  function $(id) {
    return document.getElementById(id);
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatTime(sec) {
    sec = Math.max(0, Math.round(Number(sec) || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return pad2(m) + ':' + pad2(s);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function formatDate(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    try {
      return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return d.toLocaleDateString('ru-RU');
    }
  }

  function plural(n, one, few, many) {
    n = Math.abs(n) % 100;
    var d = n % 10;
    if (n > 10 && n < 20) return many;
    if (d > 1 && d < 5) return few;
    if (d === 1) return one;
    return many;
  }

  function setText(id, text) {
    var el = $(id);
    if (el && el.textContent !== text) el.textContent = text;
  }

  // ==========================================================================
  //  Звук
  // ==========================================================================
  var Sound = {
    DEFAULT_SETTINGS: { sfx: true, music: true, volume: 0.6 },
    settings: { sfx: true, music: true, volume: 0.6 },
    STORAGE_KEY: 'grinch.sound.v1',
    NAMES: ['click', 'tick', 'go', 'pickup', 'gold', 'rare', 'deliver', 'dash', 'alert', 'caught', 'win', 'lose'],
    sources: {},
    music: null,
    musicWanted: false,

    init: function () {
      var self = this;
      this.load();
      this.NAMES.forEach(function (name) {
        self.sources[name] = 'assets/sounds/' + name + '.wav';
      });
      try {
        this.music = new Audio('assets/sounds/music-loop.wav');
        this.music.loop = true;
        this.music.preload = 'auto';
      } catch (e) {
        this.music = null;
      }
      this.renderControls();
    },

    load: function () {
      try {
        var raw = root.localStorage.getItem(this.STORAGE_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            this.settings.sfx = parsed.sfx !== false;
            this.settings.music = parsed.music !== false;
            var v = Number(parsed.volume);
            this.settings.volume = isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.6;
          }
        }
      } catch (e) {
        /* приватный режим или повреждённые данные — используем значения по умолчанию */
      }
    },

    save: function () {
      try {
        root.localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.settings));
      } catch (e) {
        /* ignore */
      }
    },

    /** Отрисовывает переключатели звука в главном меню согласно настройкам. */
    renderControls: function () {
      var sfx = $('opt-sfx');
      var music = $('opt-music');
      var volume = $('opt-volume');
      if (sfx) sfx.checked = this.settings.sfx;
      if (music) music.checked = this.settings.music;
      if (volume) volume.value = String(Math.round(this.settings.volume * 100));
    },

    update: function (patch) {
      if ('sfx' in patch) this.settings.sfx = Boolean(patch.sfx);
      if ('music' in patch) this.settings.music = Boolean(patch.music);
      if ('volume' in patch) this.settings.volume = Math.max(0, Math.min(1, Number(patch.volume) || 0));
      this.save();
      this.renderControls();
      if (this.settings.music && this.settings.volume > 0) this.startMusic();
      else this.stopMusic();
      if (this.music) this.music.volume = this.settings.volume * 0.32;
    },

    play: function (name, opts) {
      if (!this.settings.sfx || this.settings.volume <= 0) return;
      var src = this.sources[name];
      if (!src) return;
      try {
        var a = new Audio(src);
        var gain = opts && opts.gain ? opts.gain : 1;
        a.volume = Math.max(0, Math.min(1, this.settings.volume * gain));
        var p = a.play();
        if (p && p.catch) p.catch(function () {});
      } catch (e) {
        /* звук недоступен — игра продолжает работать без него */
      }
    },

    startMusic: function () {
      this.musicWanted = true;
      if (!this.music || !this.settings.music || this.settings.volume <= 0) return;
      if (!this.music.paused) return;
      this.music.volume = this.settings.volume * 0.32;
      try {
        var p = this.music.play();
        if (p && p.catch) p.catch(function () {});
      } catch (e) {
        /* автовоспроизведение заблокировано до первого действия пользователя */
      }
    },

    stopMusic: function () {
      this.musicWanted = false;
      if (this.music && !this.music.paused) {
        try {
          this.music.pause();
        } catch (e) {
          /* ignore */
        }
      }
    },
  };

  // ==========================================================================
  //  Уведомления (toasts)
  // ==========================================================================
  function toast(message, kind, ms) {
    var host = $('toasts');
    if (!host) return;
    var el = document.createElement('div');
    el.className = 'toast' + (kind ? ' toast--' + kind : '');
    el.textContent = message;
    host.appendChild(el);
    var life = ms || 3200;
    setTimeout(function () {
      el.classList.add('is-leaving');
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 260);
    }, life);
    while (host.children.length > 4) host.removeChild(host.firstChild);
  }

  // ==========================================================================
  //  Иллюстрация Гринча (assets/images/grinch.png, уже с прозрачным фоном)
  // ==========================================================================
  var art = { ready: false, canvas: null, w: 0, h: 0, promise: null };

  function loadArt() {
    if (art.promise) return art.promise;
    art.promise = new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        try {
          var c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          var g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          var data = g.getImageData(0, 0, c.width, c.height).data;
          var minX = c.width;
          var minY = c.height;
          var maxX = 0;
          var maxY = 0;
          var found = false;
          for (var y = 0; y < c.height; y += 2) {
            for (var x = 0; x < c.width; x += 2) {
              if (data[(y * c.width + x) * 4 + 3] > 24) {
                found = true;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
              }
            }
          }
          if (!found) {
            minX = 0;
            minY = 0;
            maxX = c.width - 1;
            maxY = c.height - 1;
          }
          var pad = 4;
          minX = Math.max(0, minX - pad);
          minY = Math.max(0, minY - pad);
          maxX = Math.min(c.width - 1, maxX + pad);
          maxY = Math.min(c.height - 1, maxY + pad);
          var crop = document.createElement('canvas');
          crop.width = maxX - minX + 1;
          crop.height = maxY - minY + 1;
          crop.getContext('2d').drawImage(c, minX, minY, crop.width, crop.height, 0, 0, crop.width, crop.height);
          art.canvas = crop;
          art.w = crop.width;
          art.h = crop.height;
          art.ready = true;
        } catch (e) {
          art.ready = false;
        }
        resolve(art.ready);
      };
      img.onerror = function () {
        resolve(false);
      };
      img.src = 'assets/images/grinch.png';
    });
    return art.promise;
  }

  // ==========================================================================
  //  Спрайты эльфа и снеговика (assets/images/elf.png, snowman.png — вырезки
  //  с прозрачным фоном, уже обрезанные по фигуре). Пока картинка грузится
  //  или недоступна, игра рисует запасные векторные фигурки.
  // ==========================================================================
  var sprites = { elf: null, snowman: null };
  var spritesPromise = null;

  function loadOneSprite(name, src) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        sprites[name] = img;
        resolve(true);
      };
      img.onerror = function () {
        resolve(false);
      };
      img.src = src;
    });
  }

  function loadSprites() {
    if (spritesPromise) return spritesPromise;
    spritesPromise = Promise.all([
      loadOneSprite('elf', 'assets/images/elf.png'),
      loadOneSprite('snowman', 'assets/images/snowman.png'),
    ]);
    return spritesPromise;
  }

  function getSprite(name) {
    return sprites[name] || null;
  }

  // ==========================================================================
  //  Анимированные сцены на Canvas (главное меню, победа, поражение)
  // ==========================================================================
  var heroScenes = [];
  var heroRaf = 0;

  function fitCanvas(canvas) {
    var rect = canvas.getBoundingClientRect();
    var w = Math.round(rect.width || canvas.clientWidth || 0);
    var h = Math.round(rect.height || canvas.clientHeight || 0);
    if (!w || !h) return false;
    var dpr = Math.min(2, root.devicePixelRatio || 1);
    var bw = Math.round(w * dpr);
    var bh = Math.round(h * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    return true;
  }

  function startHeroScene(canvas, mode, data) {
    if (!canvas) return;
    stopHeroScene(canvas);
    if (!fitCanvas(canvas)) {
      // Канвас ещё скрыт — попробуем после отображения
      setTimeout(function () {
        if (canvas.isConnected && !canvas.closest('[hidden]')) startHeroScene(canvas, mode, data);
      }, 60);
    }
    var rect = canvas.getBoundingClientRect();
    heroScenes.push({
      canvas: canvas,
      ctx: canvas.getContext('2d'),
      mode: mode,
      data: data || {},
      w: Math.round(rect.width || canvas.clientWidth || 320),
      h: Math.round(rect.height || canvas.clientHeight || 320),
    });
    if (!heroRaf) heroRaf = root.requestAnimationFrame(heroLoop);
  }

  function stopHeroScene(canvas) {
    heroScenes = heroScenes.filter(function (s) {
      return s.canvas !== canvas;
    });
  }

  function refitHeroScenes() {
    heroScenes.forEach(function (sc) {
      if (!fitCanvas(sc.canvas)) return;
      var rect = sc.canvas.getBoundingClientRect();
      sc.w = Math.round(rect.width || sc.w);
      sc.h = Math.round(rect.height || sc.h);
    });
  }

  function heroLoop(now) {
    var t = now / 1000;
    heroScenes = heroScenes.filter(function (sc) {
      return sc.canvas && sc.canvas.isConnected;
    });
    heroScenes.forEach(function (sc) {
      drawHeroScene(sc, t);
    });
    heroRaf = heroScenes.length ? root.requestAnimationFrame(heroLoop) : 0;
  }

  function drawGarland(ctx, w, t, y) {
    var ctrlX = w / 2;
    var ctrlY = y + w * 0.075;
    ctx.save();
    ctx.strokeStyle = 'rgba(214, 204, 176, 0.4)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-6, y);
    ctx.quadraticCurveTo(ctrlX, ctrlY, w + 6, y);
    ctx.stroke();

    var colors = ['#d2566a', '#b04753', '#5f9d78', '#e6dcc0', '#b04753', '#d2566a'];
    var count = Math.max(7, Math.round(w / 44));
    for (var i = 1; i < count; i++) {
      var s = i / count;
      var inv = 1 - s;
      var px = inv * inv * -6 + 2 * inv * s * ctrlX + s * s * (w + 6);
      var py = inv * inv * y + 2 * inv * s * ctrlY + s * s * y;
      var col = colors[i % colors.length];
      var twinkle = 0.55 + 0.45 * Math.sin(t * 2.2 + i * 1.37);
      ctx.globalAlpha = 0.16 * twinkle;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, py + 5, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#2a2418';
      ctx.fillRect(px - 1.6, py - 1, 3.2, 4);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, py + 5.2, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,' + (0.35 * twinkle).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(px - 1, py + 4.2, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawFirBranch(ctx, x, y, scale, flip) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(flip ? -scale : scale, scale);
    for (var i = 0; i < 3; i++) {
      var tx = i * 22;
      var ty = -i * 16;
      ctx.fillStyle = i % 2 ? '#1a4532' : '#14382a';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.quadraticCurveTo(tx + 10, ty + 14, tx + 34, ty + 20);
      ctx.quadraticCurveTo(tx + 22, ty + 8, tx + 26, ty - 2);
      ctx.quadraticCurveTo(tx + 12, ty + 2, tx, ty);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(222, 228, 214, 0.35)';
      ctx.beginPath();
      ctx.ellipse(tx + 22, ty + 13, 11, 3.2, 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function hash01(i) {
    var v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  }

  function drawSparkle(ctx, x, y, r, alpha, color) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color || '#eba9b4';
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x + r, y);
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y + r);
    ctx.stroke();
    ctx.restore();
  }

  function drawHeroScene(sc, t) {
    var ctx = sc.ctx;
    var w = sc.w;
    var h = sc.h;
    if (!w || !h) return;
    var dpr = sc.canvas.width / w;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var mode = sc.mode;
    var lose = mode === 'lose';

    // Мягкое сияние позади персонажа
    var glow = ctx.createRadialGradient(w * 0.5, h * 0.48, 10, w * 0.5, h * 0.48, h * 0.55);
    if (lose) {
      glow.addColorStop(0, 'rgba(150, 50, 62, 0.3)');
      glow.addColorStop(1, 'rgba(150, 50, 62, 0)');
    } else {
      glow.addColorStop(0, 'rgba(170, 52, 70, 0.17)');
      glow.addColorStop(1, 'rgba(170, 52, 70, 0)');
    }
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Луна
    ctx.fillStyle = 'rgba(232, 228, 206, 0.1)';
    ctx.beginPath();
    ctx.arc(w * 0.82, h * 0.24, Math.min(w, h) * 0.09, 0, Math.PI * 2);
    ctx.fill();

    // Гирлянда сверху
    drawGarland(ctx, w, t, 12);

    // Еловые ветви в нижних углах
    drawFirBranch(ctx, -16, h + 6, Math.min(w, h) / 300, false);
    drawFirBranch(ctx, w + 16, h + 6, Math.min(w, h) / 300, true);

    // Сугроб-сцена
    ctx.fillStyle = 'rgba(222, 228, 216, 0.1)';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.905, w * 0.4, h * 0.065, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(222, 228, 216, 0.07)';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.93, w * 0.47, h * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();

    // Персонаж
    var bounce = 0;
    var tilt = 0;
    var lift = 0;
    if (mode === 'menu') {
      bounce = Math.sin(t * 1.7) * 4;
      tilt = Math.sin(t * 1.05) * 0.022;
    } else if (mode === 'win') {
      bounce = -Math.abs(Math.sin(t * 3.1)) * Math.min(18, h * 0.045);
      tilt = Math.sin(t * 2.2) * 0.045;
    } else {
      lift = 4;
      tilt = 0.07;
    }

    var artH = h * (mode === 'win' ? 0.72 : lose ? 0.66 : 0.76);
    var artW = art.ready ? (art.w / art.h) * artH : artH * 0.76;
    // В главном меню Гринч стоит по центру карточки (без мешка), на экранах результата — правее мешка
    var artCx = w * (mode === 'menu' ? 0.5 : 0.56);
    var artBottom = h * 0.9 + lift + bounce;

    // Мешок с подарками слева от Гринча — только на экранах победы и поражения
    if (mode !== 'menu') {
      var sackX = w * 0.25;
      var sackY = h * 0.815 + (mode === 'win' ? Math.sin(t * 3.1 + 0.8) * 3 : 0);
      var sackR = h * (mode === 'win' ? 0.105 : 0.088);
      var bag = [];
      if (mode === 'win') {
        var n = Math.max(2, Math.min(7, Math.round((sc.data.gifts || 5) / 4)));
        var kinds = ['gold', 'common', 'rare', 'common', 'gold', 'common', 'rare'];
        for (var b = 0; b < n; b++) bag.push(kinds[b % kinds.length]);
      } else {
        bag = ['common'];
        sackR *= 0.78;
        sackY = h * 0.86;
      }

      if (lose) {
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 10;
        root.GrinchArt.drawSack(ctx, sackX, sackY + 4, sackR, bag);
        ctx.restore();
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.beginPath();
        ctx.ellipse(sackX, sackY + sackR + 4, sackR * 1.05, sackR * 0.3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        // тень мешка
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.ellipse(sackX, sackY + sackR * 0.95, sackR * 1.0, sackR * 0.28, 0, 0, Math.PI * 2);
        ctx.fill();
        root.GrinchArt.drawSack(ctx, sackX, sackY, sackR, bag);
      }
    }

    if (art.ready) {
      ctx.save();
      ctx.translate(artCx, artBottom);
      ctx.rotate(tilt);
      if (lose) {
        try {
          ctx.filter = 'grayscale(0.9) brightness(0.62) contrast(1.02)';
        } catch (e) {
          /* фильтр не поддерживается — рисуем как есть */
        }
      }
      ctx.drawImage(art.canvas, -artW / 2, -artH, artW, artH);
      ctx.restore();
    } else if (mode !== 'menu') {
      // Запасной вариант, если картинка не загрузилась: крупный мешок
      root.GrinchArt.drawSack(ctx, artCx, artBottom - artH * 0.25, artH * 0.28, ['gold', 'common', 'rare']);
    }

    // Красноватая вуаль для поражения
    if (lose) {
      var veil = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.2, w * 0.5, h * 0.5, h * 0.75);
      veil.addColorStop(0, 'rgba(90, 24, 34, 0)');
      veil.addColorStop(1, 'rgba(90, 24, 34, 0.42)');
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, w, h);
    }

    // Искорки
    var sparkCount = mode === 'win' ? 22 : 13;
    for (var i = 0; i < sparkCount; i++) {
      var sx = hash01(i * 3.1) * w;
      var speed = 0.045 + hash01(i * 7.7) * 0.07;
      var ph = (hash01(i * 5.3) + t * speed) % 1;
      var sy = lose ? h * 0.15 + ph * h * 0.75 : h * 0.9 - ph * h * 0.78;
      var alpha = Math.sin(ph * Math.PI) * (lose ? 0.3 : 0.7);
      var size = 2 + hash01(i * 11.3) * 3.5;
      drawSparkle(ctx, sx + Math.sin(t * 1.3 + i) * 8, sy, size, alpha, lose ? '#d9a0a6' : i % 4 === 0 ? '#f3ead2' : '#eba9b4');
    }

    // Снежинки внутри карточки
    for (var f = 0; f < 26; f++) {
      var fx = ((hash01(f * 2.3) + t * (0.012 + hash01(f * 9.1) * 0.02)) % 1) * w;
      var fy = ((hash01(f * 6.7) + t * (0.04 + hash01(f * 4.9) * 0.05)) % 1) * h;
      var fr = 0.8 + hash01(f * 8.1) * 1.8;
      ctx.globalAlpha = 0.16 + hash01(f * 1.9) * 0.3;
      ctx.fillStyle = '#e9ecdf';
      ctx.beginPath();
      ctx.arc(fx + Math.sin(t * 0.7 + f) * 6, fy, fr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ==========================================================================
  //  Мини-превью уровней, легенда и иконки
  // ==========================================================================
  var previewWorlds = {};

  function getPreviewWorld(levelId) {
    if (!previewWorlds[levelId]) {
      var meta = Levels.getLevelMeta(levelId);
      if (!meta) return null;
      previewWorlds[levelId] = Levels.parseLevel(meta);
    }
    return previewWorlds[levelId];
  }

  function drawLevelPreview(canvas, levelId) {
    var world = getPreviewWorld(levelId);
    if (!world) return;
    var rect = canvas.getBoundingClientRect();
    var cw = Math.round(rect.width || 320);
    var ch = Math.round(rect.height || 200);
    var dpr = Math.min(2, root.devicePixelRatio || 1);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#161b16';
    ctx.fillRect(0, 0, cw, ch);

    // вписываем карту в канвас с сохранением пропорций
    var sc = Math.min(cw / world.worldW, ch / world.worldH);
    var ox = (cw - world.worldW * sc) / 2;
    var oy = (ch - world.worldH * sc) / 2;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(sc, sc);

    ctx.fillStyle = '#1d241e';
    ctx.fillRect(0, 0, world.worldW, world.worldH);

    var t;
    // укрытия
    for (t = 0; t < world.covers.length; t++) {
      var cv = world.covers[t];
      ctx.fillStyle = 'rgba(64, 104, 82, 0.9)';
      ctx.beginPath();
      ctx.arc(cv.x + TILE / 2, cv.y + TILE / 2, 26, 0, Math.PI * 2);
      ctx.fill();
    }
    // заборы
    ctx.fillStyle = '#6f5540';
    for (t = 0; t < world.fences.length; t++) {
      var f = world.fences[t];
      if (f.vertical) ctx.fillRect(f.x + TILE / 2 - 8, f.y, 16, TILE);
      else ctx.fillRect(f.x, f.y + TILE / 2 - 8, TILE, 16);
    }
    // дома
    for (t = 0; t < world.houses.length; t++) {
      var hs = world.houses[t];
      ctx.fillStyle = '#7a2a36';
      root.GameArt.roundRect(ctx, hs.x + 4, hs.y + 4, hs.w - 8, hs.h - 8, 10);
      ctx.fill();
      ctx.fillStyle = 'rgba(228, 230, 218, 0.75)';
      root.GameArt.roundRect(ctx, hs.x + 12, hs.y + 8, hs.w - 24, 12, 6);
      ctx.fill();
    }
    // ёлки
    for (t = 0; t < world.trees.length; t++) {
      var tr = world.trees[t];
      ctx.fillStyle = '#2b6b4a';
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(222, 228, 214, 0.55)';
      ctx.beginPath();
      ctx.arc(tr.x - 3, tr.y - 5, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    // снеговики
    for (t = 0; t < world.snowmen.length; t++) {
      var sn = world.snowmen[t];
      ctx.fillStyle = '#d6d4c7';
      ctx.beginPath();
      ctx.arc(sn.x, sn.y, 11, 0, Math.PI * 2);
      ctx.fill();
    }
    // подарки
    for (t = 0; t < world.gifts.length; t++) {
      var g = world.gifts[t];
      ctx.fillStyle = g.type === 'gold' ? '#d2b878' : g.type === 'rare' ? '#e06a76' : '#e9e2cf';
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.type === 'common' ? 6 : 8, 0, Math.PI * 2);
      ctx.fill();
    }
    // тайник
    var st = world.stash;
    ctx.fillStyle = 'rgba(176, 58, 77, 0.28)';
    root.GameArt.roundRect(ctx, st.x - 4, st.y - 4, st.w + 8, st.h + 8, 14);
    ctx.fill();
    ctx.strokeStyle = '#d2566a';
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 10]);
    root.GameArt.roundRect(ctx, st.x + 4, st.y + 4, st.w - 8, st.h - 8, 12);
    ctx.stroke();
    ctx.setLineDash([]);
    // старт игрока
    var ps = world.playerStart;
    ctx.fillStyle = '#f3f0e8';
    ctx.beginPath();
    ctx.arc(ps.x, ps.y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#24543a';
    ctx.lineWidth = 5;
    ctx.stroke();
    // маршруты эльфов
    var meta = Levels.getLevelMeta(levelId);
    meta.elves.forEach(function (route, ei) {
      ctx.strokeStyle = 'rgba(208, 106, 118, 0.42)';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      route.waypoints.forEach(function (wp, wi) {
        var wx = (wp[0] + 0.5) * TILE;
        var wy = (wp[1] + 0.5) * TILE;
        if (wi === 0) ctx.moveTo(wx, wy);
        else ctx.lineTo(wx, wy);
      });
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
      var first = route.waypoints[0];
      ctx.fillStyle = '#e07880';
      ctx.beginPath();
      ctx.arc((first[0] + 0.5) * TILE, (first[1] + 0.5) * TILE, 11, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.restore();

    // лёгкое затемнение краёв
    var grad = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.35, cw / 2, ch / 2, Math.max(cw, ch) * 0.72);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(12,13,11,0.5)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch);
  }

  var fakeElf = { x: 0, y: 0, angle: 0, index: 0, moving: false, walkPhase: 0, state: 'patrol', alert: 0 };
  var fakeGift = { x: 0, y: 0, type: 'common', variant: 0, phase: 0, pop: 0 };

  function drawLegendIcons() {
    var nodes = document.querySelectorAll('canvas[data-legend]');
    for (var i = 0; i < nodes.length; i++) {
      var canvas = nodes[i];
      var kind = canvas.getAttribute('data-legend');
      var size = canvas.width;
      var ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      var k = size / 44;
      ctx.translate(size / 2, size / 2);
      ctx.scale(k, k);
      if (kind === 'common' || kind === 'gold' || kind === 'rare') {
        var fg = { x: 0, y: 2, type: kind, variant: 1, phase: 0.6, pop: 0 };
        ctx.translate(0, 5);
        ctx.scale(0.86, 0.86);
        root.GameArt.drawGift(ctx, fg, 0.4);
      } else if (kind === 'stash') {
        ctx.translate(0, 3);
        root.GrinchArt.drawSack(ctx, 0, 0, 15, ['gold', 'common', 'rare']);
      } else if (kind === 'elf') {
        fakeElf.angle = -0.35;
        ctx.translate(0, 17);
        ctx.scale(0.72, 0.72);
        root.ElfArt.drawElf(ctx, fakeElf, 0.3);
      } else if (kind === 'cover') {
        ctx.translate(-23, -24);
        root.GameArt.drawCoverTile(ctx, { x: 2, y: 6, w: 40, h: 40, seed: 0.42, tileX: 2, tileY: 5 });
      }
      ctx.restore();
    }
  }

  function refreshLevelPreviews() {
    var nodes = document.querySelectorAll('.level-card__preview canvas[data-level-preview]');
    for (var i = 0; i < nodes.length; i++) {
      drawLevelPreview(nodes[i], Number(nodes[i].getAttribute('data-level-preview')));
    }
  }

  // ==========================================================================
  //  Карточки уровней
  // ==========================================================================
  var LOCK_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>';

  /**
   * @param {Array} cards — [{ id, name, difficulty, difficultyKey, description, giftsRequired, elfCount, bagCapacity, timeLimit, unlocked, bestScore }]
   */
  function renderLevels(cards) {
    var grid = $('levels-grid');
    if (!grid) return;
    var html = cards
      .map(function (c) {
        var locked = !c.unlocked;
        var elfWord = plural(c.elfCount, 'эльф', 'эльфа', 'эльфов');
        var timeText = c.timeLimit ? formatTime(c.timeLimit) : '∞';
        var timeLabel = c.timeLimit ? 'на уровень' : 'без лимита';
        return (
          '<article class="level-card' +
          (locked ? ' is-locked' : '') +
          '" data-level="' +
          c.id +
          '">' +
          '<div class="level-card__preview">' +
          '<canvas data-level-preview="' +
          c.id +
          '" aria-hidden="true"></canvas>' +
          '<span class="level-card__num">Уровень ' +
          c.id +
          '</span>' +
          (locked ? '<div class="level-card__lock"><span>' + LOCK_SVG + 'Пройдите предыдущий уровень</span></div>' : '') +
          '</div>' +
          '<div class="level-card__body">' +
          '<div class="level-card__top"><h3 class="level-card__name">' +
          escapeHtml(c.name) +
          '</h3><span class="pill pill--' +
          escapeHtml(c.difficultyKey) +
          '">' +
          escapeHtml(c.difficulty) +
          '</span></div>' +
          '<p class="muted" style="font-size:14px">' +
          escapeHtml(c.description) +
          '</p>' +
          '<ul class="level-meta">' +
          '<li><b>' +
          c.giftsRequired +
          '</b><span>подарков</span></li>' +
          '<li><b>' +
          c.elfCount +
          '</b><span>' +
          elfWord +
          '</span></li>' +
          '<li><b>' +
          timeText +
          '</b><span>' +
          timeLabel +
          '</span></li>' +
          '</ul>' +
          '<div class="level-card__best"><span>' +
          (c.bestScore ? 'Лучший результат' : 'Ещё не пройден') +
          '</span>' +
          (c.bestScore ? '<b>' + c.bestScore + ' очков</b>' : '') +
          '</div>' +
          '<div class="level-card__actions">' +
          '<button class="btn ' +
          (locked ? 'btn--outline' : 'btn--gold') +
          '" type="button" data-play-level="' +
          c.id +
          '"' +
          (locked ? ' disabled' : '') +
          '>' +
          (locked ? 'Закрыт' : 'Играть') +
          '</button>' +
          '</div>' +
          '</div>' +
          '</article>'
        );
      })
      .join('');
    grid.innerHTML = html;
    // Превью рисуем после вставки в DOM (нужны реальные размеры)
    requestAnimationFrame(refreshLevelPreviews);
  }

  // ==========================================================================
  //  Таблица рекордов и статистика
  // ==========================================================================
  function renderLeaderboard(rows, currentUserId, opts) {
    opts = opts || {};
    var body = $('leaderboard-body');
    var table = $('leaderboard-table');
    var empty = $('leaderboard-empty');
    var updated = $('leaderboard-updated');
    if (!body || !table || !empty) return;

    if (updated) {
      updated.textContent = 'Обновлено в ' + new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    }

    if (opts.message) {
      table.hidden = true;
      empty.hidden = false;
      empty.innerHTML = escapeHtml(opts.message);
      body.innerHTML = '';
      return;
    }

    if (!rows || !rows.length) {
      table.hidden = true;
      empty.hidden = false;
      empty.innerHTML = 'Пока в таблице пусто. <b>Станьте первым</b> — войдите в аккаунт и пройдите уровень.';
      body.innerHTML = '';
      return;
    }

    table.hidden = false;
    empty.hidden = true;
    body.innerHTML = rows
      .map(function (r) {
        var isMe = currentUserId != null && Number(r.user_id) === Number(currentUserId);
        var placeClass = r.place <= 3 ? ' place--' + r.place : '';
        var name = String(r.username || 'Игрок');
        var initial = name.trim().charAt(0).toUpperCase() || 'Г';
        return (
          '<tr' +
          (isMe ? ' class="is-me"' : '') +
          '>' +
          '<td data-label="Место"><span class="place' +
          placeClass +
          '">' +
          r.place +
          '</span></td>' +
          '<td data-label="Игрок"><span class="player-cell"><span class="player-cell__avatar">' +
          escapeHtml(initial) +
          '</span>' +
          escapeHtml(name) +
          (isMe ? ' <span class="tag tag--ok">Вы</span>' : '') +
          '</span></td>' +
          '<td data-label="Лучший результат"><span class="num num--gold">' +
          Number(r.best_score) +
          '</span></td>' +
          '<td data-label="Украдено подарков"><span class="num">' +
          Number(r.gifts_stolen) +
          '</span></td>' +
          '<td data-label="Пройдено уровней"><span class="num">' +
          Number(r.levels_passed) +
          ' / 3</span></td>' +
          '</tr>'
        );
      })
      .join('');
  }

  function renderGuestStats() {
    var host = $('stats-content');
    if (!host) return;
    host.innerHTML =
      '<div class="panel"><div class="guest-cta">' +
      '<h3>Личная статистика доступна после входа</h3>' +
      '<p>Войдите или создайте аккаунт — результаты, открытые уровни и место в таблице рекордов будут сохраняться в базе данных. А пока можно играть в гостевом режиме: прогресс хранится в этом браузере.</p>' +
      '<div class="guest-cta__actions">' +
      '<button class="btn btn--gold" type="button" data-auth-open="login">Войти</button>' +
      '<button class="btn btn--outline" type="button" data-auth-open="register">Создать аккаунт</button>' +
      '</div></div></div>';
  }

  function renderStats(data) {
    var host = $('stats-content');
    if (!host || !data) return;
    var t = data.totals || {};
    var p = data.progress || {};
    var u = data.user || {};
    var levels = data.levels || [];
    var recent = data.recent || [];
    var passedCount = levels.filter(function (l) {
      return l.completed;
    }).length;
    var unlocked = p.unlocked_level || 1;
    var initial = String(u.username || 'Г').trim().charAt(0).toUpperCase() || 'Г';
    var progressPct = Math.round((passedCount / 3) * 100);

    var tiles =
      '<div class="stats-grid">' +
      '<div class="stat-tile"><span class="stat-tile__label">Лучший результат</span><span class="stat-tile__value stat-tile__value--gold">' +
      Number(t.best_score || 0) +
      '</span><span class="stat-tile__note">очков за один забег</span></div>' +
      '<div class="stat-tile"><span class="stat-tile__label">Всего очков</span><span class="stat-tile__value">' +
      Number(t.total_score || 0) +
      '</span><span class="stat-tile__note">за всё время</span></div>' +
      '<div class="stat-tile"><span class="stat-tile__label">Украдено подарков</span><span class="stat-tile__value">' +
      Number(t.stolen_gifts || 0) +
      '</span><span class="stat-tile__note">в пройденных уровнях</span></div>' +
      '<div class="stat-tile"><span class="stat-tile__label">Уровней пройдено</span><span class="stat-tile__value">' +
      passedCount +
      '<span style="font-size:18px;color:var(--muted)"> / 3</span></span><span class="stat-tile__note">открыто: ' +
      unlocked +
      '</span></div>' +
      '</div>';

    var profile =
      '<div class="panel">' +
      '<div class="profile-row">' +
      '<span class="profile-row__avatar">' +
      escapeHtml(initial) +
      '</span>' +
      '<div><div class="profile-row__name">' +
      escapeHtml(u.username || 'Игрок') +
      '</div><div class="profile-row__since">В игре с ' +
      formatDate(u.created_at).split(',')[0] +
      '</div></div>' +
      '</div>' +
      '<div class="progress-bar" title="Пройдено уровней"><span style="width:' +
      progressPct +
      '%"></span></div>' +
      '<dl class="kv">' +
      '<dt>Забегов всего</dt><dd>' +
      Number(t.games_played || 0) +
      '</dd>' +
      '<dt>Побед</dt><dd>' +
      Number(t.games_completed || 0) +
      '</dd>' +
      '<dt>Поимок эльфами</dt><dd>' +
      Number(t.total_captures || 0) +
      '</dd>' +
      '<dt>Обнаружений</dt><dd>' +
      Number(t.total_detections || 0) +
      '</dd>' +
      '<dt>Время в игре</dt><dd>' +
      formatTime(t.total_time || 0) +
      '</dd>' +
      '<dt>Самый быстрый уровень</dt><dd>' +
      (t.fastest_time ? formatTime(t.fastest_time) : '—') +
      '</dd>' +
      '<dt>Открыто уровней</dt><dd>' +
      unlocked +
      ' из 3</dd>' +
      '</dl>' +
      '</div>';

    var levelRows = levels
      .map(function (l) {
        return (
          '<tr>' +
          '<td data-label="Уровень">' +
          l.level_id +
          '. ' +
          escapeHtml(l.name) +
          '</td>' +
          '<td data-label="Лучший счёт"><span class="num num--gold">' +
          Number(l.best_score || 0) +
          '</span></td>' +
          '<td data-label="Лучшее время">' +
          (l.best_time != null ? formatTime(l.best_time) : '—') +
          '</td>' +
          '<td data-label="Попыток">' +
          Number(l.attempts || 0) +
          '</td>' +
          '<td data-label="Статус">' +
          (l.completed ? '<span class="tag tag--ok">Пройден</span>' : '<span class="tag tag--fail">Не пройден</span>') +
          '</td>' +
          '</tr>'
        );
      })
      .join('');

    var recentRows = recent
      .map(function (r) {
        return (
          '<tr>' +
          '<td data-label="Уровень">' +
          r.level_id +
          '. ' +
          escapeHtml(r.level_name) +
          '</td>' +
          '<td data-label="Очки"><span class="num' +
          (r.completed ? ' num--gold' : '') +
          '">' +
          Number(r.score) +
          '</span></td>' +
          '<td data-label="Подарки">' +
          Number(r.gifts_collected) +
          '</td>' +
          '<td data-label="Время">' +
          formatTime(r.completion_time) +
          '</td>' +
          '<td data-label="Итог">' +
          (r.completed ? '<span class="tag tag--ok">Победа</span>' : '<span class="tag tag--fail">Поражение</span>') +
          '</td>' +
          '<td data-label="Когда">' +
          formatDate(r.created_at) +
          '</td>' +
          '</tr>'
        );
      })
      .join('');

    host.innerHTML =
      tiles +
      '<div class="stats-cols">' +
      profile +
      '<div style="display:grid;gap:20px">' +
      '<div class="panel">' +
      '<div class="panel-head"><h3>По уровням</h3></div>' +
      '<div class="table-wrap"><table class="table table--stack">' +
      '<thead><tr><th>Уровень</th><th>Лучший счёт</th><th>Лучшее время</th><th>Попыток</th><th>Статус</th></tr></thead>' +
      '<tbody>' +
      (levelRows ||
        '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:26px">Пока нет ни одного забега. Самое время начать!</td></tr>') +
      '</tbody></table></div>' +
      '</div>' +
      '<div class="panel">' +
      '<div class="panel-head"><h3>Последние забеги</h3></div>' +
      '<div class="table-wrap"><table class="table table--stack">' +
      '<thead><tr><th>Уровень</th><th>Очки</th><th>Подарки</th><th>Время</th><th>Итог</th><th>Когда</th></tr></thead>' +
      '<tbody>' +
      (recentRows ||
        '<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:26px">История пуста.</td></tr>') +
      '</tbody></table></div>' +
      '</div>' +
      '</div>' +
      '</div>';
  }

  // ==========================================================================
  //  Игровой HUD и оверлеи
  // ==========================================================================
  var hudCache = {};
  var gameToastTimer = null;
  var countdownHideTimer = null;

  var LIFE_SVG =
    '<svg class="hud-life" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M4.5 16.5C5.4 10 9.2 6.2 14 6.2c3 0 5 1.9 6 4.9l-2.3 1c-.9-1.8-2-2.7-3.8-2.7-3.5 0-5.6 3.6-6.6 7.6z" fill="#8e2c39"/>' +
    '<path d="M3.2 16.6c1.8 1.7 12.6 2 17.6-1.1.6 2.2-1.2 4.4-9 4.4-5.6 0-9.4-1-8.6-3.3z" fill="#e9e2cf"/>' +
    '<circle cx="19.6" cy="9.6" r="2.1" fill="#e9e2cf"/></svg>';

  function resetHudCache() {
    hudCache = {};
  }

  function onHud(h) {
    if (!h) return;

    if (hudCache.score !== h.score) {
      hudCache.score = h.score;
      setText('hud-score', String(h.score));
    }
    if (hudCache.delivered !== h.delivered) {
      hudCache.delivered = h.delivered;
      setText('hud-delivered', String(h.delivered));
    }
    if (hudCache.required !== h.required) {
      hudCache.required = h.required;
      setText('hud-required', String(h.required));
    }
    if (hudCache.bag !== h.bag) {
      hudCache.bag = h.bag;
      setText('hud-bag', String(h.bag));
    }
    if (hudCache.bagCapacity !== h.bagCapacity) {
      hudCache.bagCapacity = h.bagCapacity;
      setText('hud-bagcap', String(h.bagCapacity));
    }
    if (hudCache.bagFull !== h.bagFull) {
      hudCache.bagFull = h.bagFull;
      var bagStat = $('hud-bag-stat');
      if (bagStat) bagStat.classList.toggle('is-full', h.bagFull);
    }

    // Таймер
    var timeText;
    if (h.timeLimit) {
      timeText = formatTime(Math.ceil(h.timeLeft));
      if (hudCache.timeLabel !== 'left') {
        hudCache.timeLabel = 'left';
        setText('hud-time-label', 'Осталось');
      }
      var low = h.timeLeft <= 20;
      if (hudCache.low !== low) {
        hudCache.low = low;
        var ts = $('hud-time-stat');
        if (ts) ts.classList.toggle('is-low', low);
      }
    } else {
      timeText = formatTime(Math.floor(h.elapsed));
      if (hudCache.timeLabel !== 'elapsed') {
        hudCache.timeLabel = 'elapsed';
        setText('hud-time-label', 'Время');
      }
    }
    if (hudCache.timeText !== timeText) {
      hudCache.timeText = timeText;
      setText('hud-time', timeText);
    }

    // Попытки
    if (hudCache.lives !== h.lives || hudCache.maxLives !== h.maxLives) {
      hudCache.lives = h.lives;
      hudCache.maxLives = h.maxLives;
      var livesEl = $('hud-lives');
      if (livesEl) {
        var html = '';
        for (var i = 0; i < h.maxLives; i++) {
          html += LIFE_SVG.replace('class="hud-life"', 'class="hud-life' + (i >= h.lives ? ' is-lost' : '') + '"');
        }
        livesEl.innerHTML = html;
        livesEl.setAttribute('aria-label', 'Оставшиеся попытки: ' + h.lives + ' из ' + h.maxLives);
      }
    }

    // Индикатор обнаружения
    var detect = $('hud-detect');
    if (detect && detect.getAttribute('data-state') !== h.alertState) {
      detect.setAttribute('data-state', h.alertState);
    }
    var label = h.alertState === 'chase' ? 'Погоня!' : h.alertState === 'suspicious' ? 'Замечен' : h.alertState === 'hidden' ? 'Скрыт' : 'Спокойно';
    if (hudCache.alertLabel !== label) {
      hudCache.alertLabel = label;
      setText('hud-detect-label', label);
    }
    var fill = $('hud-detect-fill');
    if (fill) {
      var k = Math.max(0, Math.min(1, h.alert));
      var tr = 'scaleX(' + k.toFixed(3) + ')';
      if (fill.style.transform !== tr) fill.style.transform = tr;
    }

    // Кнопка рывка на сенсорных устройствах
    var dashBtn = $('btn-dash-touch');
    if (dashBtn) {
      var cooling = !h.dashReady;
      if (hudCache.cooling !== cooling) {
        hudCache.cooling = cooling;
        dashBtn.classList.toggle('is-cooling', cooling);
      }
      var df = $('dash-fill');
      if (df) df.style.height = Math.round(Math.max(0, Math.min(1, h.dashProgress)) * 100) + '%';
    }
  }

  function showCountdown(text) {
    var overlay = $('overlay-countdown');
    var el = $('countdown-text');
    if (!overlay || !el) return;
    overlay.hidden = false;
    el.textContent = text;
    el.classList.toggle('is-go', text === 'Кради!');
    el.style.animation = 'none';
    // принудительный reflow для перезапуска анимации
    void el.offsetWidth;
    el.style.animation = '';
    if (countdownHideTimer) clearTimeout(countdownHideTimer);
    countdownHideTimer = setTimeout(hideCountdown, text === 'Кради!' ? 650 : 1000);
  }

  function hideCountdown() {
    var overlay = $('overlay-countdown');
    if (overlay) overlay.hidden = true;
  }

  function showGameToast(text, kind, duration) {
    var overlay = $('overlay-toast');
    var el = $('game-toast-text');
    if (!overlay || !el) return;
    el.textContent = text;
    el.className = 'game-toast' + (kind ? ' game-toast--' + kind : '');
    overlay.hidden = false;
    el.classList.add('is-visible');
    if (gameToastTimer) clearTimeout(gameToastTimer);
    gameToastTimer = setTimeout(function () {
      el.classList.remove('is-visible');
      setTimeout(function () {
        if (!el.classList.contains('is-visible')) overlay.hidden = true;
      }, 280);
    }, duration || 2300);
  }

  function hideGameToast() {
    if (gameToastTimer) clearTimeout(gameToastTimer);
    var overlay = $('overlay-toast');
    var el = $('game-toast-text');
    if (el) el.classList.remove('is-visible');
    if (overlay) overlay.hidden = true;
  }

  function hideOverlays() {
    ['overlay-pause', 'overlay-win', 'overlay-lose', 'overlay-toast', 'overlay-countdown'].forEach(function (id) {
      var el = $(id);
      if (el) el.hidden = true;
    });
  }

  function onLevelReady(info) {
    hideOverlays();
    resetHudCache();
    setText('hud-level-num', String(info.id));
    setText('hud-level-name', info.name);
    setText('hud-level-diff', info.difficulty);
    setText('hud-required', String(info.giftsRequired));
    setText('hud-bagcap', String(info.bagCapacity));
    setText('hud-score', '0');
    setText('hud-delivered', '0');
    setText('hud-bag', '0');
    var ts = $('hud-time-stat');
    if (ts) ts.classList.toggle('is-low', false);
    var bagStat = $('hud-bag-stat');
    if (bagStat) bagStat.classList.remove('is-full');
    var detect = $('hud-detect');
    if (detect) detect.setAttribute('data-state', 'calm');
    setText('hud-detect-label', 'Спокойно');
    var fill = $('hud-detect-fill');
    if (fill) fill.style.transform = 'scaleX(0)';
  }

  function buildBreakdown(result) {
    var chips = [];
    if (result.common) chips.push('<span class="plus">Обычные ×' + result.common + ' +' + result.common * SCORING.common + '</span>');
    if (result.gold) chips.push('<span class="plus">Золотые ×' + result.gold + ' +' + result.gold * SCORING.gold + '</span>');
    if (result.rare) chips.push('<span class="plus">Редкие ×' + result.rare + ' +' + result.rare * SCORING.rare + '</span>');
    if (result.bonus > 0) chips.push('<span class="plus">Без обнаружений +' + result.bonus + '</span>');
    if (result.penalty > 0) chips.push('<span class="minus">Поимки ×' + result.captures + ' −' + result.penalty + '</span>');
    if (!chips.length) chips.push('<span>Подарков сдано: 0</span>');
    return chips.join('');
  }

  function statItem(label, value, mod) {
    return (
      '<div class="result-item' + (mod ? ' ' + mod : '') + '"><span class="result-item__label">' +
      label +
      '</span><span class="result-item__value">' +
      value +
      '</span></div>'
    );
  }

  function renderResultStats(host, result, win) {
    if (!host) return;
    var items = [];
    if (win) {
      items.push(statItem('Очки за уровень', String(result.score), 'result-item--gold result-item--score'));
      items.push(statItem('Собрано подарков', result.gifts + ' из ' + result.giftsRequired));
      items.push(statItem('Время прохождения', formatTime(result.completion_time)));
      items.push(statItem('Обнаружений', String(result.detections)));
      items.push(statItem('Поимок', result.captures + ' из ' + SCORING.maxCaptures));
    } else {
      items.push(statItem('Итоговые очки', String(result.score), 'result-item--gold result-item--score'));
      items.push(statItem('Успел сдать', result.gifts + ' из ' + result.giftsRequired));
      items.push(statItem('Время', formatTime(result.completion_time)));
      items.push(statItem('Обнаружений', String(result.detections)));
      items.push(statItem('Поимок', result.captures + ' из ' + SCORING.maxCaptures));
    }
    host.innerHTML = items.join('');
  }

  function setSaveStatus(id, text, cls, spinner) {
    var el = $(id);
    if (!el) return;
    el.className = 'result-save' + (cls ? ' ' + cls : '');
    el.innerHTML = (spinner ? '<span class="btn__spinner" aria-hidden="true"></span>' : '') + '<span>' + escapeHtml(text) + '</span>';
  }

  /**
   * Показывает экран победы или поражения и запускает сохранение результата.
   * @param {object} result
   * @param {object} app — объект приложения с методами saveResult(result) → Promise, nextLevel(), restartLevel(), quitToMenu()
   */
  function showResult(result, app) {
    hideGameToast();
    var pause = $('overlay-pause');
    if (pause) pause.hidden = true;

    var win = Boolean(result.completed);
    var overlay = $(win ? 'overlay-win' : 'overlay-lose');
    var other = $(win ? 'overlay-lose' : 'overlay-win');
    if (other) other.hidden = true;
    if (!overlay) return;
    overlay.hidden = false;

    var saveId = win ? 'win-save' : 'lose-save';
    var saveEl = $(saveId);
    if (saveEl) saveEl.className = 'result-save';

    if (win) {
      // Текст зависит от результата
      var noDetect = result.detections === 0;
      setText('win-eyebrow', result.levelId >= 3 ? 'Все уровни пройдены' : 'Уровень пройден');
      setText('win-title', noDetect ? 'Никто ничего не заметил!' : result.captures === 0 ? 'Праздник под угрозой!' : 'Подарки всё-таки украдены!');
      setText(
        'win-subtitle',
        result.levelId >= 3
          ? 'Последний подарок — в тайнике. Городок остался без праздника, а Гринч — с добычей.'
          : 'Все подарки уровня — в тайнике Гринча. Можно идти дальше.'
      );
      renderResultStats($('win-stats'), result, true);
      var wb = $('win-breakdown');
      if (wb) wb.innerHTML = buildBreakdown(result);

      var unlock = $('win-unlock');
      if (unlock) unlock.hidden = true;

      var nextBtn = $('btn-next-level');
      var repeatBtn = $('btn-win-repeat');
      if (nextBtn) {
        nextBtn.hidden = result.levelId >= 3;
        nextBtn.disabled = false;
        nextBtn.textContent = 'Следующий уровень';
      }
      if (repeatBtn) {
        repeatBtn.classList.toggle('btn--gold', result.levelId >= 3);
        repeatBtn.classList.toggle('btn--outline', result.levelId < 3);
      }
      startHeroScene($('win-canvas'), 'win', { gifts: result.gifts });
    } else {
      var byTime = result.reason === 'time';
      setText('lose-eyebrow', 'Поражение');
      setText('lose-title', byTime ? 'Время вышло!' : 'Гринч попался!');
      setText(
        'lose-subtitle',
        byTime
          ? 'Городок проснулся, и праздник начался без Гринча. В следующий раз действуйте быстрее.'
          : 'Эльфы Санты в третий раз догнали воришку. Праздник спасён, а Гринч остался ни с чем.'
      );
      renderResultStats($('lose-stats'), result, false);
      var lb = $('lose-breakdown');
      if (lb) lb.innerHTML = buildBreakdown(result);
      startHeroScene($('lose-canvas'), 'lose', {});
    }

    // Сохранение на сервере
    setSaveStatus(saveId, 'Сохраняем результат…', '', true);
    if (!app || typeof app.saveResult !== 'function') return;

    app
      .saveResult(result)
      .then(function (res) {
        res = res || {};
        if (res.guest) {
          setSaveStatus(
            saveId,
            win
              ? 'Гостевой режим: результат остался в этом браузере. Войдите, чтобы попасть в таблицу рекордов.'
              : 'Гостевой режим: результат не отправлен на сервер.',
            ''
          );
          return;
        }
        if (res.error) {
          setSaveStatus(saveId, 'Не удалось сохранить результат: ' + res.error, 'is-error');
          return;
        }
        var data = res.data || {};
        var progress = data.progress || {};
        setSaveStatus(
          saveId,
          'Результат сохранён на сервере · всего очков: ' + Number(progress.total_score || 0),
          'is-ok'
        );
        if (win && data.newly_unlocked_level) {
          var unlockEl = $('win-unlock');
          var unlockText = $('win-unlock-text');
          var meta = Levels.getLevelMeta(data.newly_unlocked_level);
          if (unlockEl && unlockText && meta) {
            unlockText.textContent = 'Открыт новый уровень ' + meta.id + ' — «' + meta.name + '»';
            unlockEl.hidden = false;
          }
        }
      })
      .catch(function (err) {
        setSaveStatus(saveId, 'Не удалось сохранить результат: ' + (err && err.message ? err.message : 'неизвестная ошибка'), 'is-error');
      });
  }

  // ==========================================================================
  //  Подключение к игре: колбэки и элементы управления
  // ==========================================================================
  var GameUI = {
    game: null,
    app: null,

    attach: function (game, app) {
      GameUI.game = game;
      GameUI.app = app;
      GameUI.bindControls();
    },

    createCallbacks: function (app) {
      return {
        onLevelReady: onLevelReady,
        onCountdown: showCountdown,
        onCountdownDone: hideCountdown,
        onSound: function (name) {
          Sound.play(name);
        },
        onGameToast: showGameToast,
        onHud: onHud,
        onPause: function () {
          hideGameToast();
          var el = $('overlay-pause');
          if (el) el.hidden = false;
        },
        onResume: function () {
          var el = $('overlay-pause');
          if (el) el.hidden = true;
          hideGameToast();
        },
        onPauseKey: function () {
          if (!app || !GameUI.game) return;
          var st = GameUI.game.state;
          if (st === 'playing' || st === 'countdown') app.pauseGame();
          else if (st === 'paused') app.resumeGame();
        },
        onFinish: function (result) {
          showResult(result, app);
        },
      };
    },

    bindControls: function () {
      var game = GameUI.game;
      if (!game) return;

      function on(id, handler) {
        var el = $(id);
        if (el) el.addEventListener('click', handler);
      }

      on('btn-pause', function () {
        if (!GameUI.app) return;
        if (game.state === 'playing' || game.state === 'countdown') GameUI.app.pauseGame();
        else if (game.state === 'paused') GameUI.app.resumeGame();
      });
      on('btn-resume', function () {
        if (GameUI.app) GameUI.app.resumeGame();
      });
      on('btn-restart', function () {
        if (GameUI.app) GameUI.app.restartLevel();
      });
      on('btn-quit', function () {
        if (GameUI.app) GameUI.app.quitToMenu();
      });
      on('btn-next-level', function () {
        if (GameUI.app) GameUI.app.nextLevel();
      });
      on('btn-win-repeat', function () {
        if (GameUI.app) GameUI.app.restartLevel();
      });
      on('btn-win-menu', function () {
        if (GameUI.app) GameUI.app.quitToMenu();
      });
      on('btn-lose-retry', function () {
        if (GameUI.app) GameUI.app.restartLevel();
      });
      on('btn-lose-menu', function () {
        if (GameUI.app) GameUI.app.quitToMenu();
      });

      // Сенсорная крестовина
      var dpad = document.querySelectorAll('.dpad__btn');
      Array.prototype.forEach.call(dpad, function (btn) {
        var dir = btn.getAttribute('data-dir');
        function press(e) {
          e.preventDefault();
          btn.classList.add('is-pressed');
          try {
            btn.setPointerCapture(e.pointerId);
          } catch (err) {
            /* ignore */
          }
          game.setTouchDir(dir, true);
        }
        function release() {
          btn.classList.remove('is-pressed');
          game.setTouchDir(dir, false);
        }
        btn.addEventListener('pointerdown', press);
        btn.addEventListener('pointerup', release);
        btn.addEventListener('pointercancel', release);
        btn.addEventListener('lostpointercapture', release);
        btn.addEventListener('contextmenu', function (e) {
          e.preventDefault();
        });
      });

      // Кнопка рывка
      var dashBtn = $('btn-dash-touch');
      if (dashBtn) {
        dashBtn.addEventListener('pointerdown', function (e) {
          e.preventDefault();
          dashBtn.classList.add('is-pressed');
          if (game.state === 'playing') game.requestDash();
        });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
          dashBtn.addEventListener(ev, function () {
            dashBtn.classList.remove('is-pressed');
          });
        });
        dashBtn.addEventListener('contextmenu', function (e) {
          e.preventDefault();
        });
      }

      // Размер канваса
      var stage = $('game-stage');
      var resizeGame = function () {
        game.resize();
      };
      if (stage && typeof root.ResizeObserver === 'function') {
        var ro = new root.ResizeObserver(resizeGame);
        ro.observe(stage);
      }
      root.addEventListener('resize', resizeGame);

      // Автопауза при сворачивании вкладки
      document.addEventListener('visibilitychange', function () {
        if (document.hidden && game.state === 'playing' && GameUI.app) GameUI.app.pauseGame();
      });
      root.addEventListener('blur', function () {
        if (game.state === 'playing' && GameUI.app && !root.document.hidden) {
          // окно потеряло фокус (например, alt-tab) — ставим на паузу, чтобы эльфы не поймали
          GameUI.app.pauseGame();
        }
      });
    },
  };

  // При изменении размера окна перерисовываем превью и подгоняем сцены
  var previewResizeTimer = null;
  root.addEventListener('resize', function () {
    if (previewResizeTimer) clearTimeout(previewResizeTimer);
    previewResizeTimer = setTimeout(function () {
      refreshLevelPreviews();
      refitHeroScenes();
    }, 160);
  });

  root.Interface = {
    Sound: Sound,
    GameUI: GameUI,
    attachGame: GameUI.attach.bind(GameUI),
    createGameCallbacks: GameUI.createCallbacks.bind(GameUI),
    toast: toast,
    formatTime: formatTime,
    formatDate: formatDate,
    escapeHtml: escapeHtml,
    plural: plural,
    loadArt: loadArt,
    /** Обрезанная иллюстрация Гринча (canvas) или null, пока картинка не загружена. */
    getGrinchArt: function () {
      return art.ready ? art.canvas : null;
    },
    loadSprites: loadSprites,
    /** Картинка эльфа или снеговика (HTMLImageElement) либо null, пока она не загружена. */
    getSprite: getSprite,
    startHeroScene: startHeroScene,
    stopHeroScene: stopHeroScene,
    drawLegendIcons: drawLegendIcons,
    refreshLevelPreviews: refreshLevelPreviews,
    drawLevelPreview: drawLevelPreview,
    renderLevels: renderLevels,
    renderLeaderboard: renderLeaderboard,
    renderStats: renderStats,
    renderGuestStats: renderGuestStats,
    showResult: showResult,
    hideOverlays: hideOverlays,
    showGameToast: showGameToast,
    hideGameToast: hideGameToast,
    showCountdown: showCountdown,
    hideCountdown: hideCountdown,
  };
})(typeof self !== 'undefined' ? self : this);
