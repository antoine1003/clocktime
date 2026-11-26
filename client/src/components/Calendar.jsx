import { useEffect, useMemo, useRef, useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import frLocale from '@fullcalendar/core/locales/fr';
import { Badge, Button, ColorSwatch, Group, HoverCard, Modal, Paper, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconTrash } from '@tabler/icons-react';
import { api } from '../api.js';
import EntryForm from './EntryForm.jsx';
import NewEntryForm from './NewEntryModal.jsx';
import { fmtHM, fmtMoney, fmtTime, safeUrl, seconds, secondsByDay, dayKey } from '../utils.js';

// Infobulle complète d'une entrée, affichée au survol après un court délai
function EntryCard({ e, tick }) {
  const rate = e.hourlyRate ?? e.projectRate;
  const secs = seconds(e, tick);
  const day = new Date(e.start).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <Stack gap={6}>
      <Text fw={700} lh={1.3} style={{ wordBreak: 'break-word' }}>{e.title || '(sans titre)'}</Text>
      {e.projectName && (
        <Group gap={6} wrap="nowrap"><ColorSwatch color={e.projectColor || '#868e96'} size={11} /><Text size="sm">{e.projectName}</Text></Group>
      )}
      <Text size="sm" c="dimmed">
        <span style={{ textTransform: 'capitalize' }}>{day}</span> · {fmtTime(e.start)} – {e.end ? fmtTime(e.end) : 'en cours'} · <b>{fmtHM(secs)}</b>
      </Text>
      {e.tags.length > 0 && <Group gap={4}>{e.tags.map((t) => <Badge key={t.id ?? t.name} size="xs" variant="light" tt="none">{t.name}</Badge>)}</Group>}
      {e.description && <Text size="sm" lineClamp={8} style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{e.description}</Text>}
      {e.url && <Text size="xs" c="dimmed" truncate>{e.url}</Text>}
      {rate != null && rate > 0 && <Text size="xs" c="dimmed">{fmtMoney(rate)}/h · {fmtMoney((secs / 3600) * rate)}</Text>}
    </Stack>
  );
}

