import { describe, expect, it } from 'vitest';
import type { Task } from '../store/useTaskStore';
import { buildSeries, findSeries, planStop, projectOccurrences, projectionKey } from './recurringSeries';

const NOW = new Date(2026, 11, 23, 10, 0); // Wed 23 Dec 2026
const d = (day: number, m = 12) => new Date(2026, m - 1, day);
const task = (p: Partial<Task> & { id: string }): Task => ({
  title: 'SMM stories', project: 'ДІС', tagColor: 'blue', status: 'todo', date: d(23), createdAt: d(1), ...p,
});

const series = [
  task({ id: 'root', date: d(20), status: 'done', recurring: true, recurringType: 'daily', recurringNextId: 'c1' }),
  task({ id: 'c1', date: d(21), status: 'done', recurring: true, recurringType: 'daily', recurringParentId: 'root', recurringNextId: 'c2' }),
  task({ id: 'c2', date: d(22), status: 'todo', recurring: true, recurringType: 'daily', recurringParentId: 'root' }), // overdue
  task({ id: 'c3', date: d(23), status: 'todo', recurring: true, recurringType: 'daily', recurringParentId: 'root' }), // today
  task({ id: 'c4', date: d(26), status: 'todo', recurring: true, recurringType: 'daily', recurringParentId: 'root' }), // future
];

describe('buildSeries', () => {
  it('groups copies by root and summarises the series', () => {
    const plain = task({ id: 'one-off', title: 'Разова' });
    const [s, ...rest] = buildSeries([...series, plain], NOW);
    expect(rest).toHaveLength(0);
    expect(s.id).toBe('root');
    expect(s.tasks.map(t => t.id)).toEqual(['root', 'c1', 'c2', 'c3', 'c4']);
    expect(s).toMatchObject({ active: true, type: 'daily', doneCount: 2 });
    expect(s.upcoming?.id).toBe('c3');
    expect(s.lastDoneDate).toEqual(d(21));
  });

  it('a stopped series is still listed (history), active ones first', () => {
    const stopped = [
      task({ id: 'w', title: 'Аналіз', date: d(1), status: 'done', recurringType: 'weekly' }),
      task({ id: 'w2', title: 'Аналіз', date: d(8), status: 'done', recurringParentId: 'w', recurringType: 'weekly' }),
    ];
    const list = buildSeries([...stopped, ...series], NOW);
    expect(list.map(s => [s.id, s.active])).toEqual([['root', true], ['w', false]]);
    expect(list[1].upcoming).toBeUndefined();
  });

  it('findSeries works from any copy, and for a lone recurring task', () => {
    expect(findSeries(series, series[3], NOW)?.id).toBe('root');
    const lone = task({ id: 'lone', recurring: true });
    expect(findSeries([lone], lone, NOW)?.tasks).toHaveLength(1);
    expect(findSeries([task({ id: 'x' })], task({ id: 'x' }), NOW)).toBeUndefined();
  });
});

describe('planStop', () => {
  it('deletes only open copies after today and keeps history', () => {
    expect(planStop(series, NOW)).toEqual({ deleteIds: ['c4'], stopIds: ['root', 'c1', 'c2', 'c3'] });
  });

  it('never deletes the task being edited', () => {
    expect(planStop(series, NOW, 'c4').deleteIds).toEqual([]);
  });

  it('done copies in the future are kept', () => {
    const s = [...series.slice(0, 4), { ...series[4], status: 'done' as const }];
    expect(planStop(s, NOW).deleteIds).toEqual([]);
  });
});

describe('projectOccurrences', () => {
  const keys = (m: Map<string, unknown[]>) => [...m.keys()];
  const k = (day: number, m = 12, y = 2026) => projectionKey(new Date(y, m - 1, day));

  it('weekdays series from a future copy: Mon–Fri only, after that copy', () => {
    const t = task({ id: 's', date: new Date(2027, 0, 1), recurring: true, recurringType: 'weekdays' }); // Fri 1 Jan
    const m = projectOccurrences([t], new Date(2027, 0, 1), new Date(2027, 0, 10), NOW);
    expect(keys(m)).toEqual([k(4, 1, 2027), k(5, 1, 2027), k(6, 1, 2027), k(7, 1, 2027), k(8, 1, 2027)]);
    expect(m.get(k(4, 1, 2027))![0].source.id).toBe('s');
  });

  it('continues from the newest open copy, starts after today, skips days with real copies', () => {
    const m = projectOccurrences(series, d(20), d(31), NOW);
    // c3 (today) and c4 (26th) are open; c4 is the newest → projections from the 27th
    expect(keys(m)).toEqual([k(27), k(28), k(29), k(30), k(31)]);
  });

  it('an overdue copy projects from tomorrow, not into the past', () => {
    const t = task({ id: 'o', date: d(15), recurring: true, recurringType: 'weekly' }); // Tue 15 Dec
    const m = projectOccurrences([t], d(1), d(31), NOW);
    expect(keys(m)).toEqual([k(29)]);
  });

  it('stopped, done-only and someday series are not projected', () => {
    const list = [
      task({ id: 'a', recurring: false, recurringType: 'daily' }),
      task({ id: 'b', status: 'done', recurring: true, recurringType: 'daily' }),
      task({ id: 'c', someday: true, recurring: true, recurringType: 'daily' }),
    ];
    expect(projectOccurrences(list, d(20), d(31), NOW).size).toBe(0);
  });
});
