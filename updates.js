(() => {
  const byId = id => document.getElementById(id);
  const latestGrid = byId('latest-updates-grid');
  const status = byId('updates-status');
  const back = document.querySelector('.updates-back');
  const gameUrl = id => '/updates?game=' + id;
  const newestFirst = (a, b) => b.date.localeCompare(a.date);
  const gameIds = post => [post.universeId, ...(post.relatedGameIds || [])];
  const selectedGame = () => Number(new URLSearchParams(location.search).get('game'));
  const savedIcon = id => '/assets/updates/icon-' + id + '.png';
  const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });
  const shortDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
  let catalogue = new Map();
  let refresh = () => {};

  // The shared client sends the snapshot first, then live Roblox data.
  const updates = byId('updates') || byId('latest-updates');
  updates.addEventListener('cataloguechange', event => {
    catalogue = new Map(event.detail.map(game => [game.universeId, game]));
    refresh();
  });

  function setDate(node, date, format = dateFormat) {
    node.dateTime = date;
    node.textContent = format.format(new Date(date));
  }

  function setCover(image, src, fallback = PLACEHOLDER) {
    image.onerror = () => {
      image.onerror = null;
      if (fallback !== PLACEHOLDER) setCover(image, fallback);
      else image.src = PLACEHOLDER;
    };
    image.src = src;
  }

  // Use the locally saved icons until Roblox returns a fresh one.
  async function loadGameIcons(images) {
    const ids = [...images.keys()];
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50).join(',');
      try {
        const icons = await fetchJson(API_BASE + '/api/game-icons?universeIds=' + batch);
        for (const { targetId, state, imageUrl } of icons) {
          const image = images.get(targetId);
          if (image && state === 'Completed' && validThumbnail(imageUrl)) setCover(image, imageUrl, image.src);
        }
      } catch { /* Keep the local images. */ }
    }
  }

  function createUpdateCard(post) {
    const card = byId('update-card').content.firstElementChild.cloneNode(true);
    card.href = '/updates?post=' + encodeURIComponent(post.slug);
    setCover(card.querySelector('.update-cover'), post.cover);
    setDate(card.querySelector('.date-long'), post.date);
    setDate(card.querySelector('.date-short'), post.date, shortDate);
    card.querySelector('h2, h3').textContent = post.title;
    card.querySelector('p').textContent = window.DuckMarkdown.render(post.body || '').excerpt;
    return card;
  }

  async function showLatest() {
    const limit = 3;
    latestGrid.setAttribute('aria-busy', 'true');
    for (let i = 0; i < limit; i++) latestGrid.append(element('div', 'latest-placeholder'));
    try {
      const posts = (await loadPosts()).sort(newestFirst).slice(0, limit);
      if (!posts.length) {
        latestGrid.replaceChildren(element('p', 'section-subtitle', 'No updates yet.'));
        return;
      }
      const cards = posts.map(createUpdateCard);
      const labels = cards.map(card => card.querySelector('[data-game-name]'));
      refresh = () => posts.forEach(({ universeId }, index) => {
        const game = catalogue.get(universeId) || DUCK_PLACES_UPDATE_GAMES.find(g => g.universeId === universeId);
        labels[index].textContent = game?.name?.trim() || 'Duck Places';
      });
      refresh();
      latestGrid.replaceChildren(...cards);
    } catch (error) {
      console.error(error);
      latestGrid.replaceChildren(element('p', 'section-subtitle', 'We couldn’t load the latest updates.'));
    } finally {
      latestGrid.setAttribute('aria-busy', 'false');
    }
  }

  function showFeed(posts) {
    const feed = byId('updates-feed');
    const grid = byId('updates-grid');
    const nav = byId('updates-games');
    const allGames = nav.querySelector('a');
    const links = new Map();
    const icons = new Map();
    const cards = posts.map(post => {
      const ids = gameIds(post);
      for (const id of ids) {
        if (links.has(id)) continue;
        const link = document.createElement('a');
        link.href = gameUrl(id);
        const icon = new Image(40, 40);
        icon.alt = '';
        setCover(icon, savedIcon(id), post.cover);
        link.append(icon, document.createElement('span'));
        nav.append(link);
        links.set(id, link);
        icons.set(id, icon);
      }
      const card = createUpdateCard(post);
      grid.append(card);
      return { card, ids, path: card.getAttribute('href'), label: card.querySelector('[data-game-name]') };
    });
    loadGameIcons(icons);
    refresh = () => {
      for (const [id, link] of links) {
        link.querySelector('span').textContent = catalogue.get(id)?.name.trim() || 'Duck Places';
      }
      renderCards();
    };

    // One release can cover multiple games. Keep the chosen game for Play and Back.
    function renderCards() {
      const game = selectedGame();
      const filtered = links.has(game);
      for (const { card, ids, path, label } of cards) {
        card.hidden = filtered && !ids.includes(game);
        const id = filtered && !card.hidden ? game : ids[0];
        label.textContent = links.get(id).textContent;
        card.href = id === ids[0] ? path : path + '&game=' + id;
      }
    }

    function applyFilter() {
      const current = links.get(selectedGame()) || allGames;
      nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
      current.setAttribute('aria-current', 'page');
      renderCards();
      // Reveal a deep-linked filter without scrolling the document.
      if (nav.scrollWidth > nav.clientWidth) {
        nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
      } else if (current.offsetTop < nav.scrollTop || current.offsetTop + current.offsetHeight > nav.scrollTop + nav.clientHeight) {
        nav.scrollTop = current.offsetTop;
      }
    }
    nav.addEventListener('click', event => {
      const link = event.target.closest('a');
      if (!link || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (location.href !== link.href) history.pushState(null, '', link.href);
      applyFilter();
      if (grid.getBoundingClientRect().top < 0) feed.scrollIntoView({ behavior: 'instant' });
    });
    window.addEventListener('popstate', applyFilter);
    refresh();
    feed.hidden = false;
    applyFilter();
  }

  function setupContents(sections) {
    if (!sections.length) return;
    const mobile = byId('mobile-contents');
    const desktop = byId('update-contents');
    desktop.hidden = mobile.hidden = false;
    for (const list of document.querySelectorAll('.contents-links')) {
      for (const { id, text, level } of sections) {
        const link = document.createElement('a');
        link.href = '#' + id;
        link.textContent = text;
        link.classList.toggle('subsection', level > 2);
        list.append(link);
      }
    }
    mobile.addEventListener('click', event => {
      if (event.target.closest('a')) mobile.open = false;
    });
    const links = [...desktop.querySelectorAll('a')];
    const headings = sections.map(section => byId(section.id));
    const header = document.querySelector('.site-header');
    let active;
    function highlight() {
      const top = header.offsetHeight + 60;
      const bottom = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      const index = bottom ? headings.length - 1 : headings.findLastIndex(heading => heading.getBoundingClientRect().top <= top);
      const next = links[Math.max(index, 0)];
      if (active === next) return;
      active?.removeAttribute('aria-current');
      active = next;
      active.setAttribute('aria-current', 'location');
      const list = active.parentElement;
      if (active.offsetTop < list.scrollTop || active.offsetTop + active.offsetHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = active.offsetTop;
      }
    }
    window.addEventListener('scroll', highlight, { passive: true });
    window.addEventListener('resize', highlight);
    highlight();
    // The article arrives after the browser's initial fragment navigation.
    const anchor = headings.find(node => '#' + encodeURIComponent(node.id) === location.hash);
    if (anchor) document.fonts.ready.then(() => anchor.scrollIntoView({ behavior: 'instant' }));
  }

  function showArticle(post, gameId) {
    const article = window.DuckMarkdown.render(post.body);
    document.title = post.title + ' | Duck Places';
    document.querySelector('meta[name=description]').content = article.excerpt.slice(0, 160);
    byId('update-game-link').href = gameUrl(gameId);
    const icon = byId('update-icon');
    setCover(icon, savedIcon(gameId), post.cover);
    loadGameIcons(new Map([[gameId, icon]]));
    if (post.version) {
      byId('update-version').textContent = post.version;
      byId('update-version').hidden = false;
    }
    byId('update-title').textContent = post.title;
    setDate(byId('update-date'), post.date);
    byId('update-duration').textContent = article.minutes + ' min read';
    byId('update-body').innerHTML = article.html;
    if (post.slug === 'snipe-christmas-update') setupChristmasMedia(byId('update-body'));

    // Refresh only the game panel and badges. Never reset scroll or video playback.
    const thumbnail = byId('game-thumbnail');
    let previous;
    refresh = () => {
      const game = catalogue.get(gameId);
      if (!game) {
        document.querySelector('.update-sidebar').classList.add('unlisted-game');
        document.querySelector('[data-game-name]').textContent = 'Duck Places';
        return;
      }
      document.querySelectorAll('[data-game-name]').forEach(label => { label.textContent = game.name.trim(); });
      if (game.thumbnail !== previous) {
        previous = game.thumbnail;
        const local = '/assets/updates/' + gameId + '.webp';
        if (game.thumbnail === PLACEHOLDER) setCover(thumbnail, local);
        else setCover(thumbnail, game.thumbnail, local);
      }
      byId('update-play').href = game.robloxUrl;
      byId('update-play').setAttribute('aria-label', 'Play ' + game.name.trim() + ' on Roblox');
      for (const [id, value] of [['update-online', game.playing], ['update-visits', game.visits]]) {
        const exact = Number.isFinite(value) ? value.toLocaleString('en-US') : '—';
        byId(id).textContent = id === 'update-online' ? exact : formatNumber(value);
        byId(id).title = exact;
      }
    };
    refresh();
    byId('update-layout').hidden = back.hidden = false;
    setupContents(article.sections);
  }

  // Keep the regular Markdown image and video as a fallback if the article is edited.
  function setupChristmasMedia(body) {
    const video = body.querySelector('video[src="/assets/updates/snipe-christmas-trailer.mp4"]');
    const cover = body.querySelector('img[src="/assets/updates/snipe-christmas-cover.png"]');
    if (!video || !cover || !cover.parentElement.nextElementSibling?.contains(video)) return;
    body.classList.add('christmas-update');
    const hero = cover.parentElement;
    const player = video.parentElement;
    hero.classList.add('trailer');
    player.hidden = true;
    const start = document.createElement('button');
    start.type = 'button';
    start.setAttribute('aria-label', video.getAttribute('aria-label'));
    start.innerHTML = '<span class="watch"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 3.9c0-1.6 1.6-2.2 2.8-1.5l10 6.1c1.2.7 1.2 2.3 0 3l-10 6.1C5.6 18.3 4 17.7 4 16.1Z" fill="currentColor"/></svg>Watch trailer<small>0:37</small></span>';
    cover.loading = 'eager';
    cover.fetchPriority = 'high';
    start.prepend(cover);
    hero.append(start);
    video.poster = cover.src;
    start.addEventListener('click', () => {
      hero.hidden = true;
      player.hidden = false;
      video.focus({ preventScroll: true });
      video.play().catch(() => { /* Keep native controls available if playback is blocked. */ });
    });
    video.addEventListener('ended', () => {
      const focused = document.activeElement === video;
      player.hidden = true;
      hero.hidden = false;
      if (focused) start.focus({ preventScroll: true });
    });

    // Let readers inspect the small quest and reward labels on a phone.
    const modal = document.createElement('dialog');
    modal.className = 'screenshot-view';
    modal.setAttribute('aria-label', 'Game screenshot');
    modal.innerHTML = '<button type="button" aria-label="Close screenshot">×</button><div><img alt=""></div>';
    if (!modal.showModal) return;
    document.body.append(modal);
    const large = modal.querySelector('img');
    modal.addEventListener('click', event => {
      if (event.target === large) large.classList.toggle('actual-size');
      else modal.close();
    });
    for (const image of body.querySelectorAll('img')) {
      if (image === cover) continue;
      if (image.src.endsWith('-ticket.png')) {
        image.parentElement.classList.add('premium');
        continue;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'screenshot';
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-label', 'Enlarge image. ' + image.alt);
      image.replaceWith(button);
      button.append(image);
      button.addEventListener('click', () => {
        large.classList.remove('actual-size');
        large.src = image.src;
        large.alt = image.alt;
        modal.showModal();
      });
    }
  }

  async function loadEditorPosts() {
    if (['duckplaces.com', 'www.duckplaces.com', 'duckplaces.vercel.app'].includes(location.hostname)) {
      // Some resolvers still point the editor subdomain at the old Pages host.
      for (const host of ['admin.duckplaces.com', 'duckplaces-admin.vercel.app']) {
        try {
          const feed = await fetch('https://' + host + '/api/feed', {
            credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(3500)
          });
          if (feed.ok) {
            const posts = await feed.json();
            if (Array.isArray(posts) && posts.length) return posts;
          }
        } catch { /* Keep the static archive available if both endpoints are offline. */ }
      }
    }
  }

  async function loadPosts() {
    const [live, archive] = await Promise.all([
      loadEditorPosts(),
      fetch('/updates.json', { cache: 'no-cache', signal: AbortSignal.timeout(7000) })
        .then(response => response.ok ? response.json() : null)
        .catch(() => null)
    ]);
    if (!Array.isArray(archive)) {
      if (live) return live;
      throw new Error('Updates unavailable');
    }
    if (!live) return archive;
    // Only include explicit GitHub releases. Never resurrect deleted editor posts.
    const published = new Set(live.map(post => post.slug));
    return live.concat(archive.filter(post => post.source === 'github' && !published.has(post.slug)));
  }

  document.addEventListener('DOMContentLoaded', async () => {
    if (latestGrid) return showLatest();
    const slug = new URLSearchParams(location.search).get('post');
    try {
      const posts = await loadPosts();
      status.hidden = true;
      if (slug !== null) {
        const post = posts.find(item => item.slug === slug);
        if (post) {
          const requested = selectedGame();
          const id = gameIds(post).includes(requested) ? requested : post.universeId;
          startCatalogue(DUCK_PLACES_UPDATE_GAMES.filter(game => game.universeId === id));
          return showArticle(post, id);
        }
        status.textContent = 'This update could not be found.';
        back.hidden = false;
      } else if (posts.length) {
        const ids = new Set(posts.flatMap(gameIds));
        startCatalogue(DUCK_PLACES_UPDATE_GAMES.filter(game => ids.has(game.universeId)));
        return showFeed(posts.sort(newestFirst));
      } else {
        status.textContent = 'No updates yet.';
      }
    } catch (error) {
      console.error(error);
      status.textContent = 'We couldn’t load the updates. Please try again.';
      back.hidden = false;
    }
    status.hidden = false;
  });
})();
