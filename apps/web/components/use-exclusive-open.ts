"use client";

import { useCallback, useEffect, useId, useState } from "react";

const EVENT = "witness:menu-open";

type MenuOpenDetail = { group: string; id: string };

/**
 * Open state for a dropdown that closes the other dropdowns of its group when it opens: the
 * header's menus are one group, the panels inside Settings another.
 */
export function useExclusiveOpen(group: string) {
  const id = useId();
  const [open, setOpenState] = useState(false);

  useEffect(() => {
    function onOpen(event: Event) {
      const detail = (event as CustomEvent<MenuOpenDetail>).detail;
      if (detail.group === group && detail.id !== id) {
        setOpenState(false);
      }
    }
    window.addEventListener(EVENT, onOpen);
    return () => window.removeEventListener(EVENT, onOpen);
  }, [group, id]);

  const setOpen = useCallback(
    (next: boolean | ((current: boolean) => boolean)) => {
      setOpenState((current) => {
        const value = typeof next === "function" ? next(current) : next;
        if (value && !current) {
          // Tell the others after this update, not during it.
          queueMicrotask(() =>
            window.dispatchEvent(new CustomEvent<MenuOpenDetail>(EVENT, { detail: { group, id } })),
          );
        }
        return value;
      });
    },
    [group, id],
  );

  return [open, setOpen] as const;
}
