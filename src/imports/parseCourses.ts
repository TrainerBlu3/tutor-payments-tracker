// One course per line: a Brightspace URL (…/d2l/home/15296 or ?ou=15296) or a bare ID,
// optionally followed by a name. Lines without an ID are ignored; repeated IDs keep the last name.
export function parseCourses(text: string) {
  const courses = new Map<number, string>()
  for (const line of text.split('\n')) {
    const url = line.match(/https?:\/\/\S+/)?.[0]
    const id = url
      ? (url.match(/\/d2l\/home\/(\d+)/) ?? url.match(/[?&]ou=(\d+)/))?.[1]
      : line.match(/^\s*(\d+)\b/)?.[1]
    if (!id) continue
    const rest = url ? line.replace(url, '') : line.replace(/^\s*\d+/, '')
    courses.set(Number(id), rest.replace(/^[\s,;:|-]+/, '').trim())
  }
  return [...courses].map(([org_unit_id, name]) => ({ org_unit_id, name }))
}
