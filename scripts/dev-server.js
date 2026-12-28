/** Serve public/ and the API locally: npm run dev */
const fs = require("fs");
const http = require("http");
const path = require("path");
const extractRecipe = require("../api/extract-recipe");

const root = path.join(__dirname, "..", "public");
const port = Number(process.env.PORT) || 4173;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "application/javascript",
  ".json": "application/json",
  ".jpg": "image/jpeg",
};

http
  .createServer(async (req, res) => {
    const { pathname } = new URL(req.url, "http://localhost");

    if (pathname === "/api/extract-recipe") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      try {
        req.body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      } catch {
        req.body = {};
      }
      res.status = (code) => ((res.statusCode = code), res);
      res.json = (data) => (res.setHeader("Content-Type", "application/json"), res.end(JSON.stringify(data)));
      return extractRecipe(req, res);
    }

    let file = path.join(root, path.normalize(decodeURIComponent(pathname)));
    if (!file.startsWith(root)) return res.writeHead(403).end();
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!fs.existsSync(file)) return res.writeHead(404).end("Not found");
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  })
  .listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port}/recipes/`));
