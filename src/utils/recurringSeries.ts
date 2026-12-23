// Recurring series — every copy of a recurring task shares a series id: the root
// task's id (copies carry it in `recurringParentId`). These helpers group a task
// list into series and plan "stop repeating" without touching the store.

import type { Task } from '../store/useTaskStore';
import { nextInstanceDate, nextOccurrence, normalizeRecurringType, type RecurringType } from './recurrence';

export const RECURRING_LABELS: Record<RecurringType, string> = {
  daily: 'Щодня',
  weekdays: 'По буднях',
  weekly: 'Щотижня',
  monthly: 'Щомісяця',
};

export interface RecurringSeries {
  id: string;
  /** Copies sorted by date (oldest first). */
  tasks: Task[];
  /** The newest copy — its title/project/type describe the series. */
  latest: Task;
  type: RecurringType;
  /** True while any copy still repeats (completing it creates the next one). */
  active: boolean;
  doneCount: number;
  firstDate: Date;
  lastDoneDate?: Date;
  /** The copy that is up next: first open copy today or later, else the newest overdue one. */
  upcoming?: Task;
}

export const seriesIdOf = (t: Task): string => t.recurringParentId || t.id;

function startOfDay(d: Date): number {
  const r = new Date(d);
  r.setHours(0, 0, 0, 0);
  return r.getTime();
}

/** Groups tasks into recurring series. Plain one-off tasks are left out. */
export function buildSeries(tasks: Task[], now: Date = new Date()): RecurringSeries[] {
  const roots = new Set(tasks.filter(t => t.recurringParentId).map(t => t.recurringParentId!));
  const groups = new Map<string, Task[]>();
  for (const t of tasks) {
    if (!t.recurring && !t.recurringParentId && !roots.has(t.id)) continue;
    const id = seriesIdOf(t);
    const list = groups.get(id);
    if (list) list.push(t); else groups.set(id, [t]);
  }

  const today = startOfDay(now);
  const result: RecurringSeries[] = [];
  for (const [id, list] of groups) {
    const sorted = [...list].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const latest = sorted[sorted.length - 1];
    const typed = [...sorted].reverse().find(t => t.recurringType);
    const done = sorted.filter(t => t.status === 'done');
    const open = sorted.filter(t => t.status !== 'done' && !t.someday);
    result.push({
      id,
      tasks: sorted,
      latest,
      type: normalizeRecurringType(typed?.recurringType),
      active: sorted.some(t => t.recurring),
      doneCount: done.length,
      firstDate: new Date(sorted[0].date),
      lastDoneDate: done.length ? new Date(done[done.length - 1].date) : undefined,
      upcoming: open.find(t => startOfDay(new Date(t.date)) >= today) ?? open[open.length - 1],
    });
  }
  return result.sort((a, b) =>
    Number(b.active) - Number(a.active) || a.latest.title.localeCompare(b.latest.title, 'uk'));
}

/** The series a task belongs to, if it is part of one. */
export function findSeries(tasks: Task[], task: Task, now: Date = new Date()): RecurringSeries | undefined {
  const id = seriesIdOf(task);
  const related = tasks.filter(t => seriesIdOf(t) === id);
  if (!related.some(t => t.id === task.id)) related.push(task);
  return buildSeries(related, now).find(s => s.id === id);
}

/**
 * What "stop repeating" changes: open copies dated after today are deleted
 * (except `keepId`); every other copy — completed history included — is kept
 * and stops repeating.
 */
export function planStop(series: Task[], now: Date = new Date(), keepId?: string): { deleteIds: string[]; stopIds: string[] } {
  const today = startOfDay(now);
  const deleteIds: string[] = [];
  const stopIds: string[] = [];
  for (const t of series) {
    if (t.id !== keepId && t.status !== 'done' && startOfDay(new Date(t.date)) > today) deleteIds.push(t.id);
    else if (t.recurring || t.recurringNextId) stopIds.push(t.id);
  }
  return { deleteIds, stopIds };
}

export interface ProjectedOccurrence {
  /** The open copy the projection continues from (completing it creates the real next copy). */
  source: Task;
  date: Date;
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/**
 * Future occurrences of active series between `start` and `end` (inclusive), for display only —
 * nothing is created. Each series continues from its newest open copy; the first projected date
 * follows the same rule as the real next copy (strictly after today). Days that already have a
 * real copy of the series are skipped. Keyed by local day.
 */
export function projectOccurrences(tasks: Task[], start: Date, end: Date, now: Date = new Date()): Map<string, ProjectedOccurrence[]> {
  const sources = new Map<string, Task>();
  for (const t of tasks) {
    if (!t.recurring || t.status === 'done' || t.someday) continue;
    const id = seriesIdOf(t);
    const cur = sources.get(id);
    if (!cur || new Date(t.date) > new Date(cur.date)) sources.set(id, t);
  }

  const taken = new Set(tasks.filter(t => !t.someday).flatMap(t => [
    `${seriesIdOf(t)}|${dayKey(new Date(t.date))}`,
    `${t.title}|${t.project}|${dayKey(new Date(t.date))}`,
  ]));
  const from = startOfDay(start), to = startOfDay(end);
  const out = new Map<string, ProjectedOccurrence[]>();

  for (const [id, source] of sources) {
    const type = normalizeRecurringType(source.recurringType);
    const anchor = new Date(source.date);
    let d = nextInstanceDate(anchor, type, now);
    for (let i = 0; i < 400 && startOfDay(d) <= to; i++) {
      const key = dayKey(d);
      if (startOfDay(d) >= from && !taken.has(`${id}|${key}`) && !taken.has(`${source.title}|${source.project}|${key}`)) {
        const list = out.get(key);
        const item = { source, date: new Date(d) };
        if (list) list.push(item); else out.set(key, [item]);
      }
      d = nextOccurrence(d, type, anchor.getDate());
    }
  }
  return out;
}

export const projectionKey = dayKey;
