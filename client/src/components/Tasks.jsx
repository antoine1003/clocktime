import { Fragment, memo, useCallback, useEffect, useRef, useState } from 'react';
import { useDebouncedValue } from '@mantine/hooks';
import {
  ActionIcon, Badge, ColorSwatch, Group, Loader, Modal, NumberInput, Paper, Popover, Select, SegmentedControl, Stack, Table,
  Pagination, Text, TextInput, Button, UnstyledButton,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconArrowDown, IconArrowUp, IconArrowsSort, IconExternalLink, IconPencil, IconPlayerPlayFilled, IconSearch } from '@tabler/icons-react';
import { api } from '../api.js';
import EntryForm from './EntryForm.jsx';
import { fmtHM, fmtMoney, fmtTime, safeUrl, seconds } from '../utils.js';

// Période → [début, fin] (fin exclue, null = maintenant). Un ticket compte dans la période de sa dernière session.
const monthStart = (offset = 0) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + offset, 1); };
const PERIODS = {
  all: ['Tout', () => [null, null]],
  y1: ['12 mois', () => [new Date(Date.now() - 365 * 86400000), null]],
  m3: ['3 mois', () => [new Date(Date.now() - 90 * 86400000), null]],
  m1: ['30 jours', () => [new Date(Date.now() - 30 * 86400000), null]],
  prev: ['Mois dernier', () => [monthStart(-1), monthStart(0)]],
  month: ['Ce mois-ci', () => [monthStart(0), null]],
};

// Écart temps passé / estimation : +20 % = dépassement
const ratioOf = (spentSec, estSec) => (estSec > 0 ? spentSec / estSec - 1 : null);
const fmtPct = (r) => `${Math.round(r * 100) > 0 ? '+' : ''}${Math.round(r * 100)} %`;
const pctColor = (r) => (Math.round(r * 100) > 0 ? 'red' : 'teal');

function EstimateCell({ t, onSave }) {
  const [opened, setOpened] = useState(false);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const open = () => { setValue(t.estimateHours ?? ''); setOpened(true); };
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try { await onSave(t, value === '' ? null : value); setOpened(false); } catch { /* notifié */ } finally { setSaving(false); }
  };
  return (
    <Popover opened={opened} onChange={setOpened} position="bottom-end" withArrow trapFocus shadow="md">
      <Popover.Target>
        <UnstyledButton onClick={() => (opened ? setOpened(false) : open())} title="Estimation du ticket (toutes sessions confondues)">
          {t.estimateHours != null
            ? <Text size="sm" ff="monospace">{fmtHM(t.estimateHours * 3600)}</Text>
            : <Text size="sm" c="dimmed">—</Text>}
        </UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown>
        <form onSubmit={submit}>
          <Group gap="xs" wrap="nowrap" align="flex-end">
            <NumberInput w={120} size="xs" label="Estimation (heures)" placeholder="ex. 1,5" value={value} onChange={setValue}
              min={0} max={9999} step={0.25} decimalScale={2} decimalSeparator="," allowNegative={false} hideControls data-autofocus />
            <Button type="submit" size="xs" loading={saving}>OK</Button>
          </Group>
          <Text size="xs" c="dimmed" mt={4}>Vaut pour toutes les sessions · vide = aucune</Text>
        </form>
      </Popover.Dropdown>
    </Popover>
  );
}

const fmtDate = (iso) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
const fmtDay = (iso) => new Date(iso).toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short' });
// En-tête de colonne triable (clic : croissant / décroissant)
function SortTh({ label, col, sort, onSort, right = false, ...rest }) {
  const active = sort.key === col;
  const Icon = !active ? IconArrowsSort : sort.dir === 'asc' ? IconArrowUp : IconArrowDown;
  return (
    <Table.Th ta={right ? 'right' : undefined} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} {...rest}>
      <UnstyledButton onClick={() => onSort(col)} fz="inherit" fw="inherit">
        <Group gap={4} wrap="nowrap" justify={right ? 'flex-end' : 'flex-start'}>
          <span>{label}</span>
          <Icon size={14} opacity={active ? 1 : 0.35} />
        </Group>
      </UnstyledButton>
    </Table.Th>
  );
}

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

