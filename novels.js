(function () {
  'use strict';

  var NOVEL_PALETTE = [
    { bg: '#1B5EE5', fg: '#FFFFFF' },
    { bg: '#E0EBFE', fg: '#111315' },
    { bg: '#4E84F5', fg: '#FFFFFF' },
    { bg: '#1D4ED8', fg: '#FFFFFF' },
    { bg: '#DBEAFE', fg: '#111315' },
    { bg: '#2563EB', fg: '#FFFFFF' },
    { bg: '#BFDBFE', fg: '#111315' },
    { bg: '#1E40AF', fg: '#FFFFFF' }
  ];

  var FETCH_TIMEOUT_MS = 6000;

  function fetchWithTimeout(url, timeoutMs) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
    return fetch(url, { signal: ctrl.signal })
      .then(function (res) {
        clearTimeout(timer);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res;
      })
      .catch(function (err) {
        clearTimeout(timer);
        throw err;
      });
  }

  function attachCoverImg(container, src, onFinalFail) {
    if (!src) {
      if (onFinalFail) onFinalFail();
      return;
    }
    var img = document.createElement('img');
    img.src = src;
    img.alt = '';
    img.decoding = 'async';

    var delays = [1000, 3000];
    var attempt = 0;

    img.onerror = function () {
      if (attempt < delays.length) {
        var delay = delays[attempt];
        attempt += 1;
        setTimeout(function () {
          var sep = src.indexOf('?') === -1 ? '?' : '&';
          img.src = src + sep + 'r=' + attempt;
        }, delay);
      } else {
        img.onerror = null;
        img.remove();
        if (onFinalFail) onFinalFail();
      }
    };

    container.appendChild(img);
  }

  function enrichBooks(rawBooks) {
    var isCompact = rawBooks.length <= 3;
    var hSteps = ['100%', '93%', '96%', '88%'];
    var wSteps = isCompact ? [136, 128] : [110, 102, 96];
    var wSmSteps = isCompact ? [112, 104] : [88, 82, 76];

    return rawBooks.map(function (b, idx) {
      var tone = NOVEL_PALETTE[idx % NOVEL_PALETTE.length];
      var name = String(b.name || '');
      var isLongTitle = name.length >= 8;
      return {
        id: b.id || ('novel-' + (idx + 1)),
        name: name,
        sub: b.sub || '',
        count: b.count || '',
        contents: Array.isArray(b.contents) ? b.contents : [],
        url: b.url || '',
        cover: b.cover || '',
        indexLabel: String(idx + 1).padStart(2, '0'),
        bg: tone.bg,
        fg: tone.fg,
        hPct: isLongTitle ? '96%' : hSteps[idx % hSteps.length],
        w: wSteps[idx % wSteps.length],
        wSm: wSmSteps[idx % wSmSteps.length],
        isLongTitle: isLongTitle
      };
    });
  }

  function getDesktopTiers(list) {
    var vw = window.innerWidth || 1440;
    var isCompact = list.length <= 3;
    var maxRowW = Math.min(vw - 64, vw >= 1680 ? 1728 : 1368);
    var coverW = isCompact
      ? (vw <= 1240 ? 400 : (vw >= 1680 ? 600 : 500))
      : (vw <= 1240 ? 364 : (vw >= 1680 ? 560 : 448));
    var spineScale = vw >= 1680 ? 1.24 : 1;

    function spineW(b) {
      return Math.round((vw <= 1240 ? b.wSm : b.w) * spineScale) + (vw >= 1680 ? 5 : 4);
    }

    var totalW = coverW + list.reduce(function (acc, b) { return acc + spineW(b); }, 0);
    if (totalW <= maxRowW) return [list];

    // Split evenly into balanced tiers so no row overflows horizontally
    var rowCount = 2;
    while (rowCount < list.length) {
      var perRow = Math.ceil(list.length / rowCount);
      var maxChunkW = 0;
      for (var i = 0; i < list.length; i += perRow) {
        var chunk = list.slice(i, i + perRow);
        var cw = coverW + chunk.reduce(function (acc, b) { return acc + spineW(b); }, 0);
        if (cw > maxChunkW) maxChunkW = cw;
      }
      if (maxChunkW <= maxRowW) break;
      rowCount += 1;
    }

    var tiers = [];
    var size = Math.ceil(list.length / rowCount);
    for (var j = 0; j < list.length; j += size) {
      tiers.push(list.slice(j, j + size));
    }
    return tiers;
  }

  function renderApp(data) {
    var rawBooks = Array.isArray(data && data.books) ? data.books : [];
    if (!rawBooks.length) {
      renderFallback();
      return;
    }

    var title = data.title || '부록: 소설 인물 참고서';
    document.title = title + ' — Brad\'s 서재';
    document.getElementById('novelsTitle').textContent = title;
    document.getElementById('novelsCount').textContent = '소설 ' + rawBooks.length + '권';

    var desktopStage = document.getElementById('desktopStage');
    var mobileStage = document.getElementById('mobileStage');
    var books = enrichBooks(rawBooks);
    var isCompact = books.length <= 3;

    function renderDesktop() {
      desktopStage.textContent = '';
      var tiers = getDesktopTiers(books);
      desktopStage.classList.toggle('is-multi', tiers.length > 1);

      tiers.forEach(function (tierBooks) {
        var unit = document.createElement('section');
        unit.className = 'shelf-unit' + (isCompact && tiers.length === 1 ? ' is-compact' : '');
        var row = document.createElement('div');
        row.className = 'series-row';

        var volumes = [];
        var hoverTimer = null;

        function activate(targetVol) {
          if (targetVol.classList.contains('active')) return;
          volumes.forEach(function (v) { v.classList.remove('active'); });
          targetVol.classList.add('active');
        }

        tierBooks.forEach(function (b, idx) {
          var vol = document.createElement('div');
          vol.className = 'volume' + (idx === 0 ? ' active' : '');
          if (b.fg === '#FFFFFF') vol.setAttribute('data-dark-bg', '1');
          if (b.isLongTitle) vol.setAttribute('data-long', '1');
          vol.style.setProperty('--bg', b.bg);
          vol.style.setProperty('--fg', b.fg);
          vol.style.setProperty('--h-pct', b.hPct);
          vol.style.setProperty('--w', b.w + 'px');
          vol.style.setProperty('--w-sm', b.wSm + 'px');

          var spine = document.createElement('a');
          spine.className = 'spine';
          spine.href = b.url;

          var spTop = document.createElement('span');
          spTop.className = 'spine-top';
          spTop.textContent = b.indexLabel;

          var spTitle = document.createElement('h2');
          spTitle.className = 'spine-title';
          spTitle.textContent = b.name;

          var spFoot = document.createElement('span');
          spFoot.className = 'spine-foot';
          spFoot.textContent = b.count || '';

          spine.appendChild(spTop);
          spine.appendChild(spTitle);
          spine.appendChild(spFoot);

          var cover = document.createElement('a');
          cover.className = 'cover-panel';
          cover.href = b.url;
          cover.tabIndex = -1;

          var inner = document.createElement('div');
          inner.className = 'cover-inner';

          var head = document.createElement('div');
          head.className = 'cover-head';

          var meta = document.createElement('div');
          meta.className = 'cover-meta';
          var mIdx = document.createElement('span');
          mIdx.textContent = b.indexLabel;
          var mCount = document.createElement('span');
          mCount.textContent = b.count || '';
          meta.appendChild(mIdx);
          meta.appendChild(mCount);

          var cTitle = document.createElement('h3');
          cTitle.className = 'cover-title';
          cTitle.textContent = b.name;

          head.appendChild(meta);
          head.appendChild(cTitle);

          if (b.sub) {
            var cSub = document.createElement('p');
            cSub.className = 'cover-news';
            cSub.textContent = b.sub;
            head.appendChild(cSub);
          }

          if (b.contents.length) {
            var tags = document.createElement('div');
            tags.className = 'novel-tags';
            b.contents.forEach(function (c) {
              var t = document.createElement('span');
              t.className = 'novel-tag';
              t.textContent = c;
              tags.appendChild(t);
            });
            head.appendChild(tags);
          }

          var art = document.createElement('div');
          art.className = 'cover-art' + (b.cover ? '' : ' is-empty');
          attachCoverImg(art, b.cover, function () {
            art.classList.add('is-empty');
          });

          inner.appendChild(head);
          inner.appendChild(art);
          cover.appendChild(inner);

          spine.addEventListener('pointerenter', function (e) {
            if (e.pointerType !== 'mouse') return;
            if (vol.classList.contains('active')) return;
            clearTimeout(hoverTimer);
            hoverTimer = setTimeout(function () { activate(vol); }, 100);
          });
          spine.addEventListener('pointerleave', function () {
            clearTimeout(hoverTimer);
          });
          spine.addEventListener('focus', function () {
            clearTimeout(hoverTimer);
            activate(vol);
          });

          vol.appendChild(spine);
          vol.appendChild(cover);
          volumes.push(vol);
          row.appendChild(vol);
        });

        var plank = document.createElement('div');
        plank.className = 'shelf-plank';
        plank.setAttribute('aria-hidden', 'true');
        unit.appendChild(row);
        unit.appendChild(plank);
        desktopStage.appendChild(unit);
      });
    }

    function makeMobileNovelSpine(b, idx) {
      var a = document.createElement('a');
      a.className = 'm-spine';
      if (b.isLongTitle) a.setAttribute('data-long', '1');
      a.href = b.url;
      a.style.setProperty('--bg', b.bg);
      a.style.setProperty('--fg', b.fg);
      a.style.setProperty('--m-h', idx % 2 === 0 ? '294px' : '278px');
      a.style.setProperty('--m-h-tab', idx % 2 === 0 ? '342px' : '324px');

      var spT = document.createElement('span');
      spT.className = 'm-spine-title';
      spT.textContent = b.name;
      a.appendChild(spT);

      if (b.count) {
        var spF = document.createElement('span');
        spF.className = 'm-spine-foot';
        spF.textContent = b.count;
        a.appendChild(spF);
      }
      return a;
    }

    function renderMobile() {
      mobileStage.textContent = '';

      var first = books[0];
      var rest = books.slice(1);
      var primarySpines = rest.slice(0, 3);
      var overflowSpines = rest.slice(3);

      var sec = document.createElement('section');
      sec.className = 'm-tier';

      var sub1 = document.createElement('div');
      sub1.className = 'm-sub-shelf';
      var row1 = document.createElement('div');
      row1.className = 'm-books-row' + (primarySpines.length === 1 ? ' m-pair' : '');

      var coverBook = document.createElement('a');
      coverBook.className = 'm-cover-book';
      if (first.fg === '#FFFFFF') coverBook.setAttribute('data-dark-bg', '1');
      coverBook.href = first.url;
      coverBook.style.setProperty('--bg', first.bg);
      coverBook.style.setProperty('--fg', first.fg);

      var cHead = document.createElement('div');
      cHead.className = 'm-cover-head';
      var mTitle = document.createElement('h2');
      mTitle.className = 'm-cover-title';
      mTitle.textContent = first.name;
      cHead.appendChild(mTitle);

      if (first.sub || first.count) {
        var mSub = document.createElement('p');
        mSub.className = 'm-cover-news';
        mSub.textContent = [first.sub, first.count].filter(Boolean).join(' · ');
        cHead.appendChild(mSub);
      }

      if (first.contents.length) {
        var mTags = document.createElement('div');
        mTags.className = 'm-cover-tags';
        first.contents.forEach(function (c) {
          var t = document.createElement('span');
          t.className = 'novel-tag';
          t.textContent = c;
          mTags.appendChild(t);
        });
        cHead.appendChild(mTags);
      }

      var cArt = document.createElement('div');
      cArt.className = 'm-cover-art';
      attachCoverImg(cArt, first.cover);

      coverBook.appendChild(cHead);
      coverBook.appendChild(cArt);
      row1.appendChild(coverBook);

      primarySpines.forEach(function (b, i) {
        row1.appendChild(makeMobileNovelSpine(b, i));
      });

      var plank1 = document.createElement('div');
      plank1.className = 'm-plank';
      plank1.setAttribute('aria-hidden', 'true');
      sub1.appendChild(row1);
      sub1.appendChild(plank1);
      sec.appendChild(sub1);

      for (var i = 0; i < overflowSpines.length; i += 4) {
        var chunk = overflowSpines.slice(i, i + 4);
        var subN = document.createElement('div');
        subN.className = 'm-sub-shelf';
        var rowN = document.createElement('div');
        rowN.className = 'm-books-row m-spines-only';
        chunk.forEach(function (b, j) {
          rowN.appendChild(makeMobileNovelSpine(b, j));
        });
        var plankN = document.createElement('div');
        plankN.className = 'm-plank';
        plankN.setAttribute('aria-hidden', 'true');
        subN.appendChild(rowN);
        subN.appendChild(plankN);
        sec.appendChild(subN);
      }

      mobileStage.appendChild(sec);
    }

    renderDesktop();
    renderMobile();
  }

  function renderFallback() {
    var desktopStage = document.getElementById('desktopStage');
    var mobileStage = document.getElementById('mobileStage');
    var fallback = document.getElementById('novelsFallback');
    if (desktopStage) desktopStage.style.display = 'none';
    if (mobileStage) mobileStage.style.display = 'none';
    if (!fallback) return;

    var links = [];
    var ns = document.querySelector('noscript');
    if (ns) {
      var parsed = new DOMParser().parseFromString(ns.textContent || ns.innerHTML || '', 'text/html');
      var anchors = parsed.querySelectorAll('a[href]');
      anchors.forEach(function (a) {
        links.push({ href: a.getAttribute('href'), text: (a.textContent || '').trim() });
      });
    }

    fallback.textContent = '';
    var note = document.createElement('p');
    note.className = 'novels-fallback-note';
    note.textContent = '책장 데이터를 불러오지 못해 기본 목록을 표시합니다.';
    fallback.appendChild(note);

    var ul = document.createElement('ul');
    ul.className = 'novels-fallback-list';
    links.forEach(function (item) {
      var li = document.createElement('li');
      var a = document.createElement('a');
      a.className = 'novels-fallback-link';
      a.href = item.href;
      a.textContent = item.text;
      li.appendChild(a);
      ul.appendChild(li);
    });
    fallback.appendChild(ul);
    fallback.hidden = false;
  }

  fetchWithTimeout('data/novels.json', FETCH_TIMEOUT_MS)
    .then(function (res) { return res.json(); })
    .then(renderApp)
    .catch(renderFallback);
})();
