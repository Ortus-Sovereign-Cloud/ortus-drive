// The drive (board WebDrive): one's own drive and its folders, what others
// share, recent, starred, files saved from mail and the trash; uploads in
// parts with their progress; the selected file's card; the quota.
import { ApiError, LitElement, LocalizeController, call, controls, css, customElement, html, nothing, repeat, state, type TemplateResult } from "ortus-kit";
import { t } from "./i18n.js";
import type { DriveKey } from "./locales/en.js";

export interface Item {
  id: string;
  parent: string;
  kind: "folder" | "file";
  name: string;
  size: number;
  mime: string;
  version: number;
  label: string | null;
  source: string | null;
  note?: string | null;
  owner: string | null;
  mine: boolean;
  modifiedAt: number;
  modifiedBy: string | null;
  trashedAt: number | null;
  role: "view" | "comment" | "edit" | "owner" | null;
  access?: { link: boolean; people: number; groups: string[] };
  /** A folder's items (not trashed), from the server. */
  count?: number;
}

/** A folder in the side tree. */
interface Branch {
  id: string;
  name: string;
  count: number;
}

type Section = "mine" | "shared" | "recent" | "starred" | "email" | "trash";

const SECTIONS: [Section, DriveKey][] = [
  ["mine", "myDrive"],
  ["shared", "sharedWithMe"],
  ["recent", "recent"],
  ["starred", "starred"],
  ["email", "fromEmail"],
  ["trash", "trash"],
];

interface Upload {
  name: string;
  size: number;
  sent: number;
  failed: boolean;
  done: boolean;
}

/** The short kind of a file, as its badge shows it. */
export function badge(item: { kind: string; name: string }): string {
  if (item.kind === "folder") return "DIR";
  if ((item as { mime?: string }).mime === "application/vnd.ortus.doc") return "DOC";
  const ext = (item.name.split(".").pop() ?? "").toLowerCase();
  const map: Record<string, string> = { docx: "DOC", doc: "DOC", odt: "DOC", pdf: "PDF", xlsx: "XLS", xls: "XLS", ods: "XLS", csv: "XLS", pptx: "PPT", odp: "PPT", zip: "ZIP", png: "IMG", jpg: "IMG", jpeg: "IMG", gif: "IMG", webp: "IMG", txt: "TXT", md: "TXT" };
  return map[ext] ?? (ext.slice(0, 3).toUpperCase() || "FILE");
}

export function sizeText(bytes: number): string {
  const lang = document.documentElement.lang || "en";
  const [value, unit] = bytes >= 1e9 ? [bytes / 1e9, "gigabyte"] : bytes >= 1e6 ? [bytes / 1e6, "megabyte"] : [Math.max(1, Math.round(bytes / 1000)), "kilobyte"];
  return new Intl.NumberFormat(lang, { style: "unit", unit, unitDisplay: "short", maximumFractionDigits: 1 }).format(value);
}

export function whenText(ms: number): string {
  const lang = document.documentElement.lang || "en";
  const d = new Date(ms);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (ms >= today.getTime()) return new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  if (ms >= today.getTime() - 6 * 86_400_000) return new Intl.DateTimeFormat(lang, { weekday: "short" }).format(d);
  return new Intl.DateTimeFormat(lang, { day: "numeric", month: "short" }).format(d);
}

/** Keys in an open menu: the arrows move, Escape closes it back to its
 *  button, Tab leaves it. */
export function menuKeys(event: KeyboardEvent, close: () => void): void {
  const menu = event.currentTarget as HTMLElement;
  const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    close();
    menu.parentElement?.querySelector<HTMLElement>("button[aria-haspopup]")?.focus();
    return;
  }
  if (event.key === "Tab") {
    close();
    return;
  }
  const at = items.indexOf(event.composedPath()[0] as HTMLElement);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
  if (to === undefined || !items.length) return;
  event.preventDefault();
  items[(to + items.length) % items.length]?.focus();
}

/** A chevron pointing to the end of the line (left, right to left). */
export function chevron() {
  const rtl = document.dir === "rtl";
  return html`<svg class=${rtl ? "rtl" : ""} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${rtl ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"}></path></svg>`;
}

