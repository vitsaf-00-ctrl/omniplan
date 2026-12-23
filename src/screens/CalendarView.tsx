import React, { useState, useRef, useEffect, useMemo, lazy, Suspense } from 'react';
import { InProgressIcon } from '../components/InProgressIcon';
import { PriorityDot } from '../components/PriorityDot';
import { projectOccurrences, projectionKey, type ProjectedOccurrence } from '../utils/recurringSeries';
import { ChevronLeft, ChevronRight, Upload, Plus, Repeat, CheckCircle2, Circle, ListChecks } from 'lucide-react';
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd';

import { format, startOfWeek, addDays, isSameDay, startOfMonth, endOfMonth, eachDayOfInterval, endOfWeek, isSameMonth, addMonths } from 'date-fns';
import { uk } from 'date-fns/locale';
import { useTaskStore, Task } from '../store/useTaskStore';
import { useAppStore } from '../store/useAppStore';
import { TaskContextMenu } from '../components/TaskContextMenu';

const ImportModal = lazy(() => import('../components/ImportModal').then(m => ({ default: m.ImportModal })));

const TODAY = new Date();

const HOUR_PX = 60;
const TL_START = 8;
const TL_END = 22;
const TL_HOURS = TL_END - TL_START + 1; // 15 rows

const TL_COLORS: Record<string,string> = {
  blue:'border-blue-500 bg-blue-500/20 text-blue-900 dark:text-blue-100',
  indigo:'border-tag-indigo-500 bg-tag-indigo-500/20 text-tag-indigo-900 dark:text-tag-indigo-100',
  purple:'border-purple-500 bg-purple-500/20 text-purple-900 dark:text-purple-100',
  emerald:'border-emerald-500 bg-emerald-500/20 text-emerald-900 dark:text-emerald-100',
  amber:'border-amber-400 bg-amber-400/20 text-amber-900 dark:text-amber-100',
  rose:'border-rose-500 bg-rose-500/20 text-rose-900 dark:text-rose-100',
  slate:'border-slate-400 bg-slate-400/20 text-slate-700 dark:text-slate-200',
};

const PILL_COLORS: Record<string,string> = {
  blue:'bg-blue-500 text-white', indigo:'bg-tag-indigo-500 text-white',
  purple:'bg-purple-500 text-white', emerald:'bg-emerald-500 text-white',
  amber:'bg-amber-400 text-white', rose:'bg-rose-500 text-white', slate:'bg-slate-400 text-white',
};
const PILL_DONE = 'bg-slate-200 text-slate-400';
// Colour-by-status mode ("Колір задач: за статусом")
const PLANNED_PILL = 'bg-planned-500 text-white';
const PLANNED_TL = 'border-planned-500 bg-planned-500/15 text-planned-900 dark:text-planned-100';
const DONE_TL = 'border-slate-400 bg-slate-400/20 text-slate-700 dark:text-slate-200';
// In progress: terracotta + moving stripes + ◐ icon — one constant colour in
// every theme, distinct from all project colours (incl. amber Орлі).
const IP_PILL = 'bg-progress-600 text-white ip-stripes';
const IP_TL = 'border-progress-500 bg-progress-500/20 text-progress-900 dark:text-progress-100 ip-stripes-soft';

const TAG_BG: Record<string,string> = {
  blue:'border-l-blue-500 bg-blue-50 text-blue-900',
  indigo:'border-l-tag-indigo-500 bg-tag-indigo-50 text-tag-indigo-900',
  purple:'border-l-purple-500 bg-purple-50 text-purple-900',
  emerald:'border-l-emerald-500 bg-emerald-50 text-emerald-900',
  amber:'border-l-amber-500 bg-amber-100 text-amber-900',
  rose:'border-l-rose-500 bg-rose-50 text-rose-900',
  slate:'border-l-slate-400 bg-slate-50 text-slate-700',
};

const COLOR_DOT: Record<string,string> = {
  blue:'bg-blue-500', indigo:'bg-tag-indigo-500', purple:'bg-purple-500',
  emerald:'bg-emerald-500', amber:'bg-amber-400', rose:'bg-rose-500', slate:'bg-slate-400',
};

type Ctx = { x: number; y: number; task: Task };
const isDoneTL = (t: Task) => t.status === 'done';

/** Project tag shown at the end of a pill in colour-by-status mode. */
function ProjectChip({ task, faded }: { task: Task; faded?: boolean }) {
  return (
    <span title={task.project}
      className={`shrink-0 max-w-[45%] min-w-0 inline-flex items-center gap-1 px-1 rounded text-[9px] font-semibold leading-[14px] ${faded ? 'bg-white/60 text-slate-500' : 'bg-white/90 text-slate-700'}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${COLOR_DOT[task.tagColor] || COLOR_DOT.slate}`}/>
      <span className="truncate">{task.project}</span>
    </span>
  );
}

/** Subtask progress of a task, or null when it has none. */
function subtaskProgress(task: Task): { done: number; total: number; pct: number } | null {
  const total = task.subtasks?.length ?? 0;
  if (!total) return null;
  const done = task.subtasks!.filter(s => s.done).length;
  return { done, total, pct: Math.round((done / total) * 100) };
}

/** "3/8" subtask counter: neutral at 0, amber while in progress, green when all are done. */
function SubtaskChip({ done, total, faded }: { done: number; total: number; faded?: boolean }) {
  const cls = faded ? 'bg-white/60 text-slate-500'
    : done === total ? 'bg-emerald-500 text-white'
    : done === 0 ? 'bg-white/90 text-slate-600'
    : 'bg-white/90 text-amber-700';
  return (
    <span title={`Підзадачі: виконано ${done} з ${total}`}
      className={`shrink-0 inline-flex items-center gap-0.5 px-1 rounded text-[9px] font-bold leading-[14px] tabular-nums ${cls}`}>
      <ListChecks className="w-2.5 h-2.5"/>{done}/{total}
    </span>
  );
}

const PROJECTED_HINT = 'Повторення: копія з’явиться, коли виконаєте попередню. Клік — відкрити серію.';

/** Projected (not yet created) copies of active recurring series for the given range. */
function useProjections(start: Date, end: Date): Map<string, ProjectedOccurrence[]> {
  const tasks = useTaskStore(s => s.tasks);
  const filter = useTaskStore(s => s.activeProjectFilter);
  const s0 = start.getTime(), e0 = end.getTime();
  return useMemo(() => {
    const m = projectOccurrences(tasks, new Date(s0), new Date(e0));
    if (filter) for (const [k, list] of m) {
      const kept = list.filter(p => p.source.project === filter);
      if (kept.length) m.set(k, kept); else m.delete(k);
    }
    return m;
  }, [tasks, filter, s0, e0]);
}

function useOpenSeries() {
  const { setTaskModalOpen, setEditingTask } = useAppStore();
  return (p: ProjectedOccurrence) => { setEditingTask(p.source); setTaskModalOpen(true); };
}

