import { useEffect, useMemo, useRef, useState } from 'react';
import { DateTimePicker } from '@mantine/dates';
import { ActionIcon, ColorSwatch, Group, Select, NumberInput, SimpleGrid, Stack, TagsInput, Textarea, TextInput, Tooltip } from '@mantine/core';
import { IconBrandGit, IconExternalLink, IconInfoCircle, IconLink } from '@tabler/icons-react';
import { fromLocalInput, hoursValue, safeUrl, toLocalInput } from '../utils.js';

const toDraft = (e) => ({
  title: e.title, description: e.description, url: e.url, projectId: e.projectId ? String(e.projectId) : '',
  tags: e.tags.map((t) => t.name), hourlyRate: e.hourlyRate ?? '', estimateHours: e.estimateHours ?? '',
  start: toLocalInput(e.start), end: toLocalInput(e.end),
});

// Libellé « Estimation » avec l'explication en infobulle (évite de décaler l'alignement de la ligne)
export function EstimateLabel() {
  return (
    <Group gap={4} wrap="nowrap" component="span">
      <span>Estimation du ticket</span>
      <Tooltip label="Vaut pour toutes les sessions de même titre et projet" withArrow multiline w={220}>
        <IconInfoCircle size={14} style={{ opacity: 0.6 }} />
      </Tooltip>
    </Group>
  );
}

export default function EntryForm({ entry, projects, allTags, onSave, withTimes = false, autoFocusTitle = false }) {
  const [d, setD] = useState(() => toDraft(entry));
  const dirty = useRef(false);
  // L'estimation n'est envoyée que si on l'a modifiée : sinon, taper un nouveau titre la recopierait sur d'autres tickets
  const estTouched = useRef(false);
  const latest = useRef(d);
  const saveRef = useRef(onSave);
  saveRef.current = onSave;
  latest.current = d;

  const payload = (x) => {
    const p = { title: x.title, description: x.description, url: x.url, projectId: x.projectId || null, tags: x.tags, hourlyRate: x.hourlyRate === '' ? null : x.hourlyRate };
    if (withTimes) { p.start = fromLocalInput(x.start); p.end = fromLocalInput(x.end); }
    const est = hoursValue(x.estimateHours);
    if (estTouched.current && est !== undefined) { p.estimateHours = est; estTouched.current = false; }
    return p;
  };
  const change = (patch) => { dirty.current = true; setD((p) => ({ ...p, ...patch })); };

  // Titre/projet changés ou estimation modifiée ailleurs : on affiche celle du ticket courant
  useEffect(() => {
    if (!estTouched.current) setD((p) => ({ ...p, estimateHours: entry.estimateHours ?? '' }));
  }, [entry.estimateHours]);

  // Enregistrement automatique (debounce) pendant la saisie
  useEffect(() => {
    if (!dirty.current) return;
    const id = setTimeout(() => { dirty.current = false; saveRef.current(payload(d)); }, 600);
    return () => clearTimeout(id);
  }, [d]);
  // Si le formulaire se ferme avant la fin du debounce, on enregistre quand même
  useEffect(() => () => { if (dirty.current) saveRef.current(payload(latest.current)); }, []);

  const colors = useMemo(() => Object.fromEntries(projects.map((p) => [String(p.id), p.color])), [projects]);
  const data = projects
    .filter((p) => !p.archived || p.id === entry.projectId)
    .map((p) => ({ value: String(p.id), label: p.client ? `${p.name} — ${p.client}` : p.name }));
  const link = safeUrl(d.url);
  const projectRate = projects.find((p) => String(p.id) === d.projectId)?.hourlyRate;

  return (
    <Stack gap="xs">
      <TextInput size="md" placeholder="Titre de la tâche" value={d.title} data-autofocus={autoFocusTitle || undefined}
        onChange={(e) => change({ title: e.target.value })} />
      {/* Projet (largeur fixe) · Tags · URL sur une ligne ; passe à la ligne sur petit écran */}
      <Group gap="xs" align="flex-start" wrap="wrap">
        <Select style={{ flex: '0 1 300px', minWidth: 220 }} comboboxProps={{ width: 'max-content', position: 'bottom-start' }}
          placeholder="Projet" data={data} value={d.projectId || null} clearable searchable nothingFoundMessage="Aucun projet"
          onChange={(v) => change({ projectId: v || '' })}
          leftSection={d.projectId ? <ColorSwatch color={colors[d.projectId] || '#999'} size={14} /> : null}
          renderOption={({ option }) => (
            <Group gap="xs" wrap="nowrap"><ColorSwatch color={colors[option.value]} size={14} /><span>{option.label}</span></Group>
          )}
        />
        <TagsInput style={{ flex: '1 1 240px' }} placeholder="Tags (Entrée pour valider)" data={allTags.map((t) => t.name)} value={d.tags}
          onChange={(tags) => change({ tags })} splitChars={[',']} clearable />
        <TextInput style={{ flex: '1 1 260px' }}
          placeholder="URL (ticket, maquette, repo…)" value={d.url} onChange={(e) => change({ url: e.target.value })}
          leftSection={<IconLink size={16} />}
          rightSection={link ? (
            <ActionIcon component="a" href={link} target="_blank" rel="noopener noreferrer" variant="subtle" aria-label="Ouvrir le lien">
              <IconExternalLink size={16} />
            </ActionIcon>
          ) : null}
        />
      </Group>
      <Textarea placeholder="Description…" autosize minRows={2} maxRows={8} value={d.description}
        onChange={(e) => change({ description: e.target.value })} />
      {/* Taux · Estimation · Début · Fin : 4 colonnes égales (2 puis 1 sur petit écran) */}
      <SimpleGrid cols={{ base: 1, xs: 2, md: 4 }} spacing="xs">
        <NumberInput label="Taux horaire" min={0} decimalScale={2} suffix=" €/h" hideControls
          placeholder={projectRate != null ? `Projet : ${projectRate} €/h` : 'Non facturé'}
          value={d.hourlyRate} onChange={(v) => change({ hourlyRate: v })} />
        <NumberInput label={<EstimateLabel />}
          min={0} max={9999} step={0.25} decimalScale={2} decimalSeparator="," allowNegative={false} suffix=" h" hideControls
          placeholder="ex. 1,5 h" disabled={!d.title.trim()}
          value={d.estimateHours} onChange={(v) => { estTouched.current = true; change({ estimateHours: v }); }} />
        {withTimes && (
          <>
            <DateTimePicker label="Début" value={d.start || null} valueFormat="ddd DD MMM YYYY · HH:mm" timePickerProps={{ format: '24h', withDropdown: true }}
              onChange={(v) => v && change({ start: v })} />
            <DateTimePicker label="Fin" placeholder={entry.end ? undefined : 'En cours'} value={d.end || null} valueFormat="ddd DD MMM YYYY · HH:mm"
              timePickerProps={{ format: '24h', withDropdown: true }} minDate={d.start || undefined} clearable={!entry.end ? true : false}
              onChange={(v) => change({ end: v || '' })} />
          </>
        )}
      </SimpleGrid>
    </Stack>
  );
}
