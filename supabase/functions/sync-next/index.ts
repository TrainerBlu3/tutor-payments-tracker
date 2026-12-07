// Pulls one tracked course's learners from Brightspace and saves them as a snapshot.
// Called by pg_cron (x-cron-secret header, no body: next course not synced today),
// or by a signed-in user ("Refresh now") with body {"org_unit_id": 123}.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { accessToken, HOST, LP, orgUnitName } from '../_shared/brightspace.ts'

const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const LEARNER = 'Learner'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, SERVICE_KEY)
// The app calls this from the browser. Auth is the bearer token, not cookies, so any origin is safe.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })

type Item = {
  User: { Identifier: string; UserName: string | null; DisplayName: string; EmailAddress: string | null; OrgDefinedId: string | null }
  Role: { Name: string }
}

// One page per call; follows PagingInfo.Bookmark until HasMoreItems is false.
// Non-learners are skipped; active instructors' names are collected (the Payments tab's fallback when Banner has none).
async function learners(token: string, orgUnitId: number, isActive: boolean, otherRoles: Set<string>, instructors: Set<string>) {
  const out = []
  let bookmark = ''
  do {
    const url = `https://${HOST}/d2l/api/lp/${LP}/enrollments/orgUnits/${orgUnitId}/users/?isActive=${isActive}` +
      (bookmark ? `&bookmark=${encodeURIComponent(bookmark)}` : '')
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    if (!res.ok) throw new Error(`enrollments ${res.status}: ${await res.text()}`)
    const page = await res.json()
    for (const { User: u, Role: r } of page.Items as Item[]) {
      if (r.Name !== LEARNER) {
        otherRoles.add(r.Name)
        if (isActive && /instructor/i.test(r.Name)) instructors.add(u.DisplayName)
        continue
      }
      out.push({
        user_id: Number(u.Identifier),
        username: u.UserName, // the student ID people use; needs "see Username" privacy permission
        org_defined_id: u.OrgDefinedId,
        name: u.DisplayName,
        email: u.EmailAddress,
        role: r.Name,
        is_active: isActive,
      })
    }
    bookmark = page.PagingInfo.HasMoreItems ? page.PagingInfo.Bookmark : ''
  } while (bookmark)
  return out
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  // The nightly pg_cron job sends a secret the database generated and keeps in Vault.
  const cronSecret = req.headers.get('x-cron-secret')
  const isCron = !!cronSecret && (await admin.rpc('is_sync_cron_secret', { p: cronSecret })).data === true
  const jwt = req.headers.get('Authorization')?.replace('Bearer ', '') ?? ''
  const user = isCron ? null : (await admin.auth.getUser(jwt)).data.user
  if (!isCron && !user) return json({ error: 'sign in required' }, 401)

  // Cron: next course with no snapshot today (Pacific). User: the course they asked for.
  const body = await req.json().catch(() => ({}))
  if (!isCron && !body.org_unit_id) return json({ error: 'org_unit_id required' }, 400)
  const { data: course, error: courseError } = isCron
    ? await admin.rpc('next_course_to_sync').maybeSingle<{ org_unit_id: number; name: string; last_synced_at: string | null }>()
    : await admin.from('tracked_courses').select('org_unit_id, name, last_synced_at').eq('org_unit_id', body.org_unit_id).maybeSingle()
  if (courseError) return json({ error: courseError.message }, 500)
  if (!course) return isCron ? json({ done: true }) : json({ error: 'course is not tracked' }, 404)

  // Repeated clicks would each save a snapshot and spend Brightspace API calls.
  if (!isCron && course.last_synced_at && Date.now() - Date.parse(course.last_synced_at) < 2 * 60_000) {
    return json({ error: 'Refreshed less than 2 minutes ago. Try again shortly.' }, 429)
  }

  const id = course.org_unit_id
  try {
    const token = await accessToken()
    // A failed lookup keeps the stored name and doesn't stop the snapshot.
    const name = (await orgUnitName(token, id)) ?? course.name
    const otherRoles = new Set<string>()
    const instructors = new Set<string>()
    const members = [
      ...await learners(token, id, true, otherRoles, instructors),
      ...await learners(token, id, false, otherRoles, instructors),
    ]
    // changed = false: roster matches the latest snapshot, so only a check was recorded.
    const { data: saved, error } = await admin.rpc('create_snapshot', {
      p_org_unit_id: id,
      p_course_name: name,
      p_source: 'brightspace',
      p_members: members,
    }).single<{ snapshot_id: string; changed: boolean }>()
    if (error) throw new Error(error.message)
    if (user) {
      await admin.from('audit_log').insert({
        actor: user.id, action: 'refresh_requested', target_id: saved.snapshot_id, detail: { org_unit_id: id, changed: saved.changed },
      })
    }
    await admin.from('tracked_courses').update({
      name, instructors: [...instructors].sort(), last_synced_at: new Date().toISOString(), last_error: null,
    }).eq('org_unit_id', id)
    return json({ org_unit_id: id, ...saved, learners: members.length, skipped_roles: [...otherRoles] })
  } catch (e) {
    await admin.from('tracked_courses').update({ last_error: String(e).slice(0, 500) }).eq('org_unit_id', id)
    return json({ org_unit_id: id, error: String(e) }, 502)
  }
})
