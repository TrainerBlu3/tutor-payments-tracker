// Looks up Brightspace course names for the "Add courses" preview, so the user gets a
// default name to confirm or edit instead of typing it blind. Signed-in users only.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { accessToken, orgUnitName } from '../_shared/brightspace.ts'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })
// Lookups run one after another; this keeps a request well inside the function time limit
// and Brightspace's rate limit. The app sends larger pastes in batches of this size.
const MAX_IDS = 50

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const jwt = req.headers.get('Authorization')?.replace('Bearer ', '') ?? ''
  const user = (await admin.auth.getUser(jwt)).data.user
  if (!user) return json({ error: 'sign in required' }, 401)

  const body = await req.json().catch(() => ({}))
  const ids = Array.isArray(body.org_unit_ids) ? body.org_unit_ids.map(Number).filter(Number.isFinite) : []
  if (ids.length === 0) return json({ error: 'org_unit_ids required' }, 400)
  if (ids.length > MAX_IDS) return json({ error: `at most ${MAX_IDS} courses per request` }, 400)

  try {
    const token = await accessToken()
    const names: Record<number, string | null> = {}
    for (const id of ids) names[id] = await orgUnitName(token, id)
    return json({ names })
  } catch (e) {
    return json({ error: String(e) }, 502) // with CORS headers, so the app sees the real reason
  }
})
