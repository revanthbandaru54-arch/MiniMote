# ADR 0006: Nothing-Inspired Industrial Frontend Architecture (Vite + React + Pure CSS Tokens)

- **Status**: Accepted
- **Date**: 2026-12-22

## Context
MiniMote needs a high-craft, keyboard-friendly web console mirroring the FastAPI backend's human-in-the-loop, evidence-grounded, privacy-first contract—styled in Nothing-inspired industrial minimalism (1px hairlines, dot-matrix micro-textures, tabular monospace, restrained signal red, light/dark toggle) with zero glossy SaaS bloat.

## Decision
Use **Vite + React 19 + TypeScript (strict)** with **custom CSS design tokens** (`tokens.css` / `global.css`) and **`lucide-react`** (thin geometric line icons), proxying `/api` (including WebSockets) and `/health` to FastAPI (`http://127.0.0.1:8000`).

## Alternatives Considered
- **Next.js**: Rejected because this is a local-first single-page console consuming an existing FastAPI API; SSR/App Router adds unnecessary complexity.
- **Tailwind CSS + shadcn/ui / Material UI**: Rejected because default SaaS component libraries fight the crisp 1px architectural hairline & dot-matrix hardware aesthetic and add styling indirection.
- **Plain vanilla HTML/JS**: Rejected because typed Pydantic-mirrored interfaces (`api/types.ts`), inline edit drafts, revision switchers, and modal audit diffs benefit strongly from React + strict TypeScript.

## Consequences
- Fast dev startup, tiny zero-bloat production bundle, exact token control across light/dark modes, and strict compile-time alignment with FastAPI schemas.
