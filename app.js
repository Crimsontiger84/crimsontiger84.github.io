(function () {
  'use strict';

  var LOCK_SVG =
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="5" y="11" width="14" height="10" rx="2"/>' +
      '<path d="M8 11V7a4 4 0 0 1 8 0v4"/>' +
    '</svg>';

  // 3 primary category palettes + 2 spare palettes for future categories
  var PALETTES = [
    [ // 0: today (Tomato Red)
      { bg: '#DC4034', fg: '#FFFFFF' },
      { bg: '#F27463', fg: '#111315' },
      { bg: '#FBE5E1', fg: '#111315' },
      { bg: '#F8B4A6', fg: '#111315' }
    ],
    [ // 1: golf (Fresh Emerald Green)
      { bg: '#17975A', fg: '#FFFFFF' },
      { bg: '#E0F4E8', fg: '#111315' },
      { bg: '#27B06B', fg: '#111315' }
    ],
    [ // 2: library (Clear Cobalt Blue)
      { bg: '#1B5EE5', fg: '#FFFFFF' },
      { bg: '#E0EBFE', fg: '#111315' },
      { bg: '#4E84F5', fg: '#FFFFFF' }
    ],
    [ // 3: spare 1 (Warm Amber)
      { bg: '#D97706', fg: '#FFFFFF' },
      { bg: '#FEF3C7', fg: '#111315' },
      { bg: '#F59E0B', fg: '#111315' }
    ],
    [ // 4: spare 2 (Architectural Slate)
      { bg: '#1F2937', fg: '#FFFFFF' },
      { bg: '#E5E7EB', fg: '#111315' },
      { bg: '#4B5563', fg: '#FFFFFF' }
    ]
  ];

  var FEED_TIMEOUT_MS = 6000;
  var CACHE_PREFIX = 'gateway_feed_v1_';

  function getKstNow() {
    var now = new Date();
    var parts = new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      weekday: 'long'
    }).formatToParts(now);
    var map = {};
    parts.forEach(function (p) { map[p.type] = p.value; });
    return {
      year: map.year,
      label: map.year + '년 ' + map.month + '월 ' + map.day + '일 ' + map.weekday,
      iso: map.year + '-' + String(map.month).padStart(2, '0') + '-' + String(map.day).padStart(2, '0')
    };
  }

  function readCache(id) {
    try {
      var raw = window.localStorage.getItem(CACHE_PREFIX + id);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function writeCache(id, payload) {
    try {
      window.localStorage.setItem(CACHE_PREFIX + id, JSON.stringify(payload));
    } catch (_) {
      // Ignore storage errors (private mode / quota)
    }
  }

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

  function enrichSites(data) {
    var catIndex = {};
    var catNames = {};
    data.categories.forEach(function (c, i) {
      catIndex[c.id] = i;
      catNames[c.id] = c.name;
    });

    var counts = {};
    var widthSteps = [114, 102, 96];
    var widthSmSteps = [92, 82, 76];

    return data.sites.map(function (s) {
      var cIdx = catIndex[s.category] != null ? catIndex[s.category] : 0;
      var pos = counts[s.category] || 0;
      counts[s.category] = pos + 1;

      var pal = PALETTES[cIdx % PALETTES.length];
      var tone = pal[pos % pal.length];
      var isLongTitle = (s.name || '').length >= 10;

      // Automatic height rhythm (identical to m1_modern_shelf for current books; balanced 4th-book height)
      var hPct = pos === 0 ? '100%' : (isLongTitle ? '96%' : (pos % 2 === 1 ? '92%' : '85%'));
      var mH = pos === 0 ? '312px' : (isLongTitle ? '302px' : (pos % 2 === 1 ? '288px' : '268px'));
      var mHTab = pos === 0 ? '360px' : (isLongTitle ? '348px' : (pos % 2 === 1 ? '332px' : '310px'));

      return {
        id: s.id,
        category: s.category,
        catName: catNames[s.category] || s.category,
        catDot: pal[0].bg,
        name: s.name,
        url: s.url,
        label: s.label || '',
        summary: s.summary || '',
        cover: s.cover || '',
        external: Boolean(s.external),
        locked: Boolean(s.locked),
        feed: s.feed || null,
        bg: tone.bg,
        fg: tone.fg,
        hPct: hPct,
        mH: mH,
        mHTab: mHTab,
        isLongTitle: isLongTitle,
        w: widthSteps[pos % widthSteps.length],
        wSm: widthSmSteps[pos % widthSmSteps.length]
      };
    });
  }

  function makeSvgLock() {
    var span = document.createElement('span');
    span.innerHTML = LOCK_SVG;
    return span.firstChild;
  }

  function setFootContent(el, site, labelText) {
    el.textContent = '';
    if (site.locked) {
      el.appendChild(makeSvgLock());
      var s = document.createElement('span');
      s.textContent = labelText || '잠금';
      el.appendChild(s);
    } else if (labelText) {
      var t = document.createElement('span');
      t.textContent = labelText;
      el.appendChild(t);
    }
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

  function buildApp(data) {
    var brandEl = document.getElementById('brandTitle');
    var footBrandEl = document.getElementById('footBrand');
    var dateEl = document.getElementById('todayDate');
    var desktopStage = document.getElementById('desktopStage');
    var mobileStage = document.getElementById('mobileStage');

    if (data.title) {
      document.title = data.title;
      brandEl.textContent = data.title;
      footBrandEl.textContent = data.title;
    }

    var kst = getKstNow();
    dateEl.textContent = kst.label;
    dateEl.setAttribute('datetime', kst.iso);

    var sites = enrichSites(data);

    // Track DOM references per site ID for live feed updates
    var refs = {};
    sites.forEach(function (s) {
      refs[s.id] = {
        newsEls: [],
        subEls: [],
        footEls: [],
        badgeEls: [],
        tierLeadEl: null
      };
    });

    function applySiteState(site, state) {
      var r = refs[site.id];
      if (!r) return;
      var mainNews = state.news || site.summary;
      var subNews = state.sub || '';
      var footText = state.foot || site.label;

      r.newsEls.forEach(function (el) {
        el.textContent = mainNews;
      });
      r.subEls.forEach(function (el) {
        el.textContent = subNews;
        el.style.display = subNews ? 'block' : 'none';
      });
      r.footEls.forEach(function (el) {
        setFootContent(el, site, footText);
      });
      r.badgeEls.forEach(function (el) {
        setFootContent(el, site, site.locked ? '비밀번호 필요' : footText);
      });
      if (r.tierLeadEl) {
        r.tierLeadEl.textContent = mainNews;
      }
    }

    // Partition desktop books into balanced shelves along category boundaries when 1 row is too narrow
    function getDesktopTiers(list) {
      var vw = window.innerWidth || 1440;
      var maxRowW = Math.min(vw - 64, vw >= 1680 ? 1728 : 1368);
      var coverW = vw <= 1240 ? 364 : (vw >= 1680 ? 560 : 448);
      var spineScale = vw >= 1680 ? 1.24 : 1;

      function spineW(s) {
        return Math.round((vw <= 1240 ? s.wSm : s.w) * spineScale) + (vw >= 1680 ? 5 : 4);
      }

      var totalW = coverW + list.reduce(function (acc, s) { return acc + spineW(s); }, 0);
      if (totalW <= maxRowW) return [list];

      // Group books by category in declared order
      var groups = [];
      data.categories.forEach(function (c) {
        var g = list.filter(function (s) { return s.category === c.id; });
        if (g.length) groups.push(g);
      });

      // Pack contiguous category groups into balanced tiers (e.g. today / golf + library)
      var tiers = [];
      var cur = [];
      var curW = coverW;

      function pushGroup(g) {
        var gw = g.reduce(function (acc, s) { return acc + spineW(s); }, 0);
        if (cur.length > 0 && curW + gw > maxRowW) {
          tiers.push(cur);
          cur = [];
          curW = coverW;
        }
        if (coverW + gw > maxRowW && g.length > 1) {
          // Single category exceeds row width: split evenly without leaving an orphan
          var mid = Math.ceil(g.length / 2);
          pushGroup(g.slice(0, mid));
          pushGroup(g.slice(mid));
          return;
        }
        cur = cur.concat(g);
        curW += gw;
      }

      // If 2+ groups fit better split evenly by count (e.g. 3 + 4 instead of 5 + 2), balance across 2 tiers
      if (groups.length >= 2) {
        var bestSplit = -1;
        var bestDiff = Infinity;
        for (var k = 1; k < groups.length; k++) {
          var left = [].concat.apply([], groups.slice(0, k));
          var right = [].concat.apply([], groups.slice(k));
          var lw = coverW + left.reduce(function (a, s) { return a + spineW(s); }, 0);
          var rw = coverW + right.reduce(function (a, s) { return a + spineW(s); }, 0);
          if (lw <= maxRowW && rw <= maxRowW) {
            var diff = Math.abs(left.length - right.length);
            if (diff < bestDiff) {
              bestDiff = diff;
              bestSplit = k;
            }
          }
        }
        if (bestSplit !== -1) {
          return [
            [].concat.apply([], groups.slice(0, bestSplit)),
            [].concat.apply([], groups.slice(bestSplit))
          ];
        }
      }

      groups.forEach(pushGroup);
      if (cur.length) tiers.push(cur);
      return tiers;
    }

    function renderDesktop() {
      desktopStage.textContent = '';
      var tiers = getDesktopTiers(sites);
      desktopStage.classList.toggle('is-multi', tiers.length > 1);

      tiers.forEach(function (tierBooks) {
        var unit = document.createElement('section');
        unit.className = 'shelf-unit';

        var row = document.createElement('div');
        row.className = 'series-row';

        var volumes = [];
        var hoverTimer = null;

        function activate(targetVol) {
          if (targetVol.classList.contains('active')) return;
          volumes.forEach(function (v) { v.classList.remove('active'); });
          targetVol.classList.add('active');
        }

        tierBooks.forEach(function (s, idx) {
          var vol = document.createElement('div');
          vol.className = 'volume' + (idx === 0 ? ' active' : '');
          if (s.isLongTitle) vol.setAttribute('data-long', '1');
          vol.style.setProperty('--bg', s.bg);
          vol.style.setProperty('--fg', s.fg);
          vol.style.setProperty('--h-pct', s.hPct);
          vol.style.setProperty('--w', s.w + 'px');
          vol.style.setProperty('--w-sm', s.wSm + 'px');

          // Spine link
          var spine = document.createElement('a');
          spine.className = 'spine';
          spine.href = s.url;
          if (s.external) {
            spine.target = '_blank';
            spine.rel = 'noopener';
          }

          var spTop = document.createElement('span');
          spTop.className = 'spine-top';
          spTop.textContent = s.catName;

          var spTitle = document.createElement('h2');
          spTitle.className = 'spine-title';
          spTitle.textContent = s.name + (s.external ? ' ↗' : '');

          var spFoot = document.createElement('span');
          spFoot.className = 'spine-foot';
          setFootContent(spFoot, s, s.label);
          refs[s.id].footEls.push(spFoot);

          spine.appendChild(spTop);
          spine.appendChild(spTitle);
          spine.appendChild(spFoot);

          // Unfolding cover link
          var cover = document.createElement('a');
          cover.className = 'cover-panel';
          cover.href = s.url;
          cover.tabIndex = -1;
          if (s.external) {
            cover.target = '_blank';
            cover.rel = 'noopener';
          }

          var inner = document.createElement('div');
          inner.className = 'cover-inner';

          var head = document.createElement('div');
          head.className = 'cover-head';

          var meta = document.createElement('div');
          meta.className = 'cover-meta';

          var metaCat = document.createElement('span');
          metaCat.textContent = s.catName;

          var metaBadge = document.createElement('span');
          metaBadge.className = 'cover-meta-badge';
          setFootContent(metaBadge, s, s.locked ? '비밀번호 필요' : s.label);
          refs[s.id].badgeEls.push(metaBadge);

          meta.appendChild(metaCat);
          meta.appendChild(metaBadge);

          var cTitle = document.createElement('h3');
          cTitle.className = 'cover-title';
          cTitle.textContent = s.name + (s.external ? ' ↗' : '');

          var cNews = document.createElement('p');
          cNews.className = 'cover-news';
          cNews.textContent = s.summary;
          refs[s.id].newsEls.push(cNews);

          var cSub = document.createElement('p');
          cSub.className = 'cover-sub';
          cSub.style.display = 'none';
          refs[s.id].subEls.push(cSub);

          head.appendChild(meta);
          head.appendChild(cTitle);
          head.appendChild(cNews);
          head.appendChild(cSub);

          var art = document.createElement('div');
          art.className = 'cover-art' + (s.cover ? '' : ' is-empty');
          attachCoverImg(art, s.cover, function () {
            art.classList.add('is-empty');
          });

          inner.appendChild(head);
          inner.appendChild(art);
          cover.appendChild(inner);

          // Pure hover-intent debounce (110ms): smooth, non-flickering, never blocks final target
          spine.addEventListener('pointerenter', function (e) {
            if (e.pointerType !== 'mouse') return;
            if (vol.classList.contains('active')) return;
            clearTimeout(hoverTimer);
            hoverTimer = setTimeout(function () { activate(vol); }, 110);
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

    function makeMobileSpine(s) {
      var a = document.createElement('a');
      a.className = 'm-spine';
      if (s.isLongTitle) a.setAttribute('data-long', '1');
      a.href = s.url;
      if (s.external) {
        a.target = '_blank';
        a.rel = 'noopener';
      }
      a.style.setProperty('--bg', s.bg);
      a.style.setProperty('--fg', s.fg);
      a.style.setProperty('--m-h', s.mH);
      a.style.setProperty('--m-h-tab', s.mHTab);

      var title = document.createElement('span');
      title.className = 'm-spine-title';
      title.textContent = s.name;
      a.appendChild(title);

      var isNovels = Boolean(s.feed && s.feed.type === 'novels');
      if (s.locked || s.external || isNovels) {
        var foot = document.createElement('span');
        foot.className = 'm-spine-foot';
        if (s.locked) {
          foot.appendChild(makeSvgLock());
        } else if (s.external) {
          foot.textContent = '↗';
        } else {
          setFootContent(foot, s, s.label);
          refs[s.id].footEls.push(foot);
        }
        a.appendChild(foot);
      }
      return a;
    }

    function renderMobile() {
      mobileStage.textContent = '';

      data.categories.forEach(function (cat) {
        var tierBooks = sites.filter(function (s) { return s.category === cat.id; });
        if (!tierBooks.length) return;

        var firstBook = tierBooks[0];
        var restBooks = tierBooks.slice(1);
        var primarySpines = restBooks.slice(0, 3);
        var overflowSpines = restBooks.slice(3);

        var sec = document.createElement('section');
        sec.className = 'm-tier';
        sec.setAttribute('aria-label', cat.name + ' 서가');

        var head = document.createElement('div');
        head.className = 'm-tier-head';

        var catRow = document.createElement('span');
        catRow.className = 'm-tier-cat';
        var dot = document.createElement('span');
        dot.className = 'm-tier-dot';
        dot.style.setProperty('--dot', firstBook.catDot);
        dot.setAttribute('aria-hidden', 'true');
        catRow.appendChild(dot);
        catRow.appendChild(document.createTextNode(cat.name));

        head.appendChild(catRow);
        sec.appendChild(head);

        // First sub-shelf: Face-out first book + up to 3 upright spines
        var sub1 = document.createElement('div');
        sub1.className = 'm-sub-shelf';

        var row1 = document.createElement('div');
        row1.className = 'm-books-row' + (primarySpines.length === 1 ? ' m-pair' : '');

        var coverBook = document.createElement('a');
        coverBook.className = 'm-cover-book';
        coverBook.href = firstBook.url;
        if (firstBook.external) {
          coverBook.target = '_blank';
          coverBook.rel = 'noopener';
        }
        coverBook.style.setProperty('--bg', firstBook.bg);
        coverBook.style.setProperty('--fg', firstBook.fg);

        var cHead = document.createElement('div');
        cHead.className = 'm-cover-head';

        var cTitle = document.createElement('h2');
        cTitle.className = 'm-cover-title';
        cTitle.textContent = firstBook.name + (firstBook.external ? ' ↗' : '');

        var cNews = document.createElement('p');
        cNews.className = 'm-cover-news';
        cNews.textContent = firstBook.summary;
        refs[firstBook.id].newsEls.push(cNews);

        cHead.appendChild(cTitle);
        cHead.appendChild(cNews);

        var cArt = document.createElement('div');
        cArt.className = 'm-cover-art';
        attachCoverImg(cArt, firstBook.cover);

        coverBook.appendChild(cHead);
        coverBook.appendChild(cArt);
        row1.appendChild(coverBook);

        primarySpines.forEach(function (b) {
          row1.appendChild(makeMobileSpine(b));
        });

        var plank1 = document.createElement('div');
        plank1.className = 'm-plank';
        plank1.setAttribute('aria-hidden', 'true');

        sub1.appendChild(row1);
        sub1.appendChild(plank1);
        sec.appendChild(sub1);

        // Overflow sub-shelves if a category grows beyond 4 books
        for (var i = 0; i < overflowSpines.length; i += 4) {
          var chunk = overflowSpines.slice(i, i + 4);
          var subN = document.createElement('div');
          subN.className = 'm-sub-shelf';
          var rowN = document.createElement('div');
          rowN.className = 'm-books-row m-spines-only';
          chunk.forEach(function (b) { rowN.appendChild(makeMobileSpine(b)); });
          var plankN = document.createElement('div');
          plankN.className = 'm-plank';
          plankN.setAttribute('aria-hidden', 'true');
          subN.appendChild(rowN);
          subN.appendChild(plankN);
          sec.appendChild(subN);
        }

        mobileStage.appendChild(sec);
      });
    }

    renderDesktop();
    renderMobile();

    // 1. Apply cached feed values immediately if available
    sites.forEach(function (s) {
      if (!s.feed) return;
      var cached = readCache(s.id);
      if (cached) applySiteState(s, cached);
    });

    // 2. Fetch live feeds independently (6s timeout each; books feed deferred after paint)
    function loadRssFeed(site) {
      fetchWithTimeout(site.feed.url, FEED_TIMEOUT_MS)
        .then(function (res) { return res.text(); })
        .then(function (xmlText) {
          var doc = new DOMParser().parseFromString(xmlText, 'application/xml');
          if (doc.querySelector('parsererror')) throw new Error('XML parse error');
          var nodes = doc.querySelectorAll('item > title');
          var maxItems = site.feed.items || 1;
          var titles = [];
          for (var i = 0; i < nodes.length && titles.length < maxItems; i++) {
            var txt = (nodes[i].textContent || '').trim();
            if (txt) titles.push(txt);
          }
          if (!titles.length) return;
          var state = {
            news: titles[0],
            sub: maxItems >= 2 && titles[1] ? titles[1] : '',
            foot: site.label
          };
          writeCache(site.id, state);
          applySiteState(site, state);
        })
        .catch(function () {
          // Keep cached or default summary silently
        });
    }

    function loadBooksFeed(site) {
      fetchWithTimeout(site.feed.url, FEED_TIMEOUT_MS)
        .then(function (res) { return res.json(); })
        .then(function (json) {
          var arr = Array.isArray(json) ? json : (Array.isArray(json.books) ? json.books : []);
          var completed = arr.filter(function (b) { return b && b.status === 'completed'; });
          var total = completed.length;
          var thisYearCount = completed.filter(function (b) {
            return String(b.year) === String(kst.year);
          }).length;
          var goal = site.feed.goal || 60;
          var state = {
            news: '올해 ' + goal + '권 중 ' + thisYearCount + '권 · 누적 ' + total + '권',
            sub: '',
            foot: thisYearCount + ' / ' + goal + '권'
          };
          writeCache(site.id, state);
          applySiteState(site, state);
        })
        .catch(function () {
          // Keep cached or default summary silently
        });
    }

    function loadNovelsFeed(site) {
      fetchWithTimeout(site.feed.url, FEED_TIMEOUT_MS)
        .then(function (res) { return res.json(); })
        .then(function (json) {
          var arr = Array.isArray(json) ? json : (Array.isArray(json.books) ? json.books : []);
          if (!arr.length) return;
          var names = arr.map(function (b) { return b && b.name ? String(b.name).trim() : ''; }).filter(Boolean);
          if (!names.length) return;
          var state = {
            news: names.join(' · '),
            sub: '',
            foot: '소설 ' + arr.length + '권'
          };
          writeCache(site.id, state);
          applySiteState(site, state);
        })
        .catch(function () {
          // Keep cached or default summary silently
        });
    }

    sites.forEach(function (s) {
      if (!s.feed) return;
      if (s.feed.type === 'rss') {
        loadRssFeed(s);
      } else if (s.feed.type === 'books') {
        // Defer large books JSON until after initial paint
        setTimeout(function () { loadBooksFeed(s); }, 180);
      } else if (s.feed.type === 'novels') {
        loadNovelsFeed(s);
      }
    });
  }

  fetch('data/sites.json')
    .then(function (res) {
      if (!res.ok) throw new Error('sites.json HTTP ' + res.status);
      return res.json();
    })
    .then(buildApp)
    .catch(function () {
      // Fallback: leave page clean if data/sites.json cannot be loaded
    });
})();
