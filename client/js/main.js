/* ==========================================================================
   «Гринч крадёт Новый год» — точка входа клиента: навигация, аккаунт,
   уровни, рекорды, запуск игры и сохранение результатов
   ========================================================================== */
(function (root) {
  'use strict';

  var Levels = root.Levels;
  var Api = root.Api;
  var I = root.Interface;
  var Sound = I.Sound;

  var GUEST_KEY = 'grinch.guest.v1';
  var TOTAL_LEVELS = Levels.LEVELS.length;

  function $(id) {
    return document.getElementById(id);
  }

  function isTouchDevice() {
    // Экранные кнопки показываем на устройствах с сенсорным основным вводом;
    // на ноутбуках с мышью они появятся только после первого касания экрана.
    try {
      return Boolean(root.matchMedia && root.matchMedia('(pointer: coarse)').matches);
    } catch (e) {
      return false;
    }
  }

  var App = {
    state: {
      user: null,
      progress: { unlocked_level: 1, total_score: 0 },
      serverLevels: {},
      bestByLevel: {},
      local: { unlocked: 1, best: {}, completed: {} },
      currentScreen: 'menu',
      cards: [],
      game: null,
      statsCache: null,
      dbOnline: true,
      authMode: 'login',
      authBusy: false,
      recordsTab: 'leaderboard',
      booted: false,
    },

    // ------------------------------------------------------------------
    //  Инициализация
    // ------------------------------------------------------------------
    init: function () {
      if (isTouchDevice()) document.body.classList.add('is-touch');
      root.addEventListener(
        'touchstart',
        function () {
          document.body.classList.add('is-touch');
        },
        { once: true, passive: true }
      );

      Sound.init();
      this.loadGuestData();
      this.bindSnowBackground();
      this.bindSoundControls();
      this.bindNavigation();
      this.bindAuth();
      var appForSession = this;
      root.addEventListener('grinch-session-ended', function () {
        if (!appForSession.state.user) return;
        appForSession.state.user = null;
        appForSession.state.progress = { unlocked_level: 1, total_score: 0 };
        appForSession.state.statsCache = null;
        appForSession.state.bestByLevel = {};
        appForSession.updateAccountUI();
        appForSession.rebuildLevelCards();
        I.renderGuestStats();
        I.toast('Сессия завершена. Войдите снова для сохранения результатов.', 'error', 4800);
      });
      this.bindRecords();
      this.bindLevelsGrid();
      this.bindFirstGesture();

      // Игра
      var canvas = $('game-canvas');
      var game = new root.Game(canvas, I.createGameCallbacks(this));
      this.state.game = game;
      I.attachGame(game, this);

      // Оформление: герой меню, легенда, превью
      var app = this;
      I.startHeroScene($('hero-canvas'), 'menu', {});
      I.loadArt();
      // Спрайты эльфа и снеговика: когда загрузятся — обновляем легенду и статичный слой мира
      I.loadSprites().then(function () {
        I.drawLegendIcons();
        if (app.state.game && typeof app.state.game.refreshSprites === 'function') app.state.game.refreshSprites();
      });
      I.drawLegendIcons();
      I.renderGuestStats();
      this.rebuildLevelCards();
      this.updateAccountUI();

      this.showScreen('menu');

      // Восстановление сессии и загрузка данных
      this.boot();
    },

    boot: function () {
      var self = this;
      Api.me()
        .then(function (data) {
          if (data && data.user) {
            self.state.user = data.user;
            self.state.progress = data.progress || { unlocked_level: 1, total_score: 0 };
          } else {
            self.state.user = null;
          }
          self.state.dbOnline = true;
        })
        .catch(function (err) {
          self.state.user = null;
          if (err && (err.code === 'DB_UNAVAILABLE' || err.code === 'NETWORK')) {
            self.state.dbOnline = false;
          }
        })
        .then(function () {
          return self.loadLevels();
        })
        .then(function () {
          self.state.booted = true;
          self.updateAccountUI();
          self.rebuildLevelCards();
          if (self.state.user) {
            self.refreshStats(true);
          }
          if (!self.state.dbOnline) {
            I.toast('Сервер базы данных недоступен: доступен гостевой режим. Запустите PostgreSQL и обновите страницу.', 'error', 6000);
          }
        });
    },

    loadGuestData: function () {
      try {
        var raw = root.localStorage.getItem(GUEST_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            this.state.local.unlocked = Math.max(1, Math.min(TOTAL_LEVELS, Number(parsed.unlocked) || 1));
            this.state.local.best = parsed.best && typeof parsed.best === 'object' ? parsed.best : {};
            this.state.local.completed = parsed.completed && typeof parsed.completed === 'object' ? parsed.completed : {};
          }
        }
      } catch (e) {
        /* ignore */
      }
    },

    saveGuestData: function () {
      try {
        root.localStorage.setItem(GUEST_KEY, JSON.stringify(this.state.local));
      } catch (e) {
        /* ignore */
      }
    },

    // ------------------------------------------------------------------
    //  Фон: снежинки
    // ------------------------------------------------------------------
    bindSnowBackground: function () {
      var canvas = $('snow-layer');
      if (!canvas) return;
      var ctx = canvas.getContext('2d');
      var flakes = [];
      var w = 0;
      var h = 0;
      var dpr = 1;

      function resize() {
        w = root.innerWidth;
        h = root.innerHeight;
        dpr = Math.min(1.5, root.devicePixelRatio || 1);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        var count = Math.max(28, Math.min(90, Math.round((w * h) / 26000)));
        flakes = [];
        for (var i = 0; i < count; i++) {
          flakes.push({
            x: Math.random() * w,
            y: Math.random() * h,
            r: 0.7 + Math.random() * 1.9,
            vy: 9 + Math.random() * 22,
            vx: -4 + Math.random() * 14,
            ph: Math.random() * 6.28,
            a: 0.12 + Math.random() * 0.3,
            big: Math.random() > 0.82,
          });
        }
      }

      var last = 0;
      function frame(now) {
        var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
        last = now;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        for (var i = 0; i < flakes.length; i++) {
          var f = flakes[i];
          f.y += f.vy * dt;
          f.x += (f.vx + Math.sin(now / 1400 + f.ph) * 9) * dt;
          if (f.y > h + 6) {
            f.y = -6;
            f.x = Math.random() * w;
          }
          if (f.x < -8) f.x = w + 6;
          if (f.x > w + 8) f.x = -6;
          ctx.globalAlpha = f.a;
          ctx.fillStyle = '#e9ecdf';
          if (f.big) {
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(233,236,223,0.55)';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(f.x - f.r * 1.9, f.y);
            ctx.lineTo(f.x + f.r * 1.9, f.y);
            ctx.moveTo(f.x, f.y - f.r * 1.9);
            ctx.lineTo(f.x, f.y + f.r * 1.9);
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.globalAlpha = 1;
        root.requestAnimationFrame(frame);
      }

      resize();
      root.addEventListener('resize', resize);
      root.requestAnimationFrame(frame);
    },

    bindFirstGesture: function () {
      var unlock = function () {
        if (Sound.settings.music && Sound.settings.volume > 0) Sound.startMusic();
        root.removeEventListener('pointerdown', unlock);
        root.removeEventListener('keydown', unlock);
      };
      root.addEventListener('pointerdown', unlock);
      root.addEventListener('keydown', unlock);
    },

    // ------------------------------------------------------------------
    //  Звук
    // ------------------------------------------------------------------
    bindSoundControls: function () {
      var sfx = $('opt-sfx');
      var music = $('opt-music');
      var volume = $('opt-volume');
      if (sfx) {
        sfx.addEventListener('change', function () {
          Sound.update({ sfx: sfx.checked });
          if (sfx.checked) Sound.play('click');
        });
      }
      if (music) {
        music.addEventListener('change', function () {
          Sound.update({ music: music.checked });
        });
      }
      if (volume) {
        volume.addEventListener('input', function () {
          Sound.update({ volume: Number(volume.value) / 100 });
        });
        volume.addEventListener('change', function () {
          Sound.play('click');
        });
      }
    },

    // ------------------------------------------------------------------
    //  Навигация по экранам
    // ------------------------------------------------------------------
    bindNavigation: function () {
      var self = this;
      var nodes = document.querySelectorAll('[data-nav]');
      Array.prototype.forEach.call(nodes, function (btn) {
        btn.addEventListener('click', function () {
          var target = btn.getAttribute('data-nav');
          Sound.play('click');
          self.showScreen(target);
        });
      });

      var startBtn = $('btn-start');
      if (startBtn) {
        startBtn.addEventListener('click', function () {
          Sound.play('click');
          self.playLevel(self.getContinueLevel());
        });
      }
    },

    showScreen: function (name) {
      if (name === 'game' && !this.state.game) return;
      var screens = document.querySelectorAll('.screen');
      Array.prototype.forEach.call(screens, function (sec) {
        sec.classList.toggle('is-active', sec.getAttribute('data-screen') === name);
      });
      var self = this;
      Array.prototype.forEach.call(document.querySelectorAll('.navlink[data-nav]'), function (link) {
        link.classList.toggle('is-active', link.getAttribute('data-nav') === name);
      });
      document.body.classList.toggle('is-playing', name === 'game');

      var prev = this.state.currentScreen;
      this.state.currentScreen = name;

      if (name !== 'game' && this.state.game && this.state.game.state !== 'idle') {
        this.state.game.stop();
      }

      if (name === 'menu') {
        this.updateAccountUI();
        root.scrollTo({ top: 0, behavior: prev === 'game' ? 'auto' : 'smooth' });
      } else if (name === 'levels') {
        this.rebuildLevelCards();
        root.scrollTo({ top: 0, behavior: 'auto' });
      } else if (name === 'rules') {
        I.drawLegendIcons();
        root.scrollTo({ top: 0, behavior: 'auto' });
      } else if (name === 'records') {
        root.scrollTo({ top: 0, behavior: 'auto' });
        this.refreshLeaderboard();
        if (this.state.recordsTab === 'stats') {
          if (this.state.user) this.refreshStats(false);
          else I.renderGuestStats();
        }
      } else if (name === 'game') {
        root.scrollTo({ top: 0, behavior: 'auto' });
      }
      // Перерисовываем превью после переключения (размеры становятся известны)
      if (name === 'levels') {
        root.requestAnimationFrame(function () {
          I.refreshLevelPreviews();
        });
      }
      void self;
    },

    // ------------------------------------------------------------------
    //  Уровни
    // ------------------------------------------------------------------
    getUnlockedLevel: function () {
      if (this.state.user) return this.state.progress.unlocked_level || 1;
      return this.state.local.unlocked || 1;
    },

    bestForLevel: function (id) {
      if (this.state.user) return this.state.bestByLevel[id] || 0;
      return Number(this.state.local.best[id]) || 0;
    },

    isLevelCompleted: function (id) {
      if (this.state.user) {
        var stats = this.state.statsCache;
        if (stats && stats.levels) {
          var found = stats.levels.filter(function (l) {
            return Number(l.level_id) === Number(id);
          })[0];
          return Boolean(found && found.completed);
        }
        return false;
      }
      return Boolean(this.state.local.completed[id]);
    },

    getContinueLevel: function () {
      var unlocked = this.getUnlockedLevel();
      for (var id = 1; id <= unlocked; id++) {
        if (!this.isLevelCompleted(id)) return id;
      }
      return Math.max(1, unlocked);
    },

    loadLevels: function () {
      var self = this;
      return Api.levels()
        .then(function (data) {
          self.state.dbOnline = true;
          var map = {};
          (data.levels || []).forEach(function (l) {
            map[l.id] = l;
          });
          self.state.serverLevels = map;
          if (self.state.user && data.unlocked_level) {
            self.state.progress.unlocked_level = data.unlocked_level;
          }
        })
        .catch(function (err) {
          if (err && (err.code === 'DB_UNAVAILABLE' || err.code === 'NETWORK')) self.state.dbOnline = false;
        })
        .then(function () {
          self.rebuildLevelCards();
          self.updateAccountUI();
        });
    },

    rebuildLevelCards: function () {
      var self = this;
      var unlocked = this.getUnlockedLevel();
      var cards = Levels.LEVELS.map(function (meta) {
        var s = self.state.serverLevels[meta.id] || {};
        return {
          id: meta.id,
          name: s.name || meta.name,
          difficulty: s.difficulty || meta.difficulty,
          difficultyKey: meta.difficultyKey,
          description: meta.description,
          giftsRequired: s.gifts_required || meta.giftsRequired,
          bagCapacity: s.bag_capacity || meta.bagCapacity,
          elfCount: meta.elfCount,
          timeLimit: s.time_limit !== undefined ? s.time_limit : meta.timeLimit,
          unlocked: meta.id <= unlocked,
          bestScore: self.bestForLevel(meta.id),
        };
      });
      this.state.cards = cards;
      I.renderLevels(cards);
      if (this.state.currentScreen === 'levels') {
        root.requestAnimationFrame(function () {
          I.refreshLevelPreviews();
        });
      }
    },

    bindLevelsGrid: function () {
      var self = this;
      var grid = $('levels-grid');
      if (!grid) return;
      grid.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('[data-play-level]') : null;
        if (!btn || btn.disabled) return;
        var id = Number(btn.getAttribute('data-play-level'));
        Sound.play('click');
        self.playLevel(id);
      });
    },

    // ------------------------------------------------------------------
    //  Запуск уровня
    // ------------------------------------------------------------------
    playLevel: function (levelId) {
      var self = this;
      levelId = Number(levelId);
      if (!Levels.getLevelMeta(levelId)) return;
      if (this.state.pendingLevel) return;
      if (levelId > this.getUnlockedLevel()) {
        I.toast('Уровень закрыт. Сначала пройдите предыдущий.', 'error');
        return;
      }

      this.state.pendingLevel = levelId;
      this.showScreen('game');

      if (this.state.user && this.state.dbOnline) {
        Api.startRun(levelId)
          .then(function (res) {
            self.state.pendingLevel = null;
            self.launchLevel(levelId, res && res.run_token);
          })
          .catch(function (err) {
            self.state.pendingLevel = null;
            if (err && err.code === 'LEVEL_LOCKED') {
              I.toast(err.message, 'error');
              self.showScreen('levels');
              return;
            }
            if (err && (err.code === 'DB_UNAVAILABLE' || err.code === 'NETWORK')) {
              self.state.dbOnline = false;
              I.toast('Нет связи с сервером: уровень запущен без сохранения результата.', 'error', 4000);
              self.launchLevel(levelId, null);
              return;
            }
            I.toast((err && err.message) || 'Не удалось начать уровень', 'error');
            self.showScreen('levels');
          });
      } else {
        this.state.pendingLevel = null;
        this.launchLevel(levelId, null);
      }
    },

    launchLevel: function (levelId, runToken) {
      var self = this;
      var game = this.state.game;
      var meta = Levels.getLevelMeta(levelId);
      var s = this.state.serverLevels[levelId] || {};
      var levelInfo = {
        name: s.name || meta.name,
        difficulty: s.difficulty || meta.difficulty,
        giftsRequired: s.gifts_required || meta.giftsRequired,
        timeLimit: s.time_limit !== undefined ? s.time_limit : meta.timeLimit,
      };
      // Небольшая задержка нужна, чтобы экран игры успел получить размеры в вёрстке
      root.setTimeout(function () {
        game.resize();
        game.startLevel(levelId, { runToken: runToken || null, meta: levelInfo });
        Sound.startMusic();
      }, 30);
      void self;
    },

    pauseGame: function () {
      if (!this.state.game) return;
      if (this.state.game.pause()) Sound.play('click');
    },

    resumeGame: function () {
      if (!this.state.game) return;
      if (this.state.game.resume()) Sound.play('click');
    },

    restartLevel: function () {
      var game = this.state.game;
      if (!game || !game.levelId) return;
      Sound.play('click');
      this.playLevel(game.levelId);
    },

    nextLevel: function () {
      var game = this.state.game;
      var result = game && game.lastResult;
      if (!result) {
        this.showScreen('levels');
        return;
      }
      var next = result.levelId + 1;
      if (next > TOTAL_LEVELS) {
        this.quitToMenu();
        return;
      }
      Sound.play('click');
      if (next <= this.getUnlockedLevel()) this.playLevel(next);
      else I.toast('Следующий уровень откроется после сохранения результата на сервере.', 'error');
    },

    quitToMenu: function () {
      var game = this.state.game;
      if (game) game.stop();
      Sound.play('click');
      this.showScreen('menu');
      this.loadLevels();
    },

    // ------------------------------------------------------------------
    //  Сохранение результата
    // ------------------------------------------------------------------
    saveResult: function (result) {
      var self = this;

      // Гость: сохраняем прогресс локально в браузере
      if (!this.state.user) {
        var local = this.state.local;
        var prevBest = Number(local.best[result.levelId]) || 0;
        if (result.score > prevBest) local.best[result.levelId] = result.score;
        if (result.completed) {
          local.completed[result.levelId] = true;
          local.unlocked = Math.max(local.unlocked || 1, Math.min(TOTAL_LEVELS, result.levelId + 1));
        }
        this.saveGuestData();
        this.rebuildLevelCards();
        this.updateAccountUI();
        return Promise.resolve({ guest: true });
      }

      if (!result.runToken) {
        return Promise.resolve({ error: 'забег не был зарегистрирован на сервере — начните уровень заново' });
      }

      var payload = {
        run_token: result.runToken,
        level_id: result.levelId,
        completed: result.completed,
        common: result.common,
        gold: result.gold,
        rare: result.rare,
        gifts_collected: result.gifts,
        detections: result.detections,
        captures: result.captures,
        completion_time: result.completion_time,
        score: result.score,
      };

      return Api.submitResult(payload).then(
        function (data) {
          self.state.dbOnline = true;
          if (data.progress) self.state.progress = data.progress;
          var prevBest = Number(self.state.bestByLevel[result.levelId]) || 0;
          var newScore = data.result ? Number(data.result.score) : result.score;
          if (newScore > prevBest) self.state.bestByLevel[result.levelId] = newScore;
          self.state.statsCache = null;
          self.rebuildLevelCards();
          self.updateAccountUI();
          return { data: data };
        },
        function (err) {
          if (err && (err.code === 'DB_UNAVAILABLE' || err.code === 'NETWORK')) self.state.dbOnline = false;
          return { error: (err && err.message) || 'ошибка сервера' };
        }
      );
    },

    // ------------------------------------------------------------------
    //  Рекорды и статистика
    // ------------------------------------------------------------------
    bindRecords: function () {
      var self = this;
      var tabs = document.querySelectorAll('.tab[data-tab]');
      Array.prototype.forEach.call(tabs, function (tab) {
        tab.addEventListener('click', function () {
          var name = tab.getAttribute('data-tab');
          self.state.recordsTab = name;
          Array.prototype.forEach.call(tabs, function (t) {
            var active = t === tab;
            t.classList.toggle('is-active', active);
            t.setAttribute('aria-selected', active ? 'true' : 'false');
          });
          var lb = $('tab-leaderboard');
          var st = $('tab-stats');
          if (lb) lb.hidden = name !== 'leaderboard';
          if (st) st.hidden = name !== 'stats';
          Sound.play('click');
          if (name === 'leaderboard') {
            self.refreshLeaderboard();
          } else if (self.state.user) {
            self.refreshStats(false);
          } else {
            I.renderGuestStats();
          }
        });
      });

      var refreshBtn = $('btn-refresh-leaderboard');
      if (refreshBtn) {
        refreshBtn.addEventListener('click', function () {
          Sound.play('click');
          self.refreshLeaderboard();
        });
      }
    },

    refreshLeaderboard: function () {
      var self = this;
      return Api.leaderboard(50)
        .then(function (data) {
          self.state.dbOnline = true;
          I.renderLeaderboard(data.leaderboard || [], self.state.user ? self.state.user.id : null);
        })
        .catch(function (err) {
          if (err && (err.code === 'DB_UNAVAILABLE' || err.code === 'NETWORK')) self.state.dbOnline = false;
          I.renderLeaderboard(null, null, {
            message:
              err && (err.code === 'DB_UNAVAILABLE' || err.code === 'NETWORK')
                ? 'Таблица рекордов временно недоступна: нет связи с сервером или базой данных.'
                : 'Не удалось загрузить рекорды: ' + ((err && err.message) || 'неизвестная ошибка'),
          });
        });
    },

    refreshStats: function (silent) {
      var self = this;
      if (!this.state.user) {
        I.renderGuestStats();
        return Promise.resolve();
      }
      return Api.stats()
        .then(function (data) {
          self.state.dbOnline = true;
          self.state.statsCache = data;
          if (data.progress) self.state.progress = data.progress;
          (data.levels || []).forEach(function (l) {
            var prev = Number(self.state.bestByLevel[l.level_id]) || 0;
            if (Number(l.best_score) > prev) self.state.bestByLevel[l.level_id] = Number(l.best_score);
          });
          I.renderStats(data);
          self.rebuildLevelCards();
          self.updateAccountUI();
        })
        .catch(function (err) {
          if (!silent) I.toast('Не удалось загрузить статистику: ' + ((err && err.message) || 'ошибка'), 'error');
        });
    },

    // ------------------------------------------------------------------
    //  Аккаунт
    // ------------------------------------------------------------------
    bindAuth: function () {
      var self = this;

      var openBtn = $('btn-open-auth');
      if (openBtn) {
        openBtn.addEventListener('click', function () {
          Sound.play('click');
          self.openAuth('login');
        });
      }

      var logoutBtn = $('btn-logout');
      if (logoutBtn) {
        logoutBtn.addEventListener('click', function () {
          self.logout();
        });
      }

      // Кнопки «Войти» / «Создать аккаунт» в статистике гостя и других местах
      document.addEventListener('click', function (e) {
        var opener = e.target.closest ? e.target.closest('[data-auth-open]') : null;
        if (opener) {
          Sound.play('click');
          self.openAuth(opener.getAttribute('data-auth-open') || 'login');
        }
        var closer = e.target.closest ? e.target.closest('[data-close="auth"]') : null;
        if (closer) self.closeAuth();
      });

      var authTabs = document.querySelectorAll('.tab[data-auth-tab]');
      Array.prototype.forEach.call(authTabs, function (tab) {
        tab.addEventListener('click', function () {
          self.setAuthTab(tab.getAttribute('data-auth-tab'));
        });
      });

      var form = $('auth-form');
      if (form) {
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          self.submitAuth();
        });
      }

      var guestBtn = $('auth-guest');
      if (guestBtn) {
        guestBtn.addEventListener('click', function () {
          self.closeAuth();
          if (self.state.currentScreen === 'records') {
            self.state.recordsTab = 'leaderboard';
            var tab = document.querySelector('.tab[data-tab="leaderboard"]');
            if (tab) tab.click();
          }
        });
      }

      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          var modal = $('modal-auth');
          if (modal && !modal.hidden) self.closeAuth();
        }
      });
    },

    openAuth: function (mode) {
      var modal = $('modal-auth');
      if (!modal) return;
      this.setAuthTab(mode === 'register' ? 'register' : 'login');
      var err = $('auth-error');
      if (err) err.hidden = true;
      var form = $('auth-form');
      if (form) form.reset();
      modal.hidden = false;
      var usernameInput = $('auth-username');
      if (usernameInput) {
        setTimeout(function () {
          try {
            usernameInput.focus();
          } catch (e) {
            /* ignore */
          }
        }, 60);
      }
    },

    closeAuth: function () {
      var modal = $('modal-auth');
      if (modal) modal.hidden = true;
    },

    setAuthTab: function (mode) {
      this.state.authMode = mode === 'register' ? 'register' : 'login';
      var isRegister = this.state.authMode === 'register';
      var tabs = document.querySelectorAll('.tab[data-auth-tab]');
      Array.prototype.forEach.call(tabs, function (t) {
        var active = t.getAttribute('data-auth-tab') === this.state.authMode;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
      }, this);
      I.escapeHtml('');
      var title = $('auth-title');
      var sub = $('auth-sub');
      var submit = $('auth-submit');
      var pwd2Wrap = $('auth-password2-wrap');
      var pwd = $('auth-password');
      if (title) title.textContent = isRegister ? 'Создайте аккаунт' : 'С возвращением!';
      if (sub) {
        sub.textContent = isRegister
          ? 'Имя игрока и пароль — и все результаты будут сохраняться на сервере и попадать в таблицу рекордов.'
          : 'Войдите, чтобы результаты сохранялись в базе данных и попадали в таблицу рекордов.';
      }
      if (submit) submit.textContent = isRegister ? 'Зарегистрироваться' : 'Войти';
      if (pwd2Wrap) pwd2Wrap.hidden = !isRegister;
      if (pwd) {
        pwd.setAttribute('autocomplete', isRegister ? 'new-password' : 'current-password');
        pwd.placeholder = isRegister ? 'Придумайте пароль от 6 символов' : 'Ваш пароль';
      }
      var err = $('auth-error');
      if (err) err.hidden = true;
    },

    showAuthError: function (message) {
      var err = $('auth-error');
      if (!err) return;
      err.textContent = message;
      err.hidden = false;
    },

    submitAuth: function () {
      var self = this;
      if (this.state.authBusy) return;

      var username = ($('auth-username') ? $('auth-username').value : '').trim();
      var password = $('auth-password') ? $('auth-password').value : '';
      var password2 = $('auth-password2') ? $('auth-password2').value : '';
      var isRegister = this.state.authMode === 'register';

      if (!/^[\p{L}\p{N}_-]{3,24}$/u.test(username)) {
        this.showAuthError('Имя игрока: от 3 до 24 символов — буквы, цифры, дефис или подчёркивание, без пробелов.');
        return;
      }
      if (password.length < 6 || password.length > 72) {
        this.showAuthError('Пароль должен содержать от 6 до 72 символов.');
        return;
      }
      if (isRegister && password !== password2) {
        this.showAuthError('Пароли не совпадают. Введите пароль ещё раз.');
        return;
      }

      var submit = $('auth-submit');
      var errBox = $('auth-error');
      if (errBox) errBox.hidden = true;
      this.state.authBusy = true;
      if (submit) {
        submit.disabled = true;
        submit.innerHTML = '<span class="btn__spinner" aria-hidden="true"></span><span>' + (isRegister ? 'Создаём аккаунт…' : 'Входим…') + '</span>';
      }

      var request = isRegister ? Api.register(username, password) : Api.login(username, password);

      request
        .then(function (data) {
          self.state.user = data.user;
          self.state.progress = data.progress || { unlocked_level: 1, total_score: 0 };
          self.state.statsCache = null;
          self.state.bestByLevel = {};
          self.closeAuth();
          I.toast('Добро пожаловать, ' + data.user.username + '! Результаты теперь сохраняются на сервере.', 'success');
          return self.loadLevels().then(function () {
            return self.refreshStats(true);
          });
        })
        .then(function () {
          if (self.state.currentScreen === 'records') {
            self.refreshLeaderboard();
          }
        })
        .catch(function (err) {
          self.showAuthError((err && err.message) || 'Не удалось выполнить вход. Попробуйте ещё раз.');
        })
        .then(function () {
          self.state.authBusy = false;
          if (submit) {
            submit.disabled = false;
            submit.textContent = isRegister ? 'Зарегистрироваться' : 'Войти';
          }
        });
    },

    logout: function () {
      var self = this;
      Api.logout()
        .then(function () {
          self.state.user = null;
          self.state.progress = { unlocked_level: 1, total_score: 0 };
          self.state.statsCache = null;
          self.state.bestByLevel = {};
          Sound.play('click');
          I.toast('Вы вышли из аккаунта. Играете как гость — прогресс сохраняется в этом браузере.', '', 3600);
          I.renderGuestStats();
          self.loadLevels().then(function () {
            if (self.state.currentScreen === 'records') self.refreshLeaderboard();
            if (self.state.currentScreen === 'game') self.quitToMenu();
          });
        })
        .catch(function (err) {
          I.toast('Не удалось завершить сессию: ' + ((err && err.message) || 'ошибка сервера') + '. Повторите выход.', 'error', 5000);
        });
    },

    // ------------------------------------------------------------------
    //  Отображение аккаунта и подсказок
    // ------------------------------------------------------------------
    updateAccountUI: function () {
      var user = this.state.user;
      var guest = $('account-guest');
      var box = $('account-user');
      var name = $('account-name');
      var avatar = $('account-avatar');
      if (guest) guest.hidden = Boolean(user);
      if (box) box.hidden = !user;
      if (user) {
        if (name) name.textContent = user.username;
        if (avatar) avatar.textContent = (user.username || 'Г').trim().charAt(0).toUpperCase() || 'Г';
      }

      var unlocked = this.getUnlockedLevel();
      var meta = Levels.getLevelMeta(unlocked) || Levels.LEVELS[0];
      var serverMeta = this.state.serverLevels[unlocked] || {};
      var hint = $('menu-hint');
      if (hint) {
        hint.textContent =
          'Продолжить: уровень ' +
          unlocked +
          ' — «' +
          (serverMeta.name || meta.name) +
          '»' +
          (user ? '' : ' · гостевой режим');
      }

      var noteText = $('levels-note-text');
      if (noteText) {
        if (!this.state.dbOnline) {
          noteText.textContent = 'Сервер базы данных недоступен: открыт только гостевой режим, прогресс хранится в этом браузере.';
        } else if (user) {
          noteText.textContent =
            'Вы вошли как ' +
            user.username +
            '. Открыто уровней: ' +
            unlocked +
            ' из ' +
            TOTAL_LEVELS +
            '. Результаты сохраняются в базе данных и попадают в таблицу рекордов.';
        } else {
          noteText.textContent =
            'Гостевой режим: прогресс хранится только в этом браузере. Войдите в аккаунт, чтобы результаты сохранялись в базе данных и попадали в таблицу рекордов.';
        }
      }
    },
  };

  root.App = App;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      App.init();
    });
  } else {
    App.init();
  }
})(typeof self !== 'undefined' ? self : this);
