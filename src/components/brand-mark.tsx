export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M14 2.5 17.2 10.8 25.5 14l-8.3 3.2L14 25.5l-3.2-8.3L2.5 14l8.3-3.2L14 2.5Z" fill="currentColor" />
      <circle cx="14" cy="14" r="3.1" fill="#FFC94A" />
    </svg>
  );
}
