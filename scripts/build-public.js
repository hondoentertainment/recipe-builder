/** Copy the picker and the recipe library into public/, which Vercel serves. */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const out = path.join(root, "public");

function replaceDir(name, copy) {
  const dest = path.join(out, name);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  copy(dest);
}

replaceDir("recipes", (dest) => fs.cpSync(path.join(root, "recipes"), dest, { recursive: true }));

replaceDir("picker", (dest) => {
  for (const file of ["index.html", "picker.css", "picker.js"]) {
    fs.copyFileSync(path.join(root, "picker", file), path.join(dest, file));
  }
  fs.copyFileSync(path.join(root, "recipes", "lib.js"), path.join(dest, "lib.js"));
});

const { recipes } = JSON.parse(fs.readFileSync(path.join(out, "recipes", "data", "catalog.json"), "utf8"));
const missing = recipes
  .flatMap((r) => [r.image, ...r.more_images])
  .filter((src) => src && !fs.existsSync(path.join(out, src)));
if (missing.length) {
  console.error(`Missing recipe photos: ${missing.join(", ")}`);
  process.exit(1);
}

console.log(`Built public/ with ${recipes.length} recipes`);
