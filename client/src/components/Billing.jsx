import { useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { Badge, Button, ColorSwatch, Group, Loader, Paper, SegmentedControl, SimpleGrid, Stack, Table, Text, Title } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { IconDownload } from '@tabler/icons-react';
import { api } from '../api.js';
import { fmtHM, fmtMoney } from '../utils.js';

const fmt = (d) => dayjs(d).format('YYYY-MM-DD');
const PRESETS = {
  month: ['Ce mois', () => [dayjs().startOf('month'), dayjs().endOf('month')]],
  last: ['Mois dernier', () => [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')]],
  d30: ['30 jours', () => [dayjs().subtract(29, 'day'), dayjs()]],
  year: ['Cette année', () => [dayjs().startOf('year'), dayjs().endOf('year')]],
};

const rateLabel = (r) => (r.minRate == null ? '—' : r.minRate === r.maxRate ? `${fmtMoney(r.minRate)}/h` : `${fmtMoney(r.minRate)}–${fmtMoney(r.maxRate)}/h`);
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

export default function Billing() {
  const [preset, setPreset] = useState('month');
  const [range, setRange] = useState(() => PRESETS.month[1]().map(fmt));
  const [rows, setRows] = useState(null);

  const [from, to] = range;
  useEffect(() => {
    if (!from || !to) return;
    let cancelled = false;
    setRows(null);
    const a = dayjs(from).startOf('day').toISOString();
    const b = dayjs(to).add(1, 'day').startOf('day').toISOString(); // fin incluse
    api.get(`/billing?from=${encodeURIComponent(a)}&to=${encodeURIComponent(b)}`).then((r) => !cancelled && setRows(r)).catch(() => !cancelled && setRows([]));
    return () => { cancelled = true; };
  }, [from, to]);

  const pick = (k) => { setPreset(k); setRange(PRESETS[k][1]().map(fmt)); };

  // Regroupement par client / projet. Seul le temps ayant un taux est facturé.
  const groups = useMemo(() => {
    const m = new Map();
    for (const r of rows || []) {
      const k = `${r.client || ''}|${r.projectId ?? ''}`;
      if (!m.has(k)) m.set(k, { key: k, client: r.client, projectName: r.projectName, color: r.projectColor, items: [], seconds: 0, billedSeconds: 0, amount: 0 });
      const g = m.get(k);
      g.items.push(r); g.seconds += r.seconds; g.billedSeconds += r.billedSeconds; g.amount += r.amount;
    }
    return [...m.values()];
  }, [rows]);

  const totals = groups.reduce((t, g) => ({ s: t.s + g.seconds, b: t.b + g.billedSeconds, a: t.a + g.amount }), { s: 0, b: 0, a: 0 });
  const billedGroups = groups.filter((g) => g.billedSeconds > 0);

  const exportCsv = () => {
    const head = ['Client', 'Projet', 'Tâche', 'Sessions', 'Heures', 'Heures facturées', 'Taux', 'Montant'];
    const lines = [head.map(csvCell).join(';')];
    for (const g of groups) for (const r of g.items) {
      lines.push([r.client, r.projectName, r.title || '(sans titre)', r.sessions, (r.seconds / 3600).toFixed(2).replace('.', ','),
        (r.billedSeconds / 3600).toFixed(2).replace('.', ','), r.minRate == null ? '' : rateLabel(r), r.amount.toFixed(2).replace('.', ',')].map(csvCell).join(';'));
    }
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `facturation_${from}_${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <Stack gap="md">
      <Paper withBorder radius="lg" p="md">
        <Group align="flex-end" wrap="wrap">
          <DatePickerInput type="range" label="Période à facturer" w={300} locale="fr" valueFormat="DD MMM YYYY" allowSingleDateInRange
            value={range} onChange={(v) => { setPreset(null); setRange(v.map((d) => (d ? fmt(d) : null))); }} />
          <SegmentedControl value={preset} onChange={pick} data={Object.entries(PRESETS).map(([value, [label]]) => ({ value, label }))} />
          <Button variant="default" leftSection={<IconDownload size={16} />} onClick={exportCsv} disabled={!rows?.length} ml="auto">Export CSV</Button>
        </Group>
        <Text size="xs" c="dimmed" mt="xs">
          Taux appliqué : celui de la tâche, sinon celui du projet. Sans taux (ex. Airbus, facturé à la journée), le temps n'est pas facturé.
        </Text>
      </Paper>

      <SimpleGrid cols={{ base: 1, sm: 3 }}>
        <Paper withBorder radius="lg" p="md"><Text size="sm" c="dimmed">À facturer</Text><Title order={2}>{fmtMoney(totals.a)}</Title></Paper>
        <Paper withBorder radius="lg" p="md"><Text size="sm" c="dimmed">Heures facturables</Text><Title order={2}>{fmtHM(totals.b)}</Title></Paper>
        <Paper withBorder radius="lg" p="md"><Text size="sm" c="dimmed">Heures sans taux (non facturées)</Text><Title order={2}>{fmtHM(totals.s - totals.b)}</Title></Paper>
      </SimpleGrid>

      {!rows && <Group justify="center" p="lg"><Loader size="sm" /></Group>}
      {rows && !billedGroups.length && <Paper withBorder radius="lg" p="lg"><Text c="dimmed" ta="center">Aucune heure facturable sur cette période. Renseigne un taux horaire sur un projet ou une tâche.</Text></Paper>}

      {billedGroups.map((g) => (
        <Paper key={g.key} withBorder radius="lg" p={0} style={{ overflow: 'hidden' }}>
          <Group justify="space-between" p="md" pb="xs">
            <Group gap="xs">
              <ColorSwatch color={g.color || '#868e96'} size={14} />
              <Text fw={700}>{g.projectName || 'Sans projet'}</Text>
              {g.client && <Badge variant="light" color="gray" tt="none">{g.client}</Badge>}
            </Group>
            <Text fw={700}>{fmtMoney(g.amount)} · {fmtHM(g.billedSeconds)}</Text>
          </Group>
          <Table verticalSpacing="xs" horizontalSpacing="md">
            <Table.Thead><Table.Tr>
              <Table.Th>Tâche</Table.Th><Table.Th ta="right">Sessions</Table.Th><Table.Th ta="right">Heures</Table.Th>
              <Table.Th ta="right" visibleFrom="sm">Taux</Table.Th><Table.Th ta="right">Montant</Table.Th>
            </Table.Tr></Table.Thead>
            <Table.Tbody>
              {g.items.filter((r) => r.billedSeconds > 0).map((r) => (
                <Table.Tr key={`${r.projectId}|${r.title}`}>
                  <Table.Td>{r.title || <Text span c="dimmed">(sans titre)</Text>}</Table.Td>
                  <Table.Td ta="right">{r.sessions}</Table.Td>
                  <Table.Td ta="right" ff="monospace">{fmtHM(r.billedSeconds)}</Table.Td>
                  <Table.Td ta="right" visibleFrom="sm"><Text size="sm" c="dimmed">{rateLabel(r)}</Text></Table.Td>
                  <Table.Td ta="right" fw={600}>{fmtMoney(r.amount)}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Paper>
      ))}
    </Stack>
  );
}