export function go(path: string): void {
  // Another app is a new page; the shell does not follow history there.
  if (!path.startsWith("/drive")) {
    location.assign(path);
    return;
  }
  history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

@customElement("ortus-drive-home")
export class OrtusDriveHome extends LitElement {
  static override styles = [
    controls,
    css`
      :host {
        display: grid;
        grid-template-rows: auto 1fr;
        min-block-size: var(--ortus-screen, 100vh);
        color: var(--ortus-text);
        font-family: var(--ortus-font);
      }
      header {
        display: flex;
        align-items: center;
        gap: 16px;
        padding-block: 14px;
        padding-inline: 24px;
        border-block-end: 1px solid var(--ortus-line);
      }
      .search {
        inline-size: min(586px, 50vw);
      }
      .body {
        display: grid;
        grid-template-columns: 240px minmax(0, 1fr);
        align-items: start;
      }
      .body.detail-open {
        grid-template-columns: 240px minmax(0, 1fr) 280px;
      }
      aside.side {
        display: flex;
        flex-direction: column;
        gap: 4px;
        box-sizing: border-box;
        min-block-size: calc(var(--ortus-screen, 100vh) - 73px);
        padding-block: 24px;
        padding-inline: 14px;
        border-inline-end: 1px solid var(--ortus-line);
      }
      nav.places ul {
        margin: 0;
        padding: 0;
        list-style: none;
        display: grid;
        gap: 4px;
      }
      nav.places ul.tree {
        padding-inline-start: 14px;
        margin-block-start: 4px;
      }
      .node {
        display: flex;
        align-items: center;
        gap: 2px;
        border-radius: 10px;
      }
      .node:has(> [aria-current="page"]) {
        background: var(--ortus-current);
      }
      .node > button.place {
        flex: 1;
        min-inline-size: 0;
      }
      button.place {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        inline-size: 100%;
        min-block-size: 40px;
        padding-inline: 12px;
        border-radius: 10px;
        border: 0;
        background: transparent;
        color: var(--ortus-text-2);
        font: inherit;
        font-size: 14px;
        cursor: pointer;
        text-align: start;
      }
      button.place span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      button.place:hover {
        background: var(--ortus-hover);
      }
      button.place[aria-current="page"] {
        background: var(--ortus-current);
        color: var(--ortus-text);
        font-weight: 500;
      }
      .node > button.place[aria-current="page"] {
        background: transparent;
      }
      .twist {
        flex: none;
        display: grid;
        place-items: center;
        inline-size: 28px;
        block-size: 28px;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--ortus-text-3);
        font: inherit;
        cursor: pointer;
        padding: 0;
      }
      .twist svg {
        transition: transform calc(150ms * var(--ortus-motion, 1));
      }
      .twist[aria-expanded="true"] svg {
        transform: rotate(90deg);
      }
      .twist[aria-expanded="true"] svg.rtl {
        transform: rotate(-90deg);
      }
      nav small {
        color: var(--ortus-text-3);
        font-size: 13px;
      }
      .quota {
        margin-block-start: auto;
        display: grid;
        gap: 6px;
        padding: 12px;
        font-size: 12px;
        color: var(--ortus-text-3);
      }
      .bar {
        block-size: 6px;
        border-radius: 3px;
        background: var(--ortus-line-strong);
        overflow: hidden;
      }
      .bar span {
        display: block;
        block-size: 100%;
        border-radius: 3px;
        background: var(--ortus-accent);
      }
      main {
        display: flex;
        flex-direction: column;
        gap: 18px;
        min-inline-size: 0;
        padding-block: 24px 32px;
        padding-inline: 28px;
        box-sizing: border-box;
      }
      nav.crumbs {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        font-size: 13px;
        color: var(--ortus-text-3);
      }
      nav.crumbs button {
        border: 0;
        background: none;
        color: var(--ortus-accent);
        font: inherit;
        cursor: pointer;
        padding: 0;
      }
      nav.crumbs [aria-current] {
        color: var(--ortus-text-2);
      }
      .top {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
      }
      h1 {
        flex: 1;
        min-inline-size: 0;
        margin: 0;
        font-size: 26px;
        font-weight: 600;
        letter-spacing: -0.02em;
        overflow-wrap: anywhere;
      }
      .top .button {
        font-size: 14px;
        font-weight: 500;
        border-color: var(--ortus-line-input);
      }
      .top .button.primary {
        font-weight: 600;
      }
      .views {
        display: inline-flex;
        gap: 4px;
        padding: 3px;
        border-radius: 12px;
        border: 1px solid var(--ortus-line-strong);
      }
      .views button {
        inline-size: 34px;
        block-size: 32px;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--ortus-text-3);
        cursor: pointer;
        font: inherit;
      }
      .views button[aria-pressed="true"] {
        background: var(--ortus-hover);
        color: var(--ortus-text);
      }
      .new {
        position: relative;
      }
      [role="menu"] {
        position: absolute;
        inset-block-start: calc(100% + 6px);
        inset-inline-end: 0;
        z-index: 6;
        display: grid;
        min-inline-size: 180px;
        padding: 6px;
        border-radius: 12px;
        border: 1px solid var(--ortus-glass-line);
        background: var(--ortus-glass-strong);
        box-shadow: var(--ortus-glass-shadow);
        backdrop-filter: blur(16px);
      }
      [role="menuitem"] {
        display: flex;
        align-items: center;
        gap: 10px;
        min-block-size: 40px;
        padding-inline: 12px;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--ortus-text);
        font: inherit;
        font-size: 14px;
        text-align: start;
        cursor: pointer;
      }
      [role="menuitem"]:hover {
        background: var(--ortus-hover);
      }
      [role="menuitem"]:focus-visible {
        background: var(--ortus-accent-soft);
        outline: 2px solid var(--ortus-accent);
        outline-offset: -2px;
      }
      h2 {
        margin: 0;
        font-size: 14px;
        font-weight: 500;
        color: var(--ortus-text-2);
      }
      .suggested {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 16px;
      }
      .card {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 16px;
        border-radius: 16px;
        border: 1px solid var(--ortus-line);
        background: var(--ortus-surface);
        color: inherit;
        font: inherit;
        text-align: start;
        cursor: pointer;
        min-inline-size: 0;
      }
      .card strong,
      .name {
        display: block;
        font-weight: 500;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .card strong {
        font-weight: 600;
      }
      .card small {
        color: var(--ortus-text-3);
        font-size: 13px;
      }
      .badge {
        flex: none;
        display: grid;
        place-items: center;
        inline-size: 40px;
        block-size: 40px;
        border-radius: 10px;
        background: var(--ortus-surface-2);
        color: var(--ortus-accent);
        font-size: 11px;
        font-weight: 700;
      }
      .kind {
        flex: none;
        inline-size: 36px;
        font-size: 11px;
        font-weight: 600;
        color: var(--ortus-accent);
      }
      .badge.PDF {
        color: var(--ortus-red);
      }
      .badge.XLS,
      .kind.XLS {
        color: var(--ortus-teal);
      }
      .badge.ZIP,
      .badge.IMG,
      .kind.ZIP {
        color: var(--ortus-orange);
      }
      .kind.IMG {
        color: var(--ortus-lime);
      }
      .kind.DIR {
        color: var(--ortus-orange);
        display: grid;
        justify-items: start;
      }
      .table {
        border-radius: 16px;
        border: 1px solid var(--ortus-line);
        background: var(--ortus-surface);
        overflow: hidden;
      }
      table {
        inline-size: 100%;
        border-collapse: collapse;
        font-size: 14px;
      }
      th {
        text-align: start;
        font-size: 12px;
        font-weight: 600;
        color: var(--ortus-text-3);
        padding-block: 12px;
        padding-inline: 12px;
      }
      th:first-child,
      td:first-child {
        padding-inline-start: 16px;
      }
      th.end,
      td.end {
        text-align: end;
      }
      th.act,
      td.act {
        inline-size: 1%;
        padding-inline: 4px 12px;
        text-align: end;
      }
      td {
        padding-block: 6px;
        padding-inline: 12px;
        border-block-start: 1px solid var(--ortus-line);
        color: var(--ortus-text-2);
        white-space: nowrap;
      }
      td.end {
        color: var(--ortus-text-3);
      }
      tbody tr {
        cursor: default;
      }
      tbody tr:hover td {
        background: color-mix(in srgb, var(--ortus-hover) 50%, transparent);
      }
      tr.selected td,
      tr.selected:hover td {
        background: var(--ortus-accent-soft);
      }
      td.first {
        color: var(--ortus-text);
      }
      .cell {
        display: flex;
        align-items: center;
        gap: 10px;
        min-inline-size: 0;
      }
      td.first button.open {
        display: flex;
        align-items: center;
        gap: 10px;
        min-block-size: 36px;
        min-inline-size: 0;
        max-inline-size: 420px;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        font-size: 14px;
        cursor: pointer;
        padding: 0;
        text-align: start;
      }
      .chip {
        flex: none;
        font-size: 11px;
        padding-block: 2px;
        padding-inline: 8px;
        border-radius: 10px;
        background: color-mix(in srgb, var(--ortus-teal) 14%, transparent);
        color: var(--ortus-teal);
      }
      .chip.link {
        background: color-mix(in srgb, var(--ortus-orange) 14%, transparent);
        color: var(--ortus-orange);
      }
      .info {
        display: inline-grid;
        place-items: center;
        inline-size: 32px;
        block-size: 32px;
        padding: 0;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--ortus-text-3);
        font: inherit;
        cursor: pointer;
        vertical-align: middle;
      }
      .info:hover,
      .info[aria-pressed="true"] {
        background: var(--ortus-hover);
        color: var(--ortus-text);
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
        gap: 16px;
      }
      .tile-wrap {
        position: relative;
        display: grid;
      }
      .tile-wrap .info {
        position: absolute;
        inset-block-start: 16px;
        inset-inline-end: 16px;
        background: var(--ortus-glass-strong);
        color: var(--ortus-text);
      }
      .tile {
        display: grid;
        gap: 10px;
        padding: 12px;
        border-radius: 16px;
        border: 1px solid var(--ortus-line);
        background: var(--ortus-surface);
        color: inherit;
        font: inherit;
        text-align: start;
        cursor: pointer;
        min-inline-size: 0;
      }
      .tile.selected {
        border-color: var(--ortus-accent);
      }
      .tile img,
      .tile .ph {
        inline-size: 100%;
        aspect-ratio: 4 / 3;
        object-fit: cover;
        border-radius: 10px;
        background: var(--ortus-surface-2);
        display: grid;
        place-items: center;
        color: var(--ortus-text-3);
        font-weight: 700;
      }
      .empty {
        margin: 0;
        padding: 48px 24px;
        border-radius: 16px;
        border: 1px solid var(--ortus-line);
        background: var(--ortus-surface);
        text-align: center;
        color: var(--ortus-text-2);
      }
      .dropzone {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: center;
        gap: 4px 8px;
        padding: 22px;
        border-radius: 16px;
        border: 1px dashed var(--ortus-line-input);
        text-align: center;
        color: var(--ortus-text-3);
        font-size: 14px;
        transition: border-color calc(150ms * var(--ortus-motion, 1)), background calc(150ms * var(--ortus-motion, 1));
      }
      .drop .dropzone {
        border-color: var(--ortus-accent);
        background: var(--ortus-accent-soft);
        color: var(--ortus-text);
      }
      .dropzone p {
        margin: 0;
      }
      .dropzone button {
        border: 0;
        background: transparent;
        color: var(--ortus-accent);
        font: inherit;
        padding: 0;
        text-decoration: underline;
        cursor: pointer;
      }
      aside.details {
        padding-block: 24px;
        padding-inline: 0 24px;
      }
      .detail {
        display: grid;
        gap: 12px;
        padding: 20px;
        border-radius: 18px;
        border: 1px solid var(--ortus-line);
        background: var(--ortus-surface);
      }
      .detail .head {
        display: flex;
        align-items: start;
        gap: 8px;
      }
      .detail .head h3 {
        flex: 1;
      }
      .detail .thumb {
        inline-size: 100%;
        aspect-ratio: 16 / 10;
        border-radius: 10px;
        object-fit: cover;
        background: #eceef3;
      }
      .detail .page {
        aspect-ratio: 16 / 10;
        border-radius: 10px;
        background: #eceef3;
        color: #1b1d24;
        padding: 14px;
        font-size: 8px;
        line-height: 1.4;
        overflow: hidden;
      }
      .detail p {
        margin: 0;
        font-size: 13px;
        color: var(--ortus-text-3);
      }
      .detail h3 {
        margin: 0;
        font-size: 15px;
        overflow-wrap: anywhere;
      }
      .who {
        font-size: 14px;
        color: var(--ortus-text-2);
      }
      .detail .link {
        color: var(--ortus-orange);
      }
      .detail .actions {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
      }
      .uploads {
        position: fixed;
        inset-block-end: 24px;
        inset-inline-end: 24px;
        inline-size: 360px;
        display: grid;
        gap: 10px;
        padding: 20px;
        border-radius: 18px;
        border: 1px solid var(--ortus-glass-line);
        background: var(--ortus-glass-strong);
        box-shadow: var(--ortus-glass-shadow);
        backdrop-filter: blur(16px);
        z-index: 5;
      }
      .uploads p {
        margin: 0;
        display: flex;
        justify-content: space-between;
        font-size: 14px;
      }
      .uploads small {
        color: var(--ortus-text-3);
      }
      dialog {
        inline-size: min(440px, 92vw);
        max-inline-size: calc(100vw - 16px);
        box-sizing: border-box;
        padding: 0;
        border-radius: 20px;
        border: 1px solid var(--ortus-glass-line);
        background: var(--ortus-glass-strong);
        box-shadow: var(--ortus-glass-shadow);
        backdrop-filter: blur(16px);
        color: var(--ortus-text);
      }
      dialog::backdrop {
        background: rgb(5 6 10 / 0.6);
      }
      form {
        display: grid;
        gap: 14px;
        padding: 22px;
      }
      form h2 {
        font-size: 18px;
        font-weight: 600;
        color: var(--ortus-text);
      }
      form input {
        background: var(--ortus-field);
      }
      .row {
        display: flex;
        gap: 10px;
        justify-content: flex-end;
      }
      .error {
        margin: 0;
      }
      .sr {
        position: absolute;
        inline-size: 1px;
        block-size: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
      .phone {
        display: none;
      }
      /* A phone: one pane at a time. The places are a row over the list
         (the folder tree stays on wider screens; the path leads up); a
         file's details are the whole screen with a way back. */
      @media (max-width: 720px) {
        :host {
          grid-template-columns: minmax(0, 1fr);
        }
        header {
          padding-block: 10px;
          padding-inline: 12px;
        }
        .search {
          inline-size: 100%;
        }
        .button {
          min-block-size: 44px;
        }
        .body,
        .body.detail-open {
          grid-template-columns: minmax(0, 1fr);
          align-content: start;
        }
        .body > * {
          min-inline-size: 0;
        }
        aside.side {
          min-block-size: 0;
          padding-block: 12px 0;
          padding-inline: 12px;
          border-inline-end: 0;
        }
        nav.places > ul {
          display: flex;
          flex-wrap: wrap;
          gap: 4px;
        }
        nav.places ul.tree,
        .twist {
          display: none;
        }
        .node:has(> [aria-current="page"]) {
          background: none;
        }
        button.place,
        .node > button.place[aria-current="page"] {
          inline-size: auto;
          min-block-size: 44px;
          white-space: nowrap;
        }
        .node > button.place[aria-current="page"] {
          background: var(--ortus-current);
        }
        .quota {
          margin-block-start: 4px;
          padding-block: 4px;
        }
        main {
          gap: 12px;
          padding-block: 12px;
          padding-inline: 12px;
        }
        .body.detail-open aside.side,
        .body.detail-open main {
          display: none;
        }
        aside.details {
          padding: 12px;
        }
        .phone {
          display: inline-flex;
        }
        .desk {
          display: none;
        }
        .back {
          justify-self: start;
          gap: 6px;
        }
        nav.crumbs button {
          min-block-size: 44px;
        }
        h1 {
          flex-basis: 100%;
          font-size: 22px;
        }
        .views button {
          inline-size: 44px;
          block-size: 44px;
        }
        [role="menuitem"] {
          min-block-size: 44px;
        }
        .suggested {
          grid-template-columns: minmax(0, 1fr);
          gap: 8px;
        }
        .card {
          padding: 10px;
        }
        table {
          table-layout: fixed;
        }
        th,
        td {
          padding-inline: 10px;
        }
        th:nth-child(2),
        td:nth-child(2),
        th:nth-child(4),
        td:nth-child(4) {
          display: none;
        }
        th:nth-child(3) {
          inline-size: 64px;
        }
        th.act {
          inline-size: 52px;
        }
        td.first button.open {
          inline-size: 100%;
          max-inline-size: 100%;
          min-block-size: 44px;
        }
        td.first .cell {
          overflow: hidden;
        }
        .chip {
          display: none;
        }
        .info {
          inline-size: 44px;
          block-size: 44px;
        }
        .grid {
          grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
          gap: 10px;
        }
        .dropzone {
          padding: 14px;
        }
        .dropzone button {
          min-block-size: 44px;
        }
        .uploads {
          inset-inline: 8px;
          inset-block-end: calc(var(--ortus-bar, 0px) + 8px);
          inline-size: auto;
        }
        form {
          padding: 16px;
        }
      }
    `,
  ];

  private readonly localize = new LocalizeController(this);
  @state() private section: Section = "mine";
  /** The section the list shows (it lags the chosen one while loading). */
  @state() private listed: Section = "mine";
  @state() private folder = "";
  @state() private items: Item[] = [];
  @state() private path: { id: string; name: string }[] = [];
  @state() private myRole = "owner";
  @state() private selected: Item | null = null;
  /** The selected item's details are open (from its info button). */
  @state() private details = false;
  @state() private detail: { text: string | null; access: { people: { name: string; email: string; role: string; you?: boolean }[]; groups: { name: string }[]; link: { url: string; expiresAt: number | null } | null } | null } | null = null;
  @state() private suggested: Item[] = [];
  @state() private uploads: Upload[] = [];
  @state() private quota: { used: number; quota: number | null } | null = null;
  @state() private sharedCount = 0;
  @state() private grid = false;
  @state() private error = "";
  @state() private dropping = false;
  @state() private query = "";
  @state() private found: Item[] | null = null;
  /** The side tree: each folder's subfolders as loaded ("" is My files). */
  @state() private tree: Record<string, Branch[]> = {};
  @state() private expanded = new Set<string>([""]);
  @state() private menu = false;
  /** What the name dialog makes. */
  @state() private making: "folder" | "document" = "folder";
  /** The docs app is installed: New offers a document. */
  @state() private docs = false;

  override connectedCallback(): void {
    super.connectedCallback();
    const p = new URLSearchParams(location.search);
    const s = p.get("section");
    if (SECTIONS.some(([id]) => id === s)) this.section = s as Section;
    this.folder = p.get("folder") ?? "";
    try {
      this.grid = localStorage.getItem("ortus.drive.grid") === "1";
    } catch {
      /* no storage */
    }
    void this.load();
    void call<{ apps: { id: string }[] }>("GET", "/apps")
      .then((r) => (this.docs = r.apps.some((a) => a.id === "docs")))
      .catch(() => undefined);
  }

  private place(): void {
    const url = new URL(location.href);
    url.search = "";
    if (this.section !== "mine") url.searchParams.set("section", this.section);
    if (this.folder) url.searchParams.set("folder", this.folder);
    history.replaceState(history.state, "", url);
  }

  private async load(): Promise<void> {
    this.error = "";
    const section = this.section;
    const folder = this.folder;
    // A later choice wins over an answer still on its way.
    const stale = () => this.section !== section || this.folder !== folder;
    try {
      if (this.section === "mine") {
        if (this.folder && !this.tree[""]) await this.loadBranch("");
        const r = await call<{ items: Item[]; path: { id: string; name: string }[]; role: string }>("GET", `/drive/items${this.folder ? `?parent=${encodeURIComponent(this.folder)}` : ""}`);
        if (stale()) return;
        this.items = r.items;
        this.path = r.path;
        this.myRole = r.role;
        this.branch(this.folder, r.items);
        // The tree opens down to the folder, when it is in one's own files.
        if (!this.folder || this.tree[""]?.some((b) => b.id === r.path[0]?.id)) {
          const open = new Set(this.expanded);
          for (const p of r.path) open.add(p.id);
          this.expanded = open;
          await Promise.all(r.path.filter((p) => !this.tree[p.id]).map((p) => this.loadBranch(p.id)));
        }
      } else if (this.section === "shared") {
        const shared = (await call<{ items: Item[] }>("GET", "/drive/shared")).items;
        if (stale()) return;
        this.items = shared;
        this.path = [];
      } else {
        const which = this.section === "email" ? "email" : this.section;
        const special = (await call<{ items: Item[] }>("GET", `/drive/special?which=${which}`)).items;
        if (stale()) return;
        this.items = special;
        this.path = [];
      }
      this.listed = this.section;
      const [recent, quota, shared] = await Promise.all([
        call<{ items: Item[] }>("GET", "/drive/special?which=recent"),
        call<{ used: number; quota: number | null }>("GET", "/drive/quota"),
        call<{ items: Item[] }>("GET", "/drive/shared"),
        this.tree[""] ? Promise.resolve() : this.loadBranch(""),
      ]);
      this.suggested = recent.items.slice(0, 3);
      this.quota = quota;
      this.sharedCount = shared.items.length;
      if (this.selected && !this.items.some((i) => i.id === this.selected?.id)) this.select(null);
    } catch (e) {
      this.error = e instanceof ApiError ? e.message : String(e);
    }
  }

  /** A folder's subfolders, kept for the tree. */
  private branch(id: string, items: Item[]): void {
    this.tree = { ...this.tree, [id]: items.filter((i) => i.kind === "folder").map((i) => ({ id: i.id, name: i.name, count: i.count ?? 0 })) };
  }

  private async loadBranch(id: string): Promise<void> {
    try {
      const r = await call<{ items: Item[] }>("GET", `/drive/items${id ? `?parent=${encodeURIComponent(id)}` : ""}`);
      this.branch(id, r.items);
    } catch {
      // Gone, or no longer shared: it drops out of the tree.
      const rest = { ...this.tree };
      delete rest[id];
      this.tree = rest;
    }
  }

  /** Every open branch again, after something changed somewhere. */
  private async refreshTree(): Promise<void> {
    await Promise.all([...this.expanded].map((id) => this.loadBranch(id)));
  }

  private expand(id: string): void {
    const open = new Set(this.expanded);
    if (open.has(id)) open.delete(id);
    else {
      open.add(id);
      if (!this.tree[id]) void this.loadBranch(id);
    }
    this.expanded = open;
  }

  private show(section: Section): void {
    this.section = section;
    this.folder = "";
    this.found = null;
    this.select(null);
    this.place();
    void this.load();
  }

  private openFolder(id: string): void {
    this.section = "mine";
    this.folder = id;
    this.found = null;
    this.select(null);
    this.place();
    void this.load();
  }

  private open(item: Item): void {
    if (item.kind === "folder") this.openFolder(item.id);
    else if (item.mime === "application/vnd.ortus.doc") go(`/docs?doc=${encodeURIComponent(item.id)}`);
    else go(`/drive?file=${encodeURIComponent(item.id)}`);
  }

  /** The row picked out; its details follow when they are open. */
  private select(item: Item | null): void {
    this.selected = item;
    if (!item) this.details = false;
    if (this.details && item) this.describe(item);
  }

  /** Opens (or closes) an item's details beside the list. */
  private showDetails(item: Item): void {
    if (this.details && this.selected?.id === item.id) {
      this.closeDetails();
      return;
    }
    this.selected = item;
    this.details = true;
    this.describe(item);
  }

  private closeDetails(): void {
    const id = this.selected?.id;
    this.details = false;
    // Back to the button that opened them.
    void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>(`[data-info="${id}"]`)?.focus());
  }

  private describe(item: Item): void {
    this.detail = null;
    void Promise.all([
      item.kind === "file" && !item.mime.startsWith("image/") ? call<{ text: string | null }>("GET", `/drive/items/${item.id}/text`).catch(() => ({ text: null })) : Promise.resolve({ text: null }),
      call<{ people: { name: string; email: string; role: string }[]; groups: { name: string }[]; link: { url: string; expiresAt: number | null } | null }>("GET", `/drive/items/${item.id}/shares`).catch(() => null),
    ]).then(([text, access]) => {
      if (this.selected?.id === item.id) this.detail = { text: text.text, access };
    });
  }

  private async search(): Promise<void> {
    const q = this.query.trim();
    if (!q) {
      this.found = null;
      return;
    }
    try {
      const r = await call<{ results: { id: string; title: string; meta: { kind: string; size: number; mime: string }; at: number; mine: boolean }[] }>("GET", `/search?app=drive&q=${encodeURIComponent(q)}`);
      this.found = r.results.map((h) => ({ id: h.id, parent: "", kind: h.meta.kind === "folder" ? "folder" : "file", name: h.title, size: h.meta.size ?? 0, mime: h.meta.mime ?? "", version: 0, label: null, source: null, owner: null, mine: h.mine, modifiedAt: h.at, modifiedBy: null, trashedAt: null, role: null }));
    } catch (e) {
      this.error = e instanceof ApiError ? e.message : String(e);
    }
  }

  private async openMenu(): Promise<void> {
    this.menu = !this.menu;
    if (!this.menu) return;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }

  /** The name dialog, for a new folder or document. */
  private ask(what: "folder" | "document"): void {
    this.menu = false;
    this.making = what;
    const dialog = this.renderRoot.querySelector<HTMLDialogElement>("dialog.folder")!;
    dialog.querySelector<HTMLInputElement>("input")!.value = "";
    dialog.showModal();
  }

  private async make(e: Event): Promise<void> {
    e.preventDefault();
    const dialog = this.renderRoot.querySelector<HTMLDialogElement>("dialog.folder")!;
    const input = dialog.querySelector<HTMLInputElement>("input")!;
    const name = input.value.trim();
    try {
      if (this.making === "document") {
        const made = await call<{ id: string }>("POST", "/docs/documents", { parent: this.folder, name });
        dialog.close();
        go(`/docs?doc=${encodeURIComponent(made.id)}`);
        return;
      }
      await call("POST", "/drive/folders", { parent: this.folder, name });
      dialog.close();
      input.value = "";
      await this.load();
    } catch (err) {
      this.error = err instanceof ApiError ? err.message : String(err);
      dialog.close();
    }
  }

  private pick(): void {
    this.renderRoot.querySelector<HTMLInputElement>("input.files")?.click();
  }

  /** Uploads in parts, one file after another. */
  private async upload(files: File[]): Promise<void> {
    const start = this.uploads.length;
    this.uploads = [...this.uploads, ...files.map((f) => ({ name: f.name, size: f.size, sent: 0, failed: false, done: false }))];
    const parent = this.section === "mine" ? this.folder : "";
    for (const [n, file] of files.entries()) {
      const index = start + n;
      const update = (change: Partial<Upload>) => {
        this.uploads = this.uploads.map((u, i) => (i === index ? { ...u, ...change } : u));
      };
      try {
        const begun = await call<{ id: string; partSize: number }>("POST", "/drive/uploads", { parent, name: file.name, size: file.size, mime: file.type });
        const parts = Math.max(1, Math.ceil(file.size / begun.partSize));
        for (let p = 0; p < parts; p++) {
          const chunk = file.slice(p * begun.partSize, (p + 1) * begun.partSize);
          const r = await fetch(`/api/v1/drive/uploads/${begun.id}/parts/${p}`, { method: "PUT", headers: { "X-Requested-With": "ortus", "Content-Type": "application/octet-stream" }, body: chunk });
          if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? r.statusText);
          update({ sent: Math.min(file.size, (p + 1) * begun.partSize) });
        }
        await call("POST", `/drive/uploads/${begun.id}/finish`);
        update({ done: true, sent: file.size });
      } catch (e) {
        update({ failed: true });
        this.error = e instanceof ApiError ? e.message : e instanceof Error ? e.message : String(e);
      }
    }
    await this.load();
    await this.refreshTree();
    window.setTimeout(() => {
      if (this.uploads.every((u) => u.done || u.failed)) this.uploads = [];
    }, 4000);
  }

  private async act(item: Item, what: "star" | "unstar" | "trash" | "restore" | "forever"): Promise<void> {
    try {
      if (what === "star" || what === "unstar") await call("PATCH", `/drive/items/${item.id}`, { starred: what === "star" });
      else if (what === "trash") await call("DELETE", `/drive/items/${item.id}`);
      else if (what === "restore") await call("POST", `/drive/items/${item.id}/restore`);
      else await call("DELETE", `/drive/items/${item.id}?forever=1`);
      this.select(null);
      await this.load();
      if (item.kind === "folder" || what === "trash" || what === "restore") await this.refreshTree();
    } catch (e) {
      this.error = e instanceof ApiError ? e.message : String(e);
    }
  }

  /** Who else has an item, in short, for a chip's tooltip. */
  private accessText(item: Item): string {
    const a = item.access;
    if (!a) return "";
    const parts: string[] = [];
    if (a.groups.length) parts.push(a.groups.join(", "));
    if (a.people) parts.push(t(this.localize, "nPeople", { count: a.people + 1 }));
    if (a.link) parts.push(t(this.localize, "linkView"));
    return parts.join(" · ");
  }

  private canAdd(): boolean {
    return this.section !== "mine" || this.myRole === "owner" || this.myRole === "edit";
  }

  override render() {
    const list = this.found ?? this.items;
    const sectionName = t(this.localize, SECTIONS.find(([id]) => id === this.section)?.[1] ?? "myDrive");
    const here = this.found ? t(this.localize, "results", { q: this.query }) : this.section === "mine" ? (this.path[this.path.length - 1]?.name ?? t(this.localize, "myDrive")) : sectionName;
    const inMine = this.section === "mine" && !this.found;
    return html`<header>
        <input class="input search" type="search" placeholder=${t(this.localize, "searchFiles")} aria-label=${t(this.localize, "searchFiles")} .value=${this.query} @input=${(e: Event) => (this.query = (e.target as HTMLInputElement).value)} @keydown=${(e: KeyboardEvent) => e.key === "Enter" && this.search()} />
      </header>
      <div class="body ${this.dropping ? "drop" : ""} ${this.details && this.selected ? "detail-open" : ""}" @dragover=${(e: DragEvent) => (e.preventDefault(), (this.dropping = true))} @dragleave=${() => (this.dropping = false)} @drop=${(e: DragEvent) => {
        e.preventDefault();
        this.dropping = false;
        const files = [...(e.dataTransfer?.files ?? [])];
        if (files.length) void this.upload(files);
      }}>
        <aside class="side">
          <input class="files sr" type="file" multiple aria-hidden="true" tabindex="-1" @change=${(e: Event) => {
            const input = e.target as HTMLInputElement;
            void this.upload([...(input.files ?? [])]);
            input.value = "";
          }} />
          <nav class="places" aria-label=${t(this.localize, "drive")}>
            <ul>
              ${SECTIONS.map(([id, key]) =>
                id === "mine"
                  ? html`<li>
                      <div class="node">
                        ${this.twist("", t(this.localize, "myDrive"))}
                        <button class="place" aria-current=${this.section === "mine" && !this.folder && !this.found ? "page" : "false"} @click=${() => this.show("mine")}><span>${t(this.localize, key)}</span></button>
                      </div>
                      ${this.renderBranch("")}
                    </li>`
                  : html`<li><button class="place" aria-current=${this.section === id && !this.found ? "page" : "false"} @click=${() => this.show(id)}><span>${t(this.localize, key)}</span>${id === "shared" && this.sharedCount ? html`<small>${this.sharedCount}</small>` : nothing}</button></li>`,
              )}
            </ul>
          </nav>
          ${this.quota
            ? html`<div class="quota">
                ${this.quota.quota
                  ? html`<div class="bar" role="meter" aria-label=${t(this.localize, "storageUsed")} aria-valuemin="0" aria-valuemax=${this.quota.quota} aria-valuenow=${this.quota.used} aria-valuetext=${t(this.localize, "usedOf", { used: sizeText(this.quota.used), quota: sizeText(this.quota.quota) })}><span .style=${`inline-size: ${Math.min(100, (100 * this.quota.used) / this.quota.quota)}%`}></span></div>
                      <span>${t(this.localize, "usedOf", { used: sizeText(this.quota.used), quota: sizeText(this.quota.quota) })}</span>`
                  : html`<span>${t(this.localize, "used", { used: sizeText(this.quota.used) })}</span>`}
              </div>`
            : nothing}
        </aside>
        <main>
          ${inMine && this.folder
            ? html`<nav class="crumbs" aria-label=${t(this.localize, "folderPath")}>
                <button @click=${() => this.openFolder("")}>${t(this.localize, "myDrive")}</button>
                ${this.path.map((p, i) => html`<span aria-hidden="true">/</span>${i === this.path.length - 1 ? html`<span aria-current="page" dir="auto">${p.name}</span>` : html`<button dir="auto" @click=${() => this.openFolder(p.id)}>${p.name}</button>`}`)}
              </nav>`
            : nothing}
          <div class="top">
            <h1 dir="auto">${here}</h1>
            <div class="views" role="group" aria-label=${t(this.localize, "view")}>
              <button aria-pressed=${this.grid ? "false" : "true"} aria-label=${t(this.localize, "listView")} @click=${() => this.setGrid(false)}>☰</button>
              <button aria-pressed=${this.grid ? "true" : "false"} aria-label=${t(this.localize, "gridView")} @click=${() => this.setGrid(true)}>▦</button>
            </div>
            ${this.canAdd()
              ? html`<div class="new" @focusout=${(e: FocusEvent) => {
                  const next = e.relatedTarget as Node | null;
                  if (!next || !(e.currentTarget as HTMLElement).contains(next)) this.menu = false;
                }}>
                  <button class="button" aria-haspopup="menu" aria-expanded=${this.menu ? "true" : "false"} @click=${this.openMenu}><span aria-hidden="true">+</span>${t(this.localize, "new")}</button>
                  ${this.menu
                    ? html`<div role="menu" aria-label=${t(this.localize, "new")} @keydown=${(e: KeyboardEvent) => menuKeys(e, () => (this.menu = false))}>
                        <button role="menuitem" @click=${() => this.ask("folder")}>${t(this.localize, "newFolderItem")}</button>
                        ${this.docs ? html`<button role="menuitem" @click=${() => this.ask("document")}>${t(this.localize, "newDocumentItem")}</button>` : nothing}
                      </div>`
                    : nothing}
                </div>`
              : nothing}
            <button class="button" @click=${this.pick}>${t(this.localize, "upload")}</button>
            ${this.folder && inMine && (this.myRole === "owner" || this.myRole === "edit")
              ? html`<button class="button primary" @click=${() => go(`/drive?file=${encodeURIComponent(this.folder)}&share=1`)}>${t(this.localize, "shareFolder")}</button>`
              : nothing}
          </div>
          ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
          ${inMine && !this.folder && this.suggested.length
            ? html`<h2>${t(this.localize, "suggested")}</h2>
                <div class="suggested">
                  ${this.suggested.map(
                    (s) => html`<button class="card" @click=${() => this.open(s)}>
                      <span class="badge ${badge(s)}" aria-hidden="true">${badge(s)}</span>
                      <span><strong>${s.name}</strong><small>${s.note ?? (s.modifiedBy ? t(this.localize, "editedBy", { who: s.modifiedBy, when: whenText(s.modifiedAt) }) : whenText(s.modifiedAt))}</small></span>
                    </button>`,
                  )}
                </div>`
            : nothing}
          ${list.length ? (this.grid ? this.renderGrid(list) : this.renderTable(list)) : html`<p class="empty" role="status">${this.found ? t(this.localize, "noResults") : this.listed === "trash" ? t(this.localize, "trashEmpty") : t(this.localize, "emptyFolder")}</p>`}
          ${inMine && this.canAdd()
            ? html`<div class="dropzone">
                <p>${t(this.localize, "dropHere", { folder: here })}</p>
                <button @click=${this.pick}>${t(this.localize, "chooseFiles")}</button>
              </div>`
            : nothing}
        </main>
        ${this.details && this.selected ? html`<aside class="details">${this.renderDetail(this.selected)}</aside>` : nothing}
      </div>
      ${this.uploads.length ? this.renderUploads() : nothing}
      <dialog class="folder" aria-label=${t(this.localize, this.making === "folder" ? "newFolder" : "newDocument")}>
        <form @submit=${this.make}>
          <h2>${t(this.localize, this.making === "folder" ? "newFolder" : "newDocument")}</h2>
          <label>${t(this.localize, this.making === "folder" ? "folderName" : "documentName")}<input class="input" required maxlength="255" /></label>
          <div class="row">
            <button type="button" class="button" @click=${() => this.renderRoot.querySelector<HTMLDialogElement>("dialog.folder")?.close()}>${t(this.localize, "cancel")}</button>
            <button class="button primary">${t(this.localize, "create")}</button>
          </div>
        </form>
      </dialog>`;
  }

  /** The button that opens or closes a folder's branch in the tree. */
  private twist(id: string, name: string) {
    return html`<button class="twist" aria-expanded=${this.expanded.has(id) ? "true" : "false"} aria-label=${t(this.localize, "foldersIn", { name })} @click=${() => this.expand(id)}>
      ${chevron()}
    </button>`;
  }

  /** A folder's subfolders in the tree, when its branch is open. */
  private renderBranch(parent: string): TemplateResult | typeof nothing {
    const kids = this.tree[parent];
    if (!this.expanded.has(parent) || !kids?.length) return nothing;
    return html`<ul class="tree">
      ${repeat(
        kids,
        (b) => b.id,
        (b) => html`<li>
          <div class="node">
            ${b.count ? this.twist(b.id, b.name) : html`<span class="twist" aria-hidden="true"></span>`}
            <button class="place" dir="auto" aria-current=${this.section === "mine" && this.folder === b.id && !this.found ? "page" : "false"} @click=${() => this.openFolder(b.id)}><span>${b.name}</span></button>
          </div>
          ${this.renderBranch(b.id)}
        </li>`,
      )}
    </ul>`;
  }

  private setGrid(on: boolean): void {
    this.grid = on;
    try {
      localStorage.setItem("ortus.drive.grid", on ? "1" : "0");
    } catch {
      /* no storage */
    }
  }

  /** A folder's item count, or a file's size. */
  private sizeOf(i: Item): string {
    if (i.kind === "folder") return i.count === undefined ? "" : t(this.localize, "nItems", { count: i.count });
    return sizeText(i.size);
  }

  private kind(i: Item) {
    const b = badge(i);
    return b === "DIR"
      ? html`<span class="kind DIR" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"></path></svg></span>`
      : html`<span class="kind ${b}" aria-hidden="true">${b}</span>`;
  }

  private infoButton(i: Item) {
    const on = this.details && this.selected?.id === i.id;
    return html`<button class="info" data-info=${i.id} aria-label=${t(this.localize, "detailsOf", { name: i.name })} aria-pressed=${on ? "true" : "false"} @click=${(e: Event) => (e.stopPropagation(), this.showDetails(i))}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 11v6M12 7.5v.5"></path></svg>
    </button>`;
  }

  private renderTable(list: Item[]) {
    const trash = this.listed === "trash";
    return html`<div class="table"><table>
      <thead>
        <tr>
          <th scope="col">${t(this.localize, "name")}</th>
          <th scope="col">${t(this.localize, "owner")}</th>
          <th scope="col">${t(this.localize, "modified")}</th>
          <th scope="col" class="end">${t(this.localize, "size")}</th>
          <th scope="col" class="act"><span class="sr">${t(this.localize, "details")}</span></th>
        </tr>
      </thead>
      <tbody>
        ${repeat(
          list,
          (i) => i.id,
          (i) => html`<tr class=${this.selected?.id === i.id ? "selected" : ""} @click=${() => this.select(i)} @dblclick=${() => this.open(i)}>
            <td class="first">
              <span class="cell">
                <button class="open" @click=${(e: Event) => (e.stopPropagation(), trash ? this.showDetails(i) : this.open(i))} @dblclick=${(e: Event) => e.stopPropagation()}>
                  ${this.kind(i)}<span class="name" dir="auto">${i.name}</span>
                </button>
                ${i.access && (i.access.people || i.access.groups.length) ? html`<span class="chip" title=${this.accessText(i)}>${t(this.localize, "chipShared")}</span>` : nothing}
                ${i.access?.link ? html`<span class="chip link" title=${this.accessText(i)}>${t(this.localize, "chipLink")}</span>` : nothing}
              </span>
            </td>
            <td dir="auto">${i.source === "mail" ? t(this.localize, "fromEmail") : i.mine ? t(this.localize, "you") : (i.owner ?? "")}</td>
            <td>${whenText(i.modifiedAt)}</td>
            <td class="end">${this.sizeOf(i)}</td>
            <td class="act">${trash ? html`<button class="button small" @click=${(e: Event) => (e.stopPropagation(), this.act(i, "restore"))}>${t(this.localize, "restore")}</button>` : this.infoButton(i)}</td>
          </tr>`,
        )}
      </tbody>
    </table></div>`;
  }

  private renderGrid(list: Item[]) {
    return html`<div class="grid">
      ${repeat(
        list,
        (i) => i.id,
        (i) => html`<div class="tile-wrap">
          <button class="tile ${this.selected?.id === i.id ? "selected" : ""}" @click=${() => (this.listed === "trash" ? this.showDetails(i) : this.open(i))} aria-label=${i.name}>
            ${i.mime.startsWith("image/") ? html`<img src="/api/v1/drive/items/${i.id}/thumbnail" alt="" loading="lazy" />` : html`<span class="ph" aria-hidden="true">${badge(i)}</span>`}
            <span class="name" dir="auto">${i.name}</span>
          </button>
          ${this.infoButton(i)}
        </div>`,
      )}
    </div>`;
  }

  private renderDetail(item: Item) {
    const d = this.detail;
    const people = d?.access?.people ?? [];
    const names = people.map((p) => (p.you ? t(this.localize, "you") : p.name.split(" ")[0])).join(", ");
    return html`<section class="detail" aria-label=${item.name}>
      <button class="button phone back" @click=${() => this.closeDetails()}><span aria-hidden="true">${document.dir === "rtl" ? "›" : "‹"}</span>${t(this.localize, "back")}</button>
      ${item.mime.startsWith("image/") ? html`<img class="thumb" src="/api/v1/drive/items/${item.id}/thumbnail" alt="" />` : html`<div class="page" aria-hidden="true">${(d?.text ?? "").slice(0, 600)}</div>`}
      <div class="head">
        <h3 dir="auto">${item.name}</h3>
        <button class="info desk" aria-label=${t(this.localize, "closeDetails")} @click=${() => this.closeDetails()}><span aria-hidden="true">×</span></button>
      </div>
      <p>${item.kind === "file" ? `${sizeText(item.size)} · ` : item.count !== undefined ? `${this.sizeOf(item)} · ` : ""}${item.modifiedBy ? t(this.localize, "editedBy", { who: item.modifiedBy, when: whenText(item.modifiedAt) }) : whenText(item.modifiedAt)}</p>
      ${people.length ? html`<p>${t(this.localize, "whoHasAccess")}</p><span class="who">${names}${d?.access?.groups.length ? `, ${d.access.groups.map((g) => g.name).join(", ")}` : ""}</span>` : nothing}
      ${d?.access?.link ? html`<span class="link">${t(this.localize, "linkView")}${d.access.link.expiresAt ? ` · ${t(this.localize, "expires", { when: new Intl.DateTimeFormat(document.documentElement.lang || "en", { day: "numeric", month: "short" }).format(new Date(d.access.link.expiresAt)) })}` : ""}</span>` : nothing}
      <div class="actions">
        ${this.listed === "trash"
          ? html`<button class="button" @click=${() => this.act(item, "restore")}>${t(this.localize, "restore")}</button>${item.mine ? html`<button class="button" @click=${() => this.act(item, "forever")}>${t(this.localize, "deleteForever")}</button>` : nothing}`
          : html`<button class="button primary" @click=${() => this.open(item)}>${t(this.localize, "open")}</button>
              <button class="button" @click=${() => this.act(item, "star")}>${t(this.localize, "star")}</button>
              ${item.role === "owner" || item.role === "edit" ? html`<button class="button" @click=${() => this.act(item, "trash")}>${t(this.localize, "moveToTrash")}</button>` : nothing}`}
      </div>
    </section>`;
  }

  private renderUploads() {
    const total = this.uploads.reduce((a, u) => a + u.size, 0);
    const sent = this.uploads.reduce((a, u) => a + u.sent, 0);
    const current = this.uploads.find((u) => !u.done && !u.failed) ?? this.uploads[this.uploads.length - 1]!;
    const busy = this.uploads.filter((u) => !u.done && !u.failed).length;
    return html`<section class="uploads" aria-label=${t(this.localize, "uploading", { count: this.uploads.length })} role="status">
      <p><strong>${busy ? t(this.localize, "uploading", { count: this.uploads.length }) : t(this.localize, "uploaded", { count: this.uploads.filter((u) => u.done).length })}</strong></p>
      <p><small>${current.name} · ${sizeText(current.size)} · ${Math.round((100 * current.sent) / Math.max(1, current.size))}%</small></p>
      <div class="bar"><span .style=${`inline-size: ${Math.round((100 * sent) / Math.max(1, total))}%`}></span></div>
    </section>`;
  }
}
