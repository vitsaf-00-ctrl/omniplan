import { useMemo, useState } from 'react';
import { ChevronDown, Pause, Play, Repeat } from 'lucide-react';
import { format } from 'date-fns';
import { uk } from 'date-fns/locale';
import { useTaskStore } from '../store/useTaskStore';
import { useAppStore } from '../store/useAppStore';
import { useToastStore } from '../store/useToastStore';
import { buildSeries, planStop, RECURRING_LABELS, type RecurringSeries } from '../utils/recurringSeries';

const DOT: Record<string, string> = {
  blue: 'bg-blue-400', indigo: 'bg-tag-indigo-400', purple: 'bg-purple-400',
  emerald: 'bg-emerald-400', amber: 'bg-amber-400', rose: 'bg-rose-400', slate: 'bg-slate-400',
};

type Filter = 'active' | 'stopped' | 'all';

const fmt = (d: Date) => format(d, 'EEE, d MMM', { locale: uk });

/** "Повторювані" section of Мої завдання: every recurring series with stop / resume. */
export function RecurringSeriesPanel() {
  const tasks = useTaskStore(s => s.tasks);
  const { stopSeries, resumeSeries } = useTaskStore();
  const { setTaskModalOpen, setEditingTask, setConfirmDialog } = useAppStore();
  const addToast = useToastStore(s => s.addToast);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>('active');

  const series = useMemo(() => buildSeries(tasks), [tasks]);
  const activeCount = series.filter(s => s.active).length;
  const stoppedCount = series.length - activeCount;
  if (series.length === 0) return null;

  const shown = series.filter(s => filter === 'all' || (filter === 'active') === s.active);

  const openTask = (s: RecurringSeries) => {
    setEditingTask(s.upcoming ?? s.latest);
    setTaskModalOpen(true);
  };

  const stop = (s: RecurringSeries) => {
    const future = planStop(s.tasks).deleteIds.length;
    setConfirmDialog({
      message: `Зупинити повторення «${s.latest.title}»? Виконані задачі (${s.doneCount}) лишаться в історії та звітах.`
        + (future ? ` Майбутні невиконані копії (${future}) буде видалено.` : ''),
      onConfirm: () => {
        const r = stopSeries(s.id);
        addToast({ type: 'success', message: `Повторення зупинено${r.deleted ? ` · прибрано майбутніх: ${r.deleted}` : ''}` });
      },
    });
  };

  const resume = (s: RecurringSeries) => {
    const next = resumeSeries(s.id, s.type);
    addToast({ type: 'success', message: `Повторення відновлено${next ? ` · наступна: ${fmt(next)}` : ''}` });
  };

  return (
    <div className="border border-indigo-200 dark:border-indigo-800 rounded-xl overflow-hidden">
      <button onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 py-3 bg-indigo-50 dark:bg-indigo-900/20 text-indigo-800 dark:text-indigo-200">
        <div className="flex items-center gap-2 min-w-0">
          <Repeat className="w-4 h-4 shrink-0"/>
          <span className="text-sm font-black uppercase tracking-wide">Повторювані</span>
          <span className="text-xs font-bold bg-indigo-200 dark:bg-indigo-800 px-2 py-0.5 rounded-full">активні: {activeCount}</span>
          {stoppedCount > 0 && <span className="text-xs font-semibold opacity-70 truncate">· зупинені: {stoppedCount}</span>}
        </div>
        <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}/>
      </button>
      {open && (
        <div className="p-3 space-y-2 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-1.5 flex-wrap">
            {([['active', `Активні (${activeCount})`], ['stopped', `Зупинені (${stoppedCount})`], ['all', 'Усі']] as const).map(([v, l]) => (
              <button key={v} onClick={() => setFilter(v)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${filter === v ? 'bg-indigo-600 text-white border-indigo-600' : 'border-slate-200 dark:border-slate-600 text-slate-500 hover:border-indigo-300'}`}>
                {l}
              </button>
            ))}
            <p className="text-[10px] text-slate-400 ml-auto">Зупинка не видаляє виконані — вони лишаються у звітах.</p>
          </div>
          {shown.length === 0 && <p className="text-xs text-slate-400 py-3 text-center">Немає серій у цьому фільтрі.</p>}
          {shown.map(s => (
            <div key={s.id}
              className="flex items-center gap-3 p-3 rounded-xl border border-slate-100 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-indigo-300 transition-all cursor-pointer"
              onClick={() => openTask(s)}>
              <Repeat className={`w-4 h-4 shrink-0 ${s.active ? 'text-indigo-500' : 'text-slate-300'}`}/>
              <div className={`w-2 h-2 rounded-full shrink-0 ${DOT[s.latest.tagColor] || 'bg-slate-400'}`}/>
              <div className="flex-1 min-w-0">
                <p className={`text-sm font-semibold truncate ${s.active ? 'text-slate-800 dark:text-white' : 'text-slate-500'}`}>{s.latest.title}</p>
                <p className="text-[11px] text-slate-400 truncate">
                  {s.latest.project} · {RECURRING_LABELS[s.type]} · виконано {s.doneCount}
                  {s.active
                    ? (s.upcoming ? ` · найближча: ${fmt(new Date(s.upcoming.date))}` : '')
                    : ` · зупинено${s.lastDoneDate ? `, востаннє ${fmt(s.lastDoneDate)}` : ''}`}
                </p>
              </div>
              {s.active ? (
                <button onClick={e => { e.stopPropagation(); stop(s); }}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-rose-600 border border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-900/20">
                  <Pause className="w-3.5 h-3.5"/> Зупинити
                </button>
              ) : (
                <button onClick={e => { e.stopPropagation(); resume(s); }}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-indigo-600 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-50 dark:hover:bg-indigo-900/20">
                  <Play className="w-3.5 h-3.5"/> Відновити
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
