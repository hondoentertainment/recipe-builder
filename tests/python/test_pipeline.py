import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

import export_web_recipes as export  # noqa: E402
from recipe_extractor import Recipe  # noqa: E402
from recipe_quality import filter_recipes, is_garbage  # noqa: E402
from recipes_data import CURATED  # noqa: E402

# Real OCR output that used to be published as a "cleaned" recipe.
LETTER_SALAD = Recipe(
    title="JF Gafrr rfled 4 Tg Pe",
    ingredients=["We, xtfane Aue whSr7 Pw he", "wp Le ee wir,", "Spo pee PIOw |", "a, Vie om ANG ALVA. Agia Pe"],
    instructions=["4 Ls Ay y iene ete Lig Whe, bur, D4", "fe ae ict: raed. DAW a Cf L", "aks oe wn te sd"],
)


def test_letter_salad_is_rejected():
    assert is_garbage(LETTER_SALAD)
    cleaned, partial, rejected = filter_recipes([LETTER_SALAD])
    assert (cleaned, partial, rejected) == ([], [], [LETTER_SALAD])


def test_real_cards_are_kept():
    for recipe in CURATED:
        assert not is_garbage(recipe), recipe.title


def test_gaps_are_declared():
    for recipe in CURATED:
        if recipe.incomplete or not recipe.instructions:
            assert recipe.incomplete and recipe.notes, recipe.title


def test_export_ignores_ocr_of_transcribed_cards(tmp_path, monkeypatch):
    monkeypatch.setattr(export.config, "OUTPUT_DIR", tmp_path)
    readable = Recipe(
        title="Orange French",
        ingredients=["2 eggs, well beaten", "1 cup orange juice", "1 cup sugar", "2 cups flour"],
        instructions=["Beat the eggs until light.", "Add the flour and mix well.", "Bake until brown on top."],
        source_image="IMG_9829.jpg",
    )
    new_card = Recipe(**{**readable.__dict__, "title": "Plain Cake", "source_image": "IMG_1.jpg"})
    (tmp_path / "recipes_from_img.json").write_text(
        json.dumps([r.__dict__ for r in (readable, new_card, LETTER_SALAD)])
    )
    titles = [r["title"] for r in export.build_catalog()]
    assert len(titles) == len(CURATED) + 1
    assert "Plain Cake" in titles


def test_committed_catalog_matches_the_source():
    committed = json.loads((ROOT / "recipes/data/catalog.json").read_text(encoding="utf-8"))
    ids = {r["id"] for r in committed["recipes"]}
    assert {export.slugify(r.title) for r in CURATED} <= ids


def test_recipe_round_trip():
    recipe = CURATED[1]
    assert Recipe.from_dict(recipe.__dict__) == recipe
