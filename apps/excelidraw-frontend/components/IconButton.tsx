import { ReactNode } from "react";

export function IconButton({
  icon,
  label,
  shortcut,
  onClick,
  activated = false,
  toggle = false,
}: {
  icon: ReactNode;
  /** Accessible name, also shown as the tooltip. */
  label: string;
  shortcut?: string;
  onClick: () => void;
  /** Highlighted state (only meaningful for toggle buttons such as tools). */
  activated?: boolean;
  toggle?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={toggle ? activated : undefined}
      title={shortcut ? `${label} (${shortcut})` : label}
      onClick={onClick}
      // Keep keyboard focus off the toolbar after a mouse click, so pressing
      // Space afterwards pans the canvas instead of re-triggering this button.
      onMouseDown={(e) => e.preventDefault()}
      className={`flex h-10 w-10 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        activated
          ? "bg-primary text-primary-foreground"
          : "text-foreground/80 hover:bg-accent hover:text-foreground"
      }`}
    >
      {icon}
    </button>
  );
}
