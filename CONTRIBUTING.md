# Contributing to Relay

Relay optimizes for one question: does this make an AI task more reliable, observable, or operable? Features outside that boundary should begin as a discussion rather than a pull request.

## Setup

1. Install Node.js 22+, pnpm 10+, and Docker.
2. Run `pnpm install`.
3. Run `docker compose up -d` and `pnpm migrate`.
4. Run `pnpm typecheck && pnpm test && pnpm build`.

Integration tests use Testcontainers and require Docker. Public package changes require a Changeset (`pnpm changeset`).

Publishing is intentionally manual. Configure npm trusted publishing or the `NPM_TOKEN` repository secret, then run the **Release** workflow from GitHub Actions.

## Pull requests

- Keep public APIs small, documented, and type-inferred.
- Add tests for state transitions and any changed invariant.
- Never weaken payload privacy defaults.
- Include an ADR when a change affects execution guarantees or package boundaries.
- Use conventional, focused commits. Do not commit secrets or generated build output.
