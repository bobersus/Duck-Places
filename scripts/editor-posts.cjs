const imagePath = /^\/assets\/updates\/[a-z0-9][a-z0-9_-]*\.(?:png|jpe?g|gif|webp)$/i;

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function validatePost(input, gameIds) {
  if (!input || typeof input !== 'object') fail(400, 'Не удалось прочитать статью.');
  const { slug, universeId, relatedGameIds = [], date, body } = input;
  const title = typeof input.title === 'string' && input.title.trim();
  const cover = typeof input.cover === 'string' && input.cover.trim();
  const version = input.version ?? '';
  if (typeof slug !== 'string' || slug.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    fail(400, 'Для адреса используйте строчные латинские буквы, цифры и дефисы (до 100 символов).');
  }
  if (!title || title.length > 150) fail(400, 'Укажите заголовок длиной до 150 символов.');
  if (!gameIds.has(universeId)) fail(400, 'Выберите игру из каталога.');
  if (!Array.isArray(relatedGameIds) || relatedGameIds.some(id => !gameIds.has(id))) {
    fail(400, 'Выберите дополнительные игры из каталога.');
  }
  if (new Set([universeId, ...relatedGameIds]).size !== relatedGameIds.length + 1) {
    fail(400, 'Каждую игру можно указать только один раз.');
  }
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date) fail(400, 'Укажите корректную дату.');
  if (typeof version !== 'string' || version.length > 40) fail(400, 'Сократите версию до 40 символов.');
  if (!cover || cover.length > 2048 || !(imagePath.test(cover) || (/^https:\/\//i.test(cover) && URL.canParse(cover)))) {
    fail(400, 'Загрузите обложку или укажите HTTPS-ссылку на изображение.');
  }
  if (typeof body !== 'string' || !body.trim() || body.length > 100000) fail(400, 'Добавьте текст статьи длиной до 100 000 символов.');
  const post = { slug, title, universeId, date, cover, version: version.trim(), body };
  if (relatedGameIds.length) post.relatedGameIds = relatedGameIds;
  return post;
}

function applyPost(posts, post, existingSlug) {
  const index = posts.findIndex(item => item.slug === post.slug);
  if (existingSlug === undefined) {
    if (index >= 0) fail(409, 'Такой адрес уже занят. Выберите другой.');
    posts.unshift(post);
  } else {
    if (existingSlug !== post.slug) fail(400, 'Нельзя изменить адрес сохранённой статьи.');
    if (index < 0) fail(404, 'Статья не найдена.');
    posts[index] = post;
  }
}

module.exports = { applyPost, validatePost, fail, imagePath };
