import { beforeEach, describe, expect, it } from 'vitest';
import { useTaskStore, type Task } from './useTaskStore';

const day = new Date(2026, 11, 23);
const t = (id: string, p: Partial<Task> = {}): Task => ({
  id, title: id, project: 'ДІС', tagColor: 'blue', status: 'todo', date: day, createdAt: new Date(2026, 11, 1, 0, 0, id.charCodeAt(0)), ...p,
});
const ids = () => useTaskStore.getState().getTasksForDay(day).map(x => x.id);

beforeEach(() => {
  useTaskStore.setState({ tasks: [t('a'), t('b'), t('c', { project: 'Орлі' }), t('d'), t('x', { date: new Date(2026, 11, 24) })], activeProjectFilter: null, userId: null });
});

describe('reorderDay', () => {
  it('saves the new order on the tasks', () => {
    expect(ids()).toEqual(['a', 'b', 'c', 'd']);
    useTaskStore.getState().reorderDay(day, ['d', 'a', 'b', 'c']);
    expect(ids()).toEqual(['d', 'a', 'b', 'c']);
    expect(useTaskStore.getState().tasks.find(x => x.id === 'd')!.order).toBe(0);
  });

  it('a filtered subset keeps hidden tasks in their slots', () => {
    useTaskStore.getState().reorderDay(day, ['d', 'b', 'a']); // 'c' hidden by a project filter
    expect(ids()).toEqual(['d', 'b', 'c', 'a']);
  });

  it('a task moved from another day lands where it was dropped and stays there', () => {
    const s = useTaskStore.getState();
    s.moveTaskToDate('x', day);
    expect(ids()).toEqual(['a', 'b', 'c', 'd', 'x']);
    s.reorderDay(day, ['a', 'x', 'b', 'c', 'd']);
    expect(ids()).toEqual(['a', 'x', 'b', 'c', 'd']);
  });
});
