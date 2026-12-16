function selectForManualCopy(field: HTMLTextAreaElement) {
  field.focus();
  field.select();
  field.setSelectionRange(0, field.value.length);
}

export async function copyPixCode(code: string, fallbackField: HTMLTextAreaElement | null) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(code);
      return true;
    }
  } catch {
    // Continue to the legacy browser copy command and manual selection.
  }

  if (!fallbackField) return false;
  selectForManualCopy(fallbackField);

  try {
    if (document.execCommand("copy")) return true;
  } catch {
    // Some mobile browsers block execCommand; leave the complete code selected.
  }

  selectForManualCopy(fallbackField);
  return false;
}
