"use client";

import { useEffect, useState } from "react";

/**
 * A bar pinned to the bottom of a phone screen that jumps to the booking or
 * enquiry form, which otherwise sits far down a long page. It steps aside
 * while the form itself is on screen, and moves the WhatsApp button up so the
 * two never overlap.
 */
export function MobileCta({
  targetId,
  label,
  hint,
}: {
  targetId: string;
  label: string;
  hint?: string;
}) {
  const [formVisible, setFormVisible] = useState(false);

  useEffect(() => {
    document.body.dataset.mobileCta = "1";
    return () => {
      delete document.body.dataset.mobileCta;
    };
  }, []);

  useEffect(() => {
    const target = document.getElementById(targetId);
    if (!target) return;
    const observer = new IntersectionObserver(
      ([entry]) => setFormVisible(entry.isIntersecting),
      { threshold: 0.15 },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [targetId]);

  return (
    <div
      className={`fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 px-4 pt-3 backdrop-blur transition-transform duration-300 lg:hidden ${
        formVisible ? "translate-y-full" : "translate-y-0"
      }`}
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      <div className="flex items-center justify-between gap-3">
        {hint && <p className="min-w-0 truncate text-sm text-ink-muted">{hint}</p>}
        <a href={`#${targetId}`} className="btn btn-primary btn-sm shrink-0">
          {label}
        </a>
      </div>
    </div>
  );
}
