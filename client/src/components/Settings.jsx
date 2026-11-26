import { useEffect, useState } from 'react';
import { ActionIcon, Alert, Badge, Button, ColorInput, FileInput, Group, NumberInput, Paper, SimpleGrid, Stack, Text, TextInput, Title, List } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconArchive, IconArchiveOff, IconBrandTelegram, IconPlus, IconTrash, IconUpload } from '@tabler/icons-react';
import { api } from '../api.js';
import { PROJECT_COLORS } from '../utils.js';

const fail = (e) => notifications.show({ color: 'red', message: e.message });

function ImportToggl({ onDone }) {
  const [file, setFile] = useState(null);
  const [tz, setTz] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setResult(null);
    try {
      const form = new FormData();
      form.append('timezone', tz); // doit précéder le fichier
      form.append('file', file);
      setResult(await api.upload('/import/toggl', form));
      onDone();
    } catch (err) { fail(err); }
    setBusy(false);
  };

  return (
    <Paper withBorder radius="lg" p="md" component="form" onSubmit={submit}>
      <Title order={4}>Importer depuis Toggl</Title>
      <Text size="sm" c="dimmed" mt={4} mb="sm">
        Dans Toggl Track : Reports → Detailed → période voulue → Export → CSV. Réimporter le même fichier est sans risque : les doublons sont ignorés.
      </Text>
      <Group align="flex-end">
        <FileInput style={{ flex: 1, minWidth: 220 }} label="Fichier CSV" placeholder="Choisir un fichier…" accept=".csv,text/csv" value={file} onChange={setFile} clearable />
        <TextInput label="Fuseau horaire du compte Toggl" value={tz} onChange={(e) => setTz(e.target.value)} />
        <Button type="submit" loading={busy} disabled={!file} leftSection={<IconUpload size={16} />}>Importer</Button>
      </Group>
      {result && (
        <Alert mt="md" color="green" variant="light" title="Import terminé">
          {result.imported} entrées importées, {result.skipped} déjà présentes, {result.projectsCreated} projets créés (sur {result.total} lignes).
          {result.errors.length > 0 && <List size="sm" mt="xs">{result.errors.map((m) => <List.Item key={m}>{m}</List.Item>)}</List>}
        </Alert>
      )}
    </Paper>
  );
}

function TelegramReminder() {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/reminders/status').then(setStatus).catch(() => {}); }, []);

  const test = async () => {
    setBusy(true);
    try {
      await api.post('/reminders/test');
      notifications.show({ color: 'green', message: 'Message de test envoyé sur Telegram' });
    } catch (e) { fail(e); }
    setBusy(false);
  };

  return (
    <Paper withBorder radius="lg" p="md">
      <Group justify="space-between" mb={4}>
        <Title order={4}>Rappel Telegram</Title>
        {status && <Badge color={status.configured ? 'green' : 'gray'} variant="light">{status.configured ? 'Activé' : 'Non configuré'}</Badge>}
      </Group>
      <Text size="sm" c="dimmed" mb="sm">
        {status?.configured
          ? `Un message est envoyé quand un chrono tourne depuis plus de ${status.afterHours} h${status.repeatHours > 0 ? `, puis toutes les ${status.repeatHours} h` : ''}.`
          : 'Renseigne TELEGRAM_BOT_TOKEN et TELEGRAM_CHAT_ID dans le fichier .env du serveur pour recevoir un rappel quand tu oublies d\'arrêter un chrono.'}
      </Text>
      <Button variant="default" leftSection={<IconBrandTelegram size={16} />} onClick={test} loading={busy} disabled={!status?.configured}>
        Envoyer un message de test
      </Button>
    </Paper>
  );
}

