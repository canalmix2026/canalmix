"use client";

import {
  useCallback,
  useActionState,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { submitStreamIssueAction } from "@/app/canais/issue-actions";
import type { SubmitStreamIssueState } from "@/app/canais/issue-actions";
import {
  getTvRemoteKey,
  getTvVerticalRepeatInterval,
  TV_VERTICAL_REPEAT_INITIAL_DELAY_MS,
  TV_VERTICAL_REPEAT_MAX_DURATION_MS,
} from "@/lib/tv-remote";

const initialState: SubmitStreamIssueState = { success: false, message: "" };
type TvVerticalDirection = "ArrowUp" | "ArrowDown";

export function ReportStreamIssueDialog({
  channelId,
  channelName,
  sourceIds,
  selectedOption,
  idempotencyKey,
  tvMode,
  onClose,
}: {
  channelId: string;
  channelName: string;
  sourceIds: string[];
  selectedOption: number;
  idempotencyKey: string;
  tvMode: boolean;
  onClose: () => void;
}) {
  const [state, formAction, pending] = useActionState(
    submitStreamIssueAction,
    initialState,
  );
  const [validationMessage, setValidationMessage] = useState("");
  const selectedCheckbox = useRef<HTMLInputElement | null>(null);
  const confirmationButton = useRef<HTMLButtonElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const verticalRepeatRef = useRef<{
    direction: TvVerticalDirection;
    startedAt: number;
    timer: number | null;
  } | null>(null);
  const confirmed = state.success;

  const cancelVerticalRepeat = useCallback(() => {
    const active = verticalRepeatRef.current;
    if (active?.timer !== null && active?.timer !== undefined) {
      window.clearTimeout(active.timer);
    }
    verticalRepeatRef.current = null;
  }, []);

  const moveVertically = useCallback((direction: TvVerticalDirection) => {
    const controls = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>("[data-report-focus]") ?? [],
    ).filter((control) => !control.hasAttribute("disabled"));
    if (controls.length === 0) return false;
    const currentIndex = controls.indexOf(document.activeElement as HTMLElement);
    const nextIndex = currentIndex < 0
      ? direction === "ArrowDown" ? 0 : controls.length - 1
      : currentIndex + (direction === "ArrowDown" ? 1 : -1);
    if (nextIndex < 0 || nextIndex >= controls.length) return false;
    controls[nextIndex]?.focus({ preventScroll: true });
    return true;
  }, []);

  useEffect(() => {
    const handleKeyUp = (event: globalThis.KeyboardEvent) => {
      const active = verticalRepeatRef.current;
      if (!active || getTvRemoteKey(event) !== active.direction) return;
      cancelVerticalRepeat();
    };
    const handleWindowBlur = () => cancelVerticalRepeat();
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") cancelVerticalRepeat();
    };
    window.addEventListener("keyup", handleKeyUp, true);
    window.addEventListener("blur", handleWindowBlur);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      cancelVerticalRepeat();
      window.removeEventListener("keyup", handleKeyUp, true);
      window.removeEventListener("blur", handleWindowBlur);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [cancelVerticalRepeat]);

  useEffect(() => {
    if (pending || confirmed || !tvMode) cancelVerticalRepeat();
  }, [cancelVerticalRepeat, confirmed, pending, tvMode]);

  useEffect(() => {
    selectedCheckbox.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (confirmed) {
      confirmationButton.current?.focus({ preventScroll: true });
    }
  }, [confirmed]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    const remoteKey = tvMode ? getTvRemoteKey(event.nativeEvent) : event.key;
    if (remoteKey !== "ArrowUp" && remoteKey !== "ArrowDown") cancelVerticalRepeat();

    if (remoteKey === "Back") {
      if (event.key === "Backspace" && event.target instanceof HTMLInputElement && event.target.type !== "checkbox") return;
      event.preventDefault();
      if (!pending && !event.repeat) {
        onClose();
      }
      return;
    }

    if (!tvMode) return;

    if (remoteKey === "ArrowLeft") {
      event.preventDefault();
      if (!pending && !event.repeat) onClose();
      return;
    }

    if (remoteKey === "Enter" || remoteKey === "ArrowRight") {
      event.preventDefault();
      if (event.repeat) return;
      const active = event.target instanceof HTMLElement
        ? event.target.closest<HTMLElement>("[data-report-focus]")
        : null;
      active?.click();
      return;
    }

    if (remoteKey !== "ArrowDown" && remoteKey !== "ArrowUp") return;
    event.preventDefault();
    if (event.repeat) return;
    cancelVerticalRepeat();
    const direction = remoteKey as TvVerticalDirection;
    if (!moveVertically(direction)) return;

    const activeRepeat = { direction, startedAt: performance.now(), timer: null as number | null };
    verticalRepeatRef.current = activeRepeat;
    const scheduleNext = (delay: number) => {
      activeRepeat.timer = window.setTimeout(() => {
        if (verticalRepeatRef.current !== activeRepeat) return;
        const elapsed = performance.now() - activeRepeat.startedAt;
        if (
          elapsed >= TV_VERTICAL_REPEAT_MAX_DURATION_MS ||
          document.visibilityState === "hidden" ||
          !dialogRef.current?.isConnected ||
          !moveVertically(activeRepeat.direction)
        ) {
          cancelVerticalRepeat();
          return;
        }
        scheduleNext(getTvVerticalRepeatInterval(elapsed));
      }, delay);
    };
    scheduleNext(TV_VERTICAL_REPEAT_INITIAL_DELAY_MS);
  }

  function validateSelection(event: FormEvent<HTMLFormElement>) {
    const selected = formRef.current?.querySelector(
      'input[name="sourceIds"]:checked',
    );
    if (!selected) {
      event.preventDefault();
      setValidationMessage("Selecione ao menos uma opção para enviar.");
      return;
    }
    setValidationMessage("");
  }

  return (
    <div className="stream-issue-overlay" onKeyDown={handleKeyDown}>
      <button
        aria-label="Fechar formulário de relato"
        className="stream-issue-overlay__backdrop"
        disabled={pending}
        onClick={onClose}
        tabIndex={-1}
        type="button"
      />
      <section
        aria-labelledby="stream-issue-title"
        aria-modal="true"
        className="stream-issue-dialog"
        role="dialog"
        ref={dialogRef}
      >
        <header className="stream-issue-dialog__header">
          <div>
            <p className="eyebrow">Ajude a melhorar a transmissão</p>
            <h2 id="stream-issue-title">Reportar problema</h2>
          </div>
          <button
            aria-label="Fechar formulário de relato"
            className="icon-button"
            disabled={pending}
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </header>

        {confirmed ? (
          <div className="stream-issue-confirmation" role="status">
            <span aria-hidden="true" className="stream-issue-confirmation__check">
              ✓
            </span>
            <h3>Relato recebido</h3>
            <p>{state.message}</p>
            <p>
              Protocolo <strong>{state.protocol}</strong>
            </p>
            <button
              className="primary-button"
              data-report-focus
              onClick={onClose}
              ref={confirmationButton}
              type="button"
            >
              Concluir
            </button>
          </div>
        ) : (
          <form
            action={formAction}
            className="stream-issue-form"
            onSubmit={validateSelection}
            onChange={() => {
              setValidationMessage("");
            }}
            ref={formRef}
          >
            <input name="channelId" type="hidden" value={channelId} />
            <input
              name="idempotencyKey"
              type="hidden"
              value={idempotencyKey}
            />
            <p>
              Canal: <strong>{channelName}</strong>
            </p>
            <fieldset>
              <legend>Quais opções estão com problema?</legend>
              <div className="stream-issue-options">
                {sourceIds.map((sourceId, index) => (
                  <label className="stream-issue-option" key={sourceId}>
                    <input
                      data-report-focus
                      defaultChecked={index === selectedOption}
                      name="sourceIds"
                      onChange={() => setValidationMessage("")}
                      ref={index === selectedOption ? selectedCheckbox : undefined}
                      type="checkbox"
                      value={sourceId}
                    />
                    <span>Opção {index + 1}</span>
                    {index === selectedOption && (
                      <small>Você está assistindo</small>
                    )}
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="stream-issue-form__hint">
              Selecione uma ou mais opções. O envio não interrompe a transmissão.
            </p>
            {(validationMessage || state.message) && (
              <p
                aria-live="polite"
                className={
                  "stream-issue-form__feedback" +
                  (validationMessage || !state.success
                    ? " stream-issue-form__feedback--error"
                    : "")
                }
                role="status"
              >
                {validationMessage || state.message}
              </p>
            )}
            <div className="stream-issue-form__actions">
              <button
                className="secondary-button"
                data-report-focus
                disabled={pending}
                onClick={onClose}
                type="button"
              >
                Cancelar
              </button>
              <button
                className="primary-button"
                data-report-focus
                disabled={pending}
                type="submit"
              >
                {pending ? "Enviando…" : "Enviar relato"}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
