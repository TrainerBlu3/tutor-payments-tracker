import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
)

// The login behind a username (sign-in, password reset, admin reset).
export const lookupUsername = async (username: string) => (await supabase.rpc('login_email', { p_username: username })).data as string | null
