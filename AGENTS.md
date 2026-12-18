# NO LUCK maintenance

## Fast, targeted releases
- GitHub Pages publishes `main` automatically. Assets get a cache-busting version from `site.github.build_revision` in the HTML templates. Do not manually change version strings, or edit HTML just to refresh JS/CSS.
- Change **only** the relevant files. Fetch the current branch head and affected files; leave the rest of the Git tree untouched. Use a single atomic commit for changes that belong together, with a branch-head lease when available. Do not rewrite or re-upload unrelated files.
- Run the closest relevant checks, then confirm the Pages deployment for the new commit. For backend changes, apply only the new Supabase migration and check behavior without resetting account data.

## File map
- `index.html`: online arcade/lobby/shop/character/multiplayer HTML.
- `online.js`: online accounts, multiplayer, shop and character interactions.
- `online.css`: online base/UI styles; `arcade3d.css`: 3D-style table, avatars and shop visuals.
- `practice.html`: solo arcade HTML and auth gate; `solo.js`: solo gameplay and account integration; `solo.css`: solo visual style.
- `snow.css`: shared snow styling.
- `config.js`: public connection configuration (avoid unnecessary edits; never include secrets).
- `supabase/`: backend migration history. Add new migrations rather than editing deployed migrations. `tests/`: regression checks.

Preserve existing account balances, combined points/wins and all game modes unless explicitly requested. Keep the project lightweight and avoid adding unnecessary dependencies. HTML uses minimal Jekyll front matter for automatic cache versions; use the deployed Pages site or Jekyll for production-equivalent preview.
