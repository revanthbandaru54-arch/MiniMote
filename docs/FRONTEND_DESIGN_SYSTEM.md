# MiniMote Frontend Design System & Screen Architecture

Deliverables #1 and #2 per `frontend_mp.md` — **Nothing-Inspired Industrial Minimalism** (zero glossy gradients, zero purple washes, 1px hairlines, tabular monospace metadata, dot-matrix LED status indicators, and restrained signal red).

## 1. Visual Tokens (`frontend/src/styles/tokens.css`)

| Token | Light Mode (Default) | Dark Mode (`[data-theme="dark"]`) | Usage |
| :--- | :--- | :--- | :--- |
| `--bg-ground` | `#F7F7F7` | `#0A0A0A` | App background canvas |
| `--bg-elevated` | `#FFFFFF` | `#111111` | Primary panels, header, sidebar, drawers |
| `--bg-surface` | `#EFEFEF` | `#141414` | Recessed strips, headers, evidence boxes |
| `--ink-primary` | `#111111` | `#F5F5F5` | Primary text, solid buttons, active LEDs |
| `--ink-secondary` | `#5A5A5A` | `#9A9A9A` | Metadata, secondary labels, quotes |
| `--border-hairline` | `rgba(17,17,17,0.14)` | `#262626` | 1px modular grid cells & dividers |
| `--border-strong` | `rgba(17,17,17,0.34)` | `#454545` | Active row borders, drawers, modals |
| `--accent-red` | `#D71921` | `#E11D2A` | **Restrained**: Live `REC` LED, `needs_owner_input`/`needs_deadline_input` warnings, ungrounded quotes, destructive purge |
| `--dot-grid-color` | `rgba(17,17,17,0.11)` | `rgba(245,245,245,0.085)` | Subtle 10px radial dot-matrix micro-texture |

## 2. Typography & Motion
- **Primary UI Sans**: `Space Grotesk` (with `Inter` and system fallbacks).
- **Tabular Monospace**: `JetBrains Mono` (`font-variant-numeric: tabular-nums`) for timestamps (`00:05`), segment IDs (`[seg-1]`), revision counters (`REV 02`), status chips, and audit logs.
- **Motifs**: 3×3 LED brand glyph (`dot-glyph`), pulsing red LED dot for live recording (`led-dot--live`), detented hardware toggle switches (`.switch`).
- **Motion**: Mechanical easing `cubic-bezier(0.2, 0, 0, 1)`, `140ms` button/switch snaps, `180ms` slide-in drawer transition.

## 3. Component & Screen Architecture

```mermaid
flowchart TB
    App["App.tsx (Theme, Workspace Scope, Live Recorder, Shortcuts)"]
    App --> Header["HeaderBar (Brand Glyph, Health LED, CTRL+SHIFT+M, Audit & Theme)"]
    App --> Body["Responsive App Body"]
    Body --> Sidebar["MeetingSidebar (Workspace/Actor Inputs, Session List)"]
    Body --> Main["Workspace Main"]
    Main --> Pipe["StatePipelineBar (CREATED -> TRANSCRIPT -> REVIEWED -> DRAFT -> CONFIRMED -> PURGED)"]
    Main --> Ingest["ConsentIngestionPanel (Consent Switch | Transcript / Audio / Live Mic Tabs)"]
    Main --> Split["Split Console Grid"]
    Split --> Trans["TranscriptEditor (REV Switcher, Global Rename, Inline Edit, Highlight Target)"]
    Split --> Intel["SummaryAndTasksConsole (Gemini 4 Hydrogen, Conditional Gate, Draft Cards, Audit Diff Modal, Exports)"]
    App --> Drawer["PrivacyAuditDrawer (Consent/Purge State, Purge Recording/All, Compliance Log)"]
```

## 4. Keyboard Shortcuts & Accessibility
- **`CTRL+SHIFT+M`**: Toggle live microphone chunk capture on the active consented session.
- **`ESCAPE`**: Close the slide-in Privacy & Audit Drawer.
- High-contrast `:focus-visible` outlines (`2px solid var(--ink-primary)`) on all interactive controls.
- Full responsive stacking below `1080px` (single-column split grid) and `820px` (compact top session list).
