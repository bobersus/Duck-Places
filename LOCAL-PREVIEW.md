# Duck Places

## Updates и редактор

### Публикация на сайте

Откройте [редактор](https://admin.duckplaces.com) с телефона или компьютера. Резервный адрес [duckplaces-admin.vercel.app](https://duckplaces-admin.vercel.app) использует тот же сервер и те же статьи. Введите разрешённую почту, нажмите **Получить код** и введите шесть цифр из письма в этой же вкладке. Для входа с другого устройства запросите новый код. Он заменит предыдущий.

Кнопка **Сохранить** публикует статью сразу. [Лента Updates](https://duckplaces.com/updates) получает статьи с сервера редактора с кэшем до 15 секунд. Текст хранится в закрытом Vercel Blob. В GitHub остаётся исходный архив на случай недоступности сервера. Локальный редактор ниже работает со своей копией.

**Файлы публикуются отдельно.** Если в настройках статьи указана отправка в GitHub, выбор файла для обложки, нажатие камеры с выбором файла, перетаскивание и вставка из буфера обмена сразу запускают загрузку в [assets/updates](https://github.com/bobersus/Duck-Places/tree/main/assets/updates) ветки main. Об успехе сообщает надпись «Файл в GitHub». Отмена правки или удаление картинки из текста оставляет загруженный файл в репозитории. Внешние ссылки остаются ссылками. Веб-редактор выдаёт вложения через Vercel Blob, поэтому их можно увидеть и до завершения сборки GitHub Pages.

### Как править статью

1. Выберите статью из списка или нажмите **Новая статья**. В **Настройках** укажите игру, дату, обложку и при желании версию. Для общего релиза добавьте дополнительные игры. Адрес создаётся автоматически и после сохранения остаётся постоянным.
2. Нажмите на заголовок или абзац и пишите прямо в статье. H2 и H3 попадут в оглавление. Для выделения текста доступны **Ctrl+B**, **Ctrl+I** и **Ctrl+K**. Повторное нажатие на кнопку заголовка возвращает обычный текст.
3. Кнопка **Таблица** вставляет три строки и три столбца. Первая строка содержит заголовки. Нажмите на ячейку, чтобы добавить или удалить строки и столбцы. Стрелки указывают место вставки. Клавиша **Tab** переходит к следующей ячейке.
4. На пустой строке слева появляется камера. Можно также нажать **Медиа** или вставить прямую HTTPS-ссылку через **URL**. Поддерживаются файлы PNG, JPEG, WebP и GIF до 10 МБ, MP4 и WebM до 50 МБ. Для обложки выберите горизонтальное изображение 16:9. Нажмите на изображение в тексте, чтобы изменить его описание.
5. Нажмите **Сохранить** или **Ctrl+S**. В веб-редакторе это сразу обновит публичную ленту. Локальный редактор сохранит текст только на компьютере.

### На этом компьютере

Дважды щёлкните **Duck Places Editor** в папке проекта. Ярлык откроет редактор в браузере без терминала. Нужен Node.js 22 или новее. Если папка переехала, создайте ярлык заново через [create-editor-shortcut.ps1](scripts/create-editor-shortcut.ps1). Сам ярлык и личные настройки исключены из Git.

Пока отправка писем не настроена, ярлык сам открывает локальный сеанс. Если почта подключена, введите адрес владельца и шестизначный код из письма. Запуск редактора также запускает [локальный предпросмотр](http://127.0.0.1:4173/updates), если порт 4173 свободен. Только для чтения достаточно `npm run dev`.

Локальный адрес `http://admin.duckplaces.localhost:4174/` работает только на этом компьютере при запущенном редакторе. Без почты используется случайный ключ запуска. Он удаляется из адресной строки и остаётся в текущей вкладке до выхода. Ярлык повторно открывает запущенный редактор. Через 30 минут без связи с авторизованной вкладкой фоновый процесс завершается. Любой, кто может запустить ярлык под вашей учётной записью Windows или изменить файлы проекта, имеет доступ к локальным статьям.

Локальные статьи сохраняются в [updates.json](updates.json). Для вложений редактор использует серверную переменную `EDITOR_GITHUB_TOKEN` или установленный Git с авторизацией для origin `https://github.com/bobersus/Duck-Places.git`. Каждое вложение отправляется отдельным коммитом без других изменений из рабочей папки. До следующего git pull предпросмотр берёт загруженные файлы из `.editor-private/media`. Если ни один способ не настроен, файлы сохраняются локально в [assets/updates](assets/updates). При ошибке отправки редактор сообщает о ней.

### Вход по коду из письма

Настройки хранятся на сервере в `.editor-private/config.json`. Для этого компьютера адрес владельца уже указан. Чтобы включить отправку писем, добавьте [ключ Resend](https://resend.com/api-keys) с правом отправки в поле `resendApiKey` и перезапустите редактор. Не пересылайте ключ через чат. Тестовый отправитель `onboarding@resend.dev` подходит, если вы [зарегистрировали Resend на тот же адрес](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain). Для собственного отправителя подтвердите в Resend свой домен и измените поле `from`.

Коды отправляются только владельцу. Код действует 10 минут, допускает 5 попыток и используется один раз. Новый код можно запросить через минуту, до 10 писем в час. **Выйти** завершает почтовый сеанс. Сеанс действует до 8 часов. Перезапуск сервера аннулирует все сеансы и коды.

### Альтернативное размещение локального редактора на собственном сервере

Понадобятся HTTPS-адрес редактора, настроенная отправка писем и один постоянно работающий процесс Node.js с доступом к данным сайта.

| Поле в JSON | Переменная окружения на сервере | Значение |
|---|---|---|
| `owner` | `EDITOR_OWNER_EMAIL` | Единственный разрешённый адрес получателя |
| `resendApiKey` | `RESEND_API_KEY` | Секретный ключ отправки |
| `from` | `EDITOR_MAIL_FROM` | Адрес отправителя в Resend |
| `origin` | `EDITOR_ORIGIN` | Например, `https://editor.example.com` |
| `site` | `EDITOR_SITE_URL` | Например, `https://example.com` |

1. На сервере задайте переменные окружения. Они имеют приоритет над JSON. Для обоих HTTPS-адресов укажите только протокол и домен без завершающего слеша. Дома оставьте `origin` и `site` пустыми.
2. Запустите один экземпляр `npm run admin`. При заданном `origin` редактор требует настройки почты и отключает вход по ключу запуска. Направьте HTTPS-запросы домена редактора на `127.0.0.1:4174` через обратный прокси, сохраняя заголовки Host и Origin. Разрешите загрузки до 50 МБ.
3. Сайт и редактор должны использовать один постоянный диск для [updates.json](updates.json) и [assets/updates](assets/updates). Например, запустите `npm run dev` из той же папки и направьте домен сайта на `127.0.0.1:4173`. Не открывайте общий доступ к корню проекта. При раздельном размещении настройте чтение этих данных на основном сайте. Само поле `site` меняет только ссылку «Открыть на сайте».

### Проверки

Запустите `npm test`, `npm run test:git` и `npm run test:admin`. Дополнительные проверки в Edge через `node scripts/check-updates.cjs`, `node scripts/check-email-login.cjs` и `node scripts/check-hosted-editor.cjs` используют Playwright, временные данные и имитацию загрузок без отправки файлов в GitHub. Для последней проверки сначала выполните `npm ci --prefix admin` и `npm run build:admin`. Если изменили исходный код визуального редактора в `admin/rich-text.js`, обновите локальный комплект командой `npm run build:editor`. Хранимый формат статей совместим с существующим сайтом.

## Local visual refresh

These changes are local only. The existing Vercel deployment has not been updated.

The footer now uses sun / monitor / moon theme icons (Light / System / Dark), with accessible names and tooltips. Decorative section labels, statistics timestamps and API failure messages are removed. Contact Us is orange in both themes. Privacy Policy links now open privacy-policy.html, a complete HTML conversion of the original PDF with a table of contents and a link to the unchanged PDF. Content fidelity is checked by tests/policy-content.py using the bundled Python runtime.

Run from this folder (Node.js 22 or later):

```powershell
npm run dev
```

Open http://127.0.0.1:4173. No dependency installation is necessary. The local server serves the pages and the same API handlers used by Vercel; opening index.html directly as a file will not provide the API.

- `design.css`: refreshed shared visual style and responsive layouts. The original `style.css` is retained as a reference and is no longer loaded by the pages.
- `refinements.css` styles the studio introduction, typography, button shadows, both color themes and the animated sort menu.
- `theme.js`: runs before styles load, defaults to the system theme, follows system changes until an explicit choice is made, and stores manual light/dark preferences across reloads and pages. Footer controls include System to reset the preference.
- `effects.js` adds SVG arrows only to external primary and text links. It measures the header for the full-viewport home hero, runs the hero intro and reveals content on scroll. Reduced-motion preferences disable intros and reveals. Content stays visible without JavaScript. `node scripts/check-motion.cjs` checks motion behavior, viewport sizing, link alignment and hover effects.
- The home hero background uses its own decorative layer: a gentle 1.12× → 1× intro over 2.3 seconds, followed by scroll parallax at 10% of the scroll distance, capped at 56 px on desktop and 32 px on mobile. Extra image coverage prevents exposed edges. Updates are limited to animation frames on scroll/resize; reduced-motion mode keeps the background still.
- `script.js`: catalogue configuration. Add only `placeId` and `universeId`; names are loaded from Roblox, and links are generated from the API's `rootPlaceId` (with the configured `placeId` as a fallback). No manual `name` or `robloxUrl` is needed. Run `npm run refresh-games` after adding games to update the immediate-loading snapshot.
- `client.js`: cards, search, sorting, navigation, caching and background updates.
- Date sorting offers Newest first and Oldest first using the Roblox API's `created` timestamp. This is the experience creation date, not a guaranteed public release date. Dates are included in the snapshot for GitHub Pages; unknown dates sort last in both directions.
- `api/game-thumbnails.js`: fetches the first Roblox thumbnail (`countPerUniverse=1`, 768×432 WebP). Cards use wide 16:9 images. Pending or missing thumbnails keep the saved cover or the local placeholder; game icons are not used as a fallback.
- `assets/games-data.js`: saved snapshot of the configured games and their first thumbnails. URLs reference Roblox CDN; external images need a network connection. Refresh with `npm run refresh-games`. The Refresh game catalogue workflow also regenerates and commits this file when script.js changes on main, and requests a rebuild if the site uses branch-based GitHub Pages.

The saved catalogue renders immediately, then requests current statistics and thumbnails in the background every 60 seconds. On duckplaces.com, www.duckplaces.com and bobersus.github.io, the client uses https://duckplaces.vercel.app/api because GitHub Pages cannot execute Node.js API handlers. Local and Vercel previews use their own /api routes. The public read-only backend sends CORS headers and caches successful responses for 60 seconds with 60 seconds of stale-while-revalidate. Hero and card counters use Intl.NumberFormat compact notation (K/M/B). Hero totals animate from zero on first display, then transition from the previous value on updates; reduced-motion mode skips the animation. Hovering over a hero total shows the full count. Browser storage preserves the latest successful values during API outages without displaying an error banner.

`node scripts/check-live-statistics.cjs` checks actual cross-origin API responses on production, compact totals, the minute refresh timer, updates to both hero and catalogue cards, and mobile overflow. Set CANDIDATE_CLIENT=1 to test the local client against the production page before publishing it.

Validation: `npm test`. The local browser check `node scripts/check-local.cjs` uses this machine's bundled Playwright and installed Microsoft Edge; its screenshots are saved in `preview/`. Screenshots and local helpers are excluded from deployment.

`node scripts/check-refinements.cjs` checks first-visit system theme, saved preferences, resetting to System, keyboard and pointer interactions with the sort menu, reduced motion, updated content and both themes at desktop/tablet/mobile sizes. These UI changes are still local only.
