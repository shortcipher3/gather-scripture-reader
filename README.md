# Gather — Scripture Reader for GitHub Pages

A browser-only family reading tracker. No Python installation, database server, or sign-in is required. Each browser keeps its own readers, vocabulary, saved sessions, and unfinished draft.

## Publish

1. Extract `scripture-reader-github-pages.zip`.
2. Put its **contents** in your GitHub repository root, so `index.html` is at the root. Include `vendor/`, `scriptures.json`, and `.nojekyll`.
3. In GitHub, open **Settings → Pages → Deploy from a branch**, choose your branch (usually `main`) and **/(root)**, and save.
4. Open the Pages URL GitHub provides. Add readers or import your existing backup.

If using the full Python project archive instead, publish the **contents of its `github-pages/` folder**. Do not publish the Python `data/` folder or personal backups. Relative links support a project URL such as `https://YOUR-NAME.github.io/scripture-reader/`.

For a local preview, serve this directory with `python -m http.server 8000`, then open `http://localhost:8000`. Use a modern supported Python for that optional preview. Opening `index.html` directly as a file is not supported.

## Switch computers

1. Finish and save the current reading session.
2. On the start screen, expand **Backups & moving between computers** and click **Export backup**. History also has **Export vocabulary & history**.
3. Move the downloaded `reading-backup.json` to the other computer.
4. Open the same published app there, expand the backup controls, and choose **Import vocabulary & history backup**.
5. Choose **Merge** (the default) or **Replace**, review the confirmation, and accept.

The backup contains reader profiles, vocabulary, and saved session statistics. It does not contain unfinished reading drafts, imported book files, or a custom scripture dataset. Import custom scripture JSON separately if needed. The included scriptures are already available on every computer.

**Merge** keeps existing profiles and history. It matches profile IDs first, then names ignoring case and surrounding spaces. The confirmation lists matches; cancel if any are wrong. Differently named profiles with different IDs are added separately. Known-word lists are combined, which can restore words removed on the other computer. Sessions with the same ID and matching contents are skipped, so importing twice does not double-count. Conflicting session IDs or ambiguous profiles stop the merge without changing saved data. Different session IDs remain separate, even if their dates or passages are similar.

**Replace** restores the backup in place of all saved profiles and history. Both modes download a backup of current data before saving and reject invalid data before writing. Finish or discard the current draft first. Export/import is manual transfer, not automatic synchronization.

To migrate from the Python edition, open its History page and choose **Export vocabulary & history**, then import that JSON here. Copying the SQLite database is not necessary. Importing browser JSON back into the Python edition is not supported by its UI.

## Reading and statistics

- **Review & finish** stays in the reading toolbar while scrolling.
- **Save vocabulary & session** and **Back to reading** stay at the top of review.
- **Done / Back**, backup export, and stats download stay visible in history.
- Opening reading, review, history, or setup resets scroll to the top.
- Keyboard shortcuts are shown on controls. **S** starts/pauses timing; **C** marks correct; **V** marks needs help; **X** changes reader; **A** switches to untimed adult mode; **B** undoes.
- Review saves vocabulary and session statistics together. History offers **Download stats CSV**; the browser edition does not automatically write a CSV file to your disk.
- Passage difficulty is an approximate Flesch–Kincaid grade, not a Lexile score.
- Paste text or import TXT, Markdown, saved HTML, or DRM-free EPUB. Imported text stays in your browser.

## Storage

Family records use localStorage; the larger scripture dataset uses IndexedDB. No family data is sent to a server by the app. Anyone using the same browser profile can access its reading records. GitHub hosts the public app and receives normal page/file requests.

Keep regular JSON backups: clearing site data, changing browser profiles, or losing the device can lose local records. Changing the site's domain or repository path also creates a separate storage location. Browser private mode may discard data when closed. Use one active reading tab at a time.

The app must initially load from the website. This release does not include a service worker or guarantee offline page reloads. The first scripture load downloads about 18.7 MB and caches it in browser storage.

## Scripture source

The supplied `lds-scriptures.json` was verified byte-for-byte against the [LDS Documentation Project export](https://github.com/beandog/lds-scriptures) and is included here as `scriptures.json`: **41,995 verses** covering the KJV Bible, Book of Mormon, Doctrine and Covenants, and Pearl of Great Price.

The upstream README states **“Copyright: public domain.”** The [project website](https://scriptures.nephi.org/) describes the material as public domain in the USA. This is the project's scripture-text export, not permission to redistribute other modern study aids, illustrations, or website content.

The pinned source URL, commit, and SHA-256 are in `scripture-source.json`. `SCRIPTURES-UPSTREAM-README.txt` preserves the upstream notice. No scripture replacement was necessary.

EPUB decompression uses bundled fflate 0.8.2; its MIT license is in `vendor/fflate-LICENSE.txt`. There are no runtime CDN dependencies.
