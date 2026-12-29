const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("../../api/extract-recipe.js");

const SITE = "https://recipe-builder-beta.vercel.app";
let ip = 0;

async function call({ method = "POST", origin = SITE, body = { imageBase64: "abc" }, from } = {}) {
  const res = { headers: {}, setHeader: (k, v) => (res.headers[k] = v), end: () => res };
  res.status = (code) => ((res.code = code), res);
  res.json = (data) => ((res.body = data), res);
  await handler({ method, body, headers: { origin, "x-forwarded-for": from || `10.0.0.${++ip}` } }, res);
  return res;
}

function stubModel(t, content, status = 200) {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requests.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });
  });
  t.mock.method(console, "error", () => {});
  return requests;
}

test.beforeEach(() => (process.env.OPENAI_API_KEY = "test-key"));

test("returns the transcription and tells the model not to invent", async (t) => {
  const requests = stubModel(t, '```json\n{"title":"Pie","ingredients":["1 egg",null],"instructions":"x","incomplete":true}\n```');
  const res = await call();
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.ingredients, ["1 egg"]);
  assert.deepEqual(res.body.instructions, []);
  assert.equal(res.body.incomplete, true);
  const sent = JSON.stringify(requests[0].messages);
  assert.match(sent, /Never add an ingredient/);
  assert.doesNotMatch(sent, /plausible/);
});

test("refuses bad requests before spending money", async (t) => {
  const requests = stubModel(t, "{}");
  assert.equal((await call({ method: "GET" })).code, 405);
  assert.equal((await call({ origin: "https://evil.example" })).code, 403);
  assert.equal((await call({ body: {} })).code, 400);
  assert.equal((await call({ body: { imageBase64: "a", mimeType: "text/html" } })).code, 415);
  assert.equal((await call({ body: { imageBase64: "a".repeat(5 * 1024 * 1024) } })).code, 413);
  delete process.env.OPENAI_API_KEY;
  assert.equal((await call()).code, 500);
  assert.equal(requests.length, 0);
});

test("limits one address", async (t) => {
  stubModel(t, '{"title":"Pie"}');
  let last;
  for (let i = 0; i < 31; i++) last = await call({ from: "203.0.113.9" });
  assert.equal(last.code, 429);
  assert.equal((await call({ from: "203.0.113.10" })).code, 200);
});

test("reports a provider failure", async (t) => {
  stubModel(t, "", 500);
  assert.equal((await call()).code, 502);
});