/** Month cell: dashed "ghost" pill for a projected copy. */
function ProjectedPill({ p }: { p: ProjectedOccurrence }) {
  const open = useOpenSeries();
  return (
    <>
      <div onClick={e => { e.stopPropagation(); open(p); }} title={`${p.source.title} — ${PROJECTED_HINT}`}
        className="sm:hidden w-2.5 h-2.5 rounded-full shrink-0 border border-dashed border-slate-400 cursor-pointer"/>
      <div onClick={e => { e.stopPropagation(); open(p); }} title={PROJECTED_HINT}
        className="hidden sm:flex px-1.5 py-0.5 rounded-md text-[10px] font-semibold cursor-pointer select-none items-center gap-1 min-w-0 border border-dashed border-slate-300 dark:border-slate-600 text-slate-500 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/60">
        <Repeat className="w-2.5 h-2.5 shrink-0 opacity-70"/>
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${COLOR_DOT[p.source.tagColor] || COLOR_DOT.slate}`}/>
        <span className="truncate min-w-0 flex-1">{p.source.title}</span>
      </div>
    </>
  );
}

/** Week / day lists: dashed row for a projected copy. */
function ProjectedRow({ p }: { p: ProjectedOccurrence }) {
  const open = useOpenSeries();
  return (
    <div onClick={e => { e.stopPropagation(); open(p); }} title={PROJECTED_HINT}
      className="flex items-center gap-2 py-1.5 px-1 my-0.5 rounded-md border border-dashed border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50">
      <Repeat className="w-3.5 h-3.5 shrink-0"/>
      <span className={`w-2 h-2 rounded-full shrink-0 ${COLOR_DOT[p.source.tagColor] || COLOR_DOT.slate}`}/>
      <span className="text-[13px] sm:text-xs font-medium flex-1 truncate">{p.source.title}</span>
    </div>
  );
}

function MonthTaskDot({ task, dayTs, isSelected, onSelect }: {
  task: Task; dayTs: number; isSelected: boolean; onSelect: (x: number, y: number, yBottom: number) => void;
}) {
  const { setTaskModalOpen, setEditingTask } = useAppStore();
  const byStatus = useAppStore(s => s.taskColorMode) === 'status';
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const isDone = task.status === 'done', isIP = task.status === 'in_progress';
  const sub = subtaskProgress(task);
  const showFill = !!sub && sub.pct > 0 && !isDone && !isSelected;
  const base = byStatus ? PLANNED_PILL : (PILL_COLORS[task.tagColor] || PILL_COLORS.slate);
  const pill = isDone ? PILL_DONE : isIP ? IP_PILL : base;
  const dotCls = isDone ? 'bg-slate-300 opacity-60'
    : isIP ? 'bg-progress-600 ring-2 ring-offset-1 ring-progress-300 animate-pulse'
    : byStatus ? 'bg-planned-500'
    : (COLOR_DOT[task.tagColor] || COLOR_DOT.slate);

  const handleDrag = (e: React.DragEvent) => { e.stopPropagation(); e.dataTransfer.setData('taskId', task.id); e.dataTransfer.setData('srcDay', String(dayTs)); };
  const handleDbl  = (e: React.MouseEvent) => { e.stopPropagation(); setEditingTask(task); setTaskModalOpen(true); };
  const handleClick = (e: React.MouseEvent) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); onSelect(r.left, r.top, r.bottom); };
  const handleCtx  = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); setCtx({x:e.clientX,y:e.clientY,task}); };

  return (
    <>
      {/* Mobile: colored dot only — keeps cells clean on narrow screens */}
      <div draggable onDragStart={handleDrag} onDoubleClick={handleDbl}
        onClick={handleClick} onContextMenu={handleCtx} title={task.title}
        className={`sm:hidden w-2.5 h-2.5 rounded-full cursor-pointer shrink-0 transition-all ${dotCls}
          ${isSelected ? 'ring-2 ring-indigo-500 ring-offset-1 scale-125' : ''}`}
      />
      {/* Desktop: full pill with truncated title */}
      <div draggable onDragStart={handleDrag} onDoubleClick={handleDbl}
        onClick={handleClick} onContextMenu={handleCtx} title={task.title}
        className={`hidden sm:flex relative isolate overflow-hidden px-1.5 py-0.5 rounded-md text-[10px] font-bold cursor-pointer select-none items-center gap-1 transition-all min-w-0
          ${isSelected ? 'ring-4 ring-indigo-600 shadow-lg bg-indigo-100 text-indigo-900' : pill}`}
      >
        {/* Subtask progress: the done share of the pill is lighter */}
        {showFill && (
          <span aria-hidden className={`absolute inset-y-0 left-0 -z-10 bg-white/25 transition-[width] duration-300 ${sub!.pct < 100 ? 'border-r border-white/70' : ''}`}
            style={{ width: `${sub!.pct}%` }}/>
        )}
        {isIP && <InProgressIcon className="w-3 h-3"/>}
        {task.recurring && <Repeat className="w-2.5 h-2.5 shrink-0 opacity-70"/>}
        <PriorityDot priority={task.priority} onPill={!isSelected} className={isDone ? 'opacity-50' : ''}/>
        <span className={`truncate min-w-0 flex-1 ${isDone ? 'line-through' : ''}`}>{task.title}</span>
        {sub && <SubtaskChip done={sub.done} total={sub.total} faded={isDone}/>}
        {byStatus && !isSelected && <ProjectChip task={task} faded={isDone}/>}
      </div>
      {ctx && <TaskContextMenu x={ctx.x} y={ctx.y} task={ctx.task} onClose={() => setCtx(null)}/>}
    </>
  );
}

// Week view task card
function WeekTaskCard({ task }: { task:Task }) {
  const { setTaskModalOpen, setEditingTask } = useAppStore();
  const { moveTask, moveTaskToDate } = useTaskStore();
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const isDone = task.status==='done', isIP = task.status==='in_progress';
  const DOT: Record<string,string> = {blue:'bg-blue-400',indigo:'bg-tag-indigo-400',purple:'bg-purple-400',emerald:'bg-emerald-400',amber:'bg-amber-400',rose:'bg-rose-400',slate:'bg-slate-400'};

  // Long-press (mobile) and touch-drag state
  const longPressTimer = useRef<ReturnType<typeof setTimeout>|null>(null);
  const touchDragging = useRef(false);
  const touchOrigin = useRef({x:0, y:0});

  const openModal = () => { setEditingTask(task); setTaskModalOpen(true); };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchDragging.current = false;
    const t = e.touches[0];
    touchOrigin.current = {x: t.clientX, y: t.clientY};
    longPressTimer.current = setTimeout(() => setCtx({ x: touchOrigin.current.x, y: touchOrigin.current.y, task }), 500);
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    const t = e.touches[0];
    const moved = Math.abs(t.clientX - touchOrigin.current.x) > 8 || Math.abs(t.clientY - touchOrigin.current.y) > 8;
    if (moved && longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
      touchDragging.current = true;
    }
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (longPressTimer.current) { clearTimeout(longPressTimer.current); longPressTimer.current = null; }
    if (touchDragging.current) {
      const t = e.changedTouches[0];
      const el = document.elementFromPoint(t.clientX, t.clientY);
      const dayEl = el?.closest('[data-week-day]') as HTMLElement|null;
      if (dayEl?.dataset.weekDay) moveTaskToDate(task.id, new Date(Number(dayEl.dataset.weekDay)));
    }
    touchDragging.current = false;
  };

  return (
    <>
      <div
        onDoubleClick={openModal}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onContextMenu={e=>{e.preventDefault();setCtx({x:e.clientX,y:e.clientY,task});}}
        className="flex items-center gap-2 py-1.5 border-b border-slate-100 dark:border-slate-700 group cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 px-1 transition-colors select-none">
        <button onClick={e=>{e.stopPropagation();moveTask(task.id,task.status==='done'?'todo':'done');}} className="shrink-0">
          {isDone?<CheckCircle2 className="w-4 h-4 text-emerald-500"/>:isIP?<InProgressIcon className="w-4 h-4 text-progress-600 dark:text-progress-400"/>:<Circle className="w-4 h-4 text-slate-300"/>}
        </button>
        <div className={`w-2 h-2 rounded-full shrink-0 ${DOT[task.tagColor]||'bg-slate-400'}`}/>
        <PriorityDot priority={task.priority} size="xs"/>
        <p className={`text-[13px] sm:text-xs font-medium flex-1 truncate ${isDone?'line-through text-slate-400':isIP?'text-progress-800':'text-slate-700 dark:text-slate-200'}`}>{task.title}</p>
        {task.subtasks && task.subtasks.length > 0 && (
          <span title="Підзадачі" className={`shrink-0 text-[10px] font-bold tabular-nums ${task.subtasks.every(s=>s.done)?'text-emerald-600':'text-slate-400'}`}>
            {task.subtasks.filter(s=>s.done).length}/{task.subtasks.length}
          </span>
        )}
        {task.recurring&&<Repeat className="w-2.5 h-2.5 text-slate-300 shrink-0"/>}
      </div>
      {ctx&&<TaskContextMenu x={ctx.x} y={ctx.y} task={ctx.task} onClose={()=>setCtx(null)}/>}
    </>
  );
}

// Day view
function DayView({ day, onPrev, onNext }: { day:Date; onPrev:()=>void; onNext:()=>void }) {
  const { getTasksForDay, moveTask } = useTaskStore();
  const { setTaskModalOpen, setEditingTask, setSelectedDate } = useAppStore();
  const tasks = getTasksForDay(day);
  const isToday = isSameDay(day, TODAY);
  const projected = useProjections(day, day).get(projectionKey(day)) ?? [];

  const selectDay = (d: Date) => { setSelectedDate(d); setEditingTask(null); setTaskModalOpen(true); };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-700 shrink-0">
        <button onClick={onPrev} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"><ChevronLeft className="w-4 h-4"/></button>
        <div className="text-center">
          <p className={`text-sm font-black capitalize ${isToday?'text-indigo-600':'text-slate-800 dark:text-white'}`}>{format(day,'EEEE',{locale:uk})}</p>
          <p className="text-xs text-slate-400">{format(day,'d MMMM yyyy',{locale:uk})}</p>
        </div>
        <button onClick={onNext} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"><ChevronRight className="w-4 h-4"/></button>
      </div>
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {tasks.length === 0 && (
          <div className="text-center py-10">
            <CheckCircle2 className="w-10 h-10 text-slate-100 dark:text-slate-700 mx-auto mb-3"/>
            <p className="text-sm font-bold text-slate-400 dark:text-slate-500 mb-3">Задач на цей день немає</p>
            <button
              onClick={() => selectDay(day)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors"
            >
              <Plus className="w-3 h-3"/> Додати задачу
            </button>
          </div>
        )}
        {tasks.map(t=>(
          <div key={t.id} className={`p-3 rounded-xl border-l-4 hover:shadow-md transition-all ${TAG_BG[t.tagColor]||TAG_BG.slate} ${t.status==='done'?'opacity-60':''}`}
            onDoubleClick={()=>{setEditingTask(t);setTaskModalOpen(true);}}>
            <div className="flex items-center gap-2 mb-1">
              <button onClick={e=>{e.stopPropagation();moveTask(t.id,t.status==='done'?'todo':'done');}} className="shrink-0">
                {t.status==='done'?<CheckCircle2 className="w-3.5 h-3.5 text-emerald-500"/>:t.status==='in_progress'?<InProgressIcon className="w-3.5 h-3.5 text-progress-600 dark:text-progress-400"/>:<Circle className="w-3.5 h-3.5 text-slate-300 hover:text-emerald-500 transition-colors"/>}
              </button>
              {t.recurring&&<Repeat className="w-3 h-3 opacity-50"/>}
              <button onClick={()=>{setEditingTask(t);setTaskModalOpen(true);}} className="text-[10px] opacity-50 hover:opacity-100 ml-auto font-bold">редаг.</button>
            </div>
            <p className={`text-sm font-semibold flex items-center gap-1.5 ${t.status==='done'?'line-through':''}`}><PriorityDot priority={t.priority}/>{t.title}</p>
            <p className="text-[10px] opacity-60 font-bold mt-0.5">{t.project}</p>
            {t.subtasks&&t.subtasks.length>0&&(
              <p className="text-[10px] opacity-60 mt-1">✓ {t.subtasks.filter(s=>s.done).length}/{t.subtasks.length}</p>
            )}
          </div>
        ))}
        {projected.map(p => <ProjectedRow key={p.source.id} p={p}/>)}
        <button onClick={()=>selectDay(day)}
          className="w-full p-3 rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-700 text-slate-400 hover:border-indigo-400 hover:text-indigo-600 transition-all text-sm font-semibold flex items-center justify-center gap-2">
          <Plus className="w-4 h-4"/> Додати задачу
        </button>
      </div>
    </div>
  );
}

export function TimelineView({ day, onPrev, onNext }: { day: Date; onPrev: ()=>void; onNext: ()=>void }) {
  const { getTasksForDay } = useTaskStore();
  const { setTaskModalOpen, setEditingTask, setSelectedDate } = useAppStore();
  const byStatus = useAppStore(s => s.taskColorMode) === 'status';

  const selectDay = (d: Date) => { setSelectedDate(d); setEditingTask(null); setTaskModalOpen(true); };

  const hours = Array.from({ length: TL_HOURS }, (_, i) => i + TL_START);
  const isToday = isSameDay(day, TODAY);
  const allTasks = getTasksForDay(day);
  const timeless = allTasks.filter(t => !t.someday && !t.time);
  const timed = allTasks.filter(t => !t.someday && !!t.time);

  const now = new Date();
  const nowTop = (now.getHours() - TL_START) * HOUR_PX + (now.getMinutes() / 60) * HOUR_PX;
  const showNow = isToday && now.getHours() >= TL_START && now.getHours() <= TL_END;

  const timeToTop = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return (h - TL_START) * HOUR_PX + (m / 60) * HOUR_PX;
  };

  // Sort and assign dynamic multi-column layout to avoid timed task visual overlap
  const validTimed = timed
    .filter(t => { const h = parseInt((t.time||'').split(':')[0], 10); return !isNaN(h) && h >= TL_START && h <= TL_END; })
    .sort((a, b) => timeToTop(a.time!) - timeToTop(b.time!));
  const colEnds: number[] = [];
  const preLayout = validTimed.map(t => {
    const top = timeToTop(t.time!);
    let col = colEnds.findIndex(end => end <= top);
    if (col === -1) { col = colEnds.length; colEnds.push(top + 44); }
    else colEnds[col] = top + 44;
    return { t, top, col };
  });
  const timedLayout = preLayout.map(entry => {
    const bottom = entry.top + 44;
    const concurrent = preLayout.filter(o => o.top < bottom && (o.top + 44) > entry.top);
    const totalCols = Math.max(...concurrent.map(o => o.col)) + 1;
    return { ...entry, totalCols };
  });

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Day navigation header */}
      <div className="shrink-0 border-b-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
        <div className="flex items-center justify-between px-4 py-3">
          <button onClick={onPrev} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"><ChevronLeft className="w-4 h-4"/></button>
          <div className="text-center">
            <p className={`text-sm font-black capitalize ${isToday ? 'text-indigo-600' : 'text-slate-800 dark:text-white'}`}>
              {format(day, 'EEEE', { locale: uk })}
            </p>
            <p className="text-xs text-slate-400">{format(day, 'd MMMM yyyy', { locale: uk })}</p>
          </div>
          <button onClick={onNext} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"><ChevronRight className="w-4 h-4"/></button>
        </div>
      </div>

      {/* Mobile: simple sorted list — no grid, just time + title + project */}
      <div className="sm:hidden flex-1 overflow-y-auto pb-20">
        <button onClick={() => selectDay(day)}
          className="flex items-center gap-1.5 text-xs font-bold text-slate-400 hover:text-indigo-600 transition-colors px-4 py-2.5 border-b border-slate-100 dark:border-slate-700 w-full">
          <Plus className="w-3.5 h-3.5"/> Додати задачу
        </button>
        {timeless.length > 0 && (
          <div className="border-b-2 border-slate-300 dark:border-slate-600 bg-slate-100/90 dark:bg-slate-900/50 px-4 py-2.5">
            <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest mb-2">Без часу</p>
            {timeless.map(t => (
              <div key={t.id} onClick={() => { setEditingTask(t); setTaskModalOpen(true); }}
                className="flex items-center gap-3 py-2.5 border-b border-slate-200 dark:border-slate-700 last:border-0 cursor-pointer">
                <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${COLOR_DOT[t.tagColor]||'bg-slate-400'}`}/>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold text-slate-800 dark:text-white line-clamp-2"><PriorityDot priority={t.priority} className="mr-1.5 align-middle"/>{t.title}</p>
                  <p className="text-xs text-slate-400">{t.project}</p>
                </div>
              </div>
            ))}
          </div>
        )}
        {validTimed.length > 0 && (
          <div className="px-4 pt-2">
            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-2">З часом</p>
            {validTimed.map(t => {
              const isDone = t.status === 'done';
              return (
                <div key={t.id} onClick={() => { setEditingTask(t); setTaskModalOpen(true); }}
                  className={`flex items-start gap-3 py-2.5 border-b border-slate-100 dark:border-slate-700 cursor-pointer ${isDone ? 'opacity-50' : ''}`}>
                  <span className="text-xs font-bold text-slate-400 w-10 shrink-0 pt-0.5 tabular-nums">{t.time}</span>
                  <div className={`w-2.5 h-2.5 rounded-full shrink-0 mt-1 ${COLOR_DOT[t.tagColor]||'bg-slate-400'}`}/>
                  <div className="flex-1 min-w-0">
                    <p className={`text-[13px] font-semibold line-clamp-2 ${isDone ? 'line-through text-slate-400' : 'text-slate-800 dark:text-white'}`}><PriorityDot priority={t.priority} className="mr-1.5 align-middle"/>{t.title}</p>
                    <p className="text-xs text-slate-400">{t.project}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {validTimed.length === 0 && timeless.length === 0 && (
          <div className="text-center py-16">
            <p className="text-sm font-bold text-slate-400 dark:text-slate-500">Немає задач на цей день</p>
            <button onClick={() => selectDay(day)} className="mt-3 text-xs font-bold text-indigo-600 hover:underline">Додати задачу</button>
          </div>
        )}
      </div>

      {/* Desktop: "Без часу" strip + timeline grid */}
      {timeless.length > 0 && (
        <div className="hidden sm:block shrink-0 border-b-2 border-slate-300 dark:border-slate-600 bg-slate-100/90 dark:bg-slate-900/50 px-4 py-2.5">
          <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">Без часу</p>
          <div className="flex flex-wrap gap-1">
            {timeless.map(t => (
              <div key={t.id}
                onClick={() => { setEditingTask(t); setTaskModalOpen(true); }}
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer border-l-[3px] inline-flex items-center gap-1 ${t.status === 'in_progress' ? IP_TL : byStatus ? (isDoneTL(t) ? DONE_TL : PLANNED_TL) : (TL_COLORS[t.tagColor] || TL_COLORS.slate)}`}>
                {t.status === 'in_progress' && <InProgressIcon className="w-3 h-3"/>}<PriorityDot priority={t.priority} size="xs"/>{t.title}
                {t.subtasks && t.subtasks.length > 0 && (
                  <span className="opacity-60 tabular-nums">· {t.subtasks.filter(s => s.done).length}/{t.subtasks.length}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="hidden sm:block shrink-0 px-4 py-2 border-b border-slate-100 dark:border-slate-700">
        <button onClick={() => selectDay(day)}
          className="flex items-center gap-1.5 text-xs font-bold text-slate-400 hover:text-indigo-600 transition-colors">
          <Plus className="w-3.5 h-3.5"/> Додати задачу
        </button>
      </div>
      <div className="hidden sm:block flex-1 overflow-y-auto">
        <div className="flex" style={{height:`${TL_HOURS * HOUR_PX}px`}}>
          <div className="w-14 shrink-0 relative select-none">
            {hours.map(h => (
              <div key={h} className="absolute right-0 w-full flex justify-end pr-2"
                style={{top:`${(h - TL_START) * HOUR_PX - 7}px`}}>
                <span className="text-[9px] text-slate-400 font-bold">{String(h).padStart(2,'0')}:00</span>
              </div>
            ))}
          </div>
          <div className={`flex-1 relative ${isToday ? 'bg-indigo-50/20 dark:bg-indigo-900/5' : ''}`}
            onClick={() => selectDay(day)}>
            {hours.map(h => (
              <div key={h} className="absolute w-full border-t border-slate-100 dark:border-slate-700/50"
                style={{top:`${(h - TL_START) * HOUR_PX}px`}}/>
            ))}
            {hours.map(h => (
              <div key={`half-${h}`} className="absolute w-full border-t border-dashed border-slate-50 dark:border-slate-700/20"
                style={{top:`${(h - TL_START) * HOUR_PX + HOUR_PX / 2}px`}}/>
            ))}
            {timedLayout.map(({ t, top, col, totalCols }) => {
              const colCls = byStatus ? (isDoneTL(t) ? DONE_TL : PLANNED_TL) : (TL_COLORS[t.tagColor] || TL_COLORS.slate);
              const isDone = t.status === 'done';
              const isIP = t.status === 'in_progress';
              const leftPx  = `calc(${(col / totalCols) * 100}% + 4px)`;
              const rightPx = `calc(${((totalCols - col - 1) / totalCols) * 100}% + 4px)`;
              return (
                <div key={t.id}
                  onClick={e => { e.stopPropagation(); setEditingTask(t); setTaskModalOpen(true); }}
                  className={`absolute rounded-lg border-l-[3px] px-2.5 py-1.5 cursor-pointer hover:brightness-95 transition-all shadow-sm ${isIP ? IP_TL : colCls} ${isDone ? 'opacity-50' : ''}`}
                  style={{top:`${top}px`, minHeight:'44px', zIndex:1, left:leftPx, right:rightPx}}>
                  <p className={`text-xs font-bold leading-tight flex items-center gap-1 ${isDone ? 'line-through' : ''}`}>
                    {isIP && <InProgressIcon className="w-3 h-3"/>}<PriorityDot priority={t.priority} size="xs"/>{t.title}
                  </p>
                  <p className="text-[10px] font-medium mt-0.5 flex items-center gap-1 min-w-0">
                    <span className="opacity-60">{t.time} ·</span>
                    {byStatus && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${COLOR_DOT[t.tagColor] || COLOR_DOT.slate}`}/>}
                    <span className="opacity-60 truncate">{t.project}</span>
                  </p>
                  {t.subtasks && t.subtasks.length > 0 && (
                    <div className="flex items-center gap-1 mt-1">
                      <div className="flex-1 h-1 bg-black/10 rounded-full overflow-hidden">
                        <div className="h-full bg-current opacity-60 rounded-full" style={{width:`${Math.round((t.subtasks.filter(s=>s.done).length/t.subtasks.length)*100)}%`}}/>
                      </div>
                      <span className="text-[8px] opacity-60 font-bold shrink-0">{t.subtasks.filter(s=>s.done).length}/{t.subtasks.length}</span>
                    </div>
                  )}
                </div>
              );
            })}
            {showNow && (
              <div className="absolute w-full flex items-center pointer-events-none z-20" style={{top:`${nowTop}px`}}>
                <div className="w-2.5 h-2.5 rounded-full bg-red-500 shrink-0 -ml-1 shadow-sm"/>
                <div className="flex-1 h-[2px] bg-red-500"/>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// Month picker
function MonthPicker({ current, onSelect, onClose }: { current:Date; onSelect:(d:Date)=>void; onClose:()=>void }) {
  const [year, setYear] = useState(current.getFullYear());
  const months = ['Січень','Лютий','Березень','Квітень','Травень','Червень','Липень','Серпень','Вересень','Жовтень','Листопад','Грудень'];
  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-900/40" onClick={onClose}>
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 p-4 w-72" onClick={e=>e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <button onClick={()=>setYear(y=>y-1)} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"><ChevronLeft className="w-4 h-4"/></button>
          <span className="font-black text-slate-800 dark:text-white">{year}</span>
          <button onClick={()=>setYear(y=>y+1)} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"><ChevronRight className="w-4 h-4"/></button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {months.map((m,i)=>(
            <button key={i} onClick={()=>{onSelect(new Date(year,i,1));onClose();}}
              className={`py-2 rounded-lg text-xs font-bold transition-colors ${current.getMonth()===i&&current.getFullYear()===year?'bg-indigo-600 text-white':'hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'}`}>
              {m}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CalendarView() {
  const [currentDate, setCurrentDate] = useState(new Date(TODAY.getFullYear(), TODAY.getMonth(), 1));
  const [viewMode, setViewMode] = useState<'month'|'week'|'timeline'|'day'>('month');
  const [dayDate, setDayDate] = useState(TODAY);
  const [importOpen, setImportOpen] = useState(false);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [weekOrder, setWeekOrder] = useState<Record<number, string[]>>({});
  const [monthDayOrder, setMonthDayOrder] = useState<Record<number, string[]>>({});
  const [dragOverInfo, setDragOverInfo] = useState<{dayTs: number; taskId: string} | null>(null);
  const [selectedCal, setSelectedCal] = useState<{taskId: string; task: Task; x: number; y: number; yBottom: number} | null>(null);

  const { getTasksForDay, moveTask, activeProjectFilter } = useTaskStore();
  const { setTaskModalOpen, setEditingTask, setSelectedDate, clipboardTaskId, clipboardMode, clearClipboard } = useAppStore();
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const { moveTaskToDate: storeMove, copyTaskToDate: storeCopy } = useTaskStore();

  const weekStart = startOfWeek(currentDate,{weekStartsOn:1});
  const weekDays = Array.from({length:7}).map((_,i)=>addDays(weekStart,i));
  const monthDays = eachDayOfInterval({start:startOfWeek(startOfMonth(currentDate),{weekStartsOn:1}),end:endOfWeek(endOfMonth(currentDate),{weekStartsOn:1})});

  const rangeStart = viewMode === 'week' ? weekDays[0] : monthDays[0];
  const rangeEnd = viewMode === 'week' ? weekDays[6] : monthDays[monthDays.length - 1];
  const projections = useProjections(rangeStart, rangeEnd);
  const projectedFor = (day: Date) => projections.get(projectionKey(day)) ?? [];

  const weekRowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (viewMode === 'month') { setTimeout(() => weekRowRef.current?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }), 100); }
  }, [viewMode, currentDate]);
  useEffect(() => { setSelectedCal(null); }, [viewMode]);

  const getMonthDayTasks = (day: Date): Task[] => {
    const base = getTasksForDay(day);
    const order = monthDayOrder[day.getTime()];
    if (!order || order.length === 0) return base;
    const map = new Map(base.map(t => [t.id, t]));
    const ordered = order.map(id => map.get(id)).filter(Boolean) as Task[];
    const inOrder = new Set(order);
    base.forEach(t => { if (!inOrder.has(t.id)) ordered.push(t); });
    return ordered;
  };

  const handleMonthTaskDrop = (e: React.DragEvent, targetDay: Date, targetTaskId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const draggedId = e.dataTransfer.getData('taskId');
    const srcDayTs = Number(e.dataTransfer.getData('srcDay'));
    if (!draggedId || draggedId === targetTaskId) { setDragOverInfo(null); return; }
    const targetTs = targetDay.getTime();
    if (srcDayTs === targetTs) {
      const ids = getMonthDayTasks(targetDay).map(t => t.id);
      const srcIdx = ids.indexOf(draggedId);
      const dstIdx = ids.indexOf(targetTaskId);
      if (srcIdx === -1 || dstIdx === -1) { setDragOverInfo(null); return; }
      const next = [...ids];
      next.splice(srcIdx, 1);
      next.splice(dstIdx, 0, draggedId);
      setMonthDayOrder(prev => ({ ...prev, [targetTs]: next }));
    } else {
      storeMove(draggedId, targetDay);
      setMonthDayOrder(prev => {
        const srcOrder = (prev[srcDayTs] || getTasksForDay(new Date(srcDayTs)).map(t => t.id)).filter(id => id !== draggedId);
        const dstOrder = (prev[targetTs] ? prev[targetTs].filter(id => id !== draggedId) : getTasksForDay(targetDay).map(t => t.id).filter(id => id !== draggedId));
        const dstIdx = dstOrder.indexOf(targetTaskId);
        dstOrder.splice(dstIdx >= 0 ? dstIdx : dstOrder.length, 0, draggedId);
        return { ...prev, [srcDayTs]: srcOrder, [targetTs]: dstOrder };
      });
    }
    setDragOverInfo(null);
  };

  const handleDrop = (e:React.DragEvent, day:Date) => { e.preventDefault(); const id=e.dataTransfer.getData('taskId'); if(id) storeMove(id,day); setDragOverInfo(null); };
  const handleDayPaste = (day:Date) => { if(clipboardTaskId){clipboardMode==='copy'?storeCopy(clipboardTaskId,day):storeMove(clipboardTaskId,day);clearClipboard();} };
  const selectDay = (day:Date) => {
    const key = day.toISOString().slice(0,10);
    if(clipboardTaskId){ handleDayPaste(day); return; }
    setSelectedDay(prev => prev === key ? null : key);
    setSelectedDate(day);
  };
  const openNewForDay = (day:Date) => { setSelectedDate(day); setEditingTask(null); setTaskModalOpen(true); };

  const prevLabel = viewMode==='month'
    ? format(currentDate,'LLLL yyyy',{locale:uk})
    : (viewMode==='day' || viewMode==='timeline')
    ? format(dayDate,'d MMMM',{locale:uk})
    : `${format(weekStart,'d MMM',{locale:uk})} – ${format(addDays(weekStart,6),'d MMM',{locale:uk})}`;

  const prev = () => {
    if(viewMode==='month') setCurrentDate(d=>addMonths(d,-1));
    else if(viewMode==='day' || viewMode==='timeline') setDayDate(d=>addDays(d,-1));
    else setCurrentDate(d=>addDays(d,-7));
  };
  const next = () => {
    if(viewMode==='month') setCurrentDate(d=>addMonths(d,1));
    else if(viewMode==='day' || viewMode==='timeline') setDayDate(d=>addDays(d,1));
    else setCurrentDate(d=>addDays(d,7));
  };

  // Popup position — calculated before return to keep JSX clean
  const calPopupStyle = selectedCal ? (() => {
    const menuH = 38, menuW = 260, margin = 8;
    const tabBarH = window.innerWidth < 1024 ? 64 : 0;
    const safeBottom = window.innerHeight - tabBarH - margin;
    const rawTop = selectedCal.y - menuH > margin ? selectedCal.y - menuH : selectedCal.yBottom + 4;
    return {
      top: Math.max(margin, Math.min(rawTop, safeBottom - menuH)),
      left: Math.min(selectedCal.x, window.innerWidth - menuW - margin),
    };
  })() : null;

  if (viewMode==='day') return (
    <div className="flex flex-col h-full bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
      <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between bg-slate-50 dark:bg-slate-900/50 shrink-0">
        <div className="flex bg-slate-100 dark:bg-slate-700 p-0.5 rounded-lg">
          {(['month','week','timeline','day'] as const).map(m=>(
            <button key={m} onClick={()=>setViewMode(m)} className={`px-1.5 sm:px-2 py-1 text-[10px] font-bold rounded-md transition-all ${viewMode===m?'bg-white dark:bg-slate-900 text-indigo-600 shadow-sm':'text-slate-500'}`}>
              <span className="sm:hidden">{m==='month'?'М':m==='week'?'Т':m==='timeline'?'⏱':'Д'}</span>
              <span className="hidden sm:inline">{m==='month'?'Місяць':m==='week'?'Тиждень':m==='timeline'?'Таймлайн':'День'}</span>
            </button>
          ))}
        </div>
        <button onClick={()=>setImportOpen(true)} className="text-[10px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-200 px-2.5 py-1.5 rounded-lg"><Upload className="w-3.5 h-3.5"/></button>
      </div>
      <Suspense fallback={null}><ImportModal isOpen={importOpen} onClose={()=>setImportOpen(false)}/></Suspense>
      <DayView day={dayDate} onPrev={prev} onNext={next}/>
    </div>
  );

  return (
    <div className="flex flex-col h-full bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden" onClick={() => setSelectedCal(null)}>
      {/* Selected task mini-menu */}
      {selectedCal && calPopupStyle && (
        <div className="fixed z-[200] bg-white dark:bg-slate-800 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 flex items-stretch overflow-hidden"
          style={calPopupStyle}
          onClick={e => e.stopPropagation()}>
          <button onClick={() => { moveTask(selectedCal.taskId, selectedCal.task.status === 'done' ? 'todo' : 'done'); setSelectedCal(null); }}
            className="px-3 py-1.5 text-[11px] font-bold text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors whitespace-nowrap">
            ✓ {selectedCal.task.status === 'done' ? 'Скасувати' : 'Виконано'}
          </button>
          <div className="w-px bg-slate-200 dark:bg-slate-700"/>
          <button onClick={() => { setEditingTask(selectedCal.task); setTaskModalOpen(true); setSelectedCal(null); }}
            className="px-3 py-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap">
            ✏️ Редагувати
          </button>
          <div className="w-px bg-slate-200 dark:bg-slate-700"/>
          <button onClick={() => setSelectedCal(null)}
            className="px-2.5 py-1.5 text-[11px] font-bold text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors">
            ✕
          </button>
        </div>
      )}
      {/* Header */}
      <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-900/50 shrink-0">
        <div className="flex items-center gap-1.5">
          <button onClick={prev} className="p-1.5 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"><ChevronLeft className="w-4 h-4"/></button>
          <button onClick={()=>setMonthPickerOpen(true)} className="text-sm font-bold text-slate-700 dark:text-white hover:text-indigo-600 px-1 capitalize min-w-[100px] text-center">
            {prevLabel}
          </button>
          <button onClick={next} className="p-1.5 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"><ChevronRight className="w-4 h-4"/></button>
        </div>
        <div className="flex items-center gap-1.5">
          {activeProjectFilter&&<span className="text-[10px] font-bold bg-indigo-100 text-indigo-700 px-2 py-1 rounded-lg hidden sm:block"># {activeProjectFilter}</span>}
          <div className="flex bg-slate-100 dark:bg-slate-700 p-0.5 rounded-lg">
            {(['month','week','timeline','day'] as const).map(m=>(
              <button key={m} onClick={()=>{ setViewMode(m); if(m==='day'||m==='timeline') setDayDate(TODAY); if(m==='week') setCurrentDate(TODAY); }}
                className={`px-1.5 sm:px-2 py-1 text-[10px] font-bold rounded-md transition-all ${viewMode===m?'bg-white dark:bg-slate-900 text-indigo-600 shadow-sm':'text-slate-500'}`}>
                <span className="sm:hidden">{m==='month'?'М':m==='week'?'Т':m==='timeline'?'⏱':'Д'}</span>
                <span className="hidden sm:inline">{m==='month'?'Місяць':m==='week'?'Тиждень':m==='timeline'?'Таймлайн':'День'}</span>
              </button>
            ))}
          </div>
          <button onClick={()=>{setSelectedDate(TODAY);setEditingTask(null);setTaskModalOpen(true);}} className="flex items-center gap-1 text-[10px] font-black text-white bg-indigo-600 hover:bg-indigo-700 px-2.5 py-1.5 rounded-lg uppercase"><Plus className="w-3 h-3"/></button>
          <button onClick={()=>setImportOpen(true)} className="text-[10px] text-indigo-600 bg-indigo-50 border border-indigo-200 p-1.5 rounded-lg"><Upload className="w-3.5 h-3.5"/></button>
          <button onClick={() => { setCurrentDate(new Date(TODAY.getFullYear(), TODAY.getMonth(), 1)); setTimeout(() => weekRowRef.current?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }), 100); }} className="hidden sm:block text-[9px] font-bold text-slate-500 bg-slate-100 dark:bg-slate-700 px-2 py-1.5 rounded-lg uppercase">Сьогодні</button>
        </div>
      </div>

      {monthPickerOpen&&<MonthPicker current={currentDate} onSelect={setCurrentDate} onClose={()=>setMonthPickerOpen(false)}/>}
      <Suspense fallback={null}><ImportModal isOpen={importOpen} onClose={()=>setImportOpen(false)}/></Suspense>

      {viewMode==='timeline' ? (
        <div className="flex-1 overflow-hidden">
          <TimelineView day={dayDate} onPrev={prev} onNext={next}/>
        </div>
      ) : viewMode==='week' ? (
        // WEEK — horizontal scroll on mobile, 120px min per column, DnD for reordering
        (() => {
          const getWeekColTasks = (day: Date): Task[] => {
            const base = getTasksForDay(day);
            const order = weekOrder[day.getTime()];
            if (!order) return base;
            const map = new Map(base.map(t => [t.id, t]));
            const ordered = order.map(id => map.get(id)).filter(Boolean) as Task[];
            const inOrder = new Set(order);
            base.forEach(t => { if (!inOrder.has(t.id)) ordered.push(t); });
            return ordered;
          };
          const onWeekDragEnd = (result: DropResult) => {
            if (!result.destination) return;
            const srcTs = Number(result.source.droppableId);
            const dstTs = Number(result.destination.droppableId);
            if (srcTs === dstTs && result.source.index === result.destination.index) return;
            if (srcTs !== dstTs) {
              storeMove(result.draggableId, new Date(dstTs));
              setWeekOrder(prev => {
                const srcOrder = (prev[srcTs] || getWeekColTasks(new Date(srcTs)).map(t => t.id)).filter(id => id !== result.draggableId);
                const dstOrder = [...(prev[dstTs] || getWeekColTasks(new Date(dstTs)).map(t => t.id)).filter(id => id !== result.draggableId)];
                dstOrder.splice(result.destination!.index, 0, result.draggableId);
                return { ...prev, [srcTs]: srcOrder, [dstTs]: dstOrder };
              });
            } else {
              const current = getWeekColTasks(new Date(srcTs)).map(t => t.id);
              const next = [...current];
              const [removed] = next.splice(result.source.index, 1);
              next.splice(result.destination.index, 0, removed);
              setWeekOrder(prev => ({ ...prev, [srcTs]: next }));
            }
          };
          return (
            <DragDropContext onDragEnd={onWeekDragEnd}>
              {/* Mobile: vertical day list — each day is a collapsible section */}
              <div className="sm:hidden flex-1 overflow-auto pb-20">
                {weekDays.map((day, i) => {
                  const isToday = isSameDay(day, TODAY);
                  const dayTasks = getWeekColTasks(day);
                  return (
                    <div key={i} className={`border-b border-slate-200 dark:border-slate-700 ${isToday ? 'bg-indigo-50/40 dark:bg-indigo-900/10' : ''}`}>
                      <div className="px-3 py-2.5 flex items-center gap-2 cursor-pointer" onClick={() => selectDay(day)}>
                        <span className={`text-sm font-black capitalize ${isToday ? 'text-indigo-600' : 'text-slate-700 dark:text-white'}`}>
                          {format(day, 'EEEE', {locale: uk})}
                        </span>
                        <span className={`text-xl font-black ${isToday ? 'text-indigo-600' : 'text-slate-400 dark:text-slate-500'}`}>{format(day, 'd')}</span>
                        {dayTasks.length > 0 && <span className="text-xs text-slate-400 ml-auto">{dayTasks.length} завд.</span>}
                      </div>
                      <div className="px-2 pb-2">
                        {dayTasks.map(t => <WeekTaskCard key={t.id} task={t}/>)}
                        {projectedFor(day).map(p => <ProjectedRow key={p.source.id} p={p}/>)}
                        {dayTasks.length === 0 && projectedFor(day).length === 0 && <p className="px-2 pb-1 text-xs text-slate-300 dark:text-slate-600">Немає задач</p>}
                      </div>
                    </div>
                  );
                })}
              </div>
              {/* Desktop: 7-column drag-and-drop grid */}
              <div className="hidden sm:block flex-1 overflow-auto">
                <div className="grid" style={{gridTemplateColumns:'repeat(7, minmax(100px, 1fr))'}}>
                  {weekDays.map((day, i) => {
                    const isToday = isSameDay(day, TODAY);
                    const dayTasks = getWeekColTasks(day);
                    return (
                      <div key={i}
                        className={`border-r border-b border-slate-200 dark:border-slate-700 ${isToday?'bg-indigo-50/50 dark:bg-indigo-900/10':''}`}
                        onDragOver={e=>e.preventDefault()} onDrop={e=>handleDrop(e,day)}>
                        <div className="p-2 cursor-pointer" onClick={() => selectDay(day)}>
                          <p className={`text-xs font-black capitalize ${isToday?'text-indigo-600':'text-slate-500 dark:text-slate-400'}`}>{format(day,'EEEE',{locale:uk})}</p>
                          <p className={`text-lg font-black ${isToday?'text-indigo-600':'text-slate-800 dark:text-white'}`}>{format(day,'d')}</p>
                          {dayTasks.length>0&&<p className="text-[9px] text-slate-400">{dayTasks.length} завд.</p>}
                        </div>
                        <Droppable droppableId={String(day.getTime())}>
                          {(provided, snapshot) => (
                            <div ref={provided.innerRef} {...provided.droppableProps}
                              className={`px-2 pb-2 min-h-[20px] ${snapshot.isDraggingOver?'bg-indigo-50/50 dark:bg-indigo-900/10':''}`}>
                              {dayTasks.map((t, idx) => (
                                <Draggable key={t.id} draggableId={t.id} index={idx}>
                                  {(prov, snap) => (
                                    <div ref={prov.innerRef} {...prov.draggableProps} {...prov.dragHandleProps}
                                      className={snap.isDragging?'opacity-80 shadow-md':''}
                                      onClick={e => e.stopPropagation()}>
                                      <WeekTaskCard task={t}/>
                                    </div>
                                  )}
                                </Draggable>
                              ))}
                              {provided.placeholder}
                            </div>
                          )}
                        </Droppable>
                        {projectedFor(day).length > 0 && (
                          <div className="px-2 pb-2">{projectedFor(day).map(p => <ProjectedRow key={p.source.id} p={p}/>)}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </DragDropContext>
          );
        })()
      ) : (
        // MONTH — weekdays 2fr, weekends 1fr
        <div className="flex-1 overflow-auto">
          <div className="grid w-full pb-20 lg:pb-4" style={{gridTemplateColumns:'repeat(5, 2fr) 1fr 1fr'}}>
            {(['Пн','Вт','Ср','Чт','Пт','Сб','Нд'] as const).map((l,i)=>{
              const isWknd = i >= 5;
              return (
                <div key={l} className={`text-center font-bold uppercase tracking-widest border-b border-r border-slate-200 dark:border-slate-700
                  ${isWknd
                    ? 'p-1 text-[8px] text-slate-400 bg-slate-100/70 dark:bg-slate-900/50'
                    : 'p-1.5 text-[9px] text-slate-500 bg-slate-50 dark:bg-slate-900/30'
                  }`}>{l}</div>
              );
            })}
            {monthDays.map((day,i)=>{
              const dayTs = day.getTime();
              const dayTasks = getMonthDayTasks(day);
              const isToday=isSameDay(day,TODAY), isCurMonth=isSameMonth(day,currentDate);
              const isWknd = day.getDay()===0||day.getDay()===6;
              const isScrollAnchor = isSameDay(day, TODAY);
              return (
                <div key={i} ref={isScrollAnchor ? weekRowRef : undefined}
                  onDragOver={e=>e.preventDefault()} onDrop={e=>handleDrop(e,day)}
                  onClick={()=>{ setSelectedCal(null); selectDay(day); }}
                  className={`border-b border-r border-slate-200 dark:border-slate-700 flex flex-col cursor-pointer group transition-colors
                    ${isWknd
                      ? 'p-1 min-h-[52px] sm:min-h-[60px] bg-slate-50/80 dark:bg-slate-900/20 hover:bg-slate-100/80 dark:hover:bg-slate-800/20'
                      : 'p-1.5 min-h-[72px] sm:min-h-[80px] hover:bg-slate-50/50 dark:hover:bg-slate-800/30'
                    }
                    ${!isCurMonth?'opacity-40':''}
                    ${isToday?'ring-2 ring-inset ring-indigo-500':''}
                    ${selectedDay===day.toISOString().slice(0,10)?'ring-2 ring-inset ring-blue-400 bg-blue-50/30 dark:bg-blue-900/10':''}`}>
                  <div className="flex justify-between items-center mb-0.5">
                    <span className={`font-bold flex items-center justify-center rounded-full
                      ${isWknd ? 'text-[10px] w-4 h-4' : 'text-xs w-5 h-5'}
                      ${isToday?'bg-indigo-600 text-white':isCurMonth?'text-slate-500 dark:text-slate-300':'text-slate-300'}`}>
                      {format(day,'d')}
                    </span>
                    <div className="flex items-center gap-1">
                      {dayTasks.length>0&&<span className={`font-black text-slate-400 ${isWknd?'text-[7px]':'text-[9px]'}`}>{dayTasks.length}</span>}
                      {selectedDay===day.toISOString().slice(0,10)&&(
                        <button onClick={e=>{e.stopPropagation();openNewForDay(day);}} title="Додати задачу"
                          className="w-4 h-4 bg-blue-500 hover:bg-blue-600 text-white rounded-full flex items-center justify-center text-[10px] font-bold">+</button>
                      )}
                      {selectedDay===day.toISOString().slice(0,10)&&clipboardTaskId&&(
                        <button onClick={e=>{e.stopPropagation();handleDayPaste(day);setSelectedDay(null);}} title="Вставити задачу"
                          className="w-4 h-4 bg-indigo-500 hover:bg-indigo-600 text-white rounded-full flex items-center justify-center text-[10px] font-bold">📋</button>
                      )}
                    </div>
                  </div>
                  <div className="flex-1 overflow-hidden flex flex-wrap gap-0.5 sm:block sm:space-y-px">
                    {dayTasks.map(t=>(
                      <div key={t.id}
                        onDragOver={e=>{ e.preventDefault(); e.stopPropagation(); setDragOverInfo({dayTs, taskId: t.id}); }}
                        onDragLeave={e=>e.stopPropagation()}
                        onDrop={e=>handleMonthTaskDrop(e, day, t.id)}
                        onClick={e=>e.stopPropagation()}>
                        {dragOverInfo?.dayTs===dayTs && dragOverInfo.taskId===t.id && (
                          <div className="hidden sm:block h-0.5 bg-indigo-500 rounded-full"/>
                        )}
                        <MonthTaskDot task={t} dayTs={dayTs}
                          isSelected={selectedCal?.taskId===t.id}
                          onSelect={(x,y,yBottom)=>setSelectedCal(prev => prev?.taskId===t.id ? null : {taskId:t.id, task:t, x, y, yBottom})}/>
                      </div>
                    ))}
                    {projectedFor(day).map(p => <ProjectedPill key={p.source.id} p={p}/>)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
