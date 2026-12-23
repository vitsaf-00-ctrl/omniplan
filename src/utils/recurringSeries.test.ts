import { describe, expect, it } from 'vitest';
import type { Task } from '../store/useTaskStore';
import { buildSeries, findSeries, planStop } from './recurringSeries';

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
