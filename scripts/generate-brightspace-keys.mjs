// One-time: generates the RS256 key pair Brightspace uses to verify our client assertions.
// Writes supabase/.env.keys (gitignored), then:
//   npx supabase secrets set --env-file supabase/.env.keys
// and delete the file. Run again only to rotate keys.
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const alg = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
const { privateKey, publicKey } = await crypto.subtle.generateKey(
  { ...alg, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['sign', 'verify'])

const kid = crypto.randomUUID()
const priv = { ...(await crypto.subtle.exportKey('jwk', privateKey)), kid, alg: 'RS256' }
const { n, e } = await crypto.subtle.exportKey('jwk', publicKey)
const jwks = { keys: [{ kty: 'RSA', n, e, kid, alg: 'RS256', use: 'sig' }] }

// Self-check: the published key holds no private parts and verifies what the private key signs.
assert.ok(!('d' in jwks.keys[0]))
const msg = new TextEncoder().encode('check')
const sig = await crypto.subtle.sign(alg, await crypto.subtle.importKey('jwk', priv, alg, false, ['sign']), msg)
assert.ok(await crypto.subtle.verify(alg, await crypto.subtle.importKey('jwk', jwks.keys[0], alg, false, ['verify']), sig, msg))

writeFileSync(new URL('../supabase/.env.keys', import.meta.url),
  `BRIGHTSPACE_PRIVATE_JWK='${JSON.stringify(priv)}'\nBRIGHTSPACE_JWKS='${JSON.stringify(jwks)}'\n`,
  { flag: 'wx' }) // refuses to overwrite existing keys

console.log(`Wrote supabase/.env.keys (kid ${kid}).`)
console.log('Next: npx supabase secrets set --env-file supabase/.env.keys, then delete supabase/.env.keys')
