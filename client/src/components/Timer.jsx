import { useState } from 'react';
import { DateTimePicker } from '@mantine/dates';
import { ActionIcon, Alert, Button, ColorSwatch, Group, Menu, Modal, Paper, Select, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconChevronDown, IconClockStop, IconPlayerPlayFilled, IconPlayerStopFilled } from '@tabler/icons-react';
import EntryForm from './EntryForm.jsx';
import { fmtClock, fromLocalInput, seconds, toLocalInput, useNow } from '../utils.js';

const LONG = 3 * 3600;
const AGO = [[15, '15 min'], [30, '30 min'], [60, '1 h'], [120, '2 h']];
const agoIso = (min) => new Date(Date.now() - min * 60000).toISOString();

// Corriger l'heure de début d'un chrono déjà lancé (« en fait j'ai commencé il y a 1 h »)
function StartAdjuster({ running, onSave }) {
  const nowLocal = toLocalInput(new Date().toISOString());
  return (
    <Group gap="xs" align="flex-end" wrap="wrap">
      <DateTimePicker label="Début du chrono" size="xs" w={230} value={toLocalInput(running.start)} maxDate={nowLocal}
        valueFormat="ddd DD MMM · HH:mm" timePickerProps={{ format: '24h', withDropdown: true }}
        onChange={(v) => v && v <= nowLocal && onSave(running.id, { start: fromLocalInput(v) })} />
      <Text size="xs" c="dimmed" pb={6}>Commencé plus tôt ?</Text>
      {AGO.map(([m, label]) => (
        <Button key={m} size="compact-xs" variant="light" onClick={() => onSave(running.id, { start: agoIso(m) })}>il y a {label}</Button>
      ))}
    </Group>
  );
} // au-delà, on propose de choisir l'heure de fin réelle

function StopAtModal({ running, opened, onClose, onStop }) {
  const [end, setEnd] = useState('');
  const now = Date.now();
  const startLocal = toLocalInput(running.start);
  const nowLocal = toLocalInput(new Date(now).toISOString());
  const value = end || nowLocal;
  const invalid = !value || value < startLocal || value > nowLocal;

  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={700}>Arrêter le chrono</Text>} size="md">
      <Stack>
        <Text size="sm">
          Ce chrono tourne depuis <b>{fmtClock(seconds(running, now))}</b> (démarré le{' '}
          {new Date(running.start).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}).
          À quelle heure as-tu réellement arrêté ?
        </Text>
        <DateTimePicker label="Date et heure de fin" value={value} valueFormat="ddd DD MMM YYYY · HH:mm" minDate={startLocal} maxDate={nowLocal}
          timePickerProps={{ format: '24h', withDropdown: true }} onChange={(v) => setEnd(v || '')}
          error={invalid ? 'La fin doit être entre le début du chrono et maintenant' : null} />
        <Group justify="space-between">
          <Button variant="default" onClick={() => setEnd(nowLocal)}>Maintenant</Button>
          <Group>
            <Button variant="subtle" color="gray" onClick={onClose}>Annuler</Button>
            <Button color="red" disabled={invalid} onClick={() => { onStop(running.id, value === nowLocal ? undefined : fromLocalInput(value)); onClose(); setEnd(''); }}>
              Arrêter
            </Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

export default function Timer({ running, projects, allTags, onStart, onStop, onSave }) {
  const now = useNow(!!running);
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState(null);
  const [stopOpen, setStopOpen] = useState(false);

  if (!running) {
    const go = () => { onStart({ title, projectId }); setTitle(''); };
    const sel = projects.find((p) => String(p.id) === projectId);
    return (
      <Paper withBorder p="md" radius="lg" mb="md" shadow="xs">
        <Group wrap="nowrap" gap="sm">
          <TextInput variant="unstyled" size="lg" style={{ flex: 1 }} placeholder="Sur quoi travailles-tu ? (facultatif)"
            value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} />
          <Select w={190} placeholder="Projet" clearable searchable value={projectId} onChange={setProjectId}
            data={projects.filter((p) => !p.archived).map((p) => ({ value: String(p.id), label: p.name }))}
            leftSection={sel ? <ColorSwatch color={sel.color} size={14} /> : null} visibleFrom="sm" />
          <Text ff="monospace" size="xl" c="dimmed" visibleFrom="xs">0:00:00</Text>
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <Tooltip label="Démarrer avec un début passé"><ActionIcon size={36} radius="xl" variant="default" aria-label="Démarrer il y a…"><IconChevronDown size={16} /></ActionIcon></Tooltip>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>J'ai oublié de lancer : démarrer…</Menu.Label>
              {AGO.map(([m, label]) => (
                <Menu.Item key={m} onClick={() => { onStart({ title, projectId, start: agoIso(m) }); setTitle(''); }}>il y a {label}</Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
          <ActionIcon size={48} radius="xl" onClick={go} aria-label="Démarrer"><IconPlayerPlayFilled size={22} /></ActionIcon>
        </Group>
      </Paper>
    );
  }

  const elapsed = seconds(running, now);
  const long = elapsed > LONG;

  return (
    <Paper withBorder p="md" radius="lg" mb="md" shadow="sm" style={{ borderColor: 'var(--mantine-color-indigo-filled)' }}>
      <Stack gap="sm">
        <Group justify="space-between" wrap="nowrap">
          <Group gap="sm">
            <span className="live-dot" />
            <Text ff="monospace" fz={34} fw={700} lh={1}>{fmtClock(elapsed)}</Text>
          </Group>
          <Group gap="xs" wrap="nowrap">
            <Tooltip label="Arrêter à une heure précise">
              <ActionIcon size={36} radius="xl" variant="default" onClick={() => setStopOpen(true)} aria-label="Arrêter à une heure précise">
                <IconClockStop size={18} />
              </ActionIcon>
            </Tooltip>
            {/* Après plusieurs heures, on demande l'heure de fin (oubli probable) au lieu d'arrêter à l'aveugle */}
            <ActionIcon size={48} radius="xl" color="red" aria-label="Arrêter"
              onClick={() => (long ? setStopOpen(true) : onStop(running.id))}>
              <IconPlayerStopFilled size={22} />
            </ActionIcon>
          </Group>
        </Group>
        {long && (
          <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} />} title={`Ce chrono tourne depuis ${fmtClock(elapsed)}`}>
            <Group justify="space-between">
              <Text size="sm">Tu as peut-être oublié de l'arrêter. Tu peux choisir la vraie heure de fin.</Text>
              <Button size="xs" variant="light" color="yellow" onClick={() => setStopOpen(true)}>Définir l'heure de fin</Button>
            </Group>
          </Alert>
        )}
        <StartAdjuster key={`s${running.id}-${running.start}`} running={running} onSave={onSave} />
        <EntryForm key={running.id} entry={running} projects={projects} allTags={allTags} onSave={(p) => onSave(running.id, p)} />
      </Stack>
      <StopAtModal key={running.id} running={running} opened={stopOpen} onClose={() => setStopOpen(false)} onStop={onStop} />
    </Paper>
  );
}
