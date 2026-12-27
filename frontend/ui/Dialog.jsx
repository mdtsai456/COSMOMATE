import { useId, useLayoutEffect, useRef } from "preact/hooks";
import { closeOverlay } from "../js/store.js";
import { ErrorText, Icon, useRequest } from "./parts.jsx";

/**
 * A dialog for as long as it is drawn. The browser keeps the keyboard inside it, and gives it back
 * to what opened it. Escape, Back and the cross close it; `light` ones also a press beside them,
 * which would lose what was typed in the others.
 */
export function Dialog({ title, light = false, kind = "", children }) {
  const box = useRef(null);
  const name = useId();
  useLayoutEffect(() => {
    const dialog = box.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={box}
      class={`dialog ${kind}`}
      aria-labelledby={name}
      onCancel={(e) => {
        e.preventDefault();
        closeOverlay();
      }}
      // A browser may close it all the same. Taken away by us, it is no longer in the box.
      onClose={() => box.current && closeOverlay()}
      onClick={(e) => light && e.target === box.current && closeOverlay()}
    >
      <div class="dialog-body">
        <header class="dialog-head">
          <h2 id={name}>{title}</h2>
          <button type="button" class="icon-btn" aria-label="關閉" onClick={closeOverlay}>
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/**
 * A form that is sent once at a time. `onSend` is given what the fields hold, by their names, and
 * what it throws is said above the buttons. The button is never `disabled`, which would take the
 * keyboard away from it.
 */
export function Form({ onSend, action, children, onCancel = closeOverlay, disabled = false, small = false }) {
  const { busy, error, run } = useRequest();
  const size = small ? " btn--small" : "";
  return (
    <form
      class="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (disabled) return;
        const form = e.currentTarget;
        run(() => onSend(Object.fromEntries(new FormData(form))));
      }}
    >
      {children}
      <ErrorText>{error}</ErrorText>
      <div class="form-actions">
        {onCancel && (
          <button type="button" class={`btn btn--quiet${size}`} onClick={onCancel}>
            取消
          </button>
        )}
        <button type="submit" class={`btn${size}`} aria-disabled={busy || disabled}>
          {action}
        </button>
      </div>
    </form>
  );
}
