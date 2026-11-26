import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActionIcon, Box, Button, Container, Grid, Group, SegmentedControl, Title, useMantineColorScheme } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCalendar, IconChartBar, IconClockHour4, IconListSearch, IconLogout, IconMoon, IconReceipt2, IconSettings, IconSun } from '@tabler/icons-react';
import { api } from './api.js';
import Login from './components/Login.jsx';
import Timer from './components/Timer.jsx';
import EntryList from './components/EntryList.jsx';
import Calendar from './components/Calendar.jsx';
import Tasks from './components/Tasks.jsx';
import Sidebar from './components/Sidebar.jsx';
import Billing from './components/Billing.jsx';
import Reports from './components/Reports.jsx';
import Settings from './components/Settings.jsx';
import { fmtClock, seconds, useNow } from './utils.js';

const DAY = 86400000;
const NAV = [
  ['timer', 'Chrono', IconClockHour4],
  ['calendar', 'Calendrier', IconCalendar],
  ['tasks', 'Tâches', IconListSearch],
  ['reports', 'Rapports', IconChartBar],
  ['billing', 'Facturation', IconReceipt2],
  ['settings', 'Réglages', IconSettings],
];

const faviconFor = (running) =>
  `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>${running ? '🔴' : '⏱'}</text></svg>`;

// Titre de l'onglet + favicon : affiche le chrono en cours (ex. "⏱ 0:12:34 · Fix bug")
function TabTitle({ running }) {
  const now = useNow(!!running);
  useEffect(() => {
    document.title = running ? `⏱ ${fmtClock(seconds(running, now))} · ${running.title || 'En cours'}` : 'Clocktime';
  }, [running, now]);
  useEffect(() => {
    document.querySelector('link[rel=icon]')?.setAttribute('href', faviconFor(!!running));
  }, [!!running]);
  return null;
}

function ColorSchemeToggle() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const dark = colorScheme === 'dark' || (colorScheme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  return (
    <ActionIcon variant="default" size="lg" onClick={() => setColorScheme(dark ? 'light' : 'dark')} aria-label="Thème">
      {dark ? <IconSun size={18} /> : <IconMoon size={18} />}
    </ActionIcon>
  );
}

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = chargement
  const [tab, setTab] = useState('timer');
  const [entries, setEntries] = useState([]);
  const [projects, setProjects] = useState([]);
  const [tags, setTags] = useState([]);
  const [days, setDays] = useState(30);
  const [version, setVersion] = useState(0); // déclenche le rechargement du calendrier

  const load = useCallback(async () => {
    const from = new Date(Date.now() - days * DAY).toISOString();
    const [e, p, t] = await Promise.all([api.get(`/entries?from=${from}`), api.get('/projects'), api.get('/tags')]);
    setEntries(e); setProjects(p); setTags(t); setVersion((v) => v + 1);
  }, [days]);

  useEffect(() => { api.get('/auth/me').then(setUser).catch(() => setUser(null)); }, []);
  useEffect(() => { if (user) load().catch((e) => e.status === 401 && setUser(null)); }, [user, load]);
  // Resynchronise quand on revient sur l'onglet (chrono lancé depuis un autre appareil, etc.)
  useEffect(() => {
    if (!user) return;
    const onVisible = () => document.visibilityState === 'visible' && load().catch(() => {});
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [user, load]);

  // Session expirée pendant que l'onglet est ouvert : retour au login (le chrono en base continue de courir)
  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener('clocktime:unauthorized', onUnauthorized);
    return () => window.removeEventListener('clocktime:unauthorized', onUnauthorized);
  }, []);

  const running = useMemo(() => entries.find((e) => !e.end), [entries]);

  const act = (fn) => async (...args) => {
    try { return await fn(...args); }
    catch (e) { notifications.show({ color: 'red', message: e.message }); }
    finally { await load().catch(() => {}); }
  };

  if (user === undefined) return null;
  if (!user) return <Login onLogin={() => api.get('/auth/me').then(setUser)} />;

  const start = act((fields) => api.post('/entries/start', { ...fields, projectId: fields.projectId || undefined }));
  const startFromTask = (fields) => { start(fields); setTab('timer'); };
  const stop = act((id, end) => api.post(`/entries/${id}/stop`, end ? { end } : {}));
  const save = async (id, patch) => { await api.patch(`/entries/${id}`, patch); await load(); };
  const saveQuiet = act((id, patch) => api.patch(`/entries/${id}`, patch));
  const remove = act((id) => api.del(`/entries/${id}`));
  const cont = act((id) => api.post(`/entries/${id}/continue`));
  const create = async (payload) => { const e = await api.post('/entries', payload); await load(); return e; };

  return (
    <>
      <TabTitle running={running} />
      <Box component="header" py="sm" style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }} mb="lg">
        <Container fluid px="lg">
          <Group justify="space-between" wrap="wrap" gap="sm">
            <Title order={3} style={{ whiteSpace: 'nowrap' }}>⏱ Clocktime</Title>
            <SegmentedControl className="app-nav" value={tab} onChange={setTab}
              data={NAV.map(([value, label, Icon]) => ({
                value,
                label: <Group gap={6} justify="center" wrap="nowrap"><Icon size={16} /><span className="nav-label">{label}</span></Group>,
              }))} />
            <Group gap="xs" wrap="nowrap">
              <ColorSchemeToggle />
              <Button variant="default" leftSection={<IconLogout size={16} />} visibleFrom="sm"
                onClick={async () => { await api.post('/auth/logout'); setUser(null); }}>Déconnexion</Button>
            </Group>
          </Group>
        </Container>
      </Box>
      <Container fluid px="lg" pb={48}>
        {tab === 'timer' && (
          <Grid gutter="lg">
            <Grid.Col span={{ base: 12, lg: 8, xl: 9 }}>
              <Timer running={running} projects={projects} allTags={tags} onStart={start} onStop={stop} onSave={saveQuiet} />
              <EntryList entries={entries} projects={projects} allTags={tags} onContinue={cont} onSave={saveQuiet} onDelete={remove} onMore={() => setDays(days + 30)} />
            </Grid.Col>
            <Grid.Col span={{ base: 12, lg: 4, xl: 3 }}>
              <Box style={{ position: 'sticky', top: 16 }}><Sidebar entries={entries} running={running} onStart={start} /></Box>
            </Grid.Col>
          </Grid>
        )}
        {tab === 'calendar' && <Calendar version={version} projects={projects} allTags={tags} onSave={save} onCreate={create} onDelete={remove} />}
        {tab === 'tasks' && <Tasks version={version} projects={projects} allTags={tags} onStart={startFromTask} onSave={save} onDelete={remove} />}
        {tab === 'reports' && <Reports />}
        {tab === 'billing' && <Billing />}
        {tab === 'settings' && <Settings projects={projects} tags={tags} reload={load} />}
      </Container>
    </>
  );
}
