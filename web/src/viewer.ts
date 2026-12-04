// A file opened (board WebFilePreview): its preview (images, PDF drawn by
// pdf.js, the text of documents), its versions, sending it by mail, and
// the share dialog with people, groups and the link.
import { ApiError, LitElement, LocalizeController, call, controls, css, customElement, html, nothing, repeat, state } from "ortus-kit";
import { badge, chevron, go, sizeText, whenText, type Item } from "./drive.js";
import { t } from "./i18n.js";

interface Shares {
  people: { share?: string; name: string; email: string; role: string; you?: boolean }[];
  groups: { share: string; group: string; name: string; role: string }[];
  outside: { share: string; email: string; url: string; expiresAt: number | null; opened: number }[];
  link: { share: string; url: string; expiresAt: number | null; password: boolean; noDownload: boolean; opened: number } | null;
  label: string | null;
}

/** Someone or a group to share with, as the suggestions show them. */
type Suggestion = { kind: "person"; name: string; email: string } | { kind: "group"; id: string; name: string; members: number };

const ROLES: [string, "canView" | "canComment" | "canEdit"][] = [
  ["view", "canView"],
  ["comment", "canComment"],
  ["edit", "canEdit"],
];

/** Up to two letters for an avatar. */
function initials(name: string): string {
  const words = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? words[0]?.[1] ?? "")).toUpperCase();
}

interface Version {
  version: number;
  size: number;
  createdAt: number;
  createdBy: string | null;
}

/** Draws a PDF's pages into canvases (pdf.js, no scripts from the file). */
async function drawPdf(url: string, into: HTMLElement, headers: Record<string, string> = {}): Promise<void> {
  const pdfjs = await import("pdfjs-dist");
  // Beside app.js (see vite.config.ts); a plain string so the bundler leaves it.
  const worker = "pdf.worker.min.js";
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(`./${worker}`, import.meta.url).href;
  const doc = await pdfjs.getDocument({ url, httpHeaders: headers, isEvalSupported: false, enableXfa: false }).promise;
  into.replaceChildren();
  for (let n = 1; n <= Math.min(doc.numPages, 50); n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1.4 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.setAttribute("aria-label", `${n}`);
    into.append(canvas);
    await page.render({ canvasContext: canvas.getContext("2d")!, viewport }).promise;
  }
}

export { drawPdf };

