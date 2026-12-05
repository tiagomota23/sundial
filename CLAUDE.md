# Sundial — working rules

## The published artifact must always match `main`

The page is published as a Claude artifact: https://claude.ai/artifact/GNY1Ac3rn57vBxq17dbfFP (slug `GNY1Ac3rn57vBxq17dbfFP`, title "Sundial · 20 cm").

After **every** change that affects `dist/index.html`, in the same session, without waiting to be asked:

1. `npm run build` and `npm test`. Do not publish while any test fails.
2. Commit and push to `main`.
3. Publish `dist/index.html` to the artifact with `publish_files` (slug above, `as: index.html`, `base_version` from `get_artifact`). Publish the whole built file. Never patch the artifact with `edit_version`, which makes it drift from the build.
4. Check the published file. The artifact service serves the page wrapped in a fixed 349-byte document head and a `\n</body></html>` tail, so compare the artifact's file sha256 (`list_files`, or the hash a read of `index.html` reports) with the "served" line of `node scripts/artifact-sha.js`, not with `sha256sum dist/index.html`. Don't strip the wrapper with `edit_version`.
5. Tell the user the new artifact version and the commit it matches.

If publishing fails, say so plainly. The artifact is then out of date until it is fixed.

Both outputs ship together. Every change to src/ goes out to both the web app (push, then confirm the Pages run succeeded) and the artifact (publish_files, then a sha256 check), from the same commit. Never ship one without the other. If either one fails, report it, and treat the other as out of sync until it is fixed.

Every report gives: the commit on main, the Pages run result for that commit, and the artifact version with its sha256 match.

## The web app deploys itself

https://tiagomota23.github.io/sundial/ is built from `main` by `.github/workflows/pages.yml` on every push. After pushing, check that the workflow run succeeded. Run `npm run build:web && npm run test:web` before pushing anything that changes the page.

`src/app.js` serves both builds: `IN_CLAUDE` picks the artifact capabilities (downloads, sample) inside Claude, and the browser download + Open-Meteo ERA5 temperatures elsewhere. Keep both paths working.

## Ask before changing how the dial looks or reads

Labels, colours, geometry, line styles and band order are the user's call. Propose the change first; don't just make it.

## Never show the clock time

The page must never display the current time. The user reads it from the dial.

## Single file

`dist/index.html` stays self-contained. Inside Claude, the only runtime fetches allowed are the PDF libraries from cdn.jsdelivr.net. The web app's only runtime fetch is archive-api.open-meteo.com.

## PDFs only on demand

PDFs (print sheets) are generated only on demand. Never commit them or produce them unless asked. `print/` is git-ignored; `npm run print` writes the sheets there locally when wanted. For visual checks, use PNGs.

## Independent project

This repo is independent of the user's other projects. Don't put its files in other repos or folders.
