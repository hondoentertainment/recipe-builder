# Recipe Builder

Turn photos of family recipe cards into a cookbook you can search, scale, shop from and print. The original card stays next to every recipe.

**Live app:** https://recipe-builder-beta.vercel.app

| Page | Purpose |
|------|---------|
| [/recipes/](https://recipe-builder-beta.vercel.app/recipes/) | Browse, cook, scale, shop, edit, print, share |
| [/picker/](https://recipe-builder-beta.vercel.app/picker/) | Upload card photos and have AI read them |
| [/setup/](https://recipe-builder-beta.vercel.app/setup/) | Setup notes for photo reading |

## Features

- 19 recipes transcribed from 20 card photos. Eight cards were only partly photographed. They are marked "Card incomplete" and say what is missing, and nothing was filled in by guesswork.
- **Plan a meal:** pick several dishes and a serving time, and get one list that says when to start each step. It plans for one cook and one oven, and says which dish will be done early. Lengths the card doesn't give are marked "guess" and can be changed. Timers ring while the page is open.
- **Family memories:** each recipe keeps who made it, when, and what they would change. "Send to family" makes a link that carries the recipe and its memories. A relative adds theirs and sends one back, and both sets are kept. Memories print in the cookbook.
- Scale to half, double or triple. Only the first amount on an ingredient line changes, so check lines that list two amounts.
- Cook mode: tick off ingredients and steps while the screen stays awake
- Shopping list across recipes, with copy
- Add, edit and delete your own recipes. Edits, favorites and new recipes live in your browser's storage.
- Export and import a JSON backup, to move recipes between devices
- Print one recipe, or the filtered list as a cookbook
- Offline Word cookbook pipeline (Python)

There are no accounts and nothing syncs. Clearing browser data removes recipes you added, so export a backup.

## Quick Start (Web)

1. Open [recipe-builder-beta.vercel.app/recipes/](https://recipe-builder-beta.vercel.app/recipes/)
2. To add recipes: [picker](https://recipe-builder-beta.vercel.app/picker/) → **Upload photos** → select → **Extract recipes**

## Quick Start (Local CLI)

```bash
pip install -r requirements.txt
npm install

# Process IMG photos already in project folder
python generate_from_img.py --skip-convert

# Refresh web catalog + deploy assets
python export_web_recipes.py
npm run build
```

Outputs:
- `output/recipes_from_img.docx` — all extractions
- `output/recipes_from_img_cleaned.docx` — quality-filtered
- `output/recipes_curated.docx` — hand-corrected recipes
- `recipes/data/catalog.json` — web recipe library

## Google Photos (optional, likely broken)

[Google removed full-library access](https://developers.google.com/photos/support/updates) for apps on March 31, 2025. Export photos to a folder and use the local commands instead.

1. Save OAuth Desktop credentials to `credentials/client_secret.json`
2. Run:

```bash
python connect_google_photos.py
python run_all.py
```

See [/setup/](https://recipe-builder-beta.vercel.app/setup/) for full instructions.

## Commands

```bash
# Full pipeline (Google Photos → Word)
python run_all.py

# Local images folder
python main.py --local ./images

# Re-extract IMG photos (when OpenAI quota available)
python retry_api_extraction.py

# Export all images to Word
python export_all_images.py

# Build curated Word + JSON
python build_curated_recipes.py

# Build static site for Vercel
npm run build
vercel deploy --prod
```

## Correcting or adding a catalog recipe

Edit `recipes_data.py`, run `python export_web_recipes.py`, then commit `recipes/`.
OCR text that is mostly not words is rejected by the readability check in `recipe_quality.py`.

## Develop and test

```bash
npm install
npm run dev          # builds, then serves http://localhost:4173
npm test             # library logic, catalog, photo-reading API
npm run test:py      # needs: pip install -r requirements.txt pytest
npx playwright install chromium
npm run test:e2e     # desktop and phone
```

The browser tests stand in for the AI, so they do not check how well it reads a card.
CI runs all of these on every pull request.

## Environment

Set these on the server (Vercel) only:

| Variable | Purpose |
|----------|---------|
| `OPENAI_API_KEY` | Needed to read uploaded photos |
| `OPENAI_MODEL` | Optional model override |

The photo endpoint accepts requests from this site only and allows 30 photos per address every 10 minutes.
That limit is kept in memory per server instance, so also set a spending limit on the OpenAI account.

Local `.env`:
```
RECIPE_API_URL=https://recipe-builder-beta.vercel.app
```

## Project Structure

```
api/              Vercel serverless (vision extraction)
picker/           Photo picker UI source
recipes/          Recipe browse UX + catalog.json + images
credentials/      OAuth secret (gitignored except README)
scripts/          Build and local dev server
tests/            Unit, Python and browser tests
public/           Home and setup pages (recipes/ and picker/ are copied in by the build)
output/           Generated Word docs (local, gitignored)
images/           Downloaded/converted photos (local, gitignored)
```

## Deploy

```bash
npm run build
vercel deploy --prod
```

Git push to `main` also deploys via Vercel if connected.