export default function Calendar({ version, projects, allTags, onSave, onCreate, onDelete }) {
  const [range, setRange] = useState(null);
  const [entries, setEntries] = useState([]);
  const [selected, setSelected] = useState(null);
  const [newRange, setNewRange] = useState(null); // plage choisie pour une saisie rétroactive
  const [tick, setTick] = useState(Date.now());
  const calRef = useRef(null);

  useEffect(() => { const id = setInterval(() => setTick(Date.now()), 30000); return () => clearInterval(id); }, []);

  useEffect(() => {
    if (!range) return;
    let cancelled = false;
    api.get(`/entries?from=${range.start}&to=${range.end}`).then((e) => !cancelled && setEntries(e)).catch(() => {});
    return () => { cancelled = true; };
  }, [range, version]);

  const events = useMemo(
    () => entries.map((e) => {
      const color = e.projectColor || '#868e96';
      return {
        id: String(e.id),
        title: e.title || '(sans titre)',
        start: e.start,
        end: e.end || new Date(tick).toISOString(),
        backgroundColor: color,
        borderColor: color,
        editable: !!e.end, // le chrono en cours ne se déplace pas
        extendedProps: { entry: e },
      };
    }),
    [entries, tick],
  );

  const totals = useMemo(() => secondsByDay(entries, tick), [entries, tick]);

  const wrapChange = (fn) => async (info) => {
    try { await fn(info); } catch (e) { info.revert(); notifications.show({ color: 'red', message: e.message }); }
  };
  const move = wrapChange((info) => onSave(Number(info.event.id), { start: info.event.start.toISOString(), end: info.event.end.toISOString() }));

  // Sélection d'une plage vide : on ouvre la saisie rétroactive (autocomplete des tâches existantes)
  const create = (arg) => {
    let { start, end } = arg;
    if (arg.allDay) { // clic dans la vue mois : créneau 9h-10h par défaut
      start = new Date(start); start.setHours(9, 0, 0, 0);
      end = new Date(start); end.setHours(10);
    }
    setNewRange({ start, end });
  };
  const closeNew = () => { setNewRange(null); calRef.current?.getApi().unselect(); };

  return (
    <Paper withBorder radius="lg" p="md" className="calendar-wrap">
      <FullCalendar
        ref={calRef}
        plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
        locales={[frLocale]}
        locale="fr"
        firstDay={1}
        initialView="timeGridWeek"
        headerToolbar={{ left: 'prev,next today', center: 'title', right: 'timeGridDay,timeGridWeek,dayGridMonth' }}
        height="calc(100vh - 150px)"
        allDaySlot={false}
        nowIndicator
        selectable
        selectMirror
        editable
        eventStartEditable
        eventDurationEditable
        eventResizableFromStart
        snapDuration="00:05:00"
        slotDuration="00:30:00"
        slotLabelFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
        eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
        scrollTime="07:00:00"
        dayMaxEvents={4}
        events={events}
        datesSet={(arg) => {
          const start = arg.start.toISOString();
          const end = arg.end.toISOString();
          setRange((prev) => (prev && prev.start === start && prev.end === end ? prev : { start, end }));
        }}
        select={create}
        eventClick={(info) => setSelected(info.event.extendedProps.entry)}
        eventDrop={move}
        eventResize={move}
        dayHeaderContent={(arg) => {
          if (arg.view.type === 'dayGridMonth') return arg.text;
          const t = totals.get(dayKey(arg.date.toISOString()));
          return (
            <div className="fc-day-head">
              <div>{arg.text}</div>
              {t ? <div className="fc-day-total">{fmtHM(t)}</div> : null}
            </div>
          );
        }}
        eventContent={(arg) => {
          const e = arg.event.extendedProps.entry;
          // Bloc fantôme affiché pendant la sélection d'une plage : pas encore d'entrée
          if (!e) return <div className="fc-ev"><div className="fc-ev-title">{arg.timeText}</div></div>;
          return (
            <HoverCard openDelay={500} closeDelay={50} width={340} shadow="md" withinPortal position="right-start" offset={8} withArrow
              keepMounted={false} transitionProps={{ duration: 100 }}>
              <HoverCard.Target>
                <div className="fc-ev">
                  <div className="fc-ev-title">{arg.event.title}</div>
                  {arg.view.type !== 'dayGridMonth' && (
                    <>
                      {e.projectName && <div className="fc-ev-sub">{e.projectName}</div>}
                      <div className="fc-ev-sub">{fmtHM(seconds(e, tick))}{e.end ? '' : ' · en cours'}</div>
                    </>
                  )}
                  {arg.view.type === 'dayGridMonth' && <div className="fc-ev-sub">{fmtHM(seconds(e, tick))}</div>}
                </div>
              </HoverCard.Target>
              <HoverCard.Dropdown><EntryCard e={e} tick={tick} /></HoverCard.Dropdown>
            </HoverCard>
          );
        }}
      />
      <Modal opened={!!newRange} onClose={closeNew} size="lg" title={<Text fw={700}>Nouvelle entrée de temps</Text>}>
        {newRange && (
          <NewEntryForm key={newRange.start.getTime()} range={newRange} projects={projects} allTags={allTags} onCancel={closeNew}
            onCreate={async (payload) => { await onCreate(payload); closeNew(); }} />
        )}
      </Modal>
      <Modal opened={!!selected} onClose={() => setSelected(null)} size="lg" title={<Text fw={700}>Entrée de temps</Text>}>
        {selected && (
          <>
            <EntryForm key={selected.id} entry={selected} projects={projects} allTags={allTags} withTimes autoFocusTitle
              onSave={(p) => onSave(selected.id, p)} />
            <Group justify="space-between" mt="md">
              <Button color="red" variant="subtle" leftSection={<IconTrash size={16} />}
                onClick={() => { onDelete(selected.id); setSelected(null); }}>Supprimer</Button>
              <Button onClick={() => setSelected(null)}>Fermer</Button>
            </Group>
          </>
        )}
      </Modal>
    </Paper>
  );
}
