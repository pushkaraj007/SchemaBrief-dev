interface SchemaBriefLogoProps {
  size?: number;
  className?: string;
}

/**
 * Simple, crisp geometric brand mark for SchemaBrief.
 * Represents a structured schema grid & linked data table.
 */
export function SchemaBriefLogo({ size = 28, className = '' }: SchemaBriefLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <rect
        x="1"
        y="1"
        width="26"
        height="26"
        rx="7"
        fill="var(--accent)"
      />
      <rect
        x="6"
        y="6.5"
        width="16"
        height="4"
        rx="1.5"
        fill="var(--accent-fg)"
      />
      <rect
        x="6"
        y="12.5"
        width="6.5"
        height="9"
        rx="1.5"
        fill="var(--accent-fg)"
        fillOpacity="0.88"
      />
      <rect
        x="14.5"
        y="12.5"
        width="7.5"
        height="3.5"
        rx="1.2"
        fill="var(--accent-fg)"
        fillOpacity="0.65"
      />
      <rect
        x="14.5"
        y="18"
        width="7.5"
        height="3.5"
        rx="1.2"
        fill="var(--accent-fg)"
        fillOpacity="0.95"
      />
    </svg>
  );
}
