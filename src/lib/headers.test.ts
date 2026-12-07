// Run: npm test
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// The security headers exist twice: public/_headers (Cloudflare Pages) and vercel.json (Vercel). They must match.
const cloudflare = Object.fromEntries(readFileSync('public/_headers', 'utf8').split(/\r?\n/)
  .filter((l) => /^\s+\S+: /.test(l)).map((l) => l.trim().split(/: (.*)/s).slice(0, 2)))
const vercel = Object.fromEntries((JSON.parse(readFileSync('vercel.json', 'utf8')).headers[0].headers as { key: string; value: string }[])
  .map((h) => [h.key, h.value]))
assert.deepEqual(vercel, cloudflare)
assert.match(cloudflare['Content-Security-Policy'], /frame-ancestors 'none'/)
console.log('security headers match')
