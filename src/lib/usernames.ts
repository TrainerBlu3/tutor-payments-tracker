// Sign-in by username: Supabase accounts need an email-shaped login, so a username "jsmith" is stored as
// "jsmith@staff.invalid" (.invalid is reserved and can never be a real address, so nothing is ever mailed there).
// Accounts are created that way in the Supabase dashboard; each person can later link a real email in Settings.
export const USERNAME_DOMAIN = 'staff.invalid'

// What someone typed in the sign-in box → the login Supabase knows.
export const loginEmail = (typed: string) => {
  const t = typed.trim().toLowerCase()
  return t.includes('@') ? t : `${t}@${USERNAME_DOMAIN}`
}

// A username-only account (no real email linked yet)?
export const isUsername = (email?: string | null) => !!email?.toLowerCase().endsWith(`@${USERNAME_DOMAIN}`)

// How an account is shown: "jsmith" rather than the stand-in address.
export const accountLabel = (email?: string | null) => (isUsername(email) ? email!.split('@')[0] : email ?? '')

// Username or email → the account's login. A username is looked up (login_email in the database); one with no row
// falls back to the stand-in address, for accounts created as name@staff.invalid.
export async function resolveLogin(typed: string, lookup: (username: string) => Promise<string | null>) {
  const t = typed.trim().toLowerCase()
  return t.includes('@') ? t : (await lookup(t)) ?? loginEmail(t)
}
