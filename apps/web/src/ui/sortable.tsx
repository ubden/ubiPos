import { type Announcements, closestCenter, DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import clsx from 'clsx';
import { GripVertical } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

/** Ekran okuyucu için sürükleme duyuruları. `place` sıra numarası verir. */
export function useSortSpeech(nameOf: (id: string) => string, place: (id: string) => number): { announcements: Announcements; screenReaderInstructions: { draggable: string } } {
  const { t } = useTranslation();
  const say = (key: string, id: unknown, over?: { id: unknown } | null) => t(`common:sort.${key}`, { name: nameOf(String(id)), n: over ? place(String(over.id)) + 1 : 0 });
  return {
    screenReaderInstructions: { draggable: t('common:sort.hint') },
    announcements: {
      onDragStart: ({ active }) => say('picked', active.id),
      onDragOver: ({ active, over }) => (over ? say('over', active.id, over) : undefined),
      onDragEnd: ({ active, over }) => say(over ? 'dropped' : 'cancelled', active.id, over),
      onDragCancel: ({ active }) => say('cancelled', active.id),
    },
  };
}

/**
 * Tutamacından sürüklenerek sıralanan liste; klavyeyle de çalışır.
 * dnd-kit yalnız kullanan ekrana insin diye ui/index.ts içinde değildir.
 */
export function SortableList<T extends { id: string }>({ items, nameOf, onSort, children, className, disabled }: { items: T[]; nameOf: (item: T) => string; onSort: (items: T[]) => void; children: (item: T, handle: ReactNode) => ReactNode; className?: string; disabled?: boolean }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const ids = useMemo(() => items.map((i) => i.id), [items]);
  const speech = useSortSpeech((id) => { const x = items.find((i) => i.id === id); return x ? nameOf(x) : ''; }, (id) => ids.indexOf(id));
  const drop = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) onSort(arrayMove(items, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
  };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} accessibility={speech} modifiers={[({ transform }) => ({ ...transform, x: 0 })]} onDragEnd={drop}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy} disabled={!!disabled}>
        <ul className={className}>{items.map((i) => <Row key={i.id} id={i.id} name={nameOf(i)} disabled={!!disabled}>{(handle) => children(i, handle)}</Row>)}</ul>
      </SortableContext>
    </DndContext>
  );
}
function Row({ id, name, disabled, children }: { id: string; name: string; disabled: boolean; children: (handle: ReactNode) => ReactNode }) {
  const { t } = useTranslation();
  const s = useSortable({ id });
  const handle = disabled ? null : (
    <button type="button" ref={s.setActivatorNodeRef} {...s.attributes} {...s.listeners} aria-label={t('common:sort.handle', { name })} className="-ml-1.5 grid h-11 w-8 shrink-0 cursor-grab touch-none place-items-center rounded-ctl text-muted hover:bg-sunk active:cursor-grabbing">
      <GripVertical aria-hidden className="size-5" />
    </button>
  );
  return <li ref={s.setNodeRef} style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }} className={clsx(s.isDragging && 'relative z-10 bg-card shadow-pop')}>{children(handle)}</li>;
}
