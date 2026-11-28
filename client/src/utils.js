import { useEffect, useState } from 'react';

const pad = (n) => String(n).padStart(2, '0');

export function fmtClock(sec) {
  sec = Math.max(0, Math.floor(sec));
  return `${Math.floor(sec / 3600)}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;
}

export function fmtHM(sec) {
  sec = Math.max(0, Math.round(sec / 60));
  return `${Math.floor(sec / 60)}h${pad(sec % 60)}`;
}

export const seconds = (e, now) => ((e.end ? new Date(e.end).getTime() : now) - new Date(e.start).getTime()) / 1000;

export const fmtTime = (iso) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

// Sélecteur de date Mantine : chaînes locales "YYYY-MM-DD HH:mm:ss" <-> ISO (UTC)
export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}
export const fromLocalInput = (v) => (v ? new Date(v.replace(' ', 'T')).toISOString() : null);

export const dayKey = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const dayLabel = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const today = dayKey(new Date().toISOString());
  const yesterday = dayKey(new Date(Date.now() - 86400000).toISOString());
  if (key === today) return "Aujourd'hui";
  if (key === yesterday) return 'Hier';
  return date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
};

// Saisie d'heures (NumberInput) -> nombre, null si vide, undefined si saisie incomplète (« 1, »)
export const hoursValue = (v) => {
  if (v === '' || v == null) return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
};

export const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : null);

export function useNow(active = true) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

export const PROJECT_COLORS = [
  '#6366f1', '#8b5cf6', '#d946ef', '#ec4899', '#ef4444', '#f97316',
  '#f59e0b', '#84cc16', '#10b981', '#06b6d4', '#3b82f6', '#64748b',
];

// Secondes par jour (local), en coupant correctement les entrées à cheval sur minuit
export function secondsByDay(entries, now) {
  const map = new Map();
  for (const e of entries) {
    let s = new Date(e.start).getTime();
    const end = e.end ? new Date(e.end).getTime() : now;
    while (s < end) {
      const d = new Date(s);
      const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
      const stop = Math.min(next, end);
      const k = dayKey(d.toISOString());
      map.set(k, (map.get(k) || 0) + (stop - s) / 1000);
      s = stop;
    }
  }
  return map;
}

export const fmtMoney = (n) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(n || 0);