const Row = memo(function Row({ t, k, isOpen, showAmount, onToggle, onStart, onEstimate }) {
  const ratio = t.estimateHours != null ? ratioOf(t.totalSeconds, t.estimateHours * 3600) : null;
  return (
    <Table.Tr style={{ cursor: 'pointer' }} onClick={() => onToggle(k)}>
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
      <Table.Td ta="right" onClick={(e) => e.stopPropagation()}><EstimateCell t={t} onSave={onEstimate} /></Table.Td>
      <Table.Td ta="right">{ratio != null && <Text size="sm" fw={600} c={pctColor(ratio)}>{fmtPct(ratio)}</Text>}</Table.Td>
      {showAmount && <Table.Td ta="right" visibleFrom="sm"><Text size="sm">{t.totalAmount > 0 ? fmtMoney(t.totalAmount) : '—'}</Text></Table.Td>}
      <Table.Td onClick={(e) => e.stopPropagation()}>
        <ActionIcon variant="subtle" aria-label="Reprendre cette tâche" title="Reprendre cette tâche" onClick={() => onStart({ title: t.title, projectId: t.projectId, tags: t.tags })}>
          <IconPlayerPlayFilled size={17} />
        </ActionIcon>
      </Table.Td>
    </Table.Tr>
  );
});

