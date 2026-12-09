"use client";

import { useEffect, useRef } from "react";

/** Copies each column heading onto the cells beneath it, for the phone layout. */
export function StackedTable({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;

    const label = () => {
      const heads = [...root.querySelectorAll("thead th")].map(
        (th) => th.textContent?.trim() ?? "",
      );
      for (const row of root.querySelectorAll("tbody tr")) {
        let col = 0;
        for (const cell of row.children) {
          const span = Number((cell as HTMLTableCellElement).colSpan) || 1;
          cell.setAttribute("data-label", span > 1 ? "" : (heads[col] ?? ""));
          col += span;
        }
      }
    };

    label();
    // Rows change when a list is filtered or re-rendered in place.
    const observer = new MutationObserver(label);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className="stack-table overflow-x-auto">
      {children}
    </div>
  );
}
