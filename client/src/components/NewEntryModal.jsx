import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, ColorSwatch, Combobox, Group, NumberInput, Select, SimpleGrid, Stack, TagsInput, Text, Textarea, TextInput, useCombobox } from '@mantine/core';
import { DateTimePicker } from '@mantine/dates';
import { useDebouncedValue } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { IconPlus } from '@tabler/icons-react';
import { api } from '../api.js';
import { EstimateLabel } from './EntryForm.jsx';
import { fmtHM, fromLocalInput, hoursValue, toLocalInput } from '../utils.js';

const keyOf = (t) => `${t.title.toLowerCase()}|${t.projectId ?? ''}`;

// Saisie rétroactive : on tape le nom d'une tâche, on choisit une tâche existante (projet, tags, URL repris)
// ou on en crée une nouvelle.
export default function NewEntryForm({ range, projects, allTags, onCreate, onCancel }) {
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState('');
  const [tags, setTags] = useState([]);
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [hourlyRate, setHourlyRate] = useState('');
  const [estimate, setEstimate] = useState('');
  const [estTouched, setEstTouched] = useState(false);
  const [start, setStart] = useState(toLocalInput(range.start.toISOString()));
  const [end, setEnd] = useState(toLocalInput(range.end.toISOString()));
  const [existing, setExisting] = useState(null);
  const [tasks, setTasks] = useState(null);
  const [busy, setBusy] = useState(false);

  const [dq] = useDebouncedValue(title.trim(), 200);
  useEffect(() => {
    let cancelled = false;
    api.get(`/tasks${dq ? `?q=${encodeURIComponent(dq)}` : ''}`).then((t) => !cancelled && setTasks(t.slice(0, 8))).catch(() => {});
    return () => { cancelled = true; };
  }, [dq]);

  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() });
  const byKey = useMemo(() => new Map((tasks || []).map((t) => [keyOf(t), t])), [tasks]);
  const typed = title.trim().toLowerCase();
  const hasExactTitle = (tasks || []).some((t) => t.title.toLowerCase() === typed);

  const pick = (val) => {
    combobox.closeDropdown();
    if (val === '__new__') { setExisting(null); return; }
    const t = byKey.get(val);
    if (!t) return;
    setTitle(t.title);
    setExisting(t);
    setProjectId(t.projectId ? String(t.projectId) : '');
    setTags(t.tags);
    if (!estTouched) setEstimate(t.estimateHours ?? '');
    api.get(`/entries?title=${encodeURIComponent(t.title)}&projectId=${t.projectId ?? 'none'}`)
      .then((es) => { if (es[0]?.url) setUrl((prev) => prev || es[0].url); if (es[0]?.hourlyRate != null) setHourlyRate(es[0].hourlyRate); }).catch(() => {});
  };

  const invalid = !start || !end || end <= start;

  const submit = async () => {
    if (invalid) return;
    setBusy(true);
    try {
      await onCreate({ start: fromLocalInput(start), end: fromLocalInput(end), title: title.trim(), projectId: projectId || null, tags, url, description, hourlyRate: hourlyRate === '' ? null : hourlyRate,
        ...(estTouched && hoursValue(estimate) !== undefined ? { estimateHours: hoursValue(estimate) } : {}) });
    } catch (e) {
      notifications.show({ color: 'red', message: e.message });
      setBusy(false);
    }
  };

  const colors = Object.fromEntries(projects.map((p) => [String(p.id), p.color]));
  const options = (tasks || []).map((t) => (
    <Combobox.Option key={keyOf(t)} value={keyOf(t)}>
      <Group justify="space-between" wrap="nowrap" gap="sm">
        <div style={{ minWidth: 0 }}>
          <Text size="sm" fw={500} truncate>{t.title}</Text>
          <Group gap={5} wrap="nowrap">
            <ColorSwatch color={t.projectColor || '#868e96'} size={9} />
            <Text size="xs" c="dimmed" truncate>{t.projectName || 'Sans projet'}</Text>
          </Group>
        </div>
        <Text size="xs" c="dimmed" ff="monospace">{fmtHM(t.totalSeconds)}</Text>
      </Group>
    </Combobox.Option>
  ));

  return (
    <Stack gap="sm">
      <div>
        <Combobox store={combobox} onOptionSubmit={pick} withinPortal>
          <Combobox.Target>
            <TextInput
              label="Tâche" placeholder="Rechercher une tâche existante ou en créer une nouvelle…" data-autofocus
              value={title}
              onChange={(e) => { setTitle(e.currentTarget.value); setExisting(null); combobox.openDropdown(); combobox.updateSelectedOptionIndex(); }}
              onFocus={() => combobox.openDropdown()}
              onBlur={() => combobox.closeDropdown()}
            />
          </Combobox.Target>
          <Combobox.Dropdown>
            <Combobox.Options mah={280} style={{ overflowY: 'auto' }}>
              {options}
              {title.trim() && !hasExactTitle && (
                <Combobox.Option value="__new__">
                  <Group gap="xs"><IconPlus size={15} /><Text size="sm">Créer la tâche « {title.trim()} »</Text></Group>
                </Combobox.Option>
              )}
              {!options.length && !title.trim() && <Combobox.Empty>Aucune tâche pour le moment</Combobox.Empty>}
            </Combobox.Options>
          </Combobox.Dropdown>
        </Combobox>
        {existing ? (
          <Badge mt={6} variant="light" color="green" tt="none">
            Tâche existante · {existing.sessions} session{existing.sessions > 1 ? 's' : ''} · {fmtHM(existing.totalSeconds)} au total
          </Badge>
        ) : title.trim() && tasks && !hasExactTitle ? (
          <Badge mt={6} variant="light" color="indigo" tt="none">Nouvelle tâche</Badge>
        ) : null}
      </div>

      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
        <DateTimePicker label="Début" value={start} valueFormat="ddd DD MMM YYYY · HH:mm" timePickerProps={{ format: '24h', withDropdown: true }}
          onChange={(v) => v && setStart(v)} />
        <DateTimePicker label="Fin" value={end} valueFormat="ddd DD MMM YYYY · HH:mm" timePickerProps={{ format: '24h', withDropdown: true }}
          minDate={start} onChange={(v) => v && setEnd(v)} error={invalid ? 'La fin doit être après le début' : null} />
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
        <Select label="Projet" placeholder="Projet" clearable searchable value={projectId || null} onChange={(v) => setProjectId(v || '')}
          data={projects.filter((p) => !p.archived).map((p) => ({ value: String(p.id), label: p.client ? `${p.name} — ${p.client}` : p.name }))}
          leftSection={projectId ? <ColorSwatch color={colors[projectId] || '#999'} size={14} /> : null} />
        <TextInput label="URL" placeholder="https://…" value={url} onChange={(e) => setUrl(e.currentTarget.value)} />
      </SimpleGrid>
      <TagsInput label="Tags" placeholder="Tags (Entrée pour valider)" data={allTags.map((t) => t.name)} value={tags} onChange={setTags} splitChars={[',']} />
      <Textarea label="Description" autosize minRows={2} maxRows={6} value={description} onChange={(e) => setDescription(e.currentTarget.value)} />
      <Group gap="xs" align="flex-end" wrap="wrap">
        <NumberInput label="Taux horaire" w={{ base: '100%', xs: 170 }} min={0} decimalScale={2} suffix=" €/h" hideControls
          placeholder={projects.find((p) => String(p.id) === projectId)?.hourlyRate != null ? `Projet : ${projects.find((p) => String(p.id) === projectId).hourlyRate} €/h` : 'Non facturé'}
          value={hourlyRate} onChange={setHourlyRate} />
        <NumberInput label={<EstimateLabel />} w={{ base: '100%', xs: 170 }}
          min={0} max={9999} step={0.25} decimalScale={2} decimalSeparator="," allowNegative={false} suffix=" h" hideControls
          placeholder="ex. 1,5 h" value={estimate} onChange={(v) => { setEstTouched(true); setEstimate(v); }} />
      </Group>

      <Group justify="flex-end" mt="xs">
        <Button variant="subtle" color="gray" onClick={onCancel}>Annuler</Button>
        <Button onClick={submit} loading={busy} disabled={invalid}>Enregistrer</Button>
      </Group>
    </Stack>
  );
}
