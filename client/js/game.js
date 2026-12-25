/* ==========================================================================
   «Гринч крадёт Новый год» — игровой движок: цикл, камера, коллизии, правила,
   отрисовка мира на HTML5 Canvas
   ========================================================================== */
(function (root) {
  'use strict';

  var Levels = root.Levels;
  var TILE = Levels.TILE;
  var clamp = Levels.clamp;
  var hash2 = Levels.hash2;
  var TYPES = Levels.GIFT_TYPES;
  var SCORING = Levels.SCORING;

  var GIFT_PALETTE = [
    { box: '#8f3340', boxDark: '#6f2430', ribbon: '#e9e2cf' },
    { box: '#2f6a4b', boxDark: '#225139', ribbon: '#efd7db' },
    { box: '#c7bda3', boxDark: '#a59b82', ribbon: '#8f3340' },
    { box: '#2d5c66', boxDark: '#20464e', ribbon: '#e9e2cf' },
  ];

  function roundRect(ctx, x, y, w, h, r) {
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

  function makeRng(seed) {
    var s = (seed * 2654435761) >>> 0 || 1;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // ==========================================================================
  //  Статичные слои мира (пререндер в offscreen-канвасы)
  // ==========================================================================

  function drawFenceTile(g, f) {
    g.save();
    g.translate(f.x + TILE / 2, f.y + TILE / 2);
    if (f.vertical) g.rotate(Math.PI / 2);
    var hasLeft = f.vertical ? f.up : f.left;
    var hasRight = f.vertical ? f.down : f.right;

    // тень
    g.fillStyle = 'rgba(0,0,0,.28)';
    g.fillRect(-TILE / 2, 4, TILE, 9);

    // перекладины
    g.fillStyle = '#5b4634';
    roundRect(g, -TILE / 2, -8, TILE, 4.6, 2);
    g.fill();
    roundRect(g, -TILE / 2, 2.5, TILE, 4.6, 2);
    g.fill();
    // снег на перекладинах
    g.fillStyle = 'rgba(226,228,216,.7)';
    roundRect(g, -TILE / 2, -9.6, TILE, 2.4, 1.2);
    g.fill();

    function post(px) {
      g.fillStyle = 'rgba(0,0,0,.3)';
      roundRect(g, px - 3, -11, 9, 28, 2.5);
      g.fill();
      g.fillStyle = '#6f5540';
      roundRect(g, px - 4.5, -15, 9, 28, 2.5);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,.07)';
      roundRect(g, px - 4.5, -15, 3, 28, 1.5);
      g.fill();
      // снежная шапка на столбике
      g.fillStyle = '#dfe1d4';
      g.beginPath();
      g.ellipse(px, -15.5, 6.6, 3.2, 0, 0, Math.PI * 2);
      g.fill();
    }
    if (!hasLeft) post(-TILE / 2 + 4);
    if (!hasRight) post(TILE / 2 - 4);

    g.restore();
  }

  function drawHouse(g, h) {
    var pad = 3;
    var x = h.x + pad;
    var y = h.y + pad;
    var w = h.w - pad * 2;
    var hh = h.h - pad * 2;

    // тень
    g.fillStyle = 'rgba(0,0,0,.4)';
    roundRect(g, x + 6, y + 9, w, hh, 10);
    g.fill();

    // основа (тёмные стены)
    g.fillStyle = '#241a1a';
    roundRect(g, x, y, w, hh, 9);
    g.fill();

    // крыша
    var rg = g.createLinearGradient(x, y, x + w, y + hh);
    rg.addColorStop(0, '#772635');
    rg.addColorStop(0.5, '#641f2b');
    rg.addColorStop(1, '#42151e');
    g.fillStyle = rg;
    roundRect(g, x, y, w, hh, 9);
    g.fill();

    g.save();
    roundRect(g, x, y, w, hh, 9);
    g.clip();

    // черепица
    g.strokeStyle = 'rgba(0,0,0,.16)';
    g.lineWidth = 1;
    for (var ly = y + 20; ly < y + hh; ly += 13) {
      g.beginPath();
      g.moveTo(x, ly);
      g.lineTo(x + w, ly);
      g.stroke();
    }

    // конёк широких крыш
    if (w >= 110) {
      g.strokeStyle = 'rgba(0,0,0,.24)';
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(x + w / 2, y);
      g.lineTo(x + w / 2, y + hh);
      g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.06)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(x + w / 2 + 2.5, y + 4);
      g.lineTo(x + w / 2 + 2.5, y + hh - 4);
      g.stroke();
    }

    // снежная шапка сверху
    g.fillStyle = 'rgba(228, 230, 218, 0.92)';
    g.beginPath();
    g.moveTo(x, y + 26);
    var segs = Math.max(4, Math.round(w / 24));
    for (var i = 0; i <= segs; i++) {
      var px = x + (w * i) / segs;
      var wave = 25 + Math.sin(i * 1.9 + h.seed * 12) * 6 + (i % 2 === 0 ? 4 : -5);
      g.quadraticCurveTo(px - w / segs / 2, y + wave + 9, px, y + wave);
    }
    g.lineTo(x + w, y);
    g.closePath();
    g.fill();
    // голубоватая тень под снегом
    g.strokeStyle = 'rgba(120,140,140,.35)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x + 4, y + 34);
    g.quadraticCurveTo(x + w / 2, y + 44, x + w - 4, y + 32);
    g.stroke();
    g.restore();

    // труба с дымком-снегом
    var chx = x + w * (h.seed > 0.5 ? 0.7 : 0.26);
    var chy = y + 10;
    g.fillStyle = 'rgba(0,0,0,.25)';
    roundRect(g, chx + 2, chy + 3, 17, 26, 3);
    g.fill();
    g.fillStyle = '#4a2c2b';
    roundRect(g, chx, chy, 17, 26, 3);
    g.fill();
    g.fillStyle = 'rgba(228,230,218,.95)';
    roundRect(g, chx - 3.5, chy - 6, 24, 9, 4.5);
    g.fill();

    // окна (по одному на клетку ширины дома)
    var cols = h.cols;
    for (var ci = 0; ci < cols; ci++) {
      var wx = x + (ci + 0.5) * (w / cols) - 8;
      var wy = y + hh - 27;
      var lit = hash2(h.x / TILE + ci * 3.1, h.y / TILE + 1.7) > 0.28;
      if (lit) {
        g.save();
        g.shadowColor = 'rgba(226,184,110,.8)';
        g.shadowBlur = 13;
        g.fillStyle = '#d9b46a';
        roundRect(g, wx, wy, 16, 13, 3);
        g.fill();
        g.restore();
        g.fillStyle = 'rgba(255,244,214,.35)';
        roundRect(g, wx + 1.5, wy + 1.5, 13, 4.5, 2);
        g.fill();
      } else {
        g.fillStyle = '#241815';
        roundRect(g, wx, wy, 16, 13, 3);
        g.fill();
      }
      // рама
      g.strokeStyle = 'rgba(28,14,12,.7)';
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(wx + 8, wy + 1);
      g.lineTo(wx + 8, wy + 12);
      g.moveTo(wx + 1, wy + 6.5);
      g.lineTo(wx + 15, wy + 6.5);
      g.stroke();
      // подоконник со снегом
      g.fillStyle = 'rgba(233,226,207,.88)';
      roundRect(g, wx - 2.5, wy + 12, 21, 3.6, 2);
      g.fill();
    }

    // сосульки по нижнему краю крыши
    g.fillStyle = 'rgba(206, 218, 214, 0.72)';
    var icicles = cols * 2;
    for (var ic = 0; ic < icicles; ic++) {
      var ix = x + 10 + (ic + 0.5) * ((w - 20) / icicles);
      var ih = 5 + hash2(ic + 1, h.seed * 100 + 3) * 7;
      g.beginPath();
      g.moveTo(ix - 2.6, y + hh - 1);
      g.lineTo(ix + 2.6, y + hh - 1);
      g.lineTo(ix, y + hh + ih);
      g.closePath();
      g.fill();
    }
  }

  function drawConeTier(g, cx, baseY, halfW, height, color, snow) {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(cx, baseY - height);
    g.quadraticCurveTo(cx + halfW * 0.5, baseY - height * 0.42, cx + halfW, baseY);
    g.quadraticCurveTo(cx, baseY + 6, cx - halfW, baseY);
    g.quadraticCurveTo(cx - halfW * 0.5, baseY - height * 0.42, cx, baseY - height);
    g.closePath();
    g.fill();

    // блик слева
    g.fillStyle = 'rgba(255,255,255,.055)';
    g.beginPath();
    g.moveTo(cx, baseY - height);
    g.quadraticCurveTo(cx - halfW * 0.25, baseY - height * 0.45, cx - halfW * 0.7, baseY);
    g.quadraticCurveTo(cx - halfW * 0.3, baseY - height * 0.3, cx, baseY - height);
    g.closePath();
    g.fill();

    if (snow) {
      // снег лежит на верхушке яруса
      g.fillStyle = 'rgba(222, 226, 214, 0.88)';
      g.beginPath();
      g.moveTo(cx, baseY - height - 1);
      g.quadraticCurveTo(cx + halfW * 0.34, baseY - height * 0.5, cx + halfW * 0.72, baseY - height * 0.06);
      g.quadraticCurveTo(cx + halfW * 0.4, baseY - height * 0.12, cx + halfW * 0.18, baseY - height * 0.3);
      g.quadraticCurveTo(cx + halfW * 0.05, baseY - height * 0.32, cx - halfW * 0.08, baseY - height * 0.46);
      g.quadraticCurveTo(cx - halfW * 0.2, baseY - height * 0.52, cx - halfW * 0.32, baseY - height * 0.4);
      g.quadraticCurveTo(cx - halfW * 0.16, baseY - height * 0.68, cx, baseY - height - 1);
      g.closePath();
      g.fill();
    }
  }

  function drawTree(g, t) {
    var scale = 0.92 + t.seed * 0.16;
    g.save();
    g.translate(t.x, t.y);

    // тень
    g.fillStyle = 'rgba(0,0,0,.32)';
    g.beginPath();
    g.ellipse(4, 14, 24 * scale, 9 * scale, 0, 0, Math.PI * 2);
    g.fill();

    // ствол
    g.fillStyle = '#4a3524';
    roundRect(g, -4.5, 4, 9, 12, 2);
    g.fill();

    // ярусы
    drawConeTier(g, 0, 16, 23 * scale, 24 * scale, '#173d2c', false);
    drawConeTier(g, 0, 2, 18.5 * scale, 22 * scale, '#1c4833', true);
    drawConeTier(g, 0, -11, 13.5 * scale, 21 * scale, '#22523a', true);
    drawConeTier(g, 0, -22, 8 * scale, 15 * scale, '#28603f', true);

    // игрушки
    var ornaments = [
      [-10, 8, '#b03a4d'],
      [9, 4, '#9d3b47'],
      [-3, -4, '#9d3b47'],
      [6, -14, '#b03a4d'],
    ];
    for (var i = 0; i < ornaments.length; i++) {
      if (hash2(i + t.seed * 17, t.tileX + 0.3) < 0.2) continue;
      var o = ornaments[i];
      g.fillStyle = o[2];
      g.beginPath();
      g.arc(o[0] * scale, o[1] * scale, 2.2, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,.35)';
      g.beginPath();
      g.arc(o[0] * scale - 0.7, o[1] * scale - 0.7, 0.7, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  /** Снеговик-спрайт (assets/images/snowman.png). */
  function drawSnowmanSprite(g, s, img) {
    var height = 46 * (0.95 + s.seed * 0.1);
    var width = height * (img.width / img.height);
    var baseX = s.x;
    var baseY = s.y + 15;

    // тень под нижним комом
    g.fillStyle = 'rgba(0,0,0,.34)';
    g.beginPath();
    g.ellipse(baseX + 2, baseY - 1, width * 0.42, 6, 0, 0, Math.PI * 2);
    g.fill();

    g.drawImage(img, baseX - width / 2, baseY - height, width, height);
  }

  function drawSnowman(g, s) {
    var img = root.Interface && typeof root.Interface.getSprite === 'function' ? root.Interface.getSprite('snowman') : null;
    if (img) {
      drawSnowmanSprite(g, s, img);
      return;
    }
    drawSnowmanFallback(g, s);
  }

  /** Запасной векторный снеговик, если картинка ещё не загрузилась. */
  function drawSnowmanFallback(g, s) {
    g.save();
    g.translate(s.x, s.y);

    g.fillStyle = 'rgba(0,0,0,.32)';
    g.beginPath();
    g.ellipse(3, 12, 16, 7, 0, 0, Math.PI * 2);
    g.fill();

    // палка-рука
    g.strokeStyle = '#5a4634';
    g.lineWidth = 2.2;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-9, -22);
    g.lineTo(-21, -30);
    g.moveTo(-17, -28);
    g.lineTo(-21, -34);
    g.moveTo(9, -22);
    g.lineTo(21, -29);
    g.moveTo(17, -27);
    g.lineTo(21, -34);
    g.stroke();

    var snowGrad = g.createRadialGradient(-4, -10, 2, 0, -8, 24);
    snowGrad.addColorStop(0, '#f0ede1');
    snowGrad.addColorStop(0.6, '#d6d4c7');
    snowGrad.addColorStop(1, '#a9ab9f');

    // нижний ком
    g.fillStyle = snowGrad;
    g.beginPath();
    g.arc(0, -2, 15, 0, Math.PI * 2);
    g.fill();
    // средний
    g.beginPath();
    g.arc(0, -21, 11, 0, Math.PI * 2);
    g.fill();
    // голова
    g.beginPath();
    g.arc(0, -36, 8.5, 0, Math.PI * 2);
    g.fill();

    // пуговицы
    g.fillStyle = '#2b2a25';
    g.beginPath();
    g.arc(0, -18, 1.7, 0, Math.PI * 2);
    g.arc(0, -10, 1.7, 0, Math.PI * 2);
    g.arc(0, -3, 1.7, 0, Math.PI * 2);
    g.fill();

    // шарф
    g.fillStyle = '#8e2c39';
    roundRect(g, -9, -29.5, 18, 4.5, 2);
    g.fill();
    g.save();
    g.translate(6, -27);
    g.rotate(0.18);
    roundRect(g, 0, 0, 5, 12, 2);
    g.fill();
    g.restore();

    // глаза и нос-морковка
    g.fillStyle = '#1c1b17';
    g.beginPath();
    g.arc(-3, -38, 1.5, 0, Math.PI * 2);
    g.arc(3, -38, 1.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#c8733a';
    g.beginPath();
    g.moveTo(0, -35.5);
    g.lineTo(9, -33.5);
    g.lineTo(0, -32.5);
    g.closePath();
    g.fill();
    // улыбка из точек
    g.fillStyle = '#2b2a25';
    for (var k = -2; k <= 2; k++) {
      g.beginPath();
      g.arc(k * 2.6, -31.4 + Math.abs(k) * 0.7, 0.7, 0, Math.PI * 2);
      g.fill();
    }

    // ведро на голове
    g.save();
    g.translate(0, -44);
    g.rotate(-0.12 + s.seed * 0.2);
    g.fillStyle = '#39413b';
    g.beginPath();
    g.moveTo(-6.5, 6);
    g.lineTo(-4.5, -6);
    g.lineTo(4.5, -6);
    g.lineTo(6.5, 6);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(228,230,218,.9)';
    g.beginPath();
    g.ellipse(0, -6, 5.6, 2.2, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();

    g.restore();
  }

  /** Сугробы с кустами (верхний слой: рисуется поверх персонажей, чтобы Гринч «прятался»). */
  function drawCoverTile(g, c) {
    var cx = c.x + TILE / 2;
    var cy = c.y + TILE / 2;
    var rnd = makeRng(Math.floor(c.seed * 100000) + c.tileX * 13 + c.tileY * 7);

    // снежный сугроб
    g.fillStyle = 'rgba(206, 212, 200, 0.32)';
    g.beginPath();
    g.ellipse(cx, cy + 8, 30, 19, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(228, 232, 220, 0.28)';
    g.beginPath();
    g.ellipse(cx - 5, cy + 2, 22, 12, -0.2, 0, Math.PI * 2);
    g.fill();

    // кусты (несколько перекрывающихся «облаков»)
    var blobs = [
      [-11, 4, 13, '#1c4530'],
      [10, 5, 12, '#173d2c'],
      [0, -6, 15, '#215038'],
      [-3, 6, 12, '#24543a'],
    ];
    for (var i = 0; i < blobs.length; i++) {
      var b = blobs[i];
      var bx = cx + b[0] + (rnd() - 0.5) * 4;
      var by = cy + b[1] + (rnd() - 0.5) * 3;
      g.fillStyle = b[3];
      g.beginPath();
      g.arc(bx, by, b[2], 0, Math.PI * 2);
      g.fill();
      // снежная шапка на кусте
      g.fillStyle = 'rgba(226, 231, 218, 0.72)';
      g.beginPath();
      g.ellipse(bx - 2, by - b[2] * 0.62, b[2] * 0.72, b[2] * 0.34, -0.15, 0, Math.PI * 2);
      g.fill();
    }

    // ягоды
    g.fillStyle = '#9d3b47';
    for (var j = 0; j < 4; j++) {
      var ax = cx + (rnd() - 0.5) * 38;
      var ay = cy + (rnd() - 0.5) * 24;
      g.beginPath();
      g.arc(ax, ay, 1.7, 0, Math.PI * 2);
      g.fill();
    }
  }

  function buildGround(world, levelId) {
    var c = document.createElement('canvas');
    c.width = world.worldW;
    c.height = world.worldH;
    var g = c.getContext('2d');
    var w = world.worldW;
    var h = world.worldH;

    var base = g.createLinearGradient(0, 0, w, h);
    base.addColorStop(0, '#2d372f');
    base.addColorStop(0.5, '#273029');
    base.addColorStop(1, '#212822');
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);

    var rnd = makeRng(levelId * 977 + 13);
    var i, x, y, r;

    // большие мягкие пятна снега
    for (i = 0; i < Math.round((w * h) / 26000); i++) {
      x = rnd() * w;
      y = rnd() * h;
      r = 50 + rnd() * 90;
      var light = rnd() > 0.45;
      var gr = g.createRadialGradient(x, y, 4, x, y, r);
      if (light) {
        gr.addColorStop(0, 'rgba(196, 212, 194, 0.07)');
        gr.addColorStop(1, 'rgba(196, 212, 194, 0)');
      } else {
        gr.addColorStop(0, 'rgba(0, 0, 0, 0.14)');
        gr.addColorStop(1, 'rgba(0, 0, 0, 0)');
      }
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }

    // лёгкая сетка «утоптанных» дорожек вдоль улиц
    g.strokeStyle = 'rgba(210, 222, 206, 0.028)';
    g.lineWidth = 22;
    g.lineCap = 'round';
    for (var ty = 0; ty < world.height; ty++) {
      for (var tx = 0; tx < world.width; tx++) {
        if (hash2(tx * 1.3 + levelId, ty * 2.1) < 0.86) continue;
        g.beginPath();
        g.moveTo(tx * TILE + 24, ty * TILE + 24);
        g.lineTo(tx * TILE + 24 + (hash2(tx, ty) - 0.5) * 60, ty * TILE + 24 + (hash2(ty, tx) - 0.5) * 60);
        g.stroke();
      }
    }

    // снежная крупа
    for (i = 0; i < Math.round((w * h) / 1300); i++) {
      x = rnd() * w;
      y = rnd() * h;
      var a = 0.04 + rnd() * 0.12;
      g.fillStyle = 'rgba(232, 238, 224, ' + a.toFixed(3) + ')';
      var sz = rnd() > 0.8 ? 2.2 : 1.3;
      g.fillRect(x, y, sz, sz);
    }

    // редкие «искринки» на снегу
    for (i = 0; i < Math.round((w * h) / 26000); i++) {
      x = rnd() * w;
      y = rnd() * h;
      g.strokeStyle = 'rgba(214, 226, 214, 0.22)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x - 4, y);
      g.lineTo(x + 4, y);
      g.moveTo(x, y - 4);
      g.lineTo(x, y + 4);
      g.stroke();
    }

    return c;
  }

  function buildStatic(world) {
    var c = document.createElement('canvas');
    c.width = world.worldW;
    c.height = world.worldH;
    var g = c.getContext('2d');
    var items = [];
    world.fences.forEach(function (f) {
      items.push({ y: f.y + 30, draw: function () { drawFenceTile(g, f); } });
    });
    world.houses.forEach(function (h) {
      items.push({ y: h.y + h.h - 6, draw: function () { drawHouse(g, h); } });
    });
    world.trees.forEach(function (t) {
      items.push({ y: t.y + 16, draw: function () { drawTree(g, t); } });
    });
    world.snowmen.forEach(function (s) {
      items.push({ y: s.y + 13, draw: function () { drawSnowman(g, s); } });
    });
    items.sort(function (a, b) {
      return a.y - b.y;
    });
    items.forEach(function (it) {
      it.draw();
    });
    return c;
  }

  function buildCover(world) {
    var c = document.createElement('canvas');
    c.width = world.worldW;
    c.height = world.worldH;
    var g = c.getContext('2d');
    world.covers.forEach(function (cv) {
      drawCoverTile(g, cv);
    });
    return c;
  }

  function buildMinimapBase(world) {
    var c = document.createElement('canvas');
    c.width = world.width;
    c.height = world.height;
    var g = c.getContext('2d');
    g.fillStyle = 'rgba(18, 20, 16, 0.9)';
    g.fillRect(0, 0, world.width, world.height);
    for (var ty = 0; ty < world.height; ty++) {
      for (var tx = 0; tx < world.width; tx++) {
        var ch = world.grid[ty].charAt(tx);
        var col = null;
        if (ch === '#') col = '#7a2a36';
        else if (ch === '=') col = '#6f5540';
        else if (ch === 'T') col = '#2b6a4a';
        else if (ch === 'S') col = '#cfd2c6';
        else if (ch === 'B') col = '#3a5c49';
        if (col) {
          g.fillStyle = col;
          g.fillRect(tx, ty, 1, 1);
        }
      }
    }
    // тайник
    g.fillStyle = '#b03a4d';
    g.fillRect(world.stash.tileX, world.stash.tileY, 2, 2);
    return c;
  }

  // ==========================================================================
  //  Динамические объекты
  // ==========================================================================

  function drawGift(ctx, gift, time) {
    var def = TYPES[gift.type];
    var bob = Math.sin(time * 2.1 + gift.phase) * 2;
    var scale = 1 + (gift.pop || 0) * 0.5;
    var size = gift.type === 'common' ? 21 : gift.type === 'gold' ? 24 : 28;
    size *= scale;
    var pal;
    if (gift.type === 'gold') pal = { box: '#b89a5a', boxDark: '#8e7440', ribbon: '#f4ecd6' };
    else if (gift.type === 'rare') pal = { box: '#8e2c39', boxDark: '#6b1d28', ribbon: '#d6b975' };
    else pal = GIFT_PALETTE[gift.variant % GIFT_PALETTE.length];

    var cx = gift.x;
    var cy = gift.y + bob;
    var half = size / 2;

    ctx.save();

    // аура золотых и редких подарков
    if (gift.type !== 'common') {
      var pulse = 0.55 + 0.45 * Math.sin(time * 3 + gift.phase);
      var auraR = size * (1.5 + pulse * 0.35);
      var aura = ctx.createRadialGradient(cx, cy, 2, cx, cy, auraR);
      if (gift.type === 'gold') {
        aura.addColorStop(0, 'rgba(210, 184, 120, ' + (0.28 * pulse + 0.1).toFixed(3) + ')');
        aura.addColorStop(1, 'rgba(210, 184, 120, 0)');
      } else {
        aura.addColorStop(0, 'rgba(214, 110, 108, ' + (0.26 * pulse + 0.1).toFixed(3) + ')');
        aura.addColorStop(1, 'rgba(214, 110, 108, 0)');
      }
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
      ctx.fill();
    }

    // тень
    ctx.fillStyle = 'rgba(0,0,0,.36)';
    ctx.beginPath();
    ctx.ellipse(gift.x, gift.y + half + 2, half * 1.05, half * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    // коробка
    var grad = ctx.createLinearGradient(cx - half, cy - half, cx + half, cy + half);
    grad.addColorStop(0, pal.box);
    grad.addColorStop(1, pal.boxDark);
    ctx.fillStyle = grad;
    roundRect(ctx, cx - half, cy - half, size, size, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.3)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // крышка (светлая полоска сверху)
    ctx.fillStyle = 'rgba(255,255,255,.1)';
    roundRect(ctx, cx - half + 1.5, cy - half + 1.5, size - 3, size * 0.3, 3);
    ctx.fill();

    // лента
    ctx.fillStyle = pal.ribbon;
    ctx.fillRect(cx - size * 0.09, cy - half, size * 0.18, size);
    ctx.fillRect(cx - half, cy - size * 0.09, size, size * 0.18);

    // бант
    var bowY = cy - half - 1.5;
    ctx.strokeStyle = pal.ribbon;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, bowY);
    ctx.quadraticCurveTo(cx - 8, bowY - 9, cx - 2, bowY - 2);
    ctx.moveTo(cx, bowY);
    ctx.quadraticCurveTo(cx + 8, bowY - 9, cx + 2, bowY - 2);
    ctx.stroke();
    ctx.fillStyle = pal.ribbon;
    ctx.beginPath();
    ctx.arc(cx, bowY, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // самоцвет на редком подарке
    if (gift.type === 'rare') {
      ctx.fillStyle = '#f2b5bf';
      ctx.beginPath();
      ctx.arc(cx, cy, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(242, 181, 191, ' + (0.35 + 0.25 * Math.sin(time * 4)).toFixed(3) + ')';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.92 + Math.sin(time * 3 + gift.phase) * 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // искорки
    if (gift.type !== 'common') {
      var sparks = gift.type === 'gold' ? 3 : 2;
      for (var s = 0; s < sparks; s++) {
        var a = time * 1.8 + s * 2.1 + gift.phase;
        var tw = 0.5 + 0.5 * Math.sin(time * 5 + s * 1.9 + gift.phase);
        var sx = cx + Math.cos(a) * (size * 0.95 + 5);
        var sy = cy + Math.sin(a * 1.3) * (size * 0.8 + 3) - 3;
        ctx.strokeStyle = 'rgba(244, 236, 214, ' + (0.35 + 0.55 * tw).toFixed(3) + ')';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(sx - 3, sy);
        ctx.lineTo(sx + 3, sy);
        ctx.moveTo(sx, sy - 3);
        ctx.lineTo(sx, sy + 3);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  /**
   * Гринч на игровом поле. Использует ту же иллюстрацию, что и на главной странице
   * (client/assets/images/grinch.png, вырезка готовится в interface.js).
   * Если картинка ещё не загрузилась, рисуется векторный запасной вариант.
   */
  function drawPlayerSprite(ctx, p, time) {
    var img = root.Interface && typeof root.Interface.getGrinchArt === 'function' ? root.Interface.getGrinchArt() : null;
    if (!img) {
      root.GrinchArt.drawGrinch(ctx, p, time);
      return;
    }

    var phase = p.walkPhase;
    var moving = p.moving && p.stun <= 0;
    var spriteH = 64;
    var spriteW = spriteH * (img.width / img.height);
    var bob = moving ? Math.abs(Math.sin(phase)) * 2.8 : Math.sin(time * 2.2) * 0.9;
    var sway = moving ? Math.sin(phase) * 0.05 : Math.sin(time * 1.6) * 0.014;
    var flip = p.facing === 'left' ? -1 : 1;
    var facingUp = p.facing === 'up';

    var alpha = 1;
    if (p.hidden) alpha = 0.64;
    if (p.invulnerable > 0 && Math.floor(time * 14) % 2 === 0) alpha *= 0.5;

    ctx.save();
    ctx.translate(p.x, p.y);

    // Тень под ногами
    ctx.globalAlpha = alpha * 0.95;
    ctx.fillStyle = 'rgba(0,0,0,.36)';
    ctx.beginPath();
    ctx.ellipse(0, 1, 17, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Мешок за спиной, пока Гринч несёт подарки
    var carrying = p.bag.length > 0;
    var sackR = 8.5 + Math.min(p.bag.length, 8) * 0.85;
    if (carrying && !facingUp) {
      ctx.globalAlpha = alpha;
      root.GrinchArt.drawSack(ctx, -flip * 25, -21 - bob * 0.5, sackR, p.bag);
    }

    // Сам персонаж: покачивается при ходьбе и отражается по горизонтали по направлению движения
    ctx.globalAlpha = alpha;
    ctx.save();
    ctx.translate(0, -bob);
    ctx.rotate(sway * flip);
    ctx.scale(flip, 1);
    ctx.drawImage(img, -spriteW / 2, -spriteH + 1, spriteW, spriteH);
    ctx.restore();

    if (carrying && facingUp) {
      ctx.globalAlpha = alpha;
      root.GrinchArt.drawSack(ctx, 0, -spriteH + 22 - bob * 0.6, sackR, p.bag);
    }

    // Звёздочки над головой при оглушении
    if (p.stun > 0) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#f2b5bf';
      for (var s = 0; s < 3; s++) {
        var a = time * 6 + (s * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 14, -spriteH - 8 + Math.sin(a) * 4, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawStash(ctx, game) {
    var s = game.world.stash;
    var time = game.time;
    var cx = s.cx;
    var cy = s.cy;
    var pulse = 0.5 + 0.5 * Math.sin(time * 2.6);

    ctx.save();

    // зона тайника на снегу
    var glow = ctx.createRadialGradient(cx, cy + 6, 8, cx, cy + 6, s.w * 0.95);
    glow.addColorStop(0, 'rgba(176, 58, 77, ' + (0.22 + pulse * 0.08).toFixed(3) + ')');
    glow.addColorStop(0.65, 'rgba(176, 58, 77, ' + (0.09 + pulse * 0.04).toFixed(3) + ')');
    glow.addColorStop(1, 'rgba(176, 58, 77, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(s.x - 34, s.y - 34, s.w + 68, s.h + 68);

    // пунктирная рамка зоны
    ctx.strokeStyle = 'rgba(210, 86, 106, ' + (0.38 + pulse * 0.25).toFixed(3) + ')';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 6]);
    ctx.lineDashOffset = -time * 12;
    roundRect(ctx, s.x + 2, s.y + 2, s.w - 4, s.h - 4, 14);
    ctx.stroke();
    ctx.setLineDash([]);

    // маленькие подарки, уже сданные в тайник
    var delivered = game.deliveredCount;
    var pile = Math.min(delivered, 8);
    for (var i = 0; i < pile; i++) {
      var ang = (i / 8) * Math.PI * 2 + 0.4;
      var px = cx + Math.cos(ang) * (34 + (i % 2) * 6);
      var py = cy + 16 + Math.sin(ang) * (20 + (i % 2) * 4) * 0.75;
      var pal = GIFT_PALETTE[i % GIFT_PALETTE.length];
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.sin(i * 2.3) * 0.25);
      ctx.fillStyle = 'rgba(0,0,0,.3)';
      ctx.beginPath();
      ctx.ellipse(0, 7, 10, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.box;
      roundRect(ctx, -9, -9, 18, 17, 3);
      ctx.fill();
      ctx.fillStyle = pal.ribbon;
      ctx.fillRect(-2.2, -9, 4.4, 17);
      ctx.fillRect(-9, -2.2, 18, 4.4);
      ctx.restore();
    }

    // большой мешок с добычей
    var bagSample = [];
    for (var b = 0; b < Math.min(delivered, 4); b++) bagSample.push(b % 3 === 0 ? 'gold' : 'common');
    if (delivered >= 8) bagSample[2] = 'rare';
    var r = 25 + Math.min(delivered, 12) * 0.7 + pulse * 0.8;
    ctx.fillStyle = 'rgba(0,0,0,.4)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 26, r * 0.95, r * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    root.GrinchArt.drawSack(ctx, cx, cy + 6, r, bagSample);

    // фонарик на столбике
    var lx = s.x + 8;
    var ly = s.y + s.h - 2;
    ctx.fillStyle = '#5b4634';
    roundRect(ctx, lx - 2.5, ly - 30, 5, 32, 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(176, 58, 77, ' + (0.18 + pulse * 0.12).toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(lx, ly - 34, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e59aa8';
    roundRect(ctx, lx - 5.5, ly - 40, 11, 13, 3);
    ctx.fill();
    ctx.fillStyle = '#5b4634';
    roundRect(ctx, lx - 7.5, ly - 43, 15, 4, 2);
    ctx.fill();

    // табличка «ТАЙНИК»
    var sx = cx - 30;
    var sy = s.y - 12 + Math.sin(time * 1.8) * 1.2;
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    roundRect(ctx, sx + 2, sy + 3, 64, 22, 6);
    ctx.fill();
    ctx.fillStyle = '#2b2418';
    roundRect(ctx, sx, sy, 64, 22, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(176, 58, 77, 0.7)';
    ctx.lineWidth = 1.4;
    roundRect(ctx, sx, sy, 64, 22, 6);
    ctx.stroke();
    ctx.fillStyle = '#efd7db';
    ctx.font = '700 11px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ТАЙНИК', cx, sy + 11.5);

    // Гринч внутри тайника с мешком — мягкое свечение
    if (game.player && game.player.x > s.x - 10 && game.player.x < s.x + s.w + 10 && game.player.y > s.y - 10 && game.player.y < s.y + s.h + 10) {
      ctx.strokeStyle = 'rgba(210, 86, 106, ' + (0.35 + pulse * 0.3).toFixed(3) + ')';
      ctx.lineWidth = 2;
      roundRect(ctx, s.x + 2, s.y + 2, s.w - 4, s.h - 4, 14);
      ctx.stroke();
    }

    ctx.restore();
  }

  // ==========================================================================
  //  Класс игры
  // ==========================================================================
  function Game(canvas, callbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks || {};

    this.state = 'idle'; // idle | countdown | playing | paused | won | lost
    this.running = false;
    this.levelId = null;
    this.levelMeta = null;
    this.world = null;
    this.player = null;
    this.elves = [];
    this.gifts = [];
    this.particles = [];
    this.floatTexts = [];
    this.snowScreen = [];

    this.time = 0;
    this.elapsed = 0;
    this.countdown = 0;
    this.countdownLastShown = null;

    this.deliveredCount = 0;
    this.deliveredPoints = 0;
    this.deliveredByType = { common: 0, gold: 0, rare: 0 };
    this.detections = 0;
    this.captures = 0;
    this.bonus = 0;
    this.lastResult = null;

    this.chaseField = null;
    this.chaseFieldTimer = 0;
    this.chaseFieldTile = '';

    this.depositTimer = 0;
    this.bagHintTimer = 0;
    this.shake = 0;
    this.dashQueued = false;

    this.viewW = 960;
    this.viewH = 600;
    this.dpr = 1;
    this.scale = 1;
    this.cam = { x: 0, y: 0 };

    this.keys = { up: false, down: false, left: false, right: false };
    this.touch = { up: false, down: false, left: false, right: false };

    this._frame = this._frame.bind(this);
    this._bindKeyboard();
    this.resize();
    this._initSnow();
  }

  Game.prototype._bindKeyboard = function () {
    var self = this;
    function isTyping(e) {
      var el = e.target || document.activeElement;
      if (!el) return false;
      var tag = (el.tagName || '').toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
    }
    window.addEventListener('keydown', function (e) {
      if (isTyping(e)) return;
      var handled = true;
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          self.keys.up = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          self.keys.down = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          self.keys.left = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          self.keys.right = true;
          break;
        case 'Space':
          if (self.state === 'playing') self.requestDash();
          break;
        case 'Escape':
        case 'KeyP':
          if (self.callbacks.onPauseKey) self.callbacks.onPauseKey();
          break;
        default:
          handled = false;
      }
      if (handled && self.state !== 'idle') e.preventDefault();
    });
    window.addEventListener('keyup', function (e) {
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          self.keys.up = false;
          break;
        case 'KeyS':
        case 'ArrowDown':
          self.keys.down = false;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          self.keys.left = false;
          break;
        case 'KeyD':
        case 'ArrowRight':
          self.keys.right = false;
          break;
      }
    });
    window.addEventListener('blur', function () {
      self.clearInput();
    });
  };

  Game.prototype.clearInput = function () {
    this.keys.up = this.keys.down = this.keys.left = this.keys.right = false;
    this.touch.up = this.touch.down = this.touch.left = this.touch.right = false;
    this.dashQueued = false;
  };

  Game.prototype.requestDash = function () {
    this.dashQueued = true;
  };

  Game.prototype.setTouchDir = function (dir, pressed) {
    if (dir in this.touch) this.touch[dir] = pressed;
  };

  Game.prototype._initSnow = function () {
    this.snowScreen = [];
    for (var i = 0; i < 46; i++) {
      this.snowScreen.push({
        x: Math.random(),
        y: Math.random(),
        r: 0.8 + Math.random() * 1.9,
        vy: 0.035 + Math.random() * 0.06,
        vx: 0.01 + Math.random() * 0.03,
        ph: Math.random() * 6.28,
        a: 0.18 + Math.random() * 0.35,
      });
    }
  };

  /** Пересчитывает размеры канваса под контейнер и масштаб мира. */
  Game.prototype.resize = function () {
    var rect = this.canvas.getBoundingClientRect();
    var w = Math.max(240, Math.round(rect.width || this.canvas.clientWidth || 960));
    var h = Math.max(200, Math.round(rect.height || this.canvas.clientHeight || 600));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    this.viewW = w;
    this.viewH = h;
    this.dpr = dpr;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    // Масштаб: на десктопе видно ~820×520 мировых пикселей, на узком экране — ~640 по ширине
    this.scale = clamp(Math.min(w / 700, h / 480), 0.42, 1.2);
    if (this.world) this._updateCamera(1, true);
  };

  /**
   * Запуск уровня.
   * @param {number} levelId
   * @param {object} options — { runToken, meta: { name, difficulty, giftsRequired, timeLimit } }
   */
  Game.prototype.startLevel = function (levelId, options) {
    options = options || {};
    var meta = Levels.getLevelMeta(levelId);
    if (!meta) throw new Error('Неизвестный уровень: ' + levelId);

    var info = options.meta || {};
    var world = Levels.parseLevel(meta);

    this.levelId = levelId;
    this.levelMeta = {
      id: levelId,
      name: info.name || meta.name,
      difficulty: info.difficulty || meta.difficulty,
      difficultyKey: meta.difficultyKey,
      giftsRequired: info.giftsRequired || meta.giftsRequired,
      bagCapacity: meta.bagCapacity,
      timeLimit: info.timeLimit !== undefined ? info.timeLimit : meta.timeLimit,
      elfCfg: meta.elf,
      runToken: options.runToken || null,
      description: meta.description,
      tip: meta.tip,
    };

    this.world = world;
    this.groundCanvas = buildGround(world, levelId);
    this.staticCanvas = buildStatic(world);
    this.coverCanvas = buildCover(world);
    this.minimapBase = buildMinimapBase(world);

    this.player = new root.Player(world, { bagCapacity: meta.bagCapacity });
    var self = this;
    this.elves = meta.elves.map(function (route, idx) {
      var elf = new root.Elf(world, route, meta.elf, idx);
      elf.onAlert = null;
      return elf;
    });

    this.gifts = world.gifts.map(function (g, i) {
      return {
        x: g.x,
        y: g.y,
        type: g.type,
        variant: g.variant,
        phase: hash2(i * 1.37 + 0.5, i * 2.71 + levelId) * 6.28,
        pop: 0,
      };
    });

    this.particles = [];
    this.floatTexts = [];
    this.time = 0;
    this.elapsed = 0;
    this.countdown = 3.55;
    this.countdownLastShown = null;
    this.deliveredCount = 0;
    this.deliveredPoints = 0;
    this.deliveredByType = { common: 0, gold: 0, rare: 0 };
    this.detections = 0;
    this.captures = 0;
    this.bonus = 0;
    this.lastResult = null;
    this.chaseField = null;
    this.chaseFieldTimer = 0;
    this.chaseFieldTile = '';
    this.depositTimer = 0;
    this.bagHintTimer = 0;
    this.shake = 0;
    this.dashQueued = false;
    this.clearInput();
    this.state = 'countdown';

    this.resize();
    this._updateCamera(1, true);

    if (this.callbacks.onLevelReady) this.callbacks.onLevelReady(this.getLevelInfo());
    if (this.callbacks.onCountdown) this.callbacks.onCountdown('3');
    this.countdownLastShown = 3;

    if (!this.running) {
      this.running = true;
      this.lastFrame = 0;
      this._raf = requestAnimationFrame(this._frame);
    }
    return true;
  };

  Game.prototype.getLevelInfo = function () {
    var m = this.levelMeta;
    return {
      id: m.id,
      name: m.name,
      difficulty: m.difficulty,
      difficultyKey: m.difficultyKey,
      giftsRequired: m.giftsRequired,
      bagCapacity: m.bagCapacity,
      timeLimit: m.timeLimit,
      elfCount: this.elves.length,
    };
  };

  /** Перерисовывает статичный слой мира (например, когда догрузились спрайты снеговиков и эльфов). */
  Game.prototype.refreshSprites = function () {
    if (!this.world) return;
    this.staticCanvas = buildStatic(this.world);
  };

  Game.prototype.pause = function () {
    if (this.state !== 'playing' && this.state !== 'countdown') return false;
    this.resumeState = this.state;
    this.state = 'paused';
    this.clearInput();
    if (this.callbacks.onPause) this.callbacks.onPause();
    return true;
  };

  Game.prototype.resume = function () {
    if (this.state !== 'paused') return false;
    this.state = this.resumeState || 'playing';
    this.lastFrame = 0;
    this.clearInput();
    if (this.callbacks.onResume) this.callbacks.onResume();
    return true;
  };

  /** Полная остановка (выход в меню). */
  Game.prototype.stop = function () {
    this.running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
    this.state = 'idle';
    this.clearInput();
  };

  // ---------- Игровые события ----------

  Game.prototype.currentScore = function (completed) {
    var score = this.deliveredPoints - this.captures * SCORING.capturePenalty;
    if (completed && this.detections === 0) score += SCORING.noDetectionBonus;
    return Math.max(0, score);
  };

  Game.prototype._onElfAlert = function (elf) {
    this.detections += 1;
    this.shake = Math.max(this.shake, 0.25);
    if (this.callbacks.onSound) this.callbacks.onSound('alert');
    if (this.callbacks.onGameToast) this.callbacks.onGameToast('Эльф заметил Гринча! Погоня!', 'danger');
  };

  Game.prototype._onCaught = function (elf) {
    var player = this.player;
    if (player.invulnerable > 0) return;

    this.captures += 1;
    var lost = player.dropHalf();
    var spots = this._scatterGifts(lost, player.x, player.y);
    for (var i = 0; i < lost.length; i++) {
      var sp = spots[i];
      this.gifts.push({
        x: sp.x,
        y: sp.y,
        type: lost[i],
        variant: Math.floor(hash2(sp.x, sp.y) * 4),
        phase: hash2(sp.x * 0.1, sp.y * 0.1) * 6.28,
        pop: 1,
      });
    }
    if (lost.length) {
      this.addFloatText(player.x, player.y - 62, '−' + lost.length + ' из мешка', '#eba7ae', 18);
    }
    this.spawnBurst(player.x, player.y - 24, '#e9e2cf', 14, 150);

    player.stun = 1.0;
    player.invulnerable = 2.8;
    player.vx = 0;
    player.vy = 0;

    // Эльфы теряют след: это даёт игроку шанс отойти
    for (var e = 0; e < this.elves.length; e++) this.elves[e].daze(2.0);

    this.shake = 0.55;
    if (this.callbacks.onSound) this.callbacks.onSound('caught');

    var left = SCORING.maxCaptures - this.captures;
    if (left > 0) {
      if (this.callbacks.onGameToast) {
        this.callbacks.onGameToast(
          lost.length
            ? 'Эльф поймал Гринча! Потеряно подарков: ' + lost.length + '. Попыток осталось: ' + left
            : 'Эльф поймал Гринча! Попыток осталось: ' + left,
          'danger'
        );
      }
    }
    if (this.captures >= SCORING.maxCaptures) {
      this._finish(false, 'caught');
    }
  };

  /** Раскладывает потерянные подарки по свободным клеткам рядом с Гринчем. */
  Game.prototype._scatterGifts = function (types, fromX, fromY) {
    var world = this.world;
    var stash = world.stash;
    var result = [];
    for (var i = 0; i < types.length; i++) {
      var placed = null;
      for (var attempt = 0; attempt < 40 && !placed; attempt++) {
        var ang = Math.random() * Math.PI * 2;
        var dist = 44 + Math.random() * (70 + i * 14);
        var px = fromX + Math.cos(ang) * dist;
        var py = fromY + Math.sin(ang) * dist;
        var tile = Levels.nearestFreeTile(world, Math.floor(px / TILE), Math.floor(py / TILE));
        var cx = (tile.tx + 0.5) * TILE;
        var cy = (tile.ty + 0.5) * TILE;
        // не кладём подарки в тайник и слишком близко к другим подаркам
        if (cx > stash.x - 20 && cx < stash.x + stash.w + 20 && cy > stash.y - 20 && cy < stash.y + stash.h + 20) continue;
        var tooClose = false;
        for (var j = 0; j < this.gifts.length; j++) {
          var g = this.gifts[j];
          if (Math.abs(g.x - cx) < 40 && Math.abs(g.y - cy) < 40) {
            tooClose = true;
            break;
          }
        }
        for (var k = 0; k < result.length; k++) {
          if (Math.abs(result[k].x - cx) < 40 && Math.abs(result[k].y - cy) < 40) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        // клетка должна быть не под препятствием целиком
        placed = { x: cx, y: cy };
      }
      if (!placed) {
        var t = Levels.nearestFreeTile(world, Math.floor(fromX / TILE), Math.floor(fromY / TILE));
        placed = { x: (t.tx + 0.5) * TILE, y: (t.ty + 0.5) * TILE };
      }
      result.push(placed);
    }
    return result;
  };

  Game.prototype._finish = function (completed, reason) {
    if (this.state === 'won' || this.state === 'lost') return;
    var m = this.levelMeta;
    var time = Math.max(0, Math.round(this.elapsed));
    var bonus = completed && this.detections === 0 ? SCORING.noDetectionBonus : 0;
    var penalty = this.captures * SCORING.capturePenalty;
    var score = this.currentScore(completed);
    this.bonus = bonus;

    this.lastResult = {
      levelId: m.id,
      levelName: m.name,
      completed: completed,
      reason: reason,
      gifts: this.deliveredCount,
      giftsRequired: m.giftsRequired,
      common: this.deliveredByType.common,
      gold: this.deliveredByType.gold,
      rare: this.deliveredByType.rare,
      detections: this.detections,
      captures: this.captures,
      completion_time: time,
      points: this.deliveredPoints,
      bonus: bonus,
      penalty: penalty,
      score: score,
      runToken: m.runToken,
    };

    this.state = completed ? 'won' : 'lost';
    this.clearInput();

    if (this.callbacks.onSound) this.callbacks.onSound(completed ? 'win' : 'lose');
    if (this.callbacks.onFinish) this.callbacks.onFinish(this.lastResult);
  };

  // ---------- Эффекты ----------

  Game.prototype.spawnBurst = function (x, y, color, count, speed) {
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var v = speed * (0.35 + Math.random() * 0.75);
      this.particles.push({
        x: x,
        y: y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 30,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
        size: 1.6 + Math.random() * 2.4,
        color: color,
        gravity: 120,
      });
    }
  };

  Game.prototype.addFloatText = function (x, y, text, color, size) {
    this.floatTexts.push({
      x: x,
      y: y,
      text: text,
      color: color || '#f3f0e8',
      size: size || 15,
      life: 1.1,
      maxLife: 1.1,
    });
  };

  // ---------- Обновление ----------

  Game.prototype._inputVector = function () {
    var dx = 0;
    var dy = 0;
    if (this.keys.left || this.touch.left) dx -= 1;
    if (this.keys.right || this.touch.right) dx += 1;
    if (this.keys.up || this.touch.up) dy -= 1;
    if (this.keys.down || this.touch.down) dy += 1;
    return { dx: dx, dy: dy };
  };

  Game.prototype._update = function (dt) {
    var world = this.world;
    var player = this.player;
    var meta = this.levelMeta;
    var i;

    this.elapsed += dt;

    // Лимит времени
    if (meta.timeLimit && this.elapsed >= meta.timeLimit) {
      this.elapsed = meta.timeLimit;
      this._finish(false, 'time');
      return;
    }

    // Ввод и рывок
    var vec = this._inputVector();
    var input = { dx: vec.dx, dy: vec.dy, dash: false };
    if (this.dashQueued) {
      this.dashQueued = false;
      if (player.tryDash(vec.dx, vec.dy)) {
        if (this.callbacks.onSound) this.callbacks.onSound('dash');
        this.spawnBurst(player.x, player.y - 6, 'rgba(228,232,220,0.8)', 7, 90);
      }
    }

    player.update(dt, input);

    // --- Подарки: подбор ---
    if (this.bagHintTimer > 0) this.bagHintTimer -= dt;
    var pickupBase = player.radius + 14;
    for (i = 0; i < this.gifts.length; i++) {
      var gift = this.gifts[i];
      if (gift.pop > 0) gift.pop = Math.max(0, gift.pop - dt * 3.2);
      var gd = TYPES[gift.type];
      var ddx = gift.x - player.x;
      var ddy = gift.y - player.y;
      var reach = pickupBase + gd.radius;
      if (ddx * ddx + ddy * ddy <= reach * reach) {
        if (player.bagIsFull()) {
          if (this.bagHintTimer <= 0) {
            this.bagHintTimer = 2.6;
            if (this.callbacks.onGameToast) this.callbacks.onGameToast('Мешок полон — отнесите подарки в тайник', 'gold');
          }
          continue;
        }
        player.addToBag(gift.type);
        this.gifts.splice(i, 1);
        i--;
        this.addFloatText(gift.x, gift.y - 18, '+' + gd.points, gift.type === 'common' ? '#f3f0e8' : '#f2b5bf', gift.type === 'rare' ? 20 : 16);
        var col = gift.type === 'gold' ? '#d2b878' : gift.type === 'rare' ? '#e3a0a6' : '#e9e2cf';
        this.spawnBurst(gift.x, gift.y - 6, col, gift.type === 'common' ? 8 : 14, 110);
        if (this.callbacks.onSound) this.callbacks.onSound(gift.type === 'common' ? 'pickup' : gift.type);
        if (gift.type === 'rare' && this.callbacks.onGameToast) this.callbacks.onGameToast('Редкий подарок! +50 очков после сдачи', 'gold');
      }
    }

    // --- Тайник: сдача подарков ---
    if (this.depositTimer > 0) this.depositTimer -= dt;
    var st = world.stash;
    var inStash =
      player.x > st.x - 8 && player.x < st.x + st.w + 8 && player.y > st.y - 8 && player.y < st.y + st.h + 8;
    if (inStash && player.bagCount() > 0 && this.depositTimer <= 0) {
      var items = player.emptyBag();
      var sum = 0;
      for (i = 0; i < items.length; i++) {
        this.deliveredByType[items[i]] += 1;
        sum += TYPES[items[i]].points;
      }
      this.deliveredCount += items.length;
      this.deliveredPoints += sum;
      this.depositTimer = 0.35;
      this.addFloatText(st.cx, st.y - 18, 'Сдано +' + sum, '#f2b5bf', 20);
      this.spawnBurst(st.cx, st.cy - 10, '#d2566a', 16 + items.length * 2, 150);
      if (this.callbacks.onSound) this.callbacks.onSound('deliver');
      if (this.callbacks.onGameToast) this.callbacks.onGameToast('Подарки в тайнике: ' + this.deliveredCount + ' из ' + meta.giftsRequired, 'good');

      if (this.deliveredCount >= meta.giftsRequired) {
        this._finish(true, 'complete');
        return;
      }
    }

    // --- Эльфы ---
    // Поле погони от клетки игрока пересчитываем 4 раза в секунду
    this.chaseFieldTimer -= dt;
    var ptx = clamp(Math.floor(player.x / TILE), 0, world.width - 1);
    var pty = clamp(Math.floor(player.y / TILE), 0, world.height - 1);
    var pKey = ptx + ',' + pty;
    if (this.chaseFieldTimer <= 0 || this.chaseFieldTile !== pKey) {
      this.chaseField = Levels.getPatrolField(world, ptx, pty);
      this.chaseFieldTile = pKey;
      this.chaseFieldTimer = 0.25;
    }

    var elfCtx = { player: player, chaseField: this.chaseField, onAlert: this._onElfAlert.bind(this) };
    for (i = 0; i < this.elves.length; i++) {
      var elf = this.elves[i];
      elf.update(dt, elfCtx);
      if (player.invulnerable <= 0 && elf.state !== 'dazed') {
        var dist = elf.distanceTo(player);
        if (dist < player.radius + elf.radius - 1) {
          this._onCaught(elf);
          if (this.state !== 'playing') return;
          break;
        }
      }
    }

    // --- Частицы и всплывающий текст ---
    for (i = this.particles.length - 1; i >= 0; i--) {
      var p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - 2.2 * dt;
    }
    for (i = this.floatTexts.length - 1; i >= 0; i--) {
      var ft = this.floatTexts[i];
      ft.life -= dt;
      ft.y -= 30 * dt;
      if (ft.life <= 0) this.floatTexts.splice(i, 1);
    }
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 1.6);
  };

  Game.prototype._updateAmbient = function (dt) {
    // Снег на экране и лёгкое затухание частиц работают в любом состоянии
    for (var i = 0; i < this.snowScreen.length; i++) {
      var f = this.snowScreen[i];
      f.y += f.vy * dt;
      f.x += (f.vx + Math.sin(this.time * 0.8 + f.ph) * 0.012) * dt;
      if (f.y > 1.05) {
        f.y = -0.05;
        f.x = Math.random();
      }
      if (f.x > 1.05) f.x = -0.05;
    }
    for (var j = this.floatTexts.length - 1; j >= 0; j--) {
      var ft = this.floatTexts[j];
      if (this.state !== 'playing') {
        ft.life -= dt;
        ft.y -= 24 * dt;
        if (ft.life <= 0) this.floatTexts.splice(j, 1);
      }
    }
    for (var k = this.particles.length - 1; k >= 0; k--) {
      var p = this.particles[k];
      if (this.state !== 'playing') {
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += p.gravity * dt;
        if (p.life <= 0) this.particles.splice(k, 1);
      }
    }
  };

  Game.prototype._updateCamera = function (dt, instant) {
    if (!this.world || !this.player) return;
    var world = this.world;
    var visW = this.viewW / this.scale;
    var visH = this.viewH / this.scale;
    var tx = world.worldW <= visW ? (world.worldW - visW) / 2 : clamp(this.player.x - visW / 2, 0, world.worldW - visW);
    var ty = world.worldH <= visH ? (world.worldH - visH) / 2 : clamp(this.player.y - 24 - visH / 2, 0, world.worldH - visH);
    if (instant) {
      this.cam.x = tx;
      this.cam.y = ty;
    } else {
      var k = 1 - Math.exp(-7 * dt);
      this.cam.x += (tx - this.cam.x) * k;
      this.cam.y += (ty - this.cam.y) * k;
    }
  };

  // ---------- Цикл ----------

  Game.prototype._frame = function (now) {
    if (!this.running) return;
    var dt = this.lastFrame ? Math.min(0.05, (now - this.lastFrame) / 1000) : 0.016;
    this.lastFrame = now;
    this.time += dt;

    if (this.state === 'countdown') {
      this.countdown -= dt;
      var shown = Math.max(0, Math.ceil(this.countdown - 0.55));
      if (shown !== this.countdownLastShown) {
        this.countdownLastShown = shown;
        if (shown === 0) {
          if (this.callbacks.onCountdown) this.callbacks.onCountdown('Кради!');
          if (this.callbacks.onSound) this.callbacks.onSound('go');
        } else if (this.callbacks.onCountdown) {
          this.callbacks.onCountdown(String(shown));
          if (this.callbacks.onSound) this.callbacks.onSound('tick');
        }
      }
      if (this.countdown <= 0) {
        this.state = 'playing';
        if (this.callbacks.onCountdownDone) this.callbacks.onCountdownDone();
      }
    } else if (this.state === 'playing') {
      this._update(dt);
      this._updateCamera(dt, false);
    }

    this._updateAmbient(dt);
    this._render();
    if (this.callbacks.onHud) this.callbacks.onHud(this.getHudState());

    this._raf = requestAnimationFrame(this._frame);
  };

  Game.prototype.getHudState = function () {
    if (!this.world) return null;
    var player = this.player;
    var meta = this.levelMeta;
    var maxAlert = 0;
    var chasing = false;
    for (var i = 0; i < this.elves.length; i++) {
      var e = this.elves[i];
      if (e.alert > maxAlert) maxAlert = e.alert;
      if (e.state === 'chase') chasing = true;
    }
    var alertState = 'calm';
    if (chasing) {
      alertState = 'chase';
      maxAlert = 1;
    } else if (player.hidden) {
      alertState = 'hidden';
    } else if (maxAlert > 0.03) {
      alertState = 'suspicious';
    }
    var timeLeft = meta.timeLimit ? Math.max(0, meta.timeLimit - this.elapsed) : null;
    return {
      state: this.state,
      levelId: meta.id,
      levelName: meta.name,
      difficulty: meta.difficulty,
      score: this.currentScore(false),
      delivered: this.deliveredCount,
      required: meta.giftsRequired,
      bag: player.bagCount(),
      bagCapacity: meta.bagCapacity,
      bagFull: player.bagIsFull(),
      elapsed: this.elapsed,
      timeLeft: timeLeft,
      timeLimit: meta.timeLimit,
      lives: Math.max(0, SCORING.maxCaptures - this.captures),
      maxLives: SCORING.maxCaptures,
      alert: maxAlert,
      alertState: alertState,
      dashReady: player.dashCooldown <= 0,
      dashProgress: 1 - player.dashCooldown / player.dashCooldownTotal,
      inStash: player.x > this.world.stash.x - 8 && player.x < this.world.stash.x + this.world.stash.w + 8 && player.y > this.world.stash.y - 8 && player.y < this.world.stash.y + this.world.stash.h + 8,
    };
  };

  // ---------- Отрисовка ----------

  Game.prototype._render = function () {
    var ctx = this.ctx;
    if (!ctx) return;
    var vw = this.viewW;
    var vh = this.viewH;
    var dpr = this.dpr;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#141712';
    ctx.fillRect(0, 0, vw, vh);

    if (!this.world) {
      this._drawScreenSnow(ctx, vw, vh);
      return;
    }

    var s = this.scale;
    var shakeX = 0;
    var shakeY = 0;
    if (this.shake > 0) {
      shakeX = (Math.random() - 0.5) * this.shake * 16;
      shakeY = (Math.random() - 0.5) * this.shake * 16;
    }
    ctx.setTransform(dpr * s, 0, 0, dpr * s, (-this.cam.x + shakeX) * dpr * s, (-this.cam.y + shakeY) * dpr * s);

    // Видимая область мира (для отсечения)
    var vx0 = this.cam.x - 60;
    var vy0 = this.cam.y - 60;
    var vx1 = this.cam.x + vw / s + 60;
    var vy1 = this.cam.y + vh / s + 60;

    // 1. Земля
    ctx.drawImage(this.groundCanvas, 0, 0);

    // 2. Сектора обзора эльфов
    for (var e = 0; e < this.elves.length; e++) {
      var elf = this.elves[e];
      if (elf.x > vx0 - 260 && elf.x < vx1 + 260 && elf.y > vy0 - 260 && elf.y < vy1 + 260) {
        root.ElfArt.drawVisionCone(ctx, elf, this.time);
      }
    }

    // 3. Статичные объекты
    ctx.drawImage(this.staticCanvas, 0, 0);

    // 4. Тайник
    drawStash(ctx, this);

    // 5. Подарки
    for (var g = 0; g < this.gifts.length; g++) {
      var gift = this.gifts[g];
      if (gift.x < vx0 || gift.x > vx1 || gift.y < vy0 || gift.y > vy1) continue;
      drawGift(ctx, gift, this.time);
    }

    // 6. Персонажи (сортировка по y)
    var actors = [];
    for (var i = 0; i < this.elves.length; i++) {
      var el = this.elves[i];
      if (el.x < vx0 || el.x > vx1 || el.y < vy0 - 40 || el.y > vy1 + 60) continue;
      actors.push({ y: el.y, elf: el });
    }
    actors.push({ y: this.player.y, player: this.player });
    actors.sort(function (a, b) {
      return a.y - b.y;
    });
    for (var a = 0; a < actors.length; a++) {
      if (actors[a].player) drawPlayerSprite(ctx, this.player, this.time);
      else root.ElfArt.drawElf(ctx, actors[a].elf, this.time);
    }

    // 7. Верхушки укрытий (Гринч прячется в кустах)
    ctx.drawImage(this.coverCanvas, 0, 0);

    // 8. Частицы
    for (var pi = 0; pi < this.particles.length; pi++) {
      var p = this.particles[pi];
      var k = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = Math.min(1, k * 1.4);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.5 + k * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 9. Всплывающий текст в мире
    for (var fi = 0; fi < this.floatTexts.length; fi++) {
      var ft = this.floatTexts[fi];
      var fk = Math.max(0, ft.life / ft.maxLife);
      ctx.globalAlpha = Math.min(1, fk * 1.5);
      ctx.font = '700 ' + ft.size + 'px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(12, 13, 11, 0.75)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;

    // ---- Экранные элементы ----
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Подсказка «Скрыт» рядом с Гринчем
    if (this.player && this.player.hidden && this.state === 'playing') {
      var px = (this.player.x - this.cam.x) * s + shakeX * s;
      var py = (this.player.y - this.cam.y) * s - 74 * s;
      ctx.font = '700 11px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      var tw = ctx.measureText('СКРЫТ').width + 16;
      ctx.fillStyle = 'rgba(20, 48, 34, 0.9)';
      roundRect(ctx, px - tw / 2, py - 10, tw, 20, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(120, 170, 140, 0.75)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#c9e6d4';
      ctx.fillText('СКРЫТ', px, py + 0.5);
    }

    this._drawStashPointer(ctx, vw, vh, s, shakeX, shakeY);
    this._drawMinimap(ctx, vw, vh);
    this._drawScreenSnow(ctx, vw, vh);

    // Мягкое затемнение краёв
    var vig = ctx.createRadialGradient(vw / 2, vh / 2, Math.min(vw, vh) * 0.42, vw / 2, vh / 2, Math.max(vw, vh) * 0.78);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, vw, vh);
  };

  Game.prototype._drawScreenSnow = function (ctx, vw, vh) {
    for (var i = 0; i < this.snowScreen.length; i++) {
      var f = this.snowScreen[i];
      var x = f.x * vw;
      var y = f.y * vh;
      ctx.globalAlpha = f.a * (0.7 + 0.3 * Math.sin(this.time * 2 + f.ph));
      ctx.fillStyle = '#e8ecdf';
      ctx.beginPath();
      ctx.arc(x, y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  /** Указатель на тайник: стрелка у края экрана или подпрыгивающий шеврон над тайником. */
  Game.prototype._drawStashPointer = function (ctx, vw, vh, s, shakeX, shakeY) {
    if (!this.player || this.player.bagCount() === 0 || this.state === 'won' || this.state === 'lost') return;
    var st = this.world.stash;
    var sx = (st.cx - this.cam.x + shakeX) * s;
    var sy = (st.cy - this.cam.y + shakeY) * s;
    var inView = sx > 20 && sx < vw - 20 && sy > 20 && sy < vh - 20;

    if (inView) {
      var bob = Math.sin(this.time * 5) * 4;
      var ax = sx;
      var ay = (st.y - this.cam.y) * s - 36 + bob;
      ctx.save();
      ctx.fillStyle = '#d2566a';
      ctx.strokeStyle = 'rgba(20,16,8,.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ax, ay + 11);
      ctx.lineTo(ax - 9, ay - 3);
      ctx.lineTo(ax + 9, ay - 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Клампим позицию к краю экрана
    var margin = 34;
    var cx = clamp(sx, margin, vw - margin);
    var cy = clamp(sy, margin + 8, vh - margin - 70);
    var ang = Math.atan2(sy - cy, sx - cx);
    var pulse = 0.6 + 0.4 * Math.sin(this.time * 5);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(20, 19, 14, 0.82)';
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(210, 86, 106, ' + (0.5 + pulse * 0.45).toFixed(3) + ')';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.rotate(ang);
    ctx.fillStyle = '#d2566a';
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-2, -7.5);
    ctx.lineTo(-2, 7.5);
    ctx.closePath();
    ctx.fill();
    ctx.rotate(-ang);

    // расстояние в клетках
    var distPx = Math.sqrt((st.cx - this.player.x) * (st.cx - this.player.x) + (st.cy - this.player.y) * (st.cy - this.player.y));
    var meters = Math.max(1, Math.round(distPx / TILE));
    ctx.font = '700 10px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#efd7db';
    ctx.fillText(meters + ' кл.', 0, 27);
    ctx.restore();
  };

  /** Мини-карта в правом нижнем углу игрового поля. */
  Game.prototype._drawMinimap = function (ctx, vw, vh) {
    var world = this.world;
    var mw = vw < 640 ? 104 : 148;
    if (vh < 420) mw = 92;
    var mh = Math.round((mw * world.height) / world.width);
    var mx = vw - mw - 12;
    var my = vh - mh - 12;

    ctx.save();
    ctx.globalAlpha = 0.93;
    roundRect(ctx, mx - 2, my - 2, mw + 4, mh + 4, 8);
    ctx.fillStyle = 'rgba(15, 17, 14, 0.86)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(243, 240, 232, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    roundRect(ctx, mx, my, mw, mh, 6);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.minimapBase, mx, my, mw, mh);
    ctx.imageSmoothingEnabled = true;

    var kx = mw / world.worldW;
    var ky = mh / world.worldH;
    var i, x, y;

    // подарки
    for (i = 0; i < this.gifts.length; i++) {
      var gift = this.gifts[i];
      x = mx + gift.x * kx;
      y = my + gift.y * ky;
      if (gift.type === 'common') {
        ctx.fillStyle = 'rgba(220, 214, 196, 0.75)';
        ctx.fillRect(x - 1, y - 1, 2, 2);
      } else {
        ctx.fillStyle = gift.type === 'gold' ? '#d2b878' : '#e07880';
        ctx.beginPath();
        ctx.arc(x, y, 1.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // эльфы
    for (i = 0; i < this.elves.length; i++) {
      var elf = this.elves[i];
      x = mx + elf.x * kx;
      y = my + elf.y * ky;
      var pulse = elf.state === 'chase' ? 0.6 + 0.4 * Math.sin(this.time * 14) : 1;
      ctx.fillStyle = elf.state === 'chase' ? 'rgba(232, 104, 114, ' + pulse.toFixed(3) + ')' : elf.state === 'suspicious' ? '#f2b5bf' : '#d06a76';
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // игрок
    if (this.player) {
      x = mx + this.player.x * kx;
      y = my + this.player.y * ky;
      ctx.fillStyle = '#f3f0e8';
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#24543a';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    ctx.restore();
  };

  root.Game = Game;
  root.GameArt = { drawGift: drawGift, roundRect: roundRect, drawCoverTile: drawCoverTile };
})(typeof self !== 'undefined' ? self : this);
