import { useEffect, useMemo, useState } from 'react';
import { Button, Group, Paper, Progress, SegmentedControl, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { IconDownload } from '@tabler/icons-react';
import { api } from '../api.js';
import { dayLabel, fmtHM, secondsByDay, seconds } from '../utils.js';

const RANGES = {
  week: ['Semaine', () => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); d.setHours(0, 0, 0, 0); return d; }],
  month: ['Mois', () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); }],
  last30: ['30 jours', () => new Date(Date.now() - 30 * 86400000)],
  year: ['Année', () => new Date(new Date().getFullYear(), 0, 1)],
};

function Bars({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.sec));
  return (
    <Stack gap={10}>
      {rows.map((r) => (
        <div key={r.name}>
          <Group justify="space-between" mb={3} wrap="nowrap">
            <Text size="sm" truncate tt={r.cap ? 'capitalize' : undefined}>{r.name}</Text>
            <Text size="sm" fw={600} ff="monospace">{fmtHM(r.sec)}</Text>
          </Group>
          <Progress value={(r.sec / max) * 100} color={r.color || 'indigo'} size="sm" radius="xl" />
        </div>
      ))}
    </Stack>
  );
}

export default function Reports() {
  const [range, setRange] = useState('month');
  const [entries, setEntries] = useState([]);

  useEffect(() => { api.get(`/entries?from=${RANGES[range][1]().toISOString()}`).then(setEntries); }, [range]);

  const { total, byProject, byTag, byDay } = useMemo(() => {
    const now = Date.now();
    const p = new Map(), t = new Map();
    let total = 0;
    for (const e of entries) {
      const s = seconds(e, now);
      total += s;
      const pn = e.projectName || 'Sans projet';
      p.set(pn, { name: pn, color: e.projectColor || 'gray', sec: (p.get(pn)?.sec || 0) + s });
      for (const tag of e.tags) t.set(tag.name, { name: tag.name, sec: (t.get(tag.name)?.sec || 0) + s });
    }
    const sort = (m) => [...m.values()].sort((a, b) => b.sec - a.sec);
    const byDay = [...secondsByDay(entries, now)].sort((a, b) => b[0].localeCompare(a[0])).map(([k, sec]) => ({ name: dayLabel(k), sec, cap: true }));
    return { total, byProject: sort(p), byTag: sort(t), byDay };
  }, [entries]);

  const exportCsv = () => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Projet', 'Titre', 'Description', 'URL', 'Tags', 'Début', 'Fin', 'Durée (h)'].map(esc).join(',')];
    for (const e of entries) {
      lines.push([e.projectName, e.title, e.description, e.url, e.tags.map((t) => t.name).join(', '), e.start, e.end, (seconds(e, Date.now()) / 3600).toFixed(2)].map(esc).join(','));
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `clocktime-${range}.csv`;
    a.click();
  };

  return (
    <Stack gap="md">
      <Paper withBorder radius="lg" p="md">
        <Group justify="space-between">
          <SegmentedControl value={range} onChange={setRange} data={Object.entries(RANGES).map(([value, [label]]) => ({ value, label }))} />
          <Title order={2} ff="monospace">{fmtHM(total)}</Title>
          <Button variant="default" leftSection={<IconDownload size={16} />} onClick={exportCsv}>Exporter CSV</Button>
        </Group>
      </Paper>
      <SimpleGrid cols={{ base: 1, md: 2, xl: 3 }} style={{ alignItems: 'start' }}>
        <Paper withBorder radius="lg" p="md"><Title order={4} mb="sm">Par projet</Title><Bars rows={byProject} /></Paper>
        <Paper withBorder radius="lg" p="md"><Title order={4} mb="sm">Par tag</Title>{byTag.length ? <Bars rows={byTag} /> : <Text c="dimmed" size="sm">Aucun tag</Text>}</Paper>
        <Paper withBorder radius="lg" p="md"><Title order={4} mb="sm">Par jour</Title><Bars rows={byDay} /></Paper>
      </SimpleGrid>
    </Stack>
  );
}
