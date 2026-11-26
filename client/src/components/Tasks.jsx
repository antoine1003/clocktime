import { Fragment, useEffect, useMemo, useState } from 'react';
import { useDebouncedValue } from '@mantine/hooks';
import {
  ActionIcon, Badge, ColorSwatch, Group, Loader, Modal, Paper, Select, SegmentedControl, Stack, Table,
  Text, TextInput, Tooltip, Button,
} from '@mantine/core';
import { IconExternalLink, IconPencil, IconPlayerPlayFilled, IconSearch } from '@tabler/icons-react';
import { api } from '../api.js';
import EntryForm from './EntryForm.jsx';
import { fmtHM, fmtMoney, fmtTime, safeUrl, seconds } from '../utils.js';

const PERIODS = {
  all: ['Tout', () => null],
  y1: ['12 mois', () => new Date(Date.now() - 365 * 86400000)],
  m3: ['3 mois', () => new Date(Date.now() - 90 * 86400000)],
  m1: ['30 jours', () => new Date(Date.now() - 30 * 86400000)],
};

const fmtDate = (iso) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
const fmtDay = (iso) => new Date(iso).toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short' });
const keyOf = (t) => `${t.title.toLowerCase()}|${t.projectId ?? ''}`;

function Sessions({ task, version, projects, allTags, onSave, onDelete }) {
  const [sessions, setSessions] = useState(null);
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    api.get(`/entries?title=${encodeURIComponent(task.title)}&projectId=${task.projectId ?? 'none'}`).then(setSessions);
  }, [task.title, task.projectId, version]);

  if (!sessions) return <Group justify="center" p="md"><Loader size="sm" /></Group>;
  return (
    <Stack gap={2} p="sm" pl="xl">
      {sessions.map((e) => {
        const link = safeUrl(e.url);
        return (
          <Group key={e.id} wrap="nowrap" gap="md">
            <Text size="sm" w={110} tt="capitalize">{fmtDay(e.start)}</Text>
            <Text size="sm" c="dimmed" w={110}>{fmtTime(e.start)} – {e.end ? fmtTime(e.end) : '…'}</Text>
            <Text size="sm" fw={600} ff="monospace" w={60}>{fmtHM(seconds(e, Date.now()))}</Text>
            <Text size="sm" c="dimmed" truncate style={{ flex: 1 }}>{e.description}</Text>
            {link && <ActionIcon component="a" href={link} target="_blank" rel="noopener noreferrer" variant="subtle" color="gray" size="sm" aria-label="Lien"><IconExternalLink size={15} /></ActionIcon>}
            <ActionIcon variant="subtle" color="gray" size="sm" onClick={() => setEditing(e)} aria-label="Modifier"><IconPencil size={15} /></ActionIcon>
          </Group>
        );
      })}
      <Modal opened={!!editing} onClose={() => setEditing(null)} size="lg" title={<Text fw={700}>Session</Text>}>
        {editing && (
          <>
            <EntryForm key={editing.id} entry={editing} projects={projects} allTags={allTags} withTimes onSave={(p) => onSave(editing.id, p)} />
            <Group justify="space-between" mt="md">
              <Button color="red" variant="subtle" onClick={() => { onDelete(editing.id); setEditing(null); }}>Supprimer</Button>
              <Button onClick={() => setEditing(null)}>Fermer</Button>
            </Group>
          </>
        )}
      </Modal>
    </Stack>
  );
}

