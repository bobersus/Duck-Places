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
    const body = byId('body');
    const cover = byId('cover');
    const fields = ['title', 'slug', 'date', 'version', 'cover', 'body'];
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
      byId('fields').disabled = picker.disabled = byId('new-post').disabled = byId('logout').disabled = busy;
      updateStatus(message);
    }
    function updateMeta() {
      const date = byId('date').valueAsDate;
      byId('preview-meta').textContent = [date && dateFormat.format(date), minutes && minutes + ' мин чтения'].filter(Boolean).join('  ·  ');
    }
    function renderBody() {
      const rendered = window.DuckMarkdown.render(body.value);
      const preview = byId('preview-body');
      preview.innerHTML = rendered.html;
      for (const link of preview.querySelectorAll('a')) {
        if (link.getAttribute('href')?.startsWith('/updates?')) {
          link.href = new URL(link.getAttribute('href'), site).href;
        }
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      minutes = body.value.trim() ? rendered.minutes : 0;
      updateMeta();
    }
    function renderPreview() {
      byId('preview-game').textContent = game.value ? game.selectedOptions[0].text : '';
      byId('preview-version').textContent = byId('version').value.trim();
      byId('preview-title').textContent = byId('title').value.trim() || 'Название обновления';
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
      if (!afterSave) byId('related-games').open = false;
      renderRelated();
      if (!post) byId('date').value = today();
      const open = byId('open-post');
      open.hidden = !post;
      if (post) open.href = new URL('/updates?post=' + encodeURIComponent(selected), site).href;
      else open.removeAttribute('href');
      saved = JSON.stringify(currentPost());
      showError();
      updateStatus();
      if (!afterSave) {
        clearTimeout(renderTimer);
        renderBody();
        byId('preview').scrollTop = body.scrollTop = 0;
      }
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

    byId('fields').addEventListener('input', ({ target }) => {
      if (target.type === 'file') return;
      if (target === addGame && addGame.value) related.add(Number(addGame.value));
      if (target === game || target === addGame) renderRelated();
      if (target === slug) customSlug = Boolean(slug.value);
      if (!selected && !customSlug && target === byId('title')) {
        slug.value = makeSlug(target.value) || (target.value.trim() ? 'update-' + today() : '');
      }
      showError();
      updateStatus();
      if (target === body) {
        clearTimeout(renderTimer);
        renderTimer = setTimeout(renderBody, 120);
      } else renderPreview();
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy || !dirty()) return;
      const post = currentPost();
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

    // Keep the selected text highlighted so it can be replaced after insertion.
    function insert(prefix, text, suffix = '', block = false) {
      const start = body.selectionStart;
      const end = body.selectionEnd;
      if (block) {
        if (start && !body.value.slice(0, start).endsWith('\n\n')) prefix = '\n\n' + prefix;
        if (!body.value.slice(end).startsWith('\n\n')) suffix += '\n\n';
      }
      body.setRangeText(prefix + text + suffix, start, end, 'end');
      if (text) body.setSelectionRange(start + prefix.length, start + prefix.length + text.length);
      body.focus();
      body.dispatchEvent(new Event('input', { bubbles: true }));
    }
    function format(style) {
      const inline = style.startsWith('*');
      const text = body.value.slice(body.selectionStart, body.selectionEnd) || (style.startsWith('#') ? 'Заголовок' : 'Текст');
      insert(style, style === '- ' ? text.replaceAll('\n', '\n- ') : text, inline ? style : '', !inline);
    }
    for (const button of form.querySelectorAll('[data-style]')) {
      button.addEventListener('click', () => format(button.dataset.style));
    }
    document.addEventListener('keydown', event => {
      if (form.hidden || busy || !(event.ctrlKey || event.metaKey)) return;
      if (event.code === 'KeyS') { event.preventDefault(); form.requestSubmit(); }
      if (event.target === body && ['KeyB', 'KeyI'].includes(event.code)) {
        event.preventDefault();
        format(event.code === 'KeyB' ? '**' : '*');
      }
    });
    function insertMedia(url, video = false) {
      const src = url.replaceAll(' ', '%20').replaceAll('(', '%28').replaceAll(')', '%29');
      insert('![' + (video ? 'video' : 'Описание') + '](' + src + ')', '', '', true);
    }
    async function upload(file) {
      if (!directUpload) return request('/api/media', 'POST', file, file.type);
      const { uploadMedia } = await import('/upload.js');
      const data = JSON.stringify({ contentType: file.type, size: file.size });
      const grant = await request('/api/media', 'POST', data, 'application/json');
      return uploadMedia(file, grant, ({ percentage }) => {
        byId('status').textContent = 'Загружаем… ' + Math.round(percentage) + '%';
      });
    }
    byId('insert-cover').addEventListener('click', () => insertMedia(cover.value.trim()));
    for (const button of form.querySelectorAll('[data-file]')) {
      const input = byId(button.dataset.file);
      button.addEventListener('click', () => input.click());
      input.addEventListener('change', async () => {
        const [file] = input.files;
        if (!file || busy) return;
        input.value = '';
        const video = input.id === 'video-file';
        const max = video ? 50 : 10;
        if (!input.accept.split(',').includes(file.type)) {
          showError(video ? 'Выберите видео MP4 или WebM.' : 'Выберите изображение PNG, JPEG, GIF или WebP.');
          return;
        }
        if (file.size > max * 1024 * 1024) { showError('Максимальный размер файла — ' + max + ' МБ.'); return; }
        showError();
        setBusy('Загружаем…');
        try {
          const { url } = await upload(file);
          if (input.id === 'cover-file') {
            cover.value = url;
            renderPreview();
          } else insertMedia(url, video);
        } catch (error) { showError(error.message); }
        finally { setBusy(); }
        if (input.id !== 'cover-file') body.focus();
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