export default function Tasks({ version, projects, allTags, onStart, onSave, onDelete }) {
  const [q, setQ] = useState('');
  const [dq] = useDebouncedValue(q, 250);
  const [projectId, setProjectId] = useState(null);
  const [period, setPeriod] = useState('all');
  const [sort, setSort] = useState({ key: 'last', dir: 'desc' });
  const [pageSize, setPageSize] = useState('50');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null); // { items, total, totals } ; conservé pendant le rechargement
  const [open, setOpen] = useState(null);
  const [reload, setReload] = useState(0);

  const saveEstimate = useCallback(async (t, hours) => {
    try {
      await api.put('/tasks/estimate', { title: t.title, projectId: t.projectId, hours });
      setReload((n) => n + 1);
    } catch (err) {
      notifications.show({ color: 'red', message: err.message });
      throw err;
    }
  }, []);

  // Retour page 1 quand un filtre change
  useEffect(() => { setPage(1); setOpen(null); }, [dq, projectId, period, sort, pageSize]);

  const onSort = useCallback((key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'title' || key === 'project' ? 'asc' : 'desc' })), []);

  const reqId = useRef(0);
  useEffect(() => {
    const params = new URLSearchParams({ paged: '1', sort: sort.key, dir: sort.dir, limit: pageSize, offset: String((page - 1) * Number(pageSize)) });
    if (dq.trim()) params.set('q', dq.trim());
    if (projectId) params.set('projectId', projectId);
    const [from, to] = PERIODS[period][1]();
    if (from) params.set('from', from.toISOString());
    if (to) params.set('to', to.toISOString());
    const id = ++reqId.current;
    api.get(`/tasks?${params}`).then((d) => {
      if (id !== reqId.current) return;
      // Dernière page vidée (suppression…) : on recule d'une page
      if (!d.items.length && d.total > 0 && page > 1) setPage(Math.ceil(d.total / Number(pageSize)));
      else setData(d);
    }).catch(() => {});
  }, [dq, projectId, period, sort, pageSize, page, version, reload]);

  const toggle = useCallback((k) => setOpen((o) => (o === k ? null : k)), []);
  const rows = data?.items || [];
  const pages = Math.max(1, Math.ceil((data?.total || 0) / Number(pageSize)));
  const totalAmount = data?.totals.amount || 0;
  const est = data?.totals.estimatedSeconds || 0;
  const estSpent = data?.totals.estimatedSpentSeconds || 0;
  const estRatio = ratioOf(estSpent, est);
  const cols = totalAmount > 0 ? 11 : 10;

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
        </Group>
        <Group mt="md" gap="xl">
          <Text size="sm" c="dimmed">{data?.total ?? 0} tâche{(data?.total ?? 0) > 1 ? 's' : ''} · {data?.totals.sessions ?? 0} session{(data?.totals.sessions ?? 0) > 1 ? 's' : ''}</Text>
          <Text size="sm" fw={700}>Total : {fmtHM(data?.totals.seconds ?? 0)}</Text>
          {totalAmount > 0 && <Text size="sm" fw={700}>Montant : {fmtMoney(totalAmount)}</Text>}
          {est > 0 && (
            <Group gap={6} title={`Sur les ${data.totals.estimatedTasks} ticket(s) estimé(s) du filtre`}>
              <Text size="sm">Estimé <b>{fmtHM(est)}</b> · Passé <b>{fmtHM(estSpent)}</b></Text>
              <Badge variant="light" color={pctColor(estRatio)} tt="none">{fmtPct(estRatio)}</Badge>
              <Text size="xs" c="dimmed">({data.totals.estimatedTasks} ticket{data.totals.estimatedTasks > 1 ? 's' : ''} estimé{data.totals.estimatedTasks > 1 ? 's' : ''})</Text>
            </Group>
          )}
        </Group>
      </Paper>

      <Paper withBorder radius="lg" p={0} style={{ overflow: 'hidden' }}>
        <Table highlightOnHover verticalSpacing="sm" horizontalSpacing="md">
          <Table.Thead>
            <Table.Tr>
              <SortTh label="Tâche" col="title" sort={sort} onSort={onSort} />
              <SortTh label="Projet" col="project" sort={sort} onSort={onSort} visibleFrom="sm" />
              <Table.Th visibleFrom="md">Tags</Table.Th>
              <SortTh label="Sessions" col="sessions" sort={sort} onSort={onSort} right />
              <SortTh label="Première" col="first" sort={sort} onSort={onSort} visibleFrom="md" />
              <SortTh label="Dernière" col="last" sort={sort} onSort={onSort} visibleFrom="sm" />
              <SortTh label="Temps total" col="time" sort={sort} onSort={onSort} right />
              <SortTh label="Estimation" col="estimate" sort={sort} onSort={onSort} right />
              <SortTh label="Écart" col="variance" sort={sort} onSort={onSort} right />
              {totalAmount > 0 && <SortTh label="Montant" col="amount" sort={sort} onSort={onSort} right visibleFrom="sm" />}
              <Table.Th w={50} />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((t) => {
              const k = keyOf(t);
              const isOpen = open === k;
              return (
                <Fragment key={k}>
                  <Row t={t} k={k} isOpen={isOpen} showAmount={totalAmount > 0} onToggle={toggle} onStart={onStart} onEstimate={saveEstimate} />
                  {isOpen && (
                    <Table.Tr>
                      <Table.Td colSpan={cols} p={0} style={{ background: 'var(--mantine-color-default-hover)' }}>
                        <Sessions task={t} version={version} projects={projects} allTags={allTags} onSave={onSave} onDelete={onDelete} />
                      </Table.Td>
                    </Table.Tr>
                  )}
                </Fragment>
              );
            })}
            {data && !rows.length && (
              <Table.Tr><Table.Td colSpan={cols}><Text c="dimmed" ta="center" py="lg">Aucune tâche trouvée.</Text></Table.Td></Table.Tr>
            )}
          </Table.Tbody>
        </Table>
      </Paper>

      {(data?.total || 0) > 0 && (
        <Group justify="space-between">
          <Group gap="xs">
            <Text size="sm" c="dimmed">Lignes par page</Text>
            <Select w={80} size="xs" value={pageSize} onChange={setPageSize} allowDeselect={false} data={['25', '50', '100', '200']} />
          </Group>
          {pages > 1 && <Pagination value={page} onChange={setPage} total={pages} siblings={1} withEdges />}
        </Group>
      )}
    </Stack>
  );
}
