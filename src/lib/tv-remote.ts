export type TvRemoteKeyEvent = Pick<KeyboardEvent, "key" | "keyCode" | "which">;

const ARROW_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

export const TV_VERTICAL_REPEAT_INITIAL_DELAY_MS = 300;
export const TV_VERTICAL_REPEAT_MAX_DURATION_MS = 12_000;

export function getTvVerticalRepeatInterval(elapsedMs: number) {
  if (elapsedMs >= 2_000) return 50;
  if (elapsedMs >= 1_000) return 80;
  return 120;
}

export function getTvRemoteKey(event: TvRemoteKeyEvent) {
  if (ARROW_KEYS.has(event.key)) {
    return event.key;
  }

  if (["Enter", "NumpadEnter", "Accept", "Select", "OK", "Ok"].includes(event.key)) {
    return "Enter";
  }

  if (["Back", "BrowserBack", "GoBack", "Escape", "Backspace"].includes(event.key)) {
    return "Back";
  }

  const keyCode = event.keyCode || event.which;
  switch (keyCode) {
    case 13:
    case 23:
    case 66:
      return "Enter";
    case 37:
      return "ArrowLeft";
    case 38:
      return "ArrowUp";
    case 39:
      return "ArrowRight";
    case 40:
      return "ArrowDown";
    case 4:
    case 8:
    case 27:
    case 461:
    case 10009:
      return "Back";
    default:
      return event.key;
  }
}
