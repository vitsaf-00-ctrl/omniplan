import type { Priority } from '../store/useTaskStore';

const DOT: Record<Priority, string> = {
  high: 'bg-red-500',
  medium: 'bg-amber-400',
  low: 'bg-blue-400',
};

const LABEL: Record<Priority, string> = {
  high: 'високий',
  medium: 'середній',
  low: 'низький',
};

/**
 * Small coloured dot for a task's priority; renders nothing when no priority is set.
 * `onPill` adds a white ring so the dot stays visible on coloured calendar pills
 * (e.g. a blue "low" dot on a blue project pill).
 */
export function PriorityDot({ priority, onPill, size = 'sm', className = '' }: {
  priority?: Priority | null;
  onPill?: boolean;
  size?: 'xs' | 'sm';
  className?: string;
}) {
  if (!priority) return null;
  return (
    <span
      title={`Пріоритет: ${LABEL[priority]}`}
      aria-label={`Пріоритет: ${LABEL[priority]}`}
      className={`inline-block rounded-full shrink-0 ${size === 'xs' ? 'w-1.5 h-1.5' : 'w-2 h-2'} ${DOT[priority]} ${onPill ? 'ring-[1.5px] ring-white/95' : ''} ${className}`}
    />
  );
}
