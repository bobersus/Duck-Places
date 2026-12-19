(() => {
  'use strict';

  // Read the launch fragment before loading preview media. Never put it in a query or link.
  const sessionKey = 'duckplaces:editor';
  let token = '';
  try { token = sessionStorage.getItem(sessionKey) || ''; } catch { /* Memory only. */ }
  function readLaunchKey() {
    const key = new URLSearchParams(location.hash.slice(1)).get('key');
    if (key !== null) history.replaceState(null, '', location.pathname);
    return key;
  }
  let launchKey = readLaunchKey();
  function rememberToken(value) {
    token = value;
    try { sessionStorage.setItem(sessionKey, value); } catch { /* Memory only. */ }
  }
  function forgetToken() {
    token = '';
    try { sessionStorage.removeItem(sessionKey); } catch { /* Memory only. */ }
  }

  const transliteration = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y',
    к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
    х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'
  };
  function makeSlug(title) {
    return title.toLowerCase().replace(/[а-яё]/g, c => transliteration[c])
      .normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-')
      .replace(/^-/, '').slice(0, 100).replace(/-$/, '');
  }
  function today() {
    const date = new Date();
    return new Date(date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const byId = id => document.getElementById(id);
    const form = byId('article-form');
    const picker = byId('posts');
    const game = byId('game');
    const slug = byId('slug');
    const settings = byId('post-settings');
    const title = byId('title');
    const mediaFile = byId('media-file');
    const coverFile = byId('cover-file');
    const body = window.createArticleEditor({
      changed() {
        showError();
        updateStatus();
        clearTimeout(renderTimer);
        renderTimer = setTimeout(updateReadingTime, 160);
      },
      showError,
      chooseFile: () => mediaFile.click(),
      uploadFile: file => attach(file, false)
    });
    const cover = byId('cover');
    const fields = ['title', 'slug', 'date', 'version', 'cover'];
    const dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'long', timeZone: 'UTC' });
    let posts = [];
    let selected = '';
    let saved = '';
    let customSlug = false;
    let busy = false;
    let renderTimer;
    let minutes;
    let loginMethod;
    let site;
    let savedLabel;
    let directUpload = false;
    let github = false;

    async function request(path, method = 'GET', body, type) {
      const signed = token && !path.startsWith('/api/login/');
      const headers = signed ? { Authorization: 'Bearer ' + token } : {};
      if (type) headers['Content-Type'] = type;
      let response;
      try {
        response = await fetch(path, { method, headers, body, redirect: 'error', credentials: 'omit' });
      } catch {
        throw new Error('Нет связи с редактором. Попробуйте ещё раз.');
      }
      if (response.status === 401 && signed) {
        forgetToken();
        if (path === '/api/session') return request(path);
        if (path !== '/api/logout') showGate();
        throw new Error('Сеанс завершён. Войдите снова.');
      }
      if (response.status === 429) throw new Error('Слишком много попыток. Попробуйте позже.');
      if (path === '/api/login/verify' && response.status === 403) {
        throw new Error('Код неверный или устарел. Проверьте цифры или запросите новый код.');
      }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Не удалось выполнить запрос.');
      return result;
    }

    const catalogue = new Map(window.DUCK_PLACES_SNAPSHOT.games.map(g => [g.universeId, g.name.trim()]));
    const games = DUCK_PLACES_UPDATE_GAMES.map(({ universeId, name }) =>
      new Option(catalogue.get(universeId) || name || String(universeId), universeId));
    games.sort((a, b) => a.text.localeCompare(b.text));
    game.append(...games);
    const addGame = byId('add-game');
    let related = new Set();
    function renderRelated() {
      related.delete(Number(game.value));
      byId('related-count').textContent = '(' + related.size + ')';
      const available = games.filter(option => option.value !== game.value && !related.has(Number(option.value)));
      addGame.replaceChildren(addGame.options[0], ...available.map(option => option.cloneNode(true)));
      addGame.value = '';
      addGame.disabled = !available.length;
      const list = byId('related-list');
      list.replaceChildren();
      for (const id of related) {
        const name = games.find(option => Number(option.value) === id)?.text || String(id);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = name;
        remove.setAttribute('aria-label', 'Убрать игру ' + name);
        remove.title = 'Убрать игру';
        remove.addEventListener('click', () => {
          related.delete(id);
          renderRelated();
          showError();
          updateStatus();
          addGame.focus();
        });
        list.append(remove);
      }
    }

    function currentPost() {
      const post = { universeId: Number(game.value) };
      if (related.size) post.relatedGameIds = [...related];
      for (const id of fields) post[id] = byId(id).value;
      post.body = body.value;
      return post;
    }
    const dirty = () => saved && saved !== JSON.stringify(currentPost());
    const canLeave = () => !busy && (!dirty() || confirm('В этой статье есть несохранённые изменения. Отменить их?'));
    function showError(text = '') {
      byId('error').textContent = text;
      byId('error').hidden = !text;
    }
    function updateStatus(message) {
      byId('status').textContent = message || (dirty() ? 'Есть изменения' : selected ? savedLabel : 'Новая статья');
      byId('save').disabled = busy || !dirty();
    }
    function setBusy(message) {
      busy = Boolean(message);
      body.lock(busy);
      byId('fields').disabled = picker.disabled = byId('new-post').disabled = byId('logout').disabled = busy;
      updateStatus(message);
    }
    function updateMeta() {
      const date = byId('date').valueAsDate;
      byId('preview-meta').textContent = [date && dateFormat.format(date), minutes && minutes + ' мин чтения'].filter(Boolean).join('  ·  ');
    }
    function updateReadingTime() {
      minutes = body.value.trim() ? window.DuckMarkdown.render(body.value).minutes : 0;
      updateMeta();
    }
    function sizeTitle() {
      if (!title.clientWidth) return;
      title.style.height = 'auto';
      title.style.height = title.scrollHeight + 'px';
    }
    window.addEventListener('resize', sizeTitle);
    new ResizeObserver(([entry]) => {
      document.documentElement.style.setProperty('--commands-height', entry.target.offsetHeight + 'px');
    }).observe(form.querySelector('.commands'));
    function renderPreview() {
      byId('preview-game').textContent = game.value ? game.selectedOptions[0].text : 'Выберите игру';
      byId('preview-version').textContent = byId('version').value.trim();
      sizeTitle();
      updateMeta();
      const image = byId('thumbnail');
      const src = cover.value.trim();
      const allowed = /^(?:https:\/\/|\/assets\/updates\/)/i.test(src);
      byId('insert-cover').disabled = !allowed;
      if (!allowed) {
        image.hidden = true;
        image.removeAttribute('src');
      } else if (image.getAttribute('src') !== src) {
        image.src = src;
      }
    }
    byId('thumbnail').onload = () => { byId('thumbnail').hidden = false; };
    byId('thumbnail').onerror = () => { byId('thumbnail').hidden = true; };

    function setPosts(list) {
      posts = list.sort((a, b) => b.date.localeCompare(a.date));
    }
    function load(post, afterSave = false) {
      selected = post?.slug || '';
      customSlug = false;
      picker.replaceChildren();
      if (!post) picker.append(new Option('Новая статья', ''));
      for (const item of posts) picker.append(new Option(item.title, item.slug));
      picker.value = selected;
      slug.readOnly = Boolean(post);
      for (const id of fields) byId(id).value = post?.[id] || '';
      game.value = post?.universeId || '';
      related = new Set(post?.relatedGameIds);
      if (!afterSave) {
        settings.open = !post;
        byId('related-games').open = false;
        body.load(post?.body || '');
      }
      renderRelated();
      if (!post) byId('date').value = today();
      const open = byId('open-post');
      open.hidden = !post;
      if (post) open.href = new URL('/updates?post=' + encodeURIComponent(selected), site).href;
      else open.removeAttribute('href');
      saved = JSON.stringify(currentPost());
      showError();
      updateStatus();
      clearTimeout(renderTimer);
      updateReadingTime();
      renderPreview();
    }
    function switchPost(post) {
      if (!canLeave()) { picker.value = selected; return; }
      load(post);
      window.scrollTo({ top: 0, behavior: 'instant' });
      if (!post) byId('title').focus();
    }
    picker.addEventListener('change', () => switchPost(posts.find(item => item.slug === picker.value)));
    byId('new-post').addEventListener('click', () => switchPost());
    byId('logout').addEventListener('click', async () => {
      if (!canLeave()) return;
      saved = '';
      try { await request('/api/logout', 'POST'); } catch { /* Still clear the local session. */ }
      forgetToken();
      location.reload();
    });
    window.addEventListener('beforeunload', event => {
      if (dirty() || busy) { event.preventDefault(); event.returnValue = true; }
    });

    form.addEventListener('invalid', event => {
      if (settings.contains(event.target)) settings.open = true;
    }, true);
    title.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        body.focus();
      }
    });
    byId('fields').addEventListener('input', ({ target }) => {
      if (target.type === 'file' || target.isContentEditable) return;
      if (target === title) title.value = title.value.replace(/[\r\n]+/g, ' ');
      if (target === addGame && addGame.value) related.add(Number(addGame.value));
      if (target === game || target === addGame) renderRelated();
      if (target === slug) customSlug = Boolean(slug.value);
      if (!selected && !customSlug && target === byId('title')) {
        slug.value = makeSlug(target.value) || (target.value.trim() ? 'update-' + today() : '');
      }
      showError();
      updateStatus();
      renderPreview();
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy || !dirty()) return;
      const post = currentPost();
      if (!post.body.trim() || post.body.length > 100000) {
        showError(post.body.trim() ? 'Сократите статью до 100 000 символов.' : 'Добавьте текст статьи.');
        body.focus();
        return;
      }
      const focused = document.activeElement;
      const path = selected ? '/api/posts/' + encodeURIComponent(selected) : '/api/posts';
      setBusy('Сохраняем…');
      showError();
      try {
        const result = await request(path, selected ? 'PUT' : 'POST', JSON.stringify(post), 'application/json');
        setPosts([result, ...posts.filter(item => item.slug !== result.slug)]);
        load(result, true);
      } catch (error) { showError(error.message); }
      finally {
        setBusy();
        if (byId('fields').contains(focused)) focused.focus({ preventScroll: true });
      }
    });

    document.addEventListener('keydown', event => {
      if (form.hidden || byId('edit-value').open || !(event.ctrlKey || event.metaKey)) return;
      if (event.code === 'KeyS') {
        event.preventDefault();
        if (!busy) form.requestSubmit();
      }
    });

    async function upload(file) {
      if (!directUpload) return request('/api/media', 'POST', file, file.type);
      const { uploadMedia } = await import('/upload.js');
      const data = JSON.stringify({ contentType: file.type, size: file.size });
      const grant = await request('/api/media', 'POST', data, 'application/json');
      await uploadMedia(file, grant, ({ percentage }) => {
        byId('status').textContent = 'Загружаем… ' + Math.round(percentage) + '%';
      });
      updateStatus(github ? 'Отправляем в GitHub…' : 'Проверяем файл…');
      return request('/api/media/complete', 'POST', JSON.stringify({ pathname: grant.pathname }), 'application/json');
    }

    async function attach(file, isCover) {
      if (!file || busy) return;
      const video = file.type.startsWith('video/');
      const max = video ? 50 : 10;
      if (!(isCover ? coverFile : mediaFile).accept.split(',').includes(file.type)) {
        return showError(isCover ? 'Выберите изображение PNG, JPEG, GIF или WebP.' : 'Выберите PNG, JPEG, GIF, WebP, MP4 или WebM.');
      }
      if (!file.size || file.size > max * 1024 * 1024) return showError('Выберите непустой файл до ' + max + ' МБ.');
      showError();
      setBusy(github && !directUpload ? 'Отправляем в GitHub…' : 'Загружаем…');
      let result;
      try {
        result = await upload(file);
      } catch (error) {
        showError(error.message);
        return;
      } finally { setBusy(); }
      if (isCover) {
        cover.value = result.url;
        renderPreview();
      } else body.insertMedia(result.url, video);
      updateStatus(result.github ? 'Файл в GitHub · сохраните статью' : 'Файл загружен · сохраните статью');
    }

    byId('insert-cover').onclick = () => body.insertMedia(cover.value.trim(), false, title.value.trim());
    form.querySelector('[data-file="cover-file"]').onclick = () => coverFile.click();
    for (const input of [coverFile, mediaFile]) {
      input.addEventListener('change', () => {
        const [file] = input.files;
        input.value = '';
        attach(file, input === coverFile);
      });
    }

    const gate = byId('gate');
    const gateTitle = byId('gate-title');
    const message = byId('gate-message');
    const gateError = byId('gate-error');
    const emailForm = byId('email-form');
    const codeForm = byId('code-form');
    const email = byId('email');
    const code = byId('code');
    const send = byId('send-code');
    const verify = byId('verify-code');
    const resend = byId('resend-code');
    const changeEmail = byId('change-email');
    const retry = byId('retry');
    let transaction;
    let sentTo;
    let resendAfter = 0;
    let countdown;

    function loginError(error) {
      gateError.textContent = error.message;
      gateError.hidden = false;
    }
    function updateCountdown() {
      const seconds = Math.ceil((resendAfter - Date.now()) / 1000);
      resend.disabled = seconds > 0 || verify.disabled;
      resend.textContent = seconds > 0 ? 'Новый код через ' + seconds + ' с' : 'Отправить ещё раз';
      if (seconds <= 0) clearInterval(countdown);
    }
    function showGate() {
      form.hidden = byId('logout').hidden = true;
      gate.hidden = false;
      retry.hidden = gateError.hidden = codeForm.hidden = true;
      byId('draft-note').hidden = !dirty();
      gateTitle.textContent = saved ? 'Войдите снова' : 'Вход в редактор';
      emailForm.hidden = loginMethod !== 'email';
      message.textContent = emailForm.hidden
        ? 'Для входа откройте ярлык Duck Places Editor в папке проекта.'
        : 'Введите почту владельца, чтобы получить одноразовый код для входа.';
      if (!emailForm.hidden) email.focus();
    }
    function showCodeStep() {
      gateError.hidden = emailForm.hidden = true;
      codeForm.hidden = false;
      gateTitle.textContent = 'Проверьте почту';
      message.textContent = 'Если адрес ' + sentTo + ' принадлежит владельцу, на него придёт код из шести цифр. Код действует 10 минут.';
      code.value = '';
      code.focus();
      clearInterval(countdown);
      updateCountdown();
      countdown = setInterval(updateCountdown, 1000);
    }
    function setLoginBusy(step) {
      const active = Boolean(step);
      send.disabled = verify.disabled = changeEmail.disabled = email.readOnly = code.readOnly = active;
      send.textContent = step === 'send' ? 'Отправляем…' : 'Получить код';
      verify.textContent = step === 'verify' ? 'Проверяем…' : 'Войти';
      updateCountdown();
      if (step === 'send' && !codeForm.hidden) resend.textContent = 'Отправляем…';
    }
    async function sendCode() {
      const address = email.value.trim();
      if (send.disabled) return;
      if (sentTo === address && resendAfter > Date.now()) return showCodeStep();
      gateError.hidden = true;
      setLoginBusy('send');
      try {
        const result = await request('/api/login/request', 'POST', JSON.stringify({ email: address }), 'application/json');
        transaction = result.transaction;
        sentTo = address;
        resendAfter = Date.now() + 60000;
        showCodeStep();
      } catch (error) { loginError(error); }
      finally { setLoginBusy(); }
    }

    emailForm.addEventListener('submit', event => { event.preventDefault(); sendCode(); });
    resend.addEventListener('click', sendCode);
    changeEmail.addEventListener('click', () => {
      clearInterval(countdown);
      code.value = '';
      showGate();
      email.select();
    });
    code.addEventListener('paste', event => {
      const digits = event.clipboardData.getData('text').replace(/[\s-]/g, '');
      if (!/^\d{6}$/.test(digits)) return;
      event.preventDefault();
      code.value = digits;
      gateError.hidden = true;
    });
    code.addEventListener('input', () => {
      code.value = code.value.replace(/\D/g, '');
      gateError.hidden = true;
    });
    codeForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (verify.disabled) return;
      setLoginBusy('verify');
      gateError.hidden = true;
      try {
        const result = await request('/api/login/verify', 'POST',
          JSON.stringify({ transaction, code: code.value }), 'application/json');
        rememberToken(result.token);
        clearInterval(countdown);
        code.value = '';
        transaction = sentTo = null;
        codeForm.hidden = true;
        message.textContent = 'Загружаем статьи…';
        await unlock();
      } catch (error) {
        loginError(error);
        code.select();
      } finally { setLoginBusy(); }
    });

    async function unlock() {
      retry.hidden = true;
      try {
        const session = await request('/api/session');
        loginMethod = session.method;
        directUpload = session.directUpload === true;
        github = session.github === true;
        byId('upload-destination').textContent = github
          ? 'Файлы сразу публикуются в GitHub в assets/updates, даже если вы не сохраните статью.'
          : directUpload ? 'Файлы сохраняются в Vercel Blob. Отправка в GitHub не настроена.'
            : 'Файлы сохраняются локально. Отправка в GitHub не настроена.';
        savedLabel = session.site ? 'Сохранено' : 'Сохранено локально';
        site = session.site || 'http://127.0.0.1:4173';
        if (launchKey && loginMethod === 'local') {
          rememberToken(launchKey);
          launchKey = null;
          return unlock();
        }
        launchKey = null;
        if (!session.authenticated) return showGate();
        if (!form.hidden) return;
        setPosts(await request('/api/posts'));
        if (!saved) load(posts[0]);
        gate.hidden = true;
        byId('logout').hidden = form.hidden = false;
        sizeTitle();
        body.refresh();
        showError();
      } catch (error) {
        if (form.hidden) {
          if (!emailForm.hidden || !codeForm.hidden) return loginError(error);
          gateTitle.textContent = 'Редактор недоступен';
          message.textContent = error.message;
          retry.hidden = false;
        } else showError(error.message);
      }
    }
    retry.addEventListener('click', unlock);
    window.addEventListener('hashchange', () => {
      launchKey = readLaunchKey();
      if (launchKey && loginMethod === 'local') unlock();
    });
    // Keep an active editor alive. Preserve any unfinished text across reauthentication.
    setInterval(() => { if (!form.hidden) unlock(); }, 120000);
    await unlock();
  });
})();
