import {useState} from "react";
import "../styles/cursor.css";

const key = "voltgeist.cursor";
export function initializeCursor() {
  document.documentElement.dataset.cursor =
    localStorage.getItem(key) === "system" ? "system" : "silver";
}

export function CursorPreference() {
  const [value, setValue] = useState(document.documentElement.dataset.cursor);
  return (
    <div className="hz-row vg-cursor-row">
      <span className="vg-cursor-icon" aria-hidden="true" />
      <div>
        <label htmlFor="vg-cursor">App cursor</label>
        <p>Only inside Voltgeist. High contrast uses the system cursor.</p>
      </div>
      <select id="vg-cursor" value={value} onChange={e => {
        localStorage.setItem(key, e.target.value);
        initializeCursor();
        setValue(e.target.value);
      }}>
        <option value="silver">Silver</option>
        <option value="system">System</option>
      </select>
    </div>
  );
}
