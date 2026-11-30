# HTTP Playground Server: Operating Rules

## Project basics
- Runtime: Node.js + Express 5 + TypeScript (ESM). Provides HTTP testing endpoints (status codes, delays, errors, echo, etc.).
- Package manager: Yarn 4 (via Corepack, `nodeLinker: node-modules`).
- Keep changes minimal and consistent with existing coding patterns in `src/` and `tests/ut/`.

## Scoped rules
Read before reviewing or editing matching files:
- `src/**/*.ts`: `.claude/rules/code-style.md`, `.claude/rules/testing.md`
- `tests/**`: `.claude/rules/testing.md`

## Style
- Inline comments: explain *why*, not *what*. Skip them when the code is self-explanatory.
- Keep the existing JSDoc format (summary + `@param`/`@returns`) on functions; no extra prose.
- README: document each new endpoint as one terse API Reference row; don't restate what the code shows.

## Completion checklist
1. `yarn verify` (runs format:check, lint, typecheck in order)
2. `yarn test`

For endpoint or middleware behavior changes, also run:
- `yarn test:e2e`

## Expectations for changes
- Prefer adding or updating tests when changing behavior.
- Avoid unrelated refactors in the same patch.

## PR output expectations
- Report commands run and their outcomes.
- Mention risk/impact areas explicitly (routes, middleware, env vars).
