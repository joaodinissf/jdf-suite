# JDF Suite

A collection of developer tools by [João Dinis Ferreira](https://github.com/joaodinissf).

## Tools

| Tool | Description | Status | Install |
|------|-------------|--------|---------|
| [jdf-hooks](packages/jdf-hooks) | Git hooks framework with interactive CLI | [![PyPI](https://img.shields.io/pypi/v/jdf-hooks)](https://pypi.org/project/jdf-hooks/) | `uvx jdf-hooks setup` |
| [jdf-tab-huddle](packages/jdf-tab-huddle) | Chrome extension — **Huddle** — organizes your browser tabs: sort, group, de-duplicate, snooze, hibernate, open links as tabs, and optional AI suggestions | v0.9.0 (Chrome Web Store from v1.0.0) | [Releases](https://github.com/joaodinissf/jdf-suite/releases?q=jdf-tab-huddle), or load unpacked `packages/jdf-tab-huddle/src/` |
| [jdf-stt](packages/jdf-stt) | Private, local dictation and transcription for the Mac, built on whisper.cpp; nothing leaves your machine | unreleased (v0.1.0 planned, [#30](https://github.com/joaodinissf/jdf-suite/issues/30)) | From source — see package README |
| [jdf-skill-library](packages/jdf-skill-library) | Fills a skill library agents do not discover on their own, for the `skill-browser` skill | unreleased | Run `packages/jdf-skill-library/jdf-skill-library` — see package README |
| [jdf-keepalive](packages/jdf-keepalive) | Keeps 1Password's SSH agent signing commits while you are away (macOS) | unreleased | Run `packages/jdf-keepalive/jdf-keepalive start` — see package README |

## Contributing

Run `lefthook install` once per clone to enable the pre-commit hooks in [`lefthook.yml`](lefthook.yml) (Ruff, ESLint, shellcheck, shfmt, `zsh -n`).

## License

[MIT](LICENSE) — applies to the monorepo scaffolding. Each package under `packages/` also carries its own `LICENSE` file.
