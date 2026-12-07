// Client-credentials auth and shared lookups against the Brightspace API.
import { importJWK, SignJWT } from 'npm:jose@5'

export const HOST = Deno.env.get('BRIGHTSPACE_HOST')! // e.g. example-test.brightspace.com
export const LP = '1.63'
const CLIENT_ID = Deno.env.get('BRIGHTSPACE_CLIENT_ID')!
const PRIVATE_JWK = JSON.parse(Deno.env.get('BRIGHTSPACE_PRIVATE_JWK')!)
const TOKEN_URL = 'https://auth.brightspace.com/core/connect/token'
// Must match the scopes on the Brightspace OAuth app exactly, or every token request fails.
// Adding organizations:organization:read turns on course-name lookup.
export const SCOPE = Deno.env.get('BRIGHTSPACE_SCOPE') ?? 'enrollment:orgunit:read'

// Client credentials: a short-lived assertion signed with our key, checked by Brightspace against /jwks.
export async function accessToken() {
  const assertion = await new SignJWT({})
    .setProtectedHeader({ alg: 'RS256', kid: PRIVATE_JWK.kid })
    .setIssuer(CLIENT_ID)
    .setSubject(CLIENT_ID)
    .setAudience(TOKEN_URL)
    .setIssuedAt()
    .setExpirationTime('5m')
    .setJti(crypto.randomUUID())
    .sign(await importJWK(PRIVATE_JWK, 'RS256'))
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: assertion,
      scope: SCOPE,
    }),
  })
  if (!res.ok) throw new Error(`token ${res.status}: ${await res.text()}`)
  return (await res.json()).access_token as string
}

// Null if the org scope isn't enabled, or the org unit doesn't exist/isn't visible to the service account.
export async function orgUnitName(token: string, orgUnitId: number) {
  if (!SCOPE.includes('organizations:organization:read')) return null
  const res = await fetch(`https://${HOST}/d2l/api/lp/${LP}/orgstructure/${orgUnitId}`, { headers: { Authorization: `Bearer ${token}` } })
  return res.ok ? ((await res.json()).Name as string) : null
}
