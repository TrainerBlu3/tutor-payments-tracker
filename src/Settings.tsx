import { useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import {
  Button, Collapse, ColorSwatch, Divider, Group, Modal, NumberInput, PasswordInput, SegmentedControl, Stack, Switch, Tabs, Text, TextInput, Title,
  useMantineColorScheme, useMantineTheme, type MantineColorScheme,
} from '@mantine/core'
import { IconCheck } from '@tabler/icons-react'
import { BRAND } from './lib/brand.ts'
import { accountLabel, isUsername, resolveLogin } from './lib/usernames.ts'
import { notifications } from '@mantine/notifications'
import { lookupUsername, supabase } from './lib/supabase.ts'
import { useDates, usePrefs } from './lib/prefs.tsx'

const ACCENTS = Object.keys(BRAND) // the app palette

const ok = (title: string) => { notifications.show({ title, message: '', color: 'green' }) }
const fail = (title: string, message: string) => { notifications.show({ title, message, color: 'red', autoClose: false }) }

type Props = { opened: boolean; onClose: () => void; user: User }
type Rate = { kind: 'faculty' | 'vocational' | 'completion' | 'completion_vocational'; amount: number | null; updated_at: string }
// Display order and names; vocational rates apply to PNUR 113 (courses set to "Vocational").
const RATE_LABEL = {
  faculty: 'Faculty registration (per registration)',
  completion: 'Faculty completion (per registration with a grade above 0)',
  vocational: 'Vocational registration (per registration)',
  completion_vocational: 'Vocational completion (per registration with a grade above 0)',
}

// The palette as clickable swatches, with a tick on the chosen one.
function Swatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const theme = useMantineTheme()
  return (
    <Group gap="xs">
      {ACCENTS.map((c) => (
        <ColorSwatch key={c} component="button" color={theme.colors[c][6]} aria-label={c[0].toUpperCase() + c.slice(1)} title={c[0].toUpperCase() + c.slice(1)}
          aria-pressed={c === value} onClick={() => onChange(c)} style={{ cursor: 'pointer', outline: c === value ? `2px solid ${theme.colors[c][6]}` : undefined, outlineOffset: 2 }}>
          {c === value && <IconCheck size={14} stroke={3} color={['sky', 'lilac'].includes(c) ? 'black' : 'white'} />}
        </ColorSwatch>
      ))}
    </Group>
  )
}

