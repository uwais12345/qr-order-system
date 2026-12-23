// Saved plan text may contain list markers from the admin editor.
export function formatPublicPlanText(value: string): string {
  return value.trim().replace(/^(?:(?:\d+[.)]|[•✓✔])\s+)+/, '').trim();
}
