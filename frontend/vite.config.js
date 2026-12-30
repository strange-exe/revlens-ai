import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import securityHeaders from './security-headers.js'

// Vite minifies JS and CSS but not index.html, so the built page shipped its comments and indentation. This small
// minifier runs on the production build only (dev untouched), after Vite has injected the asset tags. It needs no
// dependency (the HTML minifiers on npm add audit advisories):
// - <script>, <style>, <pre> and <textarea> bodies stay byte-identical, so the inline theme script keeps its CSP hash
// - comments go, whitespace between tags goes, and any other whitespace run in text becomes one space
// Whitespace inside tags (between attributes, in attribute values) is left alone.
const PROTECTED = /<(script|style|pre|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi
function minifyHtml(html) {
  const kept = []
  return html
    .replace(PROTECTED, (block) => `<\uE000${kept.push(block) - 1}\uE000>`)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/>\s+</g, '><')
    .replace(/(^|>)([^<]+)(?=<|$)/g, (_, gt, text) => gt + text.replace(/\s+/g, ' '))
    .trim()
    .replace(/<\uE000(\d+)\uE000>/g, (_, i) => kept[i])
}
const minifyIndexHtml = {
  name: 'revlens-minify-html',
  apply: 'build',
  transformIndexHtml: { order: 'post', handler: minifyHtml },
}

export default defineConfig({
  plugins: [react(), tailwindcss(), minifyIndexHtml, securityHeaders()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  // Production build only (the dev server is unaffected): no source maps, and nothing in file names or code that
  // spells out the source structure. This hides structure, not secrets: everything shipped to the browser is public.
  build: {
    sourcemap: false,
    rolldownOptions: {
      output: {
        // Hash-only names: "assets/Settings-9jdYi99r.js" told anyone which features exist. Hashes keep caching right.
        entryFileNames: 'assets/[hash].js',
        chunkFileNames: 'assets/[hash].js',
        assetFileNames: 'assets/[hash][extname]',
        // Hex hashes: a base64 hash can be all letters ("FXtkbaWD"), which reads like a word to build audits.
        hashCharacters: 'hex',
        // Oxc minifier (Rolldown 1.0): also drop console.* calls and debugger statements
        minify: { compress: { dropConsole: true, dropDebugger: true } },
      },
    },
  },
})