export default function Settings({ opened, onClose, user }: Props) {
  const { prefs, setPref } = usePrefs()
  const accent = prefs.accent
  const { colorScheme, setColorScheme } = useMantineColorScheme()
  const [displayName, setDisplayName] = useState<string>(user.user_metadata.username ?? (isUsername(user.email) ? accountLabel(user.email) : ''))
  const [savingName, setSavingName] = useState(false)
  const [changingPassword, setChangingPassword] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [rates, setRates] = useState<Rate[]>([])
  const [savingRate, setSavingRate] = useState('')
  const { when } = useDates()
  const [tab, setTab] = useState(() => { try { return localStorage.getItem('settingsTab') ?? 'account' } catch { return 'account' } })

  // Shared by everyone, so they live in the database, not in this browser.
  useEffect(() => {
    if (!opened) return
    supabase.from('pay_rates').select('kind, amount, updated_at')
      .then(({ data, error }) => error ? fail('Could not load pay rates', error.message) : setRates((data as Rate[]).sort((x, y) => Object.keys(RATE_LABEL).indexOf(x.kind) - Object.keys(RATE_LABEL).indexOf(y.kind))))
  }, [opened])

  async function saveRate(r: Rate) {
    setSavingRate(r.kind)
    const { error } = await supabase.rpc('set_pay_rate', { p_kind: r.kind, p_amount: r.amount })
    setSavingRate('')
    if (error) return fail('Could not save rate', error.message)
    setRates(rates.map((x) => (x.kind === r.kind ? { ...x, updated_at: new Date().toISOString() } : x)))
    ok(`${RATE_LABEL[r.kind].split(' (')[0]} rate saved`)
  }

  // The username: unique (checked in the database), shown everywhere instead of the email, and usable to sign in.
  // Also kept on the account (user metadata) so the header shows it without another lookup.
  async function saveName() {
    setSavingName(true)
    const { data, error } = await supabase.rpc('set_username', { p_username: displayName })
    if (!error) await supabase.auth.updateUser({ data: { username: data } })
    setSavingName(false)
    if (error) fail('Could not save username', error.message)
    else { setDisplayName(data); ok(`Username saved: sign in as ${data} or with your email`) }
  }

  // Add or change the email: Supabase sends a confirmation link to the new address; once clicked, it signs in too and
  // gets password-reset links. The username keeps working either way.
  const [newEmail, setNewEmail] = useState('')
  const [linking, setLinking] = useState(false)
  async function linkEmail() {
    setLinking(true)
    const { error } = await supabase.auth.updateUser({ email: newEmail.trim() }, { emailRedirectTo: window.location.origin })
    setLinking(false)
    if (error) return fail('Could not update the email', error.message)
    ok(`Check ${newEmail.trim()} for a confirmation link`)
    setNewEmail('')
  }

  // Admins (app_admins) can give someone a new password, since usernames have no inbox for a reset email.
  const [isAdmin, setIsAdmin] = useState(false)
  const [resetting, setResetting] = useState(false)
  useEffect(() => {
    if (opened) supabase.from('app_admins').select('user_id').eq('user_id', user.id).then(({ data }) => setIsAdmin(!!data?.length))
  }, [opened])
  async function resetPassword(form: HTMLFormElement) {
    const f = new FormData(form)
    const login = await resolveLogin(String(f.get('who')), lookupUsername), next = String(f.get('pw'))
    if (next.length < 8) return fail('Password too short', 'Use at least 8 characters.')
    setResetting(true)
    const { data, error } = await supabase.rpc('admin_reset_password', { p_login: login, p_password: next })
    setResetting(false)
    if (error) return fail('Could not reset the password', error.message)
    if (!data) return fail('No such user', `There's no account called ${accountLabel(login)}.`)
    ok(`New password set for ${accountLabel(login)}. Give it to them in person.`)
    form.reset()
  }

  // The username or email must match this account, and the current password is re-checked before anything changes.
  async function changePassword(form: FormData) {
    const email = await resolveLogin(String(form.get('email')), lookupUsername)
    const current = String(form.get('current'))
    const next = String(form.get('next'))
    if (email !== user.email?.toLowerCase()) return fail('Does not match this account', 'Enter the username or email you sign in with.')
    if (next.length < 8) return fail('Password too short', 'Use at least 8 characters.')
    if (next !== String(form.get('confirm'))) return fail('Passwords do not match', 'Type the new password the same way twice.')
    if (next === current) return fail('Same password', 'Choose a password you are not already using.')

    setChangingPassword(true)
    const check = await supabase.auth.signInWithPassword({ email, password: current })
    if (check.error) {
      setChangingPassword(false)
      return fail('Current password is wrong', 'Nothing was changed.')
    }
    const { error } = await supabase.auth.updateUser({ password: next })
    setChangingPassword(false)
    if (error) return fail('Could not change password', error.message)
    ok('Password changed')
    onClose()
  }

  return (
    <Modal opened={opened} onClose={onClose} title={<Title order={3}>Settings</Title>} size="md">
      {/* Tabs instead of one long scroll; the last one opened is remembered in this browser. */}
      <Tabs value={tab} onChange={(v) => { if (v) { setTab(v); try { localStorage.setItem('settingsTab', v) } catch { /* fine */ } } }}>
        <Tabs.List grow>
          <Tabs.Tab value="account">Account</Tabs.Tab>
          <Tabs.Tab value="rates">Pay rates</Tabs.Tab>
          <Tabs.Tab value="statements">Statements</Tabs.Tab>
          <Tabs.Tab value="display">Display</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="account" pt="md">
          <Stack>
            <Title order={5}>Profile</Title>
            <Group align="end">
              <TextInput label="Username" description="What everyone sees, and you can sign in with it. Letters, numbers, . _ -"
                placeholder="e.g. nusatenco" value={displayName} onChange={(e) => setDisplayName(e.currentTarget.value)} flex={1} />
              <Button onClick={saveName} loading={savingName}>Save</Button>
            </Group>

            <Divider />
            <Title order={5}>Email</Title>
            <Text size="sm" c="dimmed">
              {isUsername(user.email)
                ? 'No email linked yet. Add one to get password-reset links; you can still sign in with your username.'
                : `${user.email}. Sign in with this or your username. To change it, enter the new address and confirm it from that inbox.`}
            </Text>
            <Group align="end">
              <TextInput flex={1} type="email" label={isUsername(user.email) ? 'Email address' : 'New email address'} placeholder="name@example.edu"
                value={newEmail} onChange={(e) => setNewEmail(e.currentTarget.value)} />
              <Button variant="light" loading={linking} disabled={!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(newEmail.trim())} onClick={linkEmail}>Send confirmation</Button>
            </Group>

            <Divider />
            <Group justify="space-between">
              <Title order={5}>Password</Title>
              <Button variant="subtle" size="compact-sm" onClick={() => setShowPassword((v) => !v)} aria-expanded={showPassword}>
                {showPassword ? 'Cancel' : 'Change password…'}
              </Button>
            </Group>
            {/* onSubmit, not action: a form action clears every field, even when a check fails */}
            <Collapse expanded={showPassword}>
            <form onSubmit={(e) => { e.preventDefault(); changePassword(new FormData(e.currentTarget)) }}>
              <Stack gap="xs">
                <TextInput name="email" label="Your username or email" autoComplete="username" required />
                <PasswordInput name="current" label="Current password" autoComplete="current-password" required />
                <PasswordInput name="next" label="New password" description="At least 8 characters" autoComplete="new-password" required />
                <PasswordInput name="confirm" label="Confirm new password" autoComplete="new-password" required />
                <Button type="submit" variant="light" loading={changingPassword}>Change password</Button>
              </Stack>
            </form>
            </Collapse>

            {isAdmin && (
              <>
                <Divider />
                <Title order={5}>Reset a staff password</Title>
                <Text size="sm" c="dimmed">For someone who forgot theirs. Give them the new password in person; they can change it here afterwards.</Text>
                <form onSubmit={(e) => { e.preventDefault(); resetPassword(e.currentTarget) }}>
                  <Stack gap="xs">
                    <TextInput name="who" label="Their username or email" autoComplete="off" required />
                    <PasswordInput name="pw" label="New password" description="At least 8 characters" autoComplete="new-password" required />
                    <Button type="submit" variant="light" color="orange" loading={resetting}>Set new password</Button>
                  </Stack>
                </form>
              </>
            )}
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="rates" pt="md">
          <Stack>
            <Title order={5}>Tutor pay rates</Title>
            <Text size="sm" c="dimmed">Per registration, as Payroll pays them. Shared by everyone using the tracker; changes are logged.</Text>
            {([['Faculty', ['faculty', 'completion']], ['Vocational (PNUR 113)', ['vocational', 'completion_vocational']]] as const).map(([group, kinds]) => (
              <Stack key={group} gap="xs">
                <Text size="sm" fw={600}>{group}</Text>
                {rates.filter((r) => (kinds as readonly string[]).includes(r.kind)).map((r) => (
                  <Group key={r.kind} align="end">
                    <NumberInput label={r.kind.startsWith('completion') ? 'Completion (per registration with a grade above 0)' : 'Registration (per registration)'}
                      prefix="$" decimalScale={2} fixedDecimalScale min={0} placeholder="Not set" value={r.amount ?? ''} flex={1}
                      description={r.amount === null ? 'Not set yet' : `Last changed ${when(r.updated_at)}`}
                      onChange={(v) => setRates(rates.map((x) => (x.kind === r.kind ? { ...x, amount: v === '' ? null : Number(v) } : x)))} />
                    <Button onClick={() => saveRate(r)} loading={savingRate === r.kind} disabled={r.amount === null}>Save</Button>
                  </Group>
                ))}
              </Stack>
            ))}
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="statements" pt="md">
          <Stack>
            <Title order={5}>Payment statements</Title>
            <div>
              <Text size="sm" mb={6}>Statement colour</Text>
              <Swatches value={prefs.statementColour} onChange={(c) => setPref('statementColour', c)} />
              <Text size="xs" c="dimmed" mt={4}>Used for the header line, summary boxes and cheque edges.</Text>
            </div>
            <Switch label="Colour-code fee types (registration, vocational, completion)" checked={prefs.feeColours}
              onChange={(e) => setPref('feeColours', e.currentTarget.checked)} />
            <Switch label="List the students claimed for each tutor (on statements and in emails)" checked={prefs.statementStudents}
              onChange={(e) => setPref('statementStudents', e.currentTarget.checked)} />
            <div>
              <Text size="sm" mb={6}>Term column shows</Text>
              <SegmentedControl value={prefs.statementTerm} onChange={(v) => setPref('statementTerm', v as 'code' | 'name')}
                data={[{ value: 'code', label: 'Code (202630)' }, { value: 'name', label: 'Name (Fall)' }]} />
            </div>
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="display" pt="md">
          <Stack>
            <Title order={5}>Appearance</Title>
            <SegmentedControl value={colorScheme} onChange={(v) => setColorScheme(v as MantineColorScheme)}
              data={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'auto', label: 'System' }]} />
            <div>
              <Text size="sm" mb={6}>Accent colour</Text>
              <Swatches value={accent} onChange={(c) => setPref('accent', c)} />
            </div>

            <Divider />
            <Title order={5}>Accessibility</Title>
            <div>
              <Text size="sm" mb={6}>Text size</Text>
              <SegmentedControl fullWidth value={String(prefs.textSize)} onChange={(v) => setPref('textSize', Number(v))}
                data={[{ value: '100', label: 'Default' }, { value: '112.5', label: 'Large' }, { value: '125', label: 'Larger' }]} />
            </div>
            <Switch label="Reduce motion" description="Turn off animations, such as panels sliding in"
              checked={prefs.reduceMotion} onChange={(e) => setPref('reduceMotion', e.currentTarget.checked)} />
            <Switch label="Simple dates" description={prefs.simpleDates ? 'Like 2:24 PM October 15 (year only when not this year)' : 'Full date and time, with seconds'}
              checked={prefs.simpleDates} onChange={(e) => setPref('simpleDates', e.currentTarget.checked)} />
          </Stack>
        </Tabs.Panel>
      </Tabs>
    </Modal>
  )
}
