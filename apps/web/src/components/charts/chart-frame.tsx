"use client";

import type { ReactNode } from "react";

/** A bounded plotting surface; animation never changes layout or hit testing. */
export function ChartFrame({
  children,
  height,
  label,
}: {
  children: ReactNode;
  height: number | `${number}%`;
  /** Short summary for screen readers; no amounts in privacy mode. */
  label?: string;
}) {
  return (
    <div
      className="journal-chart-frame"
      style={{ height }}
      role={label ? "group" : undefined}
      aria-label={label}
    >
      {children}
    </div>
  );
}
