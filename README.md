# Continuiteam cards

Digital business cards served at **join.thecontinuity.co/<slug>** (GitHub Pages, from `docs/`).

- `people.json`: card details only (copied from the People tab of the TCC Continuiteam sheet). Only rows with status `active` get a card.
- `card.template.html`: the card design. `assets/`: images; headshots go in `assets/people/<slug>.jpg`.
- `node build.mjs`: regenerates `docs/` (one folder per slug, with `index.html` and `contact.vcf`).

Commit `docs/` after building; Pages serves it as-is. Do not put addresses, notes or other private columns in `people.json`: this repo is public.
