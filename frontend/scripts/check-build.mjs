// Production build check: the deployed output must be minified, content-hashed and map-free, and the CSP in
// dist/_headers must still allow the inline scripts of the built index.html. Run after `vite build`:
// `npm run check-build`. Fails (exit 1) on any problem.
import fs from "node:fs"
import path from "node:path"
import { createHash } from "node:crypto"

const dist = path.resolve(import.meta.dirname, "../dist")
const failures = []
const fail = (msg) => failures.push(msg)

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))
const files = walk(dist).map((f) => path.relative(dist, f).split(path.sep).join("/"))

// 1. HTML is minified: no comments, no whitespace-only gaps between tags (inline script bodies are left as is)
for (const file of files.filter((f) => f.endsWith(".html"))) {
  const html = fs.readFileSync(path.join(dist, file), "utf8")
  const outsideScripts = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "<script></script>")
  if (/<!--/.test(outsideScripts)) fail(`${file}: contains HTML comments`)
  if (/>\s*\n\s*</.test(outsideScripts)) fail(`${file}: whitespace between tags is not collapsed`)
}

// 2. Every same-origin JS/CSS/font a page loads is hashed, minified and exists
const HASHED = /^assets\/[A-Za-z0-9_-]{8,}\.(js|css|woff2)$/
const html = fs.readFileSync(path.join(dist, "index.html"), "utf8")
const refs = new Set([...html.matchAll(/(?:src|href)="\/(assets\/[^"]+)"/g)].map((m) => m[1]))
for (const file of files.filter((f) => /\.(js|css)$/.test(f))) {
  const text = fs.readFileSync(path.join(dist, file), "utf8")
  for (const m of text.matchAll(/["(/](assets\/[A-Za-z0-9_.-]+\.(?:js|css|woff2))/g)) refs.add(m[1])
  if (!HASHED.test(file)) fail(`${file}: not a hash-only asset name`)
  const lines = text.split("\n").filter((l) => l.trim())
  const avg = text.length / Math.max(lines.length, 1)
  if (text.length > 2000 && avg < 200) fail(`${file}: looks unminified (${lines.length} lines, avg ${avg.toFixed(0)} chars)`)
  if (/\/\*(?!!)[\s\S]{40,}?\*\//.test(text) && file.endsWith(".css")) fail(`${file}: contains CSS comments`)
}
if (!refs.size) fail("index.html references no same-origin assets")
for (const ref of refs) {
  if (!HASHED.test(ref)) fail(`${ref}: referenced asset is not hash-named`)
  if (!files.includes(ref)) fail(`${ref}: referenced but missing from dist`)
}

// 3. No source maps
for (const file of files) {
  if (file.endsWith(".map")) fail(`${file}: source map shipped`)
  else if (!/\.(woff2?|png|jpe?g|webp|svg|ico)$/.test(file) && /sourceMappingURL/.test(fs.readFileSync(path.join(dist, file), "utf8"))) {
    fail(`${file}: contains sourceMappingURL`)
  }
}

// CSP still covers the built inline scripts (same normalisation browsers use: CRLF/CR -> LF)
const headers = fs.readFileSync(path.join(dist, "_headers"), "utf8")
for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
  const body = m[1].replace(/\r\n?/g, "\n")
  if (!body.trim()) continue
  const hash = createHash("sha256").update(body, "utf8").digest("base64")
  if (!headers.includes(`'sha256-${hash}'`)) fail(`inline script sha256-${hash} is not in the CSP in _headers`)
}

if (failures.length) {
  console.error("BUILD CHECK FAILED:\n  " + failures.join("\n  "))
  process.exit(1)
}
console.log(`build check passed: ${files.length} files, ${refs.size} referenced assets`)