@customElement("ortus-drive-file")
export class OrtusDriveFile extends LitElement {
  static override styles = [
    controls,
    css`
      :host {
        display: grid;
        grid-template-rows: auto 1fr;
        min-block-size: var(--ortus-screen, 100vh);
        color: var(--ortus-text);
      }
      header {
        display: flex;
        align-items: center;
        gap: 14px;
        padding-block: 14px;
        padding-inline: 24px;
        border-block-end: 1px solid var(--ortus-line);
      }
      .back {
        inline-size: 36px;
        block-size: 36px;
        border: 0;
        background: none;
        color: var(--ortus-text);
        font-size: 18px;
        cursor: pointer;
      }
      .badge {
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
      h1 {
        margin: 0;
        font-size: 16px;
      }
      header small {
        display: block;
        color: var(--ortus-text-3);
        font-size: 13px;
      }
      .spacer {
        flex: 1;
      }
      main {
        display: grid;
        justify-items: center;
        align-content: start;
        padding: 32px;
        overflow: auto;
      }
      .pages {
        display: grid;
        gap: 16px;
        justify-items: center;
      }
      .pages canvas,
      .picture {
        max-inline-size: min(100%, 900px);
        block-size: auto;
        border-radius: 6px;
        background: #fff;
      }
      .text {
        inline-size: min(100%, 760px);
        min-block-size: 60vh;
        padding: 48px;
        box-sizing: border-box;
        border-radius: 6px;
        background: #f4f5f8;
        color: #1b1d24;
        white-space: pre-wrap;
        line-height: 1.6;
        font-size: 15px;
      }
      .none {
        display: grid;
        gap: 14px;
        justify-items: center;
        padding: 64px;
        color: var(--ortus-text-2);
      }
      dialog {
        inline-size: min(600px, calc(100vw - 32px));
        max-inline-size: calc(100vw - 16px);
        max-block-size: calc(100vh - 32px);
        box-sizing: border-box;
        padding: 0;
        border-radius: 20px;
        border: 1px solid var(--ortus-glass-line);
        background: var(--ortus-glass-strong);
        box-shadow: var(--ortus-glass-shadow);
        backdrop-filter: blur(20px);
        color: var(--ortus-text);
      }
      dialog::backdrop {
        background: rgb(5 6 10 / 0.6);
      }
      form {
        display: grid;
        gap: 16px;
        padding: 22px;
      }
      form > * {
        min-inline-size: 0;
      }
      form h2 {
        margin: 0;
        font-size: 18px;
        font-weight: 600;
        overflow-wrap: anywhere;
      }
      h3 {
        margin: 0;
        font-size: 14px;
        font-weight: 600;
      }
      .finder {
        position: relative;
        display: grid;
        gap: 6px;
      }
      .finder > label {
        margin: 0;
        font-size: 13px;
        color: var(--ortus-text-2);
      }
      .add {
        display: flex;
        gap: 10px;
      }
      .add input {
        flex: 1;
        min-inline-size: 0;
        background: var(--ortus-field);
      }
      .add input[aria-expanded="true"] {
        border-color: var(--ortus-accent);
      }
      [role="listbox"] {
        position: absolute;
        inset-block-start: 100%;
        inset-inline: 0;
        z-index: 4;
        margin: 4px 0 0;
        padding: 6px;
        list-style: none;
        display: grid;
        gap: 2px;
        border-radius: 12px;
        border: 1px solid var(--ortus-line-strong);
        background: var(--ortus-surface-raised);
        box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
      }
      [role="option"] {
        display: flex;
        align-items: center;
        gap: 10px;
        min-block-size: 44px;
        padding-block: 4px;
        padding-inline: 10px;
        box-sizing: border-box;
        border-radius: 8px;
        cursor: pointer;
        font-size: 14px;
      }
      [role="option"]:hover {
        background: var(--ortus-hover);
      }
      [role="option"][aria-selected="true"] {
        background: var(--ortus-accent-soft);
        outline: 1px solid var(--ortus-accent);
        outline-offset: -1px;
      }
      [role="option"] > span:not(.avatar) {
        flex: 1;
        min-inline-size: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      [role="option"] small {
        flex: none;
        font-size: 12px;
        color: var(--ortus-text-3);
      }
      ul {
        margin: 0;
        padding: 0;
        list-style: none;
        display: grid;
        gap: 4px;
      }
      li.person {
        display: flex;
        align-items: center;
        gap: 12px;
        min-block-size: 52px;
      }
      li.person > span:not(.avatar) {
        flex: 1;
        min-inline-size: 0;
      }
      li.person > span > span {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      li.person small {
        display: block;
        font-size: 12px;
        color: var(--ortus-text-3);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      li.person small.outside {
        color: var(--ortus-orange);
      }
      li.person > span.no-remove {
        flex: none;
      }
      li.person > span.fixed {
        flex: none;
        box-sizing: border-box;
        inline-size: 140px;
        padding-inline: 11px;
        font-size: 13px;
        color: var(--ortus-text-2);
      }
      li.person > span.no-remove {
        inline-size: 36px;
      }
      .avatar {
        flex: none;
        display: grid;
        place-items: center;
        inline-size: 36px;
        block-size: 36px;
        border-radius: 50%;
        background: #2b3352;
        color: #dfe5ff;
        font-weight: 600;
        font-size: 13px;
      }
      .avatar.owner {
        background: #16302d;
        color: #a6efe7;
      }
      .avatar.group {
        border-radius: 10px;
        background: #16302d;
        color: #a6efe7;
      }
      .avatar.outside {
        background: #3a2a1c;
        color: #ffd2a8;
      }
      [role="option"] .avatar {
        inline-size: 28px;
        block-size: 28px;
        font-size: 11px;
      }
      select.input,
      .options input,
      .advanced select {
        box-sizing: border-box;
        block-size: 40px;
        padding-inline: 10px;
        border-radius: 10px;
        border: 1px solid var(--ortus-line-input);
        background-color: var(--ortus-field);
        color: var(--ortus-text);
        font: inherit;
        font-size: 14px;
      }
      li.person select {
        flex: none;
        inline-size: 140px;
      }
      .remove {
        flex: none;
        display: grid;
        place-items: center;
        inline-size: 36px;
        block-size: 36px;
        padding: 0;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--ortus-text-3);
        font: inherit;
        font-size: 18px;
        cursor: pointer;
      }
      .remove:hover {
        background: var(--ortus-hover);
        color: var(--ortus-text);
      }
      .linkbox {
        display: grid;
        gap: 12px;
        padding: 14px;
        border-radius: 14px;
        border: 1px solid var(--ortus-line);
        background: var(--ortus-surface);
      }
      .linkbox > * {
        min-inline-size: 0;
      }
      .linkbox .head {
        display: flex;
        align-items: center;
        gap: 12px;
      }
      .linkbox .head h3 {
        flex: 1;
      }
      input[role="switch"] {
        appearance: none;
        -webkit-appearance: none;
        position: relative;
        flex: none;
        inline-size: 40px;
        block-size: 22px;
        margin: 0;
        border-radius: 11px;
        border: 1px solid var(--ortus-line-input);
        background: var(--ortus-field);
        cursor: pointer;
        transition: background calc(150ms * var(--ortus-motion, 1));
      }
      input[role="switch"]::before {
        content: "";
        position: absolute;
        inset-block-start: 2px;
        inset-inline-start: 2px;
        inline-size: 16px;
        block-size: 16px;
        border-radius: 50%;
        background: var(--ortus-text-3);
        transition: inset-inline-start calc(150ms * var(--ortus-motion, 1));
      }
      input[role="switch"]:checked {
        border-color: var(--ortus-accent);
        background: var(--ortus-accent);
      }
      input[role="switch"]:checked::before {
        inset-inline-start: 20px;
        background: var(--ortus-bg);
      }
      input[role="switch"]:focus-visible {
        outline: 2px solid var(--ortus-accent);
        outline-offset: 2px;
      }
      label.switch {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 0;
        min-block-size: 44px;
        font-size: 14px;
        color: var(--ortus-text);
        cursor: pointer;
      }
      .url {
        display: flex;
        gap: 8px;
        align-items: center;
        min-inline-size: 0;
        font-family: var(--ortus-mono, monospace);
        color: var(--ortus-accent);
        font-size: 13px;
      }
      .url span {
        flex: 1;
        min-inline-size: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .options {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
        min-inline-size: 0;
      }
      .options label,
      label.field {
        display: grid;
        gap: 6px;
        margin: 0;
        min-inline-size: 0;
        font-size: 13px;
        color: var(--ortus-text-2);
      }
      .options input {
        inline-size: 100%;
        min-inline-size: 0;
      }
      .note {
        margin: 0;
        font-size: 12px;
        color: var(--ortus-text-3);
      }
      details.advanced {
        border-radius: 14px;
        border: 1px solid var(--ortus-line);
      }
      details.advanced summary {
        display: flex;
        align-items: center;
        gap: 8px;
        list-style: none;
        min-block-size: 44px;
        padding-inline: 14px;
        font-size: 14px;
        font-weight: 500;
        color: var(--ortus-text-2);
        cursor: pointer;
      }
      details.advanced summary::-webkit-details-marker {
        display: none;
      }
      details.advanced summary svg {
        transition: transform calc(150ms * var(--ortus-motion, 1));
      }
      details.advanced[open] summary svg {
        transform: rotate(90deg);
      }
      details.advanced[open] summary svg.rtl {
        transform: rotate(-90deg);
      }
      details.advanced summary:focus-visible {
        outline: 2px solid var(--ortus-accent);
        outline-offset: 2px;
        border-radius: 14px;
      }
      details.advanced .inside {
        display: grid;
        gap: 12px;
        padding: 0 14px 14px;
      }
      .foot {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .foot small {
        color: var(--ortus-text-3);
      }
      .foot .button {
        block-size: 44px;
        font-size: 14px;
      }
      .foot .check {
        flex: 1;
      }
      .error {
        margin: 0;
        color: var(--ortus-red);
        font-size: 14px;
      }
      .check {
        display: flex;
        gap: 10px;
        align-items: center;
        margin: 0;
        min-block-size: 44px;
        font-size: 14px;
        color: var(--ortus-text);
        cursor: pointer;
      }
      .check input {
        flex: none;
        inline-size: 20px;
        block-size: 20px;
        margin: 0;
      }
      .copied {
        margin: 0;
        font-size: 13px;
        color: var(--ortus-teal);
      }
      /* A phone: the header's buttons wrap under the name, the page fills
         the width, the share dialog stacks. */
      @media (max-width: 720px) {
        :host {
          grid-template-columns: minmax(0, 1fr);
        }
        header {
          flex-wrap: wrap;
          gap: 8px 10px;
          padding-block: 10px;
          padding-inline: 8px 12px;
        }
        header > div {
          flex: 1;
          min-inline-size: 0;
        }
        h1 {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .spacer {
          flex-basis: 100%;
          block-size: 0;
        }
        .back {
          inline-size: 44px;
          block-size: 44px;
        }
        .button {
          min-block-size: 44px;
        }
        main {
          padding: 12px;
        }
        .text {
          padding: 20px;
        }
        .none {
          padding: 24px;
        }
        form {
          padding: 16px;
        }
        .add input {
          block-size: 44px;
        }
        .options {
          grid-template-columns: minmax(0, 1fr);
        }
        li.person {
          gap: 8px;
        }
        li.person select,
        li.person > span.fixed {
          inline-size: 118px;
        }
        li.person > span.no-remove {
          inline-size: 44px;
        }
        select.input,
        .options input,
        .advanced select {
          block-size: 44px;
        }
        .remove {
          inline-size: 44px;
          block-size: 44px;
        }
        .foot .check {
          flex-basis: 100%;
        }
        .foot .button {
          flex: 1;
        }
      }
    `,
  ];

