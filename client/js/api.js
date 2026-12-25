/* ==========================================================================
   «Гринч крадёт Новый год» — обёртка над REST API (fetch + JSON)
   ========================================================================== */
(function (root) {
  'use strict';

  var BASE = '/api';

  function apiError(message, status, code, data) {
    var err = new Error(message);
    err.status = status;
    err.code = code || null;
    err.data = data || null;
    return err;
  }

  /**
   * @param {string} path — путь относительно /api (например, '/levels')
   * @param {object} [options] — { method, body }
   * @returns {Promise<any>}
   */
  function rawRequest(path, options) {
    options = options || {};
    var opts = {
      method: options.method || 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    };
    if (options.body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(options.body);
    }

    return fetch(BASE + path, opts).then(
      function (res) {
        return res.text().then(function (text) {
          var data = null;
          if (text) {
            try {
              data = JSON.parse(text);
            } catch (e) {
              data = null;
            }
          }
          if (!res.ok) {
            var msg = (data && data.error) || 'Ошибка сервера (' + res.status + ')';
            throw apiError(msg, res.status, data && data.code, data);
          }
          return data;
        });
      },
      function () {
        throw apiError('Нет связи с сервером. Проверьте, что приложение запущено командой npm start.', 0, 'NETWORK', null);
      }
    );
  }

  // One refresh per tab; Web Locks additionally serialize refresh/login/logout across tabs.
  var refreshing = null;
  function locked(fn) {
    var locks = root.navigator && root.navigator.locks;
    return locks ? locks.request('grinch-auth-session', fn) : Promise.resolve().then(fn);
  }
  function sessionEnded() {
    if (typeof root.dispatchEvent === 'function' && typeof root.Event === 'function') {
      root.dispatchEvent(new root.Event('grinch-session-ended'));
    }
  }
  function refreshOnce() {
    if (!refreshing) {
      refreshing = locked(function () {
        // Another tab may already have refreshed the cookies while we waited.
        return rawRequest('/auth/me').then(function (data) {
          if (!data || !data.user) { sessionEnded(); return false; }
          return true;
        }, function (err) {
          if (err.code !== 'ACCESS_REQUIRED') throw err;
          return rawRequest('/auth/refresh', { method: 'POST', body: {} }).then(function () {
            return true;
          }, function (refreshError) {
            if (refreshError.status !== 401) throw refreshError;
            sessionEnded();
            return false;
          });
        });
      }).finally(function () { refreshing = null; });
    }
    return refreshing;
  }
  function request(path, options) {
    return rawRequest(path, options).catch(function (err) {
      if (err.code === 'ACCESS_REQUIRED') {
        // ACCESS_REQUIRED is emitted before any route handler, so retrying is safe.
        return refreshOnce().then(function () {
          return rawRequest(path, options);
        }).catch(function (retryError) {
          if (retryError.code === 'NO_AUTH') sessionEnded();
          throw retryError;
        });
      }
      if (err.code === 'NO_AUTH') sessionEnded();
      throw err;
    });
  }
  function authAction(path, body) {
    return locked(function () { return rawRequest(path, { method: 'POST', body: body }); });
  }

  var Api = {
    register: function (username, password) {
      return authAction('/auth/register', { username: username, password: password });
    },
    login: function (username, password) {
      return authAction('/auth/login', { username: username, password: password });
    },
    logout: function () {
      return authAction('/auth/logout', {});
    },
    me: function () {
      return request('/auth/me');
    },
    levels: function () {
      return request('/levels');
    },
    progress: function () {
      return request('/progress');
    },
    startRun: function (levelId) {
      return request('/results/start', { method: 'POST', body: { level_id: levelId } });
    },
    submitResult: function (payload) {
      return request('/results', { method: 'POST', body: payload });
    },
    stats: function () {
      return request('/stats');
    },
    leaderboard: function (limit) {
      return request('/leaderboard?limit=' + encodeURIComponent(limit || 50));
    },
    health: function () {
      return request('/health');
    },
  };

  root.Api = Api;
})(typeof self !== 'undefined' ? self : this);