function Projects({ projects, reload }) {
  const [name, setName] = useState('');
  const [client, setClient] = useState('');
  const [color, setColor] = useState(PROJECT_COLORS[0]);
  const [rate, setRate] = useState('');
  const wrap = (fn) => async (...a) => { try { await fn(...a); await reload(); } catch (e) { fail(e); } };
  const add = wrap(async (e) => {
    e.preventDefault();
    await api.post('/projects', { name, client, color, hourlyRate: rate === '' ? null : rate });
    setName(''); setClient(''); setRate(''); setColor(PROJECT_COLORS[(PROJECT_COLORS.indexOf(color) + 1) % PROJECT_COLORS.length]);
  });
  const patch = wrap((id, p) => api.patch(`/projects/${id}`, p));
  const remove = wrap((id) => api.del(`/projects/${id}`));

  return (
    <Paper withBorder radius="lg" p="md">
      <Title order={4} mb={4}>Projets</Title>
      <Text size="sm" c="dimmed" mb="sm">Le taux horaire est facultatif : sans taux (ex. projets facturés à la journée), le temps n'est pas compté dans la facturation. Il peut être surchargé sur chaque tâche.</Text>
      <Group component="form" onSubmit={add} align="flex-end" mb="md" wrap="wrap">
        <ColorInput w={140} label="Couleur" value={color} onChange={setColor} swatches={PROJECT_COLORS} swatchesPerRow={6} format="hex" withEyeDropper={false} />
        <TextInput style={{ flex: 1, minWidth: 160 }} label="Nom" placeholder="Nom du projet" value={name} onChange={(e) => setName(e.target.value)} required />
        <TextInput style={{ flex: 1, minWidth: 140 }} label="Client" placeholder="Facultatif" value={client} onChange={(e) => setClient(e.target.value)} />
        <NumberInput w={130} label="Taux horaire" placeholder="Non facturé" min={0} decimalScale={2} suffix=" €/h" hideControls value={rate} onChange={setRate} />
        <Button type="submit" leftSection={<IconPlus size={16} />}>Ajouter</Button>
      </Group>
      <Stack gap="xs">
        {projects.map((p) => (
          <Group key={p.id + p.name + (p.client || '')} wrap="wrap" gap="xs" style={{ opacity: p.archived ? 0.5 : 1 }}>
            <ColorInput w={130} defaultValue={p.color} swatches={PROJECT_COLORS} swatchesPerRow={6} format="hex" withEyeDropper={false}
              onChangeEnd={(c) => c !== p.color && patch(p.id, { color: c })} aria-label="Couleur" />
            <TextInput style={{ flex: 1, minWidth: 140 }} defaultValue={p.name} onBlur={(e) => e.target.value !== p.name && patch(p.id, { name: e.target.value })} aria-label="Nom" />
            <TextInput style={{ flex: 1, minWidth: 120 }} defaultValue={p.client || ''} placeholder="Client" onBlur={(e) => e.target.value !== (p.client || '') && patch(p.id, { client: e.target.value })} aria-label="Client" />
            <NumberInput w={120} defaultValue={p.hourlyRate ?? ''} placeholder="Non facturé" min={0} decimalScale={2} suffix=" €/h" hideControls aria-label="Taux horaire"
              onBlur={(e) => {
                const v = e.target.value.replace(/[^\d,.]/g, '').replace(',', '.');
                const n = v === '' ? null : Number(v);
                if (n !== (p.hourlyRate ?? null)) patch(p.id, { hourlyRate: n });
              }} />
            <Badge variant="light" color="gray" visibleFrom="sm">{p.entryCount}</Badge>
            <ActionIcon variant="subtle" color="gray" title={p.archived ? 'Désarchiver' : 'Archiver'} onClick={() => patch(p.id, { archived: !p.archived })}>
              {p.archived ? <IconArchiveOff size={17} /> : <IconArchive size={17} />}
            </ActionIcon>
            <ActionIcon variant="subtle" color="red" title="Supprimer"
              onClick={() => confirm(`Supprimer « ${p.name} » ? Les entrées seront conservées sans projet.`) && remove(p.id)}><IconTrash size={17} /></ActionIcon>
          </Group>
        ))}
        {!projects.length && <Text c="dimmed" size="sm">Aucun projet pour le moment.</Text>}
      </Stack>
    </Paper>
  );
}

function Tags({ tags, reload }) {
  const wrap = (fn) => async (...a) => { try { await fn(...a); await reload(); } catch (e) { fail(e); } };
  const rename = wrap((id, name) => api.patch(`/tags/${id}`, { name }));
  const remove = wrap((id) => api.del(`/tags/${id}`));
  return (
    <Paper withBorder radius="lg" p="md">
      <Title order={4} mb="sm">Tags</Title>
      {!tags.length && <Text c="dimmed" size="sm">Les tags se créent directement depuis le chrono.</Text>}
      <Stack gap="xs">
        {tags.map((t) => (
          <Group key={t.id + t.name} wrap="nowrap" gap="xs">
            <TextInput style={{ flex: 1 }} defaultValue={t.name} onBlur={(e) => e.target.value !== t.name && rename(t.id, e.target.value)} aria-label="Nom du tag" />
            <Badge variant="light" color="gray">{t.entryCount}</Badge>
            <ActionIcon variant="subtle" color="red" onClick={() => confirm(`Supprimer le tag « ${t.name} » ?`) && remove(t.id)}><IconTrash size={17} /></ActionIcon>
          </Group>
        ))}
      </Stack>
    </Paper>
  );
}

export default function Settings({ projects, tags, reload }) {
  return (
    <SimpleGrid cols={{ base: 1, xl: 2 }} style={{ alignItems: 'start' }}>
      <Projects projects={projects} reload={reload} />
      <Stack gap="md">
        <ImportToggl onDone={reload} />
        <TelegramReminder />
        <Tags tags={tags} reload={reload} />
      </Stack>
    </SimpleGrid>
  );
}