export default function Tasks({ version, projects, allTags, onStart, onSave, onDelete }) {
  const [q, setQ] = useState('');
  const [dq] = useDebouncedValue(q, 250);
  const [projectId, setProjectId] = useState(null);
  const [period, setPeriod] = useState('all');
  const [sort, setSort] = useState('recent');
  const [tasks, setTasks] = useState(null);
  const [open, setOpen] = useState(null);

  useEffect(() => {
    const params = new URLSearchParams();
    if (dq.trim()) params.set('q', dq.trim());
    if (projectId) params.set('projectId', projectId);
    const from = PERIODS[period][1]();
    if (from) params.set('from', from.toISOString());
    let cancelled = false;
    api.get(`/tasks?${params}`).then((t) => !cancelled && setTasks(t)).catch(() => {});
    return () => { cancelled = true; };
  }, [dq, projectId, period, version]);

  const rows = useMemo(() => {
    const list = [...(tasks || [])];
    if (sort === 'time') list.sort((a, b) => b.totalSeconds - a.totalSeconds);
    if (sort === 'name') list.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    return list;
  }, [tasks, sort]);

  const total = rows.reduce((s, t) => s + t.totalSeconds, 0);
  const totalAmount = rows.reduce((s, t) => s + (t.totalAmount || 0), 0);
  const sessionsCount = rows.reduce((s, t) => s + t.sessions, 0);

  return (
    <Stack gap="md">
      <Paper withBorder radius="lg" p="md">
        <Group align="flex-end" wrap="wrap">
          <TextInput style={{ flex: 1, minWidth: 260 }} label="Rechercher une tâche" placeholder="Titre, description, tag, projet, URL…"
            leftSection={<IconSearch size={16} />} value={q} onChange={(e) => setQ(e.target.value)} data-autofocus />
          <Select w={220} label="Projet" placeholder="Tous les projets" clearable searchable value={projectId} onChange={setProjectId}
            data={[{ value: 'none', label: 'Sans projet' }, ...projects.map((p) => ({ value: String(p.id), label: p.name }))]} />
          <div>
            <Text size="sm" fw={500} mb={4}>Période</Text>
            <SegmentedControl value={period} onChange={setPeriod} data={Object.entries(PERIODS).map(([value, [label]]) => ({ value, label }))} />
          </div>
          <Select w={170} label="Trier par" value={sort} onChange={setSort} allowDeselect={false}
            data={[{ value: 'recent', label: 'Plus récentes' }, { value: 'time', label: 'Temps total' }, { value: 'name', label: 'Nom' }]} />
        </Group>
        <Group mt="md" gap="xl">
          <Text size="sm" c="dimmed">{rows.length} tâche{rows.length > 1 ? 's' : ''} · {sessionsCount} session{sessionsCount > 1 ? 's' : ''}</Text>
          <Text size="sm" fw={700}>Total : {fmtHM(total)}</Text>
          {totalAmount > 0 && <Text size="sm" fw={700}>Montant : {fmtMoney(totalAmount)}</Text>}
        </Group>
      </Paper>

      <Paper withBorder radius="lg" p={0} style={{ overflow: 'hidden' }}>
        <Table highlightOnHover verticalSpacing="sm" horizontalSpacing="md">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Tâche</Table.Th>
              <Table.Th visibleFrom="sm">Projet</Table.Th>
              <Table.Th visibleFrom="md">Tags</Table.Th>
              <Table.Th ta="right">Sessions</Table.Th>
              <Table.Th visibleFrom="md">Première</Table.Th>
              <Table.Th visibleFrom="sm">Dernière</Table.Th>
              <Table.Th ta="right">Temps total</Table.Th>
              {totalAmount > 0 && <Table.Th ta="right" visibleFrom="sm">Montant</Table.Th>}
              <Table.Th w={50} />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((t) => {
              const k = keyOf(t);
              const isOpen = open === k;
              return (
                <Fragment key={k}>
                  <Table.Tr style={{ cursor: 'pointer' }} onClick={() => setOpen(isOpen ? null : k)}>
                    <Table.Td>
                      <Group gap={8} wrap="nowrap">
                        <Text fw={500}>{t.title}</Text>
                        {t.running && <Badge size="xs" color="red" variant="light">en cours</Badge>}
                      </Group>
                    </Table.Td>
                    <Table.Td visibleFrom="sm">
                      {t.projectName ? <Group gap={6} wrap="nowrap"><ColorSwatch color={t.projectColor} size={11} /><Text size="sm">{t.projectName}</Text></Group> : <Text size="sm" c="dimmed">—</Text>}
                    </Table.Td>
                    <Table.Td visibleFrom="md"><Group gap={4}>{t.tags.map((x) => <Badge key={x} size="xs" variant="light" tt="none">{x}</Badge>)}</Group></Table.Td>
                    <Table.Td ta="right">{t.sessions}</Table.Td>
                    <Table.Td visibleFrom="md"><Text size="sm" c="dimmed">{fmtDate(t.firstStart)}</Text></Table.Td>
                    <Table.Td visibleFrom="sm"><Text size="sm" c="dimmed">{fmtDate(t.lastStart)}</Text></Table.Td>
                    <Table.Td ta="right"><Text fw={700} ff="monospace">{fmtHM(t.totalSeconds)}</Text></Table.Td>
                    {totalAmount > 0 && <Table.Td ta="right" visibleFrom="sm"><Text size="sm">{t.totalAmount > 0 ? fmtMoney(t.totalAmount) : '—'}</Text></Table.Td>}
                    <Table.Td onClick={(e) => e.stopPropagation()}>
                      <Tooltip label="Reprendre cette tâche">
                        <ActionIcon variant="subtle" aria-label="Reprendre" onClick={() => onStart({ title: t.title, projectId: t.projectId, tags: t.tags })}>
                          <IconPlayerPlayFilled size={17} />
                        </ActionIcon>
                      </Tooltip>
                    </Table.Td>
                  </Table.Tr>
                  {isOpen && (
                    <Table.Tr>
                      <Table.Td colSpan={9} p={0} style={{ background: 'var(--mantine-color-default-hover)' }}>
                        <Sessions task={t} version={version} projects={projects} allTags={allTags} onSave={onSave} onDelete={onDelete} />
                      </Table.Td>
                    </Table.Tr>
                  )}
                </Fragment>
              );
            })}
            {tasks && !rows.length && (
              <Table.Tr><Table.Td colSpan={9}><Text c="dimmed" ta="center" py="lg">Aucune tâche trouvée.</Text></Table.Td></Table.Tr>
            )}
          </Table.Tbody>
        </Table>
      </Paper>
    </Stack>
  );
}
