// Which Brightspace courses can the service user actually read? Searches course offerings by name (e.g. "EA-") with
// the org-structure scope, then tries to read each one's class list: "ok" means the sync can pull it, 403 means the
// service user has no Org Unit Access there. Read-only; signed-in users only.
// Body: {"name": "EA-"} searches the whole org (needs org-level access), or {"from": 22797} lists the courses under the
// departments above a course we know works (only needs access to that department), or {"ids": [22797, ...]} just
// checks those courses.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { accessToken, HOST, LP } from '../_shared/brightspace.ts'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })

type OrgUnit = { Identifier: string; Name: string; Code: string | null; Type: { Code: string; Name: string } }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const jwt = req.headers.get('Authorization')?.replace('Bearer ', '') ?? ''
  const user = (await admin.auth.getUser(jwt)).data.user
  if (!user) return json({ error: 'sign in required' }, 401)

  const body = await req.json().catch(() => ({}))
  const name = String(body.name ?? '').trim()
  const from = Number(body.from) || 0
  const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(Number.isFinite).slice(0, 200) : []
  const limit = Math.min(Number(body.limit) || 100, 200) // keeps one request inside the function time limit
  if (!name && !from && !ids.length) return json({ error: 'name (e.g. "EA-"), from (an org unit id) or ids required' }, 400)

  try {
    const token = await accessToken()
    const get = (path: string) => fetch(`https://${HOST}/d2l/api/lp/${LP}${path}`, { headers: { Authorization: `Bearer ${token}` } })

    const found: OrgUnit[] = ids.map((id: number) => ({ Identifier: String(id), Name: '', Code: null, Type: { Code: '', Name: '' } }))
    const parents: { id: number; name: string; access: 'ok' | number }[] = []
    if (from) {
      // 1a. The departments above a known course, then every course offering under each one we can list.
      const res = await get(`/orgstructure/${from}/parents/`)
      if (!res.ok) return json({ error: `parents of ${from}: ${res.status} ${await res.text()}` }, 502)
      for (const p of (await res.json()) as OrgUnit[]) {
        const d = await get(`/orgstructure/${p.Identifier}/descendants/?ouTypeId=3`)
        parents.push({ id: Number(p.Identifier), name: p.Name, access: d.ok ? 'ok' : d.status })
        if (!d.ok) { await d.body?.cancel(); continue }
        for (const u of (await d.json()) as OrgUnit[]) if (!found.some((f) => f.Identifier === u.Identifier)) found.push(u)
      }
    }
    // 1b. Find course offerings whose name contains the text (paged with a bookmark).
    let bookmark = ''
    if (name) do {
      const res = await get(`/orgstructure/?orgUnitName=${encodeURIComponent(name)}${bookmark ? `&bookmark=${encodeURIComponent(bookmark)}` : ''}`)
      if (!res.ok) return json({ error: `course search ${res.status}: ${await res.text()}` }, 502)
      const page = await res.json()
      found.push(...(page.Items as OrgUnit[]).filter((u) => /course offering/i.test(u.Type?.Name ?? u.Type?.Code ?? '')))
      bookmark = page.PagingInfo?.HasMoreItems ? page.PagingInfo.Bookmark : ''
    } while (bookmark && found.length < limit)

    // 2. Try to read each class list (first page only): status 200 = readable, 403 = no access.
    const courses = []
    for (const u of found.slice(0, limit)) {
      const res = await get(`/enrollments/orgUnits/${u.Identifier}/users/?isActive=true`)
      const learners = res.ok ? (await res.json()).Items.filter((i: { Role: { Name: string } }) => i.Role.Name === 'Learner').length : null
      if (!res.ok) await res.body?.cancel()
      courses.push({ org_unit_id: Number(u.Identifier), name: u.Name, code: u.Code, access: res.ok ? 'ok' : res.status, learners_first_page: learners })
    }
    return json({ searched: name || (from ? `under ${from}` : `${ids.length} ids`), parents, found: found.length, checked: courses.length, readable: courses.filter((c) => c.access === 'ok').length, courses })
  } catch (e) {
    return json({ error: String(e) }, 502)
  }
})
