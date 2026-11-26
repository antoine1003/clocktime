import { useMemo } from 'react';
import { ActionIcon, ColorSwatch, Group, Paper, Progress, Stack, Text, Title, Tooltip } from '@mantine/core';
import { IconPlayerPlayFilled } from '@tabler/icons-react';
import { fmtHM, useNow } from '../utils.js';

const clip = (e, from, now) => {
  const s = Math.max(new Date(e.start).getTime(), from);
  const t = Math.min(e.end ? new Date(e.end).getTime() : now, now);
  return Math.max(0, t - s) / 1000;
};

function Stat({ label, value, hint }) {
  return (
    <Paper withBorder radius="lg" p="md" style={{ flex: 1 }}>
      <Text size="xs" c="dimmed" tt="uppercase" fw={600}>{label}</Text>
      <Text fz={26} fw={700} ff="monospace" lh={1.2}>{value}</Text>
      {hint && <Text size="xs" c="dimmed">{hint}</Text>}
    </Paper>
  );
}

export default function Sidebar({ entries, running, onStart }) {
  const now = useNow(!!running);

  const { today, week, projects, recent } = useMemo(() => {
    const d = new Date(now);
    const startToday = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const startWeek = startToday - ((d.getDay() + 6) % 7) * 86400000;
    let today = 0, week = 0;
    const byProject = new Map();
    const seen = new Set();
    const recent = [];
    for (const e of entries) {
      today += clip(e, startToday, now);
      const w = clip(e, startWeek, now);
      week += w;
      if (w > 0) {
        const name = e.projectName || 'Sans projet';
        byProject.set(name, { name, color: e.projectColor || 'gray', sec: (byProject.get(name)?.sec || 0) + w });
      }
      const k = `${e.title.toLowerCase()}|${e.projectId ?? ''}`;
      if (e.title && e.end && !seen.has(k) && recent.length < 8) { seen.add(k); recent.push(e); }
    }
    return { today, week, projects: [...byProject.values()].sort((a, b) => b.sec - a.sec), recent };
  }, [entries, now]);

  const max = Math.max(1, ...projects.map((p) => p.sec));

  return (
    <Stack gap="md">
      <Group grow wrap="nowrap" align="stretch">
        <Stat label="Aujourd'hui" value={fmtHM(today)} />
        <Stat label="Cette semaine" value={fmtHM(week)} />
      </Group>

      <Paper withBorder radius="lg" p="md">
        <Title order={5} mb="sm">Semaine par projet</Title>
        {projects.length ? (
          <Stack gap={10}>
            {projects.map((p) => (
              <div key={p.name}>
                <Group justify="space-between" mb={3} wrap="nowrap">
                  <Text size="sm" truncate>{p.name}</Text>
                  <Text size="sm" fw={600} ff="monospace">{fmtHM(p.sec)}</Text>
                </Group>
                <Progress value={(p.sec / max) * 100} color={p.color} size="sm" radius="xl" />
              </div>
            ))}
          </Stack>
        ) : <Text size="sm" c="dimmed">Rien cette semaine.</Text>}
      </Paper>

      <Paper withBorder radius="lg" p="md">
        <Title order={5} mb="xs">Reprendre une tâche récente</Title>
        <Stack gap={2}>
          {recent.map((e) => (
            <Group key={e.id} wrap="nowrap" gap="xs" justify="space-between">
              <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
                <ColorSwatch color={e.projectColor || '#868e96'} size={10} />
                <div style={{ minWidth: 0 }}>
                  <Text size="sm" truncate>{e.title}</Text>
                  {e.projectName && <Text size="xs" c="dimmed" truncate>{e.projectName}</Text>}
                </div>
              </Group>
              <Tooltip label="Démarrer">
                <ActionIcon variant="subtle" aria-label="Démarrer" onClick={() => onStart({ title: e.title, projectId: e.projectId, tags: e.tags.map((t) => t.name) })}>
                  <IconPlayerPlayFilled size={16} />
                </ActionIcon>
              </Tooltip>
            </Group>
          ))}
          {!recent.length && <Text size="sm" c="dimmed">Aucune tâche récente.</Text>}
        </Stack>
      </Paper>
    </Stack>
  );
}
