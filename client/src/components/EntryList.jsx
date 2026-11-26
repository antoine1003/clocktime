import { useState } from 'react';
import { ActionIcon, Badge, Button, ColorSwatch, Divider, Group, Paper, Stack, Text, Tooltip } from '@mantine/core';
import { IconExternalLink, IconPencil, IconPlayerPlayFilled, IconTrash } from '@tabler/icons-react';
import EntryForm from './EntryForm.jsx';
import { dayKey, dayLabel, fmtHM, fmtTime, safeUrl, seconds } from '../utils.js';

function Row({ e, projects, allTags, onContinue, onSave, onDelete }) {
  const [open, setOpen] = useState(false);
  const link = safeUrl(e.url);
  return (
    <div>
      <Group wrap="nowrap" py={8} gap="sm">
        <Stack gap={2} style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => setOpen(!open)}>
          <Text fw={500} c={e.title ? undefined : 'dimmed'} truncate>{e.title || '(sans titre)'}</Text>
          <Group gap={6}>
            {e.projectName && (
              <Group gap={5} wrap="nowrap"><ColorSwatch color={e.projectColor} size={10} /><Text size="xs" c="dimmed">{e.projectName}</Text></Group>
            )}
            {e.tags.map((t) => <Badge key={t.id} size="xs" variant="light" tt="none">{t.name}</Badge>)}
          </Group>
        </Stack>
        {link && (
          <Tooltip label={link}><ActionIcon component="a" href={link} target="_blank" rel="noopener noreferrer" variant="subtle" color="gray" aria-label="Ouvrir le lien"><IconExternalLink size={17} /></ActionIcon></Tooltip>
        )}
        <Text size="xs" c="dimmed" visibleFrom="sm" style={{ whiteSpace: 'nowrap' }}>{fmtTime(e.start)} – {e.end ? fmtTime(e.end) : '…'}</Text>
        <Text fw={600} ff="monospace" w={58} ta="right">{fmtHM(seconds(e, Date.now()))}</Text>
        <Group gap={2} wrap="nowrap">
          <Tooltip label="Relancer"><ActionIcon variant="subtle" onClick={() => onContinue(e.id)} aria-label="Relancer"><IconPlayerPlayFilled size={17} /></ActionIcon></Tooltip>
          <Tooltip label="Modifier"><ActionIcon variant="subtle" color="gray" onClick={() => setOpen(!open)} aria-label="Modifier"><IconPencil size={17} /></ActionIcon></Tooltip>
          <Tooltip label="Supprimer"><ActionIcon variant="subtle" color="red" aria-label="Supprimer"
            onClick={() => confirm('Supprimer cette entrée ?') && onDelete(e.id)}><IconTrash size={17} /></ActionIcon></Tooltip>
        </Group>
      </Group>
      {open && (
        <div style={{ paddingBottom: 12 }}>
          <EntryForm entry={e} projects={projects} allTags={allTags} withTimes onSave={(p) => onSave(e.id, p)} />
        </div>
      )}
    </div>
  );
}

export default function EntryList({ entries, projects, allTags, onContinue, onSave, onDelete, onMore }) {
  const groups = [];
  for (const e of entries.filter((x) => x.end)) {
    const k = dayKey(e.start);
    let g = groups[groups.length - 1];
    if (!g || g.key !== k) groups.push((g = { key: k, items: [] }));
    g.items.push(e);
  }
  return (
    <Stack gap="md">
      {groups.map((g) => (
        <Paper key={g.key} withBorder radius="lg" p="md">
          <Group justify="space-between" mb={4}>
            <Text fw={700} tt="capitalize">{dayLabel(g.key)}</Text>
            <Badge size="lg" variant="light" radius="sm">{fmtHM(g.items.reduce((s, e) => s + seconds(e, 0), 0))}</Badge>
          </Group>
          {g.items.map((e, i) => (
            <div key={e.id}>
              <Divider />
              <Row e={e} projects={projects} allTags={allTags} onContinue={onContinue} onSave={onSave} onDelete={onDelete} />
            </div>
          ))}
        </Paper>
      ))}
      {!groups.length && <Text c="dimmed" ta="center" py="xl">Aucune entrée pour le moment. Clique sur ▶ pour démarrer, ou importe ton historique Toggl dans Réglages.</Text>}
      <Group justify="center"><Button variant="default" onClick={onMore}>Afficher plus ancien</Button></Group>
    </Stack>
  );
}
