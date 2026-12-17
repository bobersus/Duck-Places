# Duck Places

## Updates и редактор

### Публикация на сайте

Откройте [редактор](https://admin.duckplaces.com) с телефона или компьютера. Резервный адрес [duckplaces-admin.vercel.app](https://duckplaces-admin.vercel.app) использует тот же сервер и те же статьи. Введите разрешённую почту, нажмите **Получить код** и введите шесть цифр из письма в этой же вкладке. Для входа с другого устройства запросите новый код. Он заменит предыдущий.

Кнопка **Сохранить** публикует статью сразу. [Лента Updates](https://duckplaces.com/updates) получает статьи с сервера редактора с кэшем до 15 секунд. Изменения хранятся в закрытом Vercel Blob. В GitHub остаётся исходный архив на случай недоступности сервера. Локальный редактор ниже работает со своей копией.

### На этом компьютере

Дважды щёлкните **Duck Places Editor** в папке проекта. Ярлык откроет редактор в браузере без терминала. Нужен Node.js 22 или новее. Если папка переехала, создайте ярлык заново через [create-editor-shortcut.ps1](scripts/create-editor-shortcut.ps1). Сам ярлык и личные настройки исключены из Git.

1. Пока отправка писем не настроена, ярлык сам открывает локальный сеанс. Если почта подключена, введите адрес владельца и шестизначный код из письма.
2. Выберите статью из списка или нажмите **Новая статья**. Укажите игру, название, дату и обложку. Если релиз общий, отметьте **Дополнительные игры**. Статья появится в фильтре каждой выбранной игры и один раз в общей ленте. Адрес создаётся автоматически. После первого сохранения он остаётся постоянным, даже если изменится название.
3. Напишите текст в Markdown. Заголовки `## Раздел` и `### Подраздел` попадут в оглавление. Для выделения текста доступны **Ctrl+B** и **Ctrl+I**. Первые три строки текста видны в ленте.
4. Вставьте изображения или видео с помощью панели редактора. Можно использовать прямые HTTPS-ссылки вида `![Описание](https://example.com/image.jpg)` и `![Видео](https://example.com/clip.mp4)`. Поддерживаются файлы PNG, JPEG, WebP и GIF до 10 МБ, MP4 и WebM до 50 МБ. Для обложки выберите горизонтальную картинку 16:9, например 1280 × 720. Другие пропорции будут обрезаны по центру в ленте.
5. Нажмите **Сохранить** или **Ctrl+S**. Обновите [ленту](http://127.0.0.1:4173/updates) или нажмите **Открыть на сайте**. Запуск редактора также запускает локальный предпросмотр, если порт 4173 свободен. Только для чтения достаточно `npm run dev`.

Локальный адрес `http://admin.duckplaces.localhost:4174/` работает только на этом компьютере при запущенном редакторе. Без почты используется случайный ключ запуска. Он удаляется из адресной строки и остаётся в текущей вкладке до выхода. Ярлык повторно открывает запущенный редактор. Через 30 минут без связи с авторизованной вкладкой фоновый процесс завершается. Любой, кто может запустить ярлык под вашей учётной записью Windows или изменить файлы проекта, имеет доступ к локальным статьям.

Статьи сохраняются в [updates.json](updates.json), загруженные файлы сразу попадают в [assets/updates](assets/updates). Отмена редактирования не удаляет загруженные файлы. Сохранение обновляет локальную копию сайта. Ничего не отправляется в GitHub или на хостинг. Дата задаёт порядок в ленте и не откладывает публикацию. Игры берутся из `script.js`, сохранённые имена обновляются командой `npm run refresh-games`.

### Вход по коду из письма

Настройки хранятся на сервере в `.editor-private/config.json`. Для этого компьютера адрес владельца уже указан. Чтобы включить отправку писем, добавьте [ключ Resend](https://resend.com/api-keys) с правом отправки в поле `resendApiKey` и перезапустите редактор. Не пересылайте ключ через чат. Тестовый отправитель `onboarding@resend.dev` подходит, если вы [зарегистрировали Resend на тот же адрес](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain). Для собственного отправителя подтвердите в Resend свой домен и измените поле `from`.

Коды отправляются только владельцу. Код действует 10 минут, допускает 5 попыток и используется один раз. Новый код можно запросить через минуту, до 10 писем в час. **Выйти** завершает почтовый сеанс. Сеанс действует до 8 часов. Перезапуск сервера аннулирует все сеансы и коды.

### Альтернативное размещение локального редактора на собственном сервере

Понадобятся HTTPS-адрес редактора, настроенная отправка писем и один постоянно работающий процесс Node.js с доступом к данным сайта. Локальный запуск ничего не размещает в интернете.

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

Запустите `npm test`. Дополнительные проверки в Edge через `node scripts/check-updates.cjs` и `node scripts/check-email-login.cjs` используют Playwright, временные данные и имитацию почты без отправки писем. Парсер Markdown поставляется локально в `vendor/markdown-it.min.js` (markdown-it 15.1.0, MIT, [лицензия](vendor/markdown-it.LICENSE)).

## Local visual refresh

These changes are local only. The existing Vercel deployment has not been updated.

The footer now uses sun / monitor / moon theme icons (Light / System / Dark), with accessible names and tooltips. Decorative section labels, statistics timestamps and API failure messages are removed. Contact Us is orange in both themes. Privacy Policy links now open privacy-policy.html, a complete HTML conversion of the original PDF with a table of contents and a link to the unchanged PDF. Content fidelity is checked by tests/policy-content.py using the bundled Python runtime.

Run from this folder (Node.js 22 or later):

```powershell
npm run dev
```

Open http://127.0.0.1:4173. No dependency installation is necessary. The local server serves the pages and the same API handlers used by Vercel; opening index.html directly as a file will not provide the API.

- `design.css`: refreshed shared visual style and responsive layouts. The original `style.css` is retained as a reference and is no longer loaded by the pages.
- `refinements.css`: stronger typography, colored button shadows, refreshed studio and careers layouts, both color themes and the animated sort menu.
- `theme.js`: runs before styles load, defaults to the system theme, follows system changes until an explicit choice is made, and stores manual light/dark preferences across reloads and pages. Footer controls include System to reset the preference.
- `effects.js`: shared SVG arrows for links that previously had glyph arrows, measured header height for the full-viewport home hero, a scale-down intro only on that hero, and scroll reveals that keep already-seen cards stable across API refreshes. Reduced-motion preferences disable intros and reveals; content stays visible without JavaScript. The old Scroll Down control is removed. `node scripts/check-motion.cjs` checks motion behavior, viewport sizing, search-icon alignment and hover effects.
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
