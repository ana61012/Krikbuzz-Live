import { useRef, useEffect } from "react";
export const names = { IND: "India", AUS: "Australia" };
export const time = (t) =>
  new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
export function Icon({ name }) {
  return (
    <svg aria-hidden="true">
      <use href={"/icons.svg#" + name} />
    </svg>
  );
}
export function Chip({ value }) {
  const tone = { 4: "four", 6: "six", W: "out", Wd: "extra", Nb: "extra" }[
    value
  ];
  return (
    <span
      className={
        "chip " + (tone ? "special " + tone : value == null ? "pending" : "")
      }
    >
      {value}
    </span>
  );
}
export function Dialog({ title, children, close, replay = false }) {
  const dialog = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  const label = replay ? "replayTitle" : "title";
  return (
    <dialog
      id={replay ? "replay" : "dialog"}
      aria-labelledby={label}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="panelhead">
        <h2 id={label}>{title}</h2>
        <button
          className="icon"
          id={replay ? "closeReplay" : "close"}
          onClick={close}
          aria-label="Close"
        >
          <Icon name="x" />
        </button>
      </div>
      {replay ? children : <div id="content">{children}</div>}
    </dialog>
  );
}
