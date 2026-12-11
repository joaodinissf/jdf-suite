# JDF Hooks

[![CI Status](https://img.shields.io/github/actions/workflow/status/joaodinissf/jdf-suite/jdf-hooks-ci.yml?branch=main&label=CI&logo=github)](https://github.com/joaodinissf/jdf-suite/actions/workflows/jdf-hooks-ci.yml)
[![PyPI](https://img.shields.io/pypi/v/jdf-hooks?logo=python&logoColor=white)](https://pypi.org/project/jdf-hooks/)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/joaodinissf/jdf-suite/blob/main/packages/jdf-hooks/LICENSE)

A comprehensive Git hooks framework with an **interactive CLI** to set up hooks for any project. Supports both **lefthook** and **pre-commit** for fast local development with standardized CI/CD validation.

> **Release status:** PyPI has 1.0.0 and 1.0.1. Versions 1.1.0 to 1.4.1 exist only on `main`
> and are unreleased, so `uvx jdf-hooks` and `pip install jdf-hooks` give you 1.0.1, which
> has only `setup`: the `adopt`, `doctor`, `check` and `update` commands this README describes
> came later. To use `main` now, run it from source:
>
> ```bash
> uvx --from 'git+https://github.com/joaodinissf/jdf-suite#subdirectory=packages/jdf-hooks' jdf-hooks setup
> ```

## Quick Start

```bash
# Set up hooks in your project
uvx jdf-hooks setup

# Or install globally
pip install jdf-hooks
cd your-project
jdf-hooks setup
```

The CLI will:

1. Auto-detect languages in your project
2. Let you select which hooks to enable
3. Ask which hook manager you prefer (lefthook, pre-commit, or both)
4. Generate the appropriate configuration files

Non-interactive (scripts, CI, adopting existing projects):

```bash
uvx jdf-hooks setup --languages auto                      # detected languages + general, both managers
uvx jdf-hooks setup --languages python,markdown --manager lefthook --yes
uvx jdf-hooks setup --languages auto --github-workflow    # also add a drift-check workflow (see below)
uvx jdf-hooks doctor                                      # are the tools your hook set needs installed?
```

## Philosophy: Hybrid Approach

This repository supports **both** hook managers to get the best of both worlds:

| Feature | Lefthook | Pre-commit |
| ------- | -------- | ---------- |
| **Speed** | Extremely fast (<1s commits) | Slower (5-10s commits) |
| **Parallelization** | Native parallel execution | Sequential by default |
| **Setup** | Requires tool installation | Auto-manages environments |
| **CI/CD** | Works, but less common | Industry standard |
| **Flexibility** | High (direct commands) | Moderate (hook-based) |
| **Best For** | Local development | CI/CD pipelines |

### Recommended Setup

- **Local Development**: Use **lefthook** for fast, parallel hook execution
- **CI/CD**: Use **pre-commit** for reproducible, standardized validation
- **Contributors**: Install both (5-10x faster locally, same results in CI)

## Supported Languages & Tools

### Python

- **pycln** - Remove unused imports
- **isort** - Sort imports
- **ruff** - Format and lint (replaces black + pylint)
- **ty** - Type checking (Astral's Python type checker)

### JavaScript/TypeScript

- **prettier** - Format JS/TS/JSON/CSS/HTML/Markdown

### Rust

- **rustfmt** - Format Rust code
- **clippy** - Rust linter

### Java

- **PMD** - Java linter
- **CPD** - Copy-paste detector
- **Checkstyle** - Java style checker

> **Note**: Automatic Java formatting (google-java-format) is temporarily unavailable as of 1.0.1 while its integration is redesigned without the previous git-submodule dependency. See [jdf-suite#4](https://github.com/joaodinissf/jdf-suite/issues/4) for status.

### Markdown

- **markdownlint** - Lint Markdown files

### YAML

- **yamlfix** - Format YAML files

### TOML

- **taplo** - Format and lint TOML files

### SQL

- **sqlfluff** - Format and lint SQL (Postgres dialect)

### Shell

- **shfmt** - Format shell scripts

### General File Checks

Under lefthook these run the same `pre-commit-hooks` implementations pre-commit uses, via `uvx`
(so [uv](https://docs.astral.sh/uv/) is required for the `general` set).

- **keep-sorted** - Automatically maintain sorted blocks in files
- YAML syntax validation
- End-of-file fixer
- Trailing whitespace trimmer
- Mixed line ending fixer
- Private key detector
- AWS credentials detector
- Large file checker (prevents files >500KB)

## Installation

### Using uvx (Recommended — no install needed)

```bash
cd your-project
uvx jdf-hooks setup
```

### Alternative: install globally

```bash
pip install jdf-hooks
jdf-hooks setup
```

### Manual Installation

#### Lefthook

1. Install lefthook:

```bash
# macOS
brew install lefthook

# Or using npm
npm install -g lefthook

# Or using Go
go install github.com/evilmartians/lefthook@latest
```

1. Install hooks:

```bash
lefthook install
```

1. Test:

```bash
lefthook run pre-commit --all-files
```

#### Pre-commit

1. Install pre-commit:

```bash
# Using uv (recommended)
uv tool install pre-commit

# Or using pipx
pipx install pre-commit

# Or using pip
pip install pre-commit
```

1. Install hooks:

```bash
pre-commit install
```

1. Test:

```bash
pre-commit run --all-files
```

## Tool Installation (for Lefthook)

Lefthook requires tools to be installed in your PATH. Pre-commit auto-manages environments, so this is only needed for lefthook.

### Python Tools

```bash
# Using uv (recommended)
uv tool install pycln isort ruff ty yamlfix sqlfluff

# Or using pipx
pipx install pycln isort ruff ty yamlfix sqlfluff
```

### JavaScript Tools

```bash
npm install -g prettier markdownlint-cli
```

### Rust Tools

```bash
# Add rustfmt and clippy components
rustup component add rustfmt clippy

# Install taplo for TOML
cargo install taplo-cli
```

### Shell Tools

```bash
# macOS
brew install shfmt

# Ubuntu/Debian
sudo apt-get install shfmt

# Arch Linux
sudo pacman -S shfmt
```

### Java Tools

Java tools (PMD, Checkstyle) are managed automatically by the hooks. CPD is bundled with PMD. Google Java Format is temporarily unavailable (see README note above).

### General Tools

```bash
# Install keep-sorted using Go
go install github.com/google/keep-sorted/cmd/keep-sorted@latest
```

## Usage

### Using Lefthook

Run hooks on staged files:

```bash
git commit
```

Run hooks on all files:

```bash
lefthook run pre-commit --all-files
```

Skip hooks (not recommended):

```bash
LEFTHOOK=0 git commit
```

Skip specific hooks:

```bash
LEFTHOOK_EXCLUDE=ruff-check,ty git commit
```

### Using Pre-commit

Run hooks on staged files:

```bash
git commit
```

Run hooks on all files:

```bash
pre-commit run --all-files
```

Skip hooks (not recommended):

```bash
SKIP=all git commit
```

Skip specific hooks:

```bash
SKIP=ruff-check,ty git commit
```

Update hook versions:

```bash
pre-commit autoupdate
```

## Configuration

### Shared Tool Settings

Both lefthook and pre-commit use the same tool configurations from `configs/`:

- `configs/markdown/` - Markdown configs
- `configs/yaml/` - YAML configs
- `configs/toml/` - TOML configs
- `configs/sql/` - SQL configs

### Customizing Hooks

The generated `lefthook.yml`, `.pre-commit-config.yaml` and `configs/` are **owned by jdf-hooks** — the same
model as `npx skills`: regenerating overwrites them. Keep project-specific hooks beside them:

- **Lefthook**: put extra jobs in `lefthook-local.yml`; lefthook merges it over `lefthook.yml` automatically.
- **Pre-commit**: there is no local-override file, so edits to `.pre-commit-config.yaml` are reported by
  `jdf-hooks check` as *modified locally*; `jdf-hooks update` refuses to overwrite them without `--force`.

## Keeping Hooks Up to Date

`jdf-hooks setup` writes a `.jdf-hooks.lock` next to the generated files (commit it). It records the jdf-hooks
version, the hook manager, the selected languages, and a hash of every generated file — like `skills-lock.json`.

```bash
uvx jdf-hooks check          # compare lock, disk and the bundled templates
uvx jdf-hooks check --diff   # also show what a regeneration would change
```

Each file is reported as **up to date**, **update available** (the bundled templates moved on), **modified
locally** (the file no longer matches the lock), or **missing**. Exit codes are stable for CI:

| Exit | Meaning                                                     |
|------|-------------------------------------------------------------|
| `0`  | Everything up to date                                       |
| `1`  | Drift: at least one file stale, modified locally, or missing |
| `2`  | Not managed: no (or invalid) `.jdf-hooks.lock`              |

### Updating

```bash
uvx jdf-hooks update                     # regenerate from the lock (manager + languages), overwrite drift
uvx jdf-hooks update --dry-run           # list what would be written/deleted, change nothing
uvx jdf-hooks update --add rust          # grow the hook set (repeatable; also --remove LANG)
uvx jdf-hooks update --force             # also overwrite files you edited locally
```

`update` is all-or-nothing: if any generated file was modified locally it writes nothing and exits `1`,
listing the files — use `--force`, or move the edits to `lefthook-local.yml`. Removing a language deletes
its config files (e.g. `configs/markdown/`). Both `check` and `update` point out languages detected in the
project that are not in your hook set.

| Exit | `update` meaning                                                    |
|------|---------------------------------------------------------------------|
| `0`  | Updated, or nothing to do                                           |
| `1`  | Refused (modified files without `--force`), or `--dry-run` has changes |
| `2`  | Not managed / invalid lock / unknown language                       |

### Adopting a project set up before 1.2.0

Projects generated by an older jdf-hooks (or by hand from the templates) have no lock. `jdf-hooks adopt`
infers the manager from which config files exist and the languages from the section headers inside them,
then records the files **as they are**:

```bash
uvx jdf-hooks adopt                                  # infer everything; --dry-run to preview
uvx jdf-hooks adopt --manager lefthook --languages python,general
uvx jdf-hooks check                                  # old content now shows as "update available"
uvx jdf-hooks update                                 # bring it forward
```

Hand edits made before adoption can't be told apart from old template output — review `check --diff`
before the first `update`.

### Automatic drift check

```bash
uvx jdf-hooks setup --languages auto --github-workflow   # at setup time
uvx jdf-hooks update --github-workflow                   # or later (--no-github-workflow removes it)
```

This generates `.github/workflows/jdf-hooks.yml`, which runs `uvx jdf-hooks check` on every pull request and
weekly, so a new jdf-hooks release with changed templates shows up as a failing check. The workflow is a
generated file like any other: it is recorded in the lock and kept current by `update`.

`check` also mentions when a newer jdf-hooks is on PyPI (2-second lookup; it never changes the exit code).
Skip it with `--offline` or `JDF_HOOKS_OFFLINE=1`.

### Doctor

`jdf-hooks doctor` lists every tool the hook set needs (from the lock, or from detection if there is no lock),
marks the ones missing from `PATH` with an install hint, and exits `1` if any are missing.

## Project Structure

```text
jdf-hooks/
├── src/jdf_hooks/     # Python CLI package
│   ├── cli.py              # CLI (setup, adopt, check, update, doctor)
│   ├── detect.py           # Language detection
│   ├── generate.py         # Config generation
│   ├── lock.py             # .jdf-hooks.lock read/write
│   ├── check.py            # Drift detection
│   ├── update.py           # Regenerate from the lock
│   └── adopt.py            # Lock for pre-1.2.0 projects
├── configs/                # Tool configuration files
│   ├── markdown/
│   ├── yaml/
│   ├── toml/
│   └── sql/
├── tests/                  # Test suite
├── lefthook.yml            # Lefthook config (project-specific)
└── pyproject.toml          # Package definition
```

## CI/CD Integration

### GitHub Actions (Pre-commit)

```yaml
name: CI
on: [push, pull_request]

jobs:
  pre-commit:
    runs-on: ubuntu-latest
    steps:
    - uses: actions/checkout@v6
    - uses: actions/setup-python@v6
    - uses: pre-commit/action@v4.0.0
```

### GitHub Actions (Lefthook)

```yaml
name: CI
on: [push, pull_request]

jobs:
  lefthook:
    runs-on: ubuntu-latest
    steps:
    - uses: actions/checkout@v6
    - name: Install lefthook
      run: npm install -g lefthook
    - name: Install tools
      run: |
        pip install pycln isort ruff ty yamlfix sqlfluff
        npm install -g prettier markdownlint-cli
        rustup component add rustfmt clippy
    - name: Run lefthook
      run: lefthook run pre-commit --all-files
```

**Recommendation**: Use pre-commit in CI for standardization. This repository's CI runs **both** configurations to ensure consistency.

## Maintaining the Templates

The pre-commit fragments pin `rev:` versions. `scripts/refresh_revs.py` renders the all-languages config,
runs `pre-commit autoupdate` on it, and writes the new pins back into the fragments (`--check` only reports).
The monorepo runs it monthly (`jdf-hooks refresh revs` workflow) and opens a PR with the result.

This package's own `lefthook.yml` and `.jdf-hooks.lock` are generated by jdf-hooks from the Python fragments
(dogfooding). Don't edit `lefthook.yml` by hand — change the templates, then run `uv run jdf-hooks update`;
CI fails if the two drift.

## Testing

Run the automated test suite:

```bash
uv run pytest tests/test_generate.py
```

Run integration tests (requires actual tools installed):

```bash
uv run python tests/integration/test_precommit.py --verbose
uv run python tests/integration/test_lefthook.py --verbose
```

## Troubleshooting

### Lefthook Issues

#### Hook fails with "command not found"

- Install the missing tool (see Tool Installation section)
- Verify tool is in your PATH: `which <tool>`

#### Lefthook hooks are slow

- Check if tools are using network (especially Docker-based hooks)
- Verify parallel execution is enabled in `lefthook.yml`

#### Hooks don't run

- Verify installation: `lefthook run pre-commit --all-files`
- Check lefthook.yml syntax: `lefthook dump`

### Pre-commit Issues

#### Hooks fail to install

- Update pre-commit: `uv tool install --force pre-commit`
- Clear cache: `pre-commit clean`

#### Pre-commit hooks are slow

- Pre-commit creates isolated environments (this is expected)
- Consider using lefthook for local development

#### Hook version conflicts

- Update hooks: `pre-commit autoupdate`
- Clear cache: `pre-commit clean`

### General Issues

#### Hooks modified files but commit still fails

- Re-stage modified files: `git add .`
- Commit again (hooks will pass on second run)

#### Java hooks fail

- Ensure JDK 11+ is installed: `java -version`
- Check Docker is running (for PMD)

## Contributing

Contributions welcome! Please:

1. Keep lefthook and pre-commit configurations in sync
2. Update `AGENTS.md` when adding new hooks
3. Add test files to `tests/integration/example_files/` for new languages
4. Update this README with new tools/hooks
5. Test both configurations before submitting

## License

MIT License - See LICENSE file for details

## Acknowledgments

Built with:

- [lefthook](https://github.com/evilmartians/lefthook) - Fast Git hooks manager
- [pre-commit](https://pre-commit.com) - Multi-language Git hooks framework
- [Astral](https://astral.sh) - ruff, uv, ty, and other amazing Python tooling
- All the amazing open-source tools integrated in this repository

---

**Version**: 1.0.1 | **Hybrid Approach**: Lefthook (local) + Pre-commit (CI)