  private readonly localize = new LocalizeController(this);
  @state() private item: Item | null = null;
  @state() private text: string | null = null;
  @state() private shares: Shares | null = null;
  @state() private versionList: Version[] = [];
  @state() private error = "";
  @state() private reason = "";
  @state() private needsReason = false;
  @state() private shareRole = "edit";
  @state() private labels: { id: string; name: string }[] = [];
  /** Tell colleagues added that something was shared with them. */
  @state() private notify = true;
  @state() private advanced = false;
  @state() private typing = "";
  @state() private suggestions: Suggestion[] = [];
  @state() private active = -1;
  @state() private copied = false;
  /** The people app is installed: its directory and groups suggest. */
  private people: Promise<boolean> | null = null;
  private groupList: { id: string; name: string; members: number }[] | null = null;
  private suggestTimer = 0;

  private fileId(): string {
    return new URLSearchParams(location.search).get("file") ?? "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      this.item = await call<Item>("GET", `/drive/items/${encodeURIComponent(this.fileId())}`);
      await this.updateComplete;
      await this.preview();
      if (new URLSearchParams(location.search).get("share") === "1") void this.openShare();
    } catch (e) {
      this.error = e instanceof ApiError ? e.message : String(e);
    }
  }

  private async preview(): Promise<void> {
    const item = this.item;
    if (!item || item.kind === "folder") return;
    if (item.mime === "application/pdf" || item.name.toLowerCase().endsWith(".pdf")) {
      const into = this.renderRoot.querySelector<HTMLElement>(".pages");
      if (into) await drawPdf(`/api/v1/drive/items/${item.id}/content?inline=1`, into).catch(() => (this.text = null));
      return;
    }
    if (!item.mime.startsWith("image/")) {
      this.text = (await call<{ text: string | null }>("GET", `/drive/items/${item.id}/text`).catch(() => ({ text: null }))).text;
    }
  }

  private async openShare(): Promise<void> {
    this.error = "";
    this.needsReason = false;
    this.typing = "";
    this.suggestions = [];
    this.copied = false;
    this.shares = await call<Shares>("GET", `/drive/items/${this.item!.id}/shares`);
    if (this.item!.role === "owner" && !this.labels.length) this.labels = (await call<{ labels: { id: string; name: string }[] }>("GET", "/drive/labels").catch(() => ({ labels: [] }))).labels;
    this.people ??= call<{ apps: { id: string }[] }>("GET", "/apps")
      .then((r) => r.apps.some((a) => a.id === "people"))
      .catch(() => false);
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLDialogElement>("dialog.share")?.showModal();
  }

  /** Colleagues and groups matching what is typed, not yet in. */
  private async suggest(): Promise<void> {
    const q = this.typing.trim();
    if (!q || !(await this.people)) {
      this.suggestions = [];
      return;
    }
    try {
      const [found, groups] = await Promise.all([
        call<{ people: { name: string; email: string }[] }>("GET", `/people/directory?q=${encodeURIComponent(q)}`),
        this.groupList ? Promise.resolve({ groups: this.groupList }) : call<{ groups: { id: string; name: string; members: number }[] }>("GET", "/people/groups"),
      ]);
      this.groupList = groups.groups;
      if (this.typing.trim() !== q) return;
      const s = this.shares;
      const inEmails = new Set((s?.people ?? []).map((p) => p.email.toLowerCase()));
      const inGroups = new Set((s?.groups ?? []).map((g) => g.group));
      const lower = q.toLowerCase();
      this.suggestions = [
        ...found.people.filter((p) => !inEmails.has(p.email.toLowerCase())).slice(0, 6).map((p): Suggestion => ({ kind: "person", name: p.name, email: p.email })),
        ...groups.groups.filter((g) => !inGroups.has(g.id) && g.name.toLowerCase().includes(lower)).slice(0, 3).map((g): Suggestion => ({ kind: "group", ...g })),
      ];
      this.active = this.suggestions.length ? 0 : -1;
    } catch {
      this.suggestions = [];
    }
  }

  private onFinderKey(e: KeyboardEvent): void {
    const n = this.suggestions.length;
    if (e.key === "ArrowDown" && n) {
      e.preventDefault();
      this.active = (this.active + 1) % n;
    } else if (e.key === "ArrowUp" && n) {
      e.preventDefault();
      this.active = (this.active - 1 + n) % n;
    } else if (e.key === "Escape" && n) {
      // Only the suggestions close, not the dialog.
      e.preventDefault();
      e.stopPropagation();
      this.suggestions = [];
    } else if (e.key === "Enter") {
      e.preventDefault();
      const picked = this.active >= 0 ? this.suggestions[this.active] : undefined;
      void (picked ? this.pickSuggestion(picked) : this.addPerson(e));
    }
  }

  private async pickSuggestion(s: Suggestion): Promise<void> {
    if (await this.share(s.kind === "group" ? { group: s.id } : { email: s.email })) this.renderRoot.querySelector<HTMLInputElement>("input.who")?.focus();
  }

  private async addPerson(e: Event): Promise<void> {
    e.preventDefault();
    const who = this.typing.trim();
    if (!who) return;
    await this.share({ email: who });
  }

  /** Shares with an address or a group, in the role for people added. */
  private async share(target: { email: string } | { group: string }): Promise<boolean> {
    try {
      const typed = this.typing;
      this.shares = await call<Shares>("POST", `/drive/items/${this.item!.id}/shares`, { ...target, role: this.shareRole, notify: this.notify, reason: this.reason || undefined });
      // What was typed since stays.
      if (this.typing === typed) this.typing = "";
      this.suggestions = [];
      this.active = -1;
      this.needsReason = false;
      this.reason = "";
      this.error = "";
      return true;
    } catch (err) {
      this.reasonNeeded(err);
      this.error = err instanceof ApiError ? err.message : String(err);
      return false;
    }
  }

  /** A new role for someone who has access: shared again, quietly. */
  private async changeRole(e: Event, target: { email: string } | { group: string }, was: string): Promise<void> {
    const select = e.target as HTMLSelectElement;
    try {
      this.shares = await call<Shares>("POST", `/drive/items/${this.item!.id}/shares`, { ...target, role: select.value, notify: false, reason: this.reason || undefined });
      this.error = "";
    } catch (err) {
      select.value = was;
      this.reasonNeeded(err);
      this.error = err instanceof ApiError ? err.message : String(err);
    }
  }

  /** A label that warns asks for a reason, which is under Advanced. */
  private reasonNeeded(err: unknown): void {
    if (err instanceof ApiError && err.code === "needs_reason") {
      this.needsReason = true;
      this.advanced = true;
    }
  }

  private async makeLink(options: { expiresAt?: number | null; password?: string; noDownload?: boolean }): Promise<boolean> {
    try {
      const link = this.shares?.link;
      if (link) {
        // The link stays; only its settings change.
        this.shares = await call<Shares>("PATCH", `/drive/shares/${link.share}`, { expiresAt: options.expiresAt === undefined ? undefined : (options.expiresAt ?? 0), password: options.password, noDownload: options.noDownload });
        this.error = "";
        return true;
      }
      this.shares = await call<Shares>("POST", `/drive/items/${this.item!.id}/link`, { expiresAt: options.expiresAt ?? this.shares?.link?.expiresAt ?? null, password: options.password, noDownload: options.noDownload ?? this.shares?.link?.noDownload ?? false, reason: this.reason || undefined });
      this.error = "";
      return true;
    } catch (err) {
      this.reasonNeeded(err);
      this.error = err instanceof ApiError ? err.message : String(err);
      return false;
    }
  }

  /** The link switch: on makes the link, off stops it. */
  private async switchLink(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const on = input.checked;
    const done = on ? await this.makeLink({}) : this.shares?.link ? await this.unshare(this.shares.link.share) : true;
    // Refused: the switch goes back (the state did not change).
    if (!done) input.checked = !on;
  }

  /** The link anyone may use, or else this item's address for those with access. */
  private async copyLink(): Promise<void> {
    const item = this.item!;
    const url = this.shares?.link?.url ?? `${location.origin}${item.kind === "folder" ? `/drive?folder=${encodeURIComponent(item.id)}` : item.mime === "application/vnd.ortus.doc" ? `/docs?doc=${encodeURIComponent(item.id)}` : `/drive?file=${encodeURIComponent(item.id)}`}`;
    try {
      await navigator.clipboard.writeText(url);
      this.copied = true;
      window.setTimeout(() => (this.copied = false), 3000);
    } catch {
      this.error = url;
    }
  }

  private async setLabel(label: string): Promise<void> {
    try {
      const r = await call<Shares & { removed: number }>("PUT", `/drive/items/${this.item!.id}/label`, { label: label || null });
      this.shares = r;
      this.error = r.removed ? t(this.localize, "sharesRemoved", { count: r.removed }) : "";
    } catch (err) {
      this.error = err instanceof ApiError ? err.message : String(err);
    }
  }

  private async unshare(share: string): Promise<boolean> {
    try {
      this.shares = await call<Shares>("DELETE", `/drive/shares/${share}`);
      this.error = "";
      return true;
    } catch (err) {
      this.error = err instanceof ApiError ? err.message : String(err);
      return false;
    }
  }

  private async openVersions(): Promise<void> {
    this.versionList = (await call<{ versions: Version[] }>("GET", `/drive/items/${this.item!.id}/versions`)).versions;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLDialogElement>("dialog.versions")?.showModal();
  }

  private async restoreVersion(v: number): Promise<void> {
    try {
      this.item = await call<Item>("POST", `/drive/items/${this.item!.id}/versions/${v}/restore`);
      this.renderRoot.querySelector<HTMLDialogElement>("dialog.versions")?.close();
      await this.preview();
    } catch (err) {
      this.error = err instanceof ApiError ? err.message : String(err);
    }
  }

  private sendByEmail(): void {
    const item = this.item!;
    const link = `${location.origin}/drive?file=${encodeURIComponent(item.id)}`;
    go(`/mail/compose?subject=${encodeURIComponent(item.name)}&text=${encodeURIComponent(link)}`);
  }

  override render() {
    const item = this.item;
    if (!item) return html`${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}`;
    const canShare = item.role === "owner" || item.role === "edit";
    const isPdf = item.mime === "application/pdf" || item.name.toLowerCase().endsWith(".pdf");
    return html`<header>
        <button class="back" aria-label=${t(this.localize, "back")} @click=${() => go(item.parent ? `/drive?folder=${encodeURIComponent(item.parent)}` : "/drive")}>${document.dir === "rtl" ? "›" : "‹"}</button>
        <span class="badge" aria-hidden="true">${badge(item)}</span>
        <div><h1 dir="auto">${item.name}</h1><small>${item.kind === "file" ? `${sizeText(item.size)} · ` : ""}${whenText(item.modifiedAt)}</small></div>
        <span class="spacer"></span>
        ${item.kind === "file" ? html`<button class="button" @click=${this.openVersions}>${t(this.localize, "versions")}</button><button class="button" @click=${this.sendByEmail}>${t(this.localize, "sendByEmail")}</button>` : nothing}
        ${item.kind === "file" ? html`<a class="button" href="/api/v1/drive/items/${item.id}/content" download=${item.name}>${t(this.localize, "download")}</a>` : nothing}
        ${canShare ? html`<button class="button primary" @click=${this.openShare}>${t(this.localize, "share")}</button>` : nothing}
      </header>
      <main>
        ${item.kind === "folder"
          ? html`<p class="none">${t(this.localize, "folderShareHint")}</p>`
          : item.mime.startsWith("image/")
            ? html`<img class="picture" src="/api/v1/drive/items/${item.id}/content?inline=1" alt=${item.name} />`
            : isPdf
              ? html`<div class="pages" aria-label=${item.name}></div>`
              : this.text
                ? html`<article class="text" dir="auto">${this.text}</article>`
                : html`<div class="none"><p>${t(this.localize, "noPreview")}</p><a class="button primary" href="/api/v1/drive/items/${item.id}/content" download=${item.name}>${t(this.localize, "download")}</a></div>`}
      </main>
      ${this.renderShare(item)} ${this.renderVersions()}`;
  }

  private renderShare(item: Item) {
    const s = this.shares;
    const roleName = (r: string) => t(this.localize, ROLES.find(([id]) => id === r)?.[1] ?? "canView");
    const roleSelect = (who: string, role: string, target: { email: string } | { group: string }) =>
      html`<select class="input" aria-label=${t(this.localize, "accessFor", { who })} @change=${(e: Event) => this.changeRole(e, target, role)}>
        ${ROLES.map(([r, key]) => html`<option value=${r} ?selected=${r === role}>${t(this.localize, key)}</option>`)}
      </select>`;
    const day = (ms: number | null) => (ms ? new Date(ms).toISOString().slice(0, 10) : "");
    const open = this.suggestions.length > 0;
    return html`<dialog class="share" aria-label=${t(this.localize, "shareNamed", { name: item.name })}>
      ${s
        ? html`<form method="dialog" @submit=${(e: SubmitEvent) => e.submitter && (e.submitter as HTMLButtonElement).value !== "done" && e.preventDefault()}>
            <h2 dir="auto">${t(this.localize, "shareNamed", { name: item.name })}</h2>
            <div class="finder">
              <label for="share-who">${t(this.localize, "addPeople")}</label>
              <div class="add">
                <input
                  id="share-who"
                  class="input who"
                  type="text"
                  autocomplete="off"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded=${open ? "true" : "false"}
                  aria-controls="share-suggestions"
                  aria-activedescendant=${open && this.active >= 0 ? `share-option-${this.active}` : nothing}
                  .value=${this.typing}
                  @input=${(e: Event) => {
                    this.typing = (e.target as HTMLInputElement).value;
                    window.clearTimeout(this.suggestTimer);
                    this.suggestTimer = window.setTimeout(() => void this.suggest(), 150);
                  }}
                  @keydown=${this.onFinderKey}
                  @blur=${() => window.setTimeout(() => (this.suggestions = []), 150)}
                />
                <button type="button" class="button" @click=${this.addPerson}>${t(this.localize, "add")}</button>
              </div>
              ${open
                ? html`<ul id="share-suggestions" role="listbox" aria-label=${t(this.localize, "suggestions")}>
                    ${this.suggestions.map(
                      (g, i) => html`<li
                        id="share-option-${i}"
                        role="option"
                        aria-selected=${i === this.active ? "true" : "false"}
                        @mousedown=${(e: Event) => {
                          e.preventDefault();
                          void this.pickSuggestion(g);
                        }}
                      >
                        ${g.kind === "group"
                          ? html`<span class="avatar group" aria-hidden="true">G</span><span dir="auto">${g.name}</span><small>${t(this.localize, "groupOf", { count: g.members })}</small>`
                          : html`<span class="avatar" aria-hidden="true">${initials(g.name || g.email)}</span><span dir="auto">${g.name || g.email}</span><small dir="auto">${g.email}</small>`}
                      </li>`,
                    )}
                  </ul>`
                : nothing}
            </div>
            ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
            <ul aria-label=${t(this.localize, "peopleWithAccess")}>
              ${repeat(
                s.people,
                (p) => p.share ?? `owner-${p.email}`,
                (p) => html`<li class="person">
                  <span class="avatar ${p.role === "owner" ? "owner" : ""}" aria-hidden="true">${initials(p.name || p.email)}</span>
                  <span><span dir="auto">${p.you ? t(this.localize, "you") : p.name}</span><small dir="auto">${p.email}</small></span>
                  ${p.role === "owner"
                    ? html`<span class="fixed">${t(this.localize, "ownerRole")}</span><span class="no-remove"></span>`
                    : p.share && !p.you
                      ? html`${roleSelect(p.name, p.role, { email: p.email })}<button type="button" class="remove" aria-label=${t(this.localize, "removeAccess", { who: p.name })} @click=${() => this.unshare(p.share!)}>×</button>`
                      : html`<span class="fixed">${roleName(p.role)}</span><span class="no-remove"></span>`}
                </li>`,
              )}
              ${repeat(
                s.groups,
                (g) => g.share,
                (g) => html`<li class="person">
                  <span class="avatar group" aria-hidden="true">G</span>
                  <span><span dir="auto">${g.name}</span><small>${t(this.localize, "groupLabel")}</small></span>
                  ${roleSelect(g.name, g.role, { group: g.group })}
                  <button type="button" class="remove" aria-label=${t(this.localize, "removeAccess", { who: g.name })} @click=${() => this.unshare(g.share)}>×</button>
                </li>`,
              )}
              ${s.outside.map(
                (o) => html`<li class="person">
                  <span class="avatar outside" aria-hidden="true">${initials(o.email)}</span>
                  <span><span dir="auto">${o.email}</span><small class="outside">${t(this.localize, "outsideAt", { domain: o.email.split("@")[1] ?? "" })}</small></span>
                  <span class="fixed">${t(this.localize, "canView")}</span>
                  <button type="button" class="remove" aria-label=${t(this.localize, "removeAccess", { who: o.email })} @click=${() => this.unshare(o.share)}>×</button>
                </li>`,
              )}
            </ul>
            <section class="linkbox" aria-labelledby="link-head">
              <div class="head">
                <h3 id="link-head">${t(this.localize, "anyoneWithLink")}</h3>
                <label class="switch"><input type="checkbox" role="switch" aria-labelledby="link-head" .checked=${!!s.link} @change=${this.switchLink} /><span aria-hidden="true">${s.link ? t(this.localize, "on") : t(this.localize, "off")}</span></label>
              </div>
              ${s.link
                ? html`<div class="url"><span>${s.link.url.replace(/^https?:\/\//, "")}</span></div>
                    <div class="options">
                      <label>${t(this.localize, "expiresLabel")}<input type="date" .value=${day(s.link.expiresAt)} @change=${(e: Event) => this.makeLink({ expiresAt: Date.parse(`${(e.target as HTMLInputElement).value}T23:59:59`) || null })} /></label>
                      <label>${t(this.localize, "password")}<input type="password" minlength="8" autocomplete="new-password" placeholder=${s.link.password ? t(this.localize, "on") : t(this.localize, "off")} @change=${(e: Event) => this.makeLink({ password: (e.target as HTMLInputElement).value })} /></label>
                    </div>
                    <p class="note">${t(this.localize, s.link.noDownload ? "linkNoteNoDownload" : "linkNoteDownload")} ${t(this.localize, "openedTimes", { count: s.link.opened })}</p>`
                : nothing}
            </section>
            <details class="advanced" ?open=${this.advanced} @toggle=${(e: Event) => (this.advanced = (e.target as HTMLDetailsElement).open)}>
              <summary>${chevron()}${t(this.localize, "advanced")}</summary>
              <div class="inside">
                <label class="field">${t(this.localize, "roleForNew")}<select @change=${(e: Event) => (this.shareRole = (e.target as HTMLSelectElement).value)}>
                  ${ROLES.map(([r, key]) => html`<option value=${r} ?selected=${r === this.shareRole}>${t(this.localize, key)}</option>`)}
                </select></label>
                ${item.role === "owner" && this.labels.length
                  ? html`<label class="field">${t(this.localize, "label")}<select @change=${(e: Event) => this.setLabel((e.target as HTMLSelectElement).value)}>
                      <option value="" ?selected=${!s.label}>${t(this.localize, "defaultLabel")}</option>
                      ${this.labels.map((l) => html`<option value=${l.id} ?selected=${l.id === s.label}>${l.name}</option>`)}
                    </select></label>`
                  : nothing}
                ${this.needsReason ? html`<label class="field">${t(this.localize, "reason")}<input class="input" .value=${this.reason} @input=${(e: Event) => (this.reason = (e.target as HTMLInputElement).value)} /></label>` : nothing}
                ${s.link ? html`<label class="check"><input type="checkbox" .checked=${s.link.noDownload} @change=${(e: Event) => this.makeLink({ noDownload: (e.target as HTMLInputElement).checked })} />${t(this.localize, "blockDownloads")}</label>` : nothing}
                ${s.label ? html`<p class="note">${t(this.localize, "label")}: ${s.label.toUpperCase()}</p>` : nothing}
              </div>
            </details>
            <div class="foot">
              <label class="check"><input type="checkbox" .checked=${this.notify} @change=${(e: Event) => (this.notify = (e.target as HTMLInputElement).checked)} />${t(this.localize, "notifyPeople")}</label>
              <button type="button" class="button" @click=${this.copyLink}>${t(this.localize, "copyLink")}</button>
              <button class="button primary" value="done">${t(this.localize, "done")}</button>
            </div>
            <p class="copied" role="status">${this.copied ? t(this.localize, "linkCopied") : ""}</p>
          </form>`
        : nothing}
    </dialog>`;
  }

  private renderVersions() {
    return html`<dialog class="versions" aria-label=${t(this.localize, "versions")}>
      <form method="dialog">
        <h2>${t(this.localize, "versions")}</h2>
        <ul>
          ${this.versionList.map(
            (v, i) => html`<li class="person">
              <span>${t(this.localize, "versionN", { n: v.version })}<small>${whenText(v.createdAt)}${v.createdBy ? ` · ${v.createdBy}` : ""} · ${sizeText(v.size)}</small></span>
              ${i === 0 ? html`<small>${t(this.localize, "current")}</small>` : html`<button type="button" class="button small" @click=${() => this.restoreVersion(v.version)}>${t(this.localize, "restore")}</button>`}
            </li>`,
          )}
        </ul>
        <div class="foot"><span></span><button class="button primary">${t(this.localize, "done")}</button></div>
      </form>
    </dialog>`;
  }
}
