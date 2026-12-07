import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { ReactNode } from 'react'
import { Alert, Anchor, Avatar, Box, Button, Center, Container, Group, Menu, Paper, PasswordInput, Stack, Tabs, Text, TextInput, Title } from '@mantine/core'
import { IconArrowsDiff, IconBook2, IconChartBar, IconChevronDown, IconHistory, IconLogout, IconReceipt, IconSettings } from '@tabler/icons-react'
import { notifications } from '@mantine/notifications'
import { lookupUsername, supabase } from './lib/supabase.ts'
import Courses from './courses/Courses.tsx'
import Compare from './compare/Compare.tsx'
import Payments from './payments/Payments.tsx'
import Settings from './Settings.tsx'
import Messages from './Messages.tsx'
import Activity from './Activity.tsx'
import Statistics from './Statistics.tsx'
import { accountLabel, isUsername, resolveLogin } from './lib/usernames.ts'
import GuideSystem from './guides/GuideSystem.tsx'
import { isAppTab, type AppTab } from './guides/registry.ts'
import type { TopicId } from './guides/topicGuides.ts'
import type { PaymentsGuideContext } from './guides/paymentsGuide.ts'

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [recovering, setRecovering] = useState(false) // arrived from a password-reset email: set a new password first
  const [activeTab, setActiveTab] = useState<AppTab>('payments')
  const [topic, setTopic] = useState<TopicId | null>(null) // the guide open now, if any
  const [paymentsContext, setPaymentsContext] = useState<PaymentsGuideContext>({ hasTerm: false, hasBase: false, archived: false, paidOutside: false })
  const [guideSubTab, setGuideSubTab] = useState<string | null>(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  if (!session) return <Login />
  if (recovering) return <NewPassword onDone={() => setRecovering(false)} />

  const name = session.user.user_metadata.username ?? session.user.user_metadata.display_name ?? accountLabel(session.user.email)
  const tab = (value: string, icon: ReactNode, label: string) => <Tabs.Tab value={value} leftSection={icon} data-guide={`nav-${value}`}>{label}</Tabs.Tab>
  return (
    <Container size="lg" py="lg">
      {/* Header: who it belongs to and the app name on the left; messages and one account menu on the right. */}
      <Group justify="space-between" pb="md" style={{ borderBottom: '3px solid var(--mantine-primary-color-filled)' }}>
        <Brand />
        <Group gap="xs">
          <Messages />
          <GuideSystem key={session.user.id} userId={session.user.id} activeTab={activeTab} suspended={settingsOpen}
            topic={topic} onTopic={setTopic} paymentsContext={paymentsContext} onSubTab={setGuideSubTab} onNavigateTab={setActiveTab} />
          <Menu position="bottom-end" width={220}>
            <Menu.Target>
              <Button data-guide="account-menu" variant="default" leftSection={<Avatar size={24} color="initials" name={name} />} rightSection={<IconChevronDown size={14} />}>{name}</Button>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<IconSettings size={16} />} onClick={() => setSettingsOpen(true)}>Settings</Menu.Item>
              <Menu.Divider />
              <Menu.Item color="red" leftSection={<IconLogout size={16} />} onClick={() => supabase.auth.signOut()}>Sign out</Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </Group>
      {/* Payments is the main job, so it comes first and opens by default. */}
      {import.meta.env.MODE === 'guide-demo' && <Alert mt="md" color="blue" title="Local preview — no live data">
        This preview uses a sample account and fictional example data. It cannot connect to Supabase or Brightspace, or save Payroll changes.
      </Alert>}
      <Tabs value={activeTab} onChange={(value) => { if (isAppTab(value)) setActiveTab(value) }} mt="lg" keepMounted={false}>
        <Tabs.List>
          {tab('payments', <IconReceipt size={16} />, 'Payments')}
          {tab('courses', <IconBook2 size={16} />, 'Courses')}
          {tab('statistics', <IconChartBar size={16} />, 'Statistics')}
          {tab('compare', <IconArrowsDiff size={16} />, 'Compare')}
          {tab('activity', <IconHistory size={16} />, 'Activity')}
        </Tabs.List>
        <Tabs.Panel value="compare"><Compare /></Tabs.Panel>
        <Tabs.Panel value="payments"><Payments guideSubTab={guideSubTab} onGuideOpen={() => setTopic('payments')} onGuideContext={setPaymentsContext} /></Tabs.Panel>
        <Tabs.Panel value="courses"><Courses /></Tabs.Panel>
        <Tabs.Panel value="statistics"><Statistics /></Tabs.Panel>
        <Tabs.Panel value="activity"><Activity /></Tabs.Panel>
      </Tabs>
      <Settings opened={settingsOpen} onClose={() => setSettingsOpen(false)} user={session.user} />
    </Container>
  )
}

