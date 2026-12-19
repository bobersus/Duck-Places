# Duck Places — Vercel

## Updates and the production editor

[Duck Places](https://duckplaces.com/updates) runs on GitHub Pages from main. The admin subdomain points to a separate [Vercel project](https://vercel.com/bobersus-projects/duckplaces-admin). Keep the apex and www records on Pages. The DNS migration instructions further below are historical.

The editor uses private Vercel Blob storage with OIDC. The server reads the shipped updates.json until the first save, then uses posts.json in Blob. The endpoint /api/feed serves the published posts. A static copy in GitHub is available during outages. Article text is published on Save. Back up the current feed and uploaded media before replacing the store. A new deployment keeps the existing data when the same store is connected.

For immediate media commits, set `EDITOR_GITHUB_TOKEN` as a Production secret on **duckplaces-admin** and redeploy. Use a fine-grained GitHub token restricted to **bobersus/Duck-Places**, with **Contents** read and write. The uploader creates one UUID-named file in `assets/updates/` on main per selected image or video, including covers. An authenticated completion request verifies the uploaded bytes in Blob and waits for GitHub to confirm the new file before inserting it. The article still uses the immediate Blob-backed URL during and after the Pages rebuild. Without the secret the interface indicates Blob-only storage. Removing an attachment from the article leaves the uploaded file intact.

The production project requires BLOB_STORE_ID from the Blob connection and sensitive variables EDITOR_OWNER_EMAIL, RESEND_API_KEY, EDITOR_MAIL_FROM and EDITOR_LOGIN_SECRET. Keep them out of source control. Rotate the login secret to invalidate all sessions. The editor uses a fixed recipient and a one-time email challenge. Changing the email sender may require a verified Resend domain.

To redeploy the editor after changing its code or game catalogue, run these commands from the repository root with Node 24 and an authenticated Vercel CLI. The build copies only the required web assets and bundles one function. Do not deploy the repository root as the editor.

```powershell
npm ci --prefix admin
npm run test:admin
npm run build:admin
vercel link --cwd preview/hosted --project duckplaces-admin --scope bobersus-projects
vercel deploy --cwd preview/hosted --prod --scope bobersus-projects
```

Verify that /api/session returns email mode, /api/posts rejects unauthenticated requests, and /api/feed matches the latest published posts.

## Previous public API deployment notes

Live statistics fix (2026-10-22): while the custom domain remains on GitHub Pages, its frontend now calls the public read-only https://duckplaces.vercel.app/api backend with CORS support. Responses are cached at the CDN for 60 seconds, with 60 seconds of stale-while-revalidate; the page refreshes every minute. The hero and game cards use Intl.NumberFormat compact counts (K/M/B). Hero totals count up from zero on first display and smoothly transition on live updates; reduced-motion mode displays totals immediately. API deployment: dpl_7t7c84vLZkRSxSqo9i7yz3J7jRnw. The DNS cutover below is optional for this fix and has not been performed.

Local visual changes made after this deployment are not published. See LOCAL-PREVIEW.md for the current local version. File comparisons in check-deployment.cjs are intended to run after publishing the corresponding local version.

Production: https://duckplaces.vercel.app
Project: https://vercel.com/bobersus-projects/duckplaces
Team: bobersus-projects
Project ID: prj_OO6sepU1mGx1jsKWomFAdZm3X1XH
Deployment ID: dpl_EpQqzdhdCtKeD5XeNLrWDKGEUAW5

Deployed directly through Vercel API from local source files. No Git provider is connected and nothing was pushed to GitHub. The HTML, CSS and image assets are unchanged. Only the frontend API base URL changed to the same origin. The existing `/api/games` and `/api/game-icons` response formats are preserved by two Node.js functions, replacing the external Render backend. Successful Roblox responses are cached by Vercel for 120 seconds, with 300 seconds of stale-while-revalidate. Errors are not cached. No API key is required for these public Roblox endpoints.

## DNS cutover still required

DNS is managed by REG.RU (`ns1.reg.ru`, `ns2.reg.ru`). Current apex A records point to GitHub Pages and the www CNAME points to bobersus.github.io. Both custom domains have been added and verified in the Vercel project. DNS has not been changed.

In REG.RU DNS settings, replace only the website records:

| Type | Name | Value |
| --- | --- | --- |
| A | @ | 216.198.79.1 |
| A | @ | 64.29.17.1 |
| CNAME | www | 89564624fe052650.vercel-dns-017.com. |

Remove the old apex A values 185.199.108.153, 185.199.109.153, 185.199.110.153 and 185.199.111.153 when replacing them. Replace the old www CNAME bobersus.github.io. Preserve mail records and all unrelated records. Nameservers do not need to change. These values are the rank-1 recommendations returned by Vercel for this project on 2026-10-21; recheck the project's Domains page if applying them much later.

www.duckplaces.com is configured to redirect to duckplaces.com. Once DNS propagates, verify HTTPS and both API endpoints on the custom domain. Leave the old Render service running until the domain migration and cached older clients have settled; then it can be retired separately.

## Updating without GitHub

The local .vercel/project.json links this folder to the project. With Vercel CLI installed and signed in to the correct account:

```powershell
vercel project inspect --non-interactive
vercel deploy --prod --scope bobersus-projects
```

.vercelignore excludes local tests, helper scripts, Apache configuration and the old CNAME file. Vercel handles extensionless URLs and the custom 404 page.

## Validation

```powershell
node --test tests/hosting.test.js
node scripts/check-deployment.cjs
```

The first command checks API validation, response compatibility and failure caching. The second checks the public deployment, file hashes against local HTML/CSS/images, redirects, the full game list, icons, CDN cache responses and the custom 404 page.
