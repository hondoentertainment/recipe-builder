const SYSTEM_PROMPT = `You are a recipe transcription expert. Analyze the image and determine if it contains a recipe (cookbook page, handwritten recipe card, screenshot, etc.).

If the image IS a recipe or contains recipe information, extract it into structured JSON matching this schema:
{
  "title": "Recipe name",
  "description": "Brief description of the dish",
  "servings": "Number of servings if visible, else null",
  "prep_time": "Prep time if visible, else null",
  "cook_time": "Cook time if visible, else null",
  "ingredients": ["ingredient with amount"],
  "instructions": ["step by step instructions"],
  "notes": "Any tips or notes on the page, else empty string",
  "incomplete": false,
  "is_recipe": true
}

Copy only what is written. Keep the amounts, times and temperatures exactly as they appear. Never add an ingredient, amount, step, time or temperature that is not on the page. If words are unreadable or the recipe continues out of view, set "incomplete" to true and say what is missing in "notes".

If the image has no written recipe, including photos of food without recipe text, return:
{"is_recipe": false, "title": "", "description": "Not a recipe image", "ingredients": [], "instructions": [], "notes": ""}

Return ONLY valid JSON, no markdown fences.`;

const ALLOWED_ORIGINS = [
  "https://recipe-builder-beta.vercel.app",
  "https://recipe-builder.vercel.app",
  "http://127.0.0.1:3847",
  "http://localhost:3847",
  "http://127.0.0.1:4173",
  "http://localhost:4173",
];

// Vercel rejects request bodies over 4.5 MB, so the page shrinks photos first.
const MAX_IMAGE_CHARS = 4 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

// Best-effort limit on the paid API. It resets when the function restarts and
// is counted per instance, so also set a spending cap with the provider.
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 30;
const hits = new Map();

function overLimit(ip, now = Date.now()) {
  if (hits.size > 5000) hits.clear();
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) return true;
  hits.set(ip, [...recent, now]);
  return false;
}

function parseJsonResponse(text) {
  let cleaned = (text || "").trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
  }
  const data = JSON.parse(cleaned);
  const list = (v) => (Array.isArray(v) ? v.filter(Boolean).map(String) : []);
  return {
    ...data,
    title: String(data.title || ""),
    ingredients: list(data.ingredients),
    instructions: list(data.instructions),
    is_recipe: data.is_recipe !== false,
    incomplete: data.incomplete === true,
  };
}

function getAllowedOrigin(req) {
  const configured = process.env.ALLOWED_ORIGIN;
  if (configured) return configured;

  const origin = req.headers.origin || "";
  // Preview deployments: the page and this function share a host.
  if (origin && origin === `https://${req.headers.host}`) return origin;
  if (ALLOWED_ORIGINS.includes(origin)) return origin;

  return ALLOWED_ORIGINS[0];
}

module.exports = async function handler(req, res) {
  const allowedOrigin = getAllowedOrigin(req);
  res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Vary", "Origin");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  // Browsers always send Origin on a POST. The local command line sends none.
  if (req.headers.origin && req.headers.origin !== allowedOrigin) {
    return res.status(403).json({ error: "Origin not allowed" });
  }

  const apiKey = (process.env.OPENAI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({ error: "Photo reading is not set up on this site" });
  }

  try {
    const { imageBase64, mimeType = "image/jpeg", filename = "" } = req.body || {};

    if (!imageBase64 || typeof imageBase64 !== "string") {
      return res.status(400).json({ error: "Missing imageBase64" });
    }

    if (!IMAGE_TYPES.includes(mimeType)) {
      return res.status(415).json({ error: "Unsupported image type" });
    }

    if (imageBase64.length > MAX_IMAGE_CHARS) {
      return res.status(413).json({ error: "Image too large" });
    }

    const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
    if (overLimit(ip)) {
      res.setHeader("Retry-After", "60");
      return res.status(429).json({ error: "Too many photos at once. Try again in a few minutes" });
    }

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "Transcribe the recipe in this image.",
              },
              {
                type: "image_url",
                image_url: {
                  url: `data:${mimeType};base64,${imageBase64}`,
                  detail: "high",
                },
              },
            ],
          },
        ],
        max_tokens: 2000,
        temperature: 0.2,
      }),
    });

    if (!response.ok) {
      console.error("[api/extract-recipe] OpenAI error:", response.status);
      if (response.status === 429) {
        return res.status(429).json({ error: "Rate limit exceeded — retry later" });
      }
      return res.status(502).json({ error: "Recipe extraction failed" });
    }

    const data = await response.json();
    const raw = data.choices?.[0]?.message?.content || "{}";
    const recipe = parseJsonResponse(raw);

    return res.status(200).json({
      ...recipe,
      source_image: filename,
    });
  } catch (err) {
    console.error("[api/extract-recipe]", err);
    return res.status(500).json({ error: "Internal server error" });
  }
};