function Login() {
  const [busy, setBusy] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [sentTo, setSentTo] = useState('')
  // Held here so a wrong password only clears the password; the username stays (and carries over to "Forgot password?").
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  // Username or email → the account's email, and a reset link back to this site. An account with no real email
  // (username only) can't get one, so an admin resets it (Settings).
  async function sendReset(form: FormData) {
    setBusy(true)
    const email = await resolveLogin(String(form.get('email')), lookupUsername)
    if (isUsername(email)) { setBusy(false); setSentTo('admin'); return }
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
    setBusy(false)
    if (error) { notifications.show({ color: 'red', title: 'Could not send the email', message: error.message }); return }
    setSentTo(email)
  }

  if (forgot) return (
    <AuthCard>
        {sentTo === 'admin' ? (
          <Stack>
            <Title order={3}>Ask an admin</Title>
            <Text size="sm">Your administrator can set a new password for you in Settings. Then sign in with your username and the new password.</Text>
            <Button variant="default" onClick={() => { setForgot(false); setSentTo('') }}>Back to sign in</Button>
          </Stack>
        ) : sentTo ? (
          <Stack>
            <Title order={3}>Check your email</Title>
            <Text size="sm">If that account has an email, a link to set a new password is on its way. It can take a few minutes; check junk too.</Text>
            <Button variant="default" onClick={() => { setForgot(false); setSentTo('') }}>Back to sign in</Button>
          </Stack>
        ) : (
          <form action={sendReset}>
            <Stack>
              <Title order={3}>Reset your password</Title>
              <TextInput name="email" label="Username or email" autoComplete="username" required defaultValue={email} />
              <Button type="submit" loading={busy}>Continue</Button>
              <Button variant="subtle" onClick={() => setForgot(false)}>Back to sign in</Button>
            </Stack>
          </form>
        )}
    </AuthCard>
  )

  async function signIn() {
    setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({ email: await resolveLogin(email, lookupUsername), password })
    setBusy(false)
    if (error) {
      setPassword('')
      notifications.show({ color: 'red', title: 'Sign-in failed', message: error.message })
    }
  }

  return (
    <AuthCard>
        <form action={signIn}>
          <Stack>
            <Title order={3}>Sign in</Title>
            <TextInput name="email" label="Username or email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.currentTarget.value)} />
            <PasswordInput name="password" label="Password" autoComplete="current-password" required autoFocus={!!email}
              value={password} onChange={(e) => setPassword(e.currentTarget.value)} />
            <Button type="submit" loading={busy}>Sign in</Button>
            <Anchor component="button" type="button" size="sm" ta="center" onClick={() => setForgot(true)}>Forgot password?</Anchor>
          </Stack>
        </form>
    </AuthCard>
  )
}

// After following a reset link: choose a new password (twice), then carry on into the app.
function NewPassword({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  async function save(form: FormData) {
    const next = String(form.get('password'))
    if (next !== String(form.get('confirm'))) { notifications.show({ color: 'red', title: 'Passwords do not match', message: 'Type the new password the same way twice.' }); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: next })
    setBusy(false)
    if (error) { notifications.show({ color: 'red', title: 'Could not set the password', message: error.message }); return }
    notifications.show({ color: 'green', title: 'Password changed', message: 'Use it next time you sign in.' })
    onDone()
  }
  return (
    <AuthCard>
        <form action={save}>
          <Stack>
            <Title order={3}>Set a new password</Title>
            <PasswordInput name="password" label="New password" autoComplete="new-password" minLength={8} required />
            <PasswordInput name="confirm" label="Type it again" autoComplete="new-password" minLength={8} required />
            <Button type="submit" loading={busy}>Save password</Button>
          </Stack>
        </form>
    </AuthCard>
  )
}

// The college and DE name over the app's name: used in the header and above the sign-in card.
function Brand() {
  return (
    <Box>
      <Text size="xs" fw={600} tt="uppercase" c="dimmed" style={{ letterSpacing: '0.06em' }}>Example College · Distance Education</Text>
      <Title order={2} lh={1.2}>Enrollment Tracker</Title>
    </Box>
  )
}

function AuthCard({ children }: { children: ReactNode }) {
  return (
    <Center mih="100vh" p="md">
      <Stack w="100%" maw={400} gap="lg">
        <Brand />
        <Paper withBorder shadow="md" p="xl" style={{ borderTop: '4px solid var(--mantine-primary-color-filled)' }}>{children}</Paper>
        <Text size="xs" c="dimmed" ta="center">For Distance Education staff. Need access? Ask your administrator.</Text>
      </Stack>
    </Center>
  )
}
