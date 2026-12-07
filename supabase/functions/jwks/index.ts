// Public key set Brightspace fetches to verify our signed client assertions.
// Public on purpose (verify_jwt = false in config.toml): it holds only the public key.
const jwks = Deno.env.get('BRIGHTSPACE_JWKS')

Deno.serve(() =>
  jwks
    ? new Response(jwks, { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=300' } })
    : new Response('BRIGHTSPACE_JWKS secret is not set', { status: 500 }),
)
