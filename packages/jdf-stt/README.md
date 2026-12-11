# jdf-stt

Private, local dictation and transcription for the Mac. jdf-stt turns speech into text with
[whisper.cpp](https://github.com/ggml-org/whisper.cpp) on your own machine: no account, no cloud,
no telemetry. The only network use is downloading models, each checked against a published
sha256: Whisper models only when you start it, and the 0.8 MB voice-activity model automatically
(see [Models](#models)).

Status: unreleased. v0.1.0 will be the first release, on PyPI
([jdf-suite#30](https://github.com/joaodinissf/jdf-suite/issues/30)); until then, install it from
source. macOS on Apple silicon first; transcribing files also works on Linux.

## Install

jdf-stt is a Python command-line tool with no Python dependencies. It runs `whisper-cli` and
`ffmpeg`, so install those first:

```sh
brew install whisper-cpp ffmpeg
```

Then install it from this repository with [uv](https://docs.astral.sh/uv/), which puts `jdf-stt`
on your PATH:

```sh
uv tool install 'git+https://github.com/joaodinissf/jdf-suite#subdirectory=packages/jdf-stt'
```

For the MCP server, install the `mcp` extra instead:

```sh
uv tool install 'jdf-stt[mcp] @ git+https://github.com/joaodinissf/jdf-suite#subdirectory=packages/jdf-stt'
```

Then:

```sh
jdf-stt talk.m4a          # transcribe a file and print the text
jdf-stt --mic             # dictate: Enter stops and transcribes, Esc or Ctrl+C cancels
jdf-stt --help            # every command and option
```

The first transcription asks before downloading the default model (`small`, about 490 MB); see Models.

## Quick start

Transcribe a file and print the text:

```sh
jdf-stt talk.m4a
```

Anything ffmpeg can read works (m4a, mp3, aiff, flac, mp4, mov, ...); a 16 kHz mono wav is used
as is. More options:

```sh
jdf-stt talk.m4a -m large-v3-turbo         # another model from the list below
jdf-stt talk.m4a -m ~/models/ggml-x.bin    # or any ggml model file
jdf-stt a.m4a b.mp3                        # several files: writes a.txt and b.txt next to them
jdf-stt talk.m4a -o notes/                 # writes notes/talk.txt
jdf-stt talk.m4a -t 8                      # CPU threads for whisper-cli
```

With one file and one format the text goes to stdout; otherwise each file's output is written
into `-o DIR`, or next to the file. `-o -` means that default even when `config.toml` sets an
`output_dir`. A file that fails is reported and the others still run (exit 1).
Two inputs that would write the same file (`a/talk.m4a` and `b/talk.m4a` with `-o`, or `talk.mp3`
and `talk.m4a`) are refused before anything runs; nothing is ever overwritten by another input.

## Models

The default model is `small` (465 MB), a good balance of speed and accuracy. Models live in
`~/.cache/jdf-stt/models` (set `JDF_STT_MODELS_DIR` to move them).

```sh
jdf-stt models list                  # every model, its size and whether it is downloaded
jdf-stt models download small        # download (sha256-checked); also: tiny, base, medium, large-v3-turbo
jdf-stt models path small            # where the file lives
```

The first time you transcribe in a terminal without the model, jdf-stt asks before downloading
it (`[y/N]`, no by default). Without a terminal (scripts, the menu-bar app, the MCP server) it
never downloads a Whisper model on its own: it stops and tells you to run `jdf-stt models download`.
The download is streamed to a `.part` file, its size and sha256 are checked against the values
recorded in jdf-stt, and only then is it put in place; a mismatch deletes it.

The small Silero voice-activity model (`silero-v6.2.0`, 0.8 MB), which keeps silence from turning
into made-up text, is the one exception: it is downloaded automatically, without asking and
even without a terminal, the first time a transcription needs it (same `.part` and sha256 checks).
That 0.8 MB file from Hugging Face (or the older `silero-v5.1.2`, same size, if you pick it) is
the only download jdf-stt ever starts by itself; any other VAD model is asked about like a Whisper model.

## Output formats and languages

`-f/--format` picks the output: `txt` (default), `srt`, `vtt` or `json`. Repeat it for several;
with more than one, or with `-o DIR`, each goes to its own file (`talk.srt`, `talk.json`, ...).

```sh
jdf-stt talk.m4a -f srt -f json -o subs/
```

- `srt` and `vtt` have one cue per segment (`HH:MM:SS,mmm` and `HH:MM:SS.mmm`).
- `json` is the same object the menu-bar app and the MCP server read: `text`, `language`,
  `engine`, `model`, `duration` and `segments` (`start`, `end` in seconds, `text`).
- With no speech, txt and srt are empty, vtt is just its `WEBVTT` header and json still has every key.

The language is detected by default (`-l auto`) and shown on stderr as `language: pt`
(and in the json); `-q` / `--quiet` hides that line and the `wrote …` lines. `-l pt` skips detection. Codes like `pt-BR` or `pt_PT` are read as `pt`.

Detection can go wrong on very short clips. `--expected-language en,pt` (or the option repeated) lists
the languages you speak: when the detected one is not in the list, the clip is transcribed again
in the first one. Put it in `~/.config/jdf-stt/config.toml` to keep it:

```toml
[transcribe]
expected_languages = ["pt", "en"]
formats = ["txt"]
```

## Silence, vocabulary and fixes

**Silence never becomes made-up text.** Whisper models tend to "hear" words in silence (a classic is
"Thank you." on a quiet recording). jdf-stt stops that in three places:

- Before the model, voice-activity detection (Silero VAD, through whisper.cpp) skips the parts with no
  speech. It is on by default. Its model, `ggml-silero-v6.2.0.bin` (under 1 MB, sha256-checked), is
  downloaded once into `~/.cache/jdf-stt/models` the first time it is needed.
- Inside the model, whisper's no-speech threshold (`-nth`) and non-speech-token suppression apply.
- After the model, segments that are only whisper's non-speech markers such as `[BLANK_AUDIO]`, `(music)`
  or `♪` are dropped; other text in brackets, like `(Yes, I agree.)`, is kept as speech.
  If nothing is left, jdf-stt prints nothing, says `no speech` on stderr and exits 0.

```sh
jdf-stt quiet.wav                       # prints nothing when nobody speaks
jdf-stt talk.m4a --vad-threshold 0.6    # stricter about what counts as speech (0-1, default 0.5)
jdf-stt talk.m4a --no-vad               # turn VAD off; also --vad-model PATH, --no-speech-threshold N,
                                        # --no-suppress-nst
```

**Vocabulary.** Names and jargon go to whisper as its prompt, which nudges its spelling:

```sh
jdf-stt talk.m4a --prompt "I use the Huddle Tab Sorter and Ollama."
jdf-stt talk.m4a --vocab words.txt      # one term per line; blank lines and # comments ignored
```

`--vocab` terms are sent as one sentence, `Names in this recording: a, b.`, because whisper ignores a bare
list. A sentence of your own that uses the terms (`--prompt`) works as well; both together are joined.

**Find and replace.** For words the model still gets wrong, a list of `from => to` lines fixes them after
transcription. Matching is whole-word and case-insensitive, and the longest match wins. Each subtitle
segment is fixed on its own (the text is rebuilt from them), so a phrase split across two segments is not
matched:

```text
# fixes.txt
huddle tab sorter => Huddle Tab Sorter
jay dee eff => JDF
```

```sh
jdf-stt talk.m4a --replace fixes.txt
```

The same pairs can live in `~/.config/jdf-stt/config.toml`; `--replace` adds to them and wins on a clash:

```toml
[replace]
"huddle tab sorter" = "Huddle Tab Sorter"
```

**Filler words.** `um`, `uh`, `erm`, `er`, `ah` and `hmm` are removed from English, with the commas
around them tidied ("So, um, I think" becomes "So, I think"). Words in capitals such as "ER" or "AH-64" are
acronyms and stay. Use `--keep-fillers` to keep them. Lists
apply per detected language and can be set in the config:

```toml
[fillers]
en = ["um", "uh", "like"]   # replaces the English list
pt = ["hã", "tipo"]         # adds Portuguese
```

## Microphone

```sh
jdf-stt --mic                    # Enter stops and transcribes; Esc or Ctrl+C cancels
jdf-stt --mic --until-silence    # also stops by itself after a 1.5 s pause
jdf-stt --mic --until-silence --silence-seconds 3 --keep-audio ~/note.wav
```

jdf-stt records the default input device with ffmpeg (`-f avfoundation -i :default`) into a
temporary 16 kHz mono wav, then transcribes it like a file. The recording is deleted afterwards
unless you pass `--keep-audio PATH` (a file path, not a folder). The first time, macOS asks whether your terminal may use
the microphone.

- In a terminal: Enter stops, Esc or Ctrl+C cancels (exit code 130, nothing kept).
- From another program (the menu-bar app, a script): with stdin a pipe, a newline stops; closing
  stdin (EOF), SIGINT or SIGTERM cancels. A program that runs `jdf-stt --mic --until-silence`
  must keep stdin open (or write the newline itself), since EOF counts as cancel.
- `--until-silence` uses ffmpeg's `silencedetect` (below -35 dB for `--silence-seconds`); silence
  before you start speaking does not count.

## Privacy

Nothing leaves your Mac. In detail:

- **Your audio and text stay on your machine.** whisper.cpp and ffmpeg run as local programs.
  There is no account, no telemetry, no crash reporting and no cloud fallback: if a local tool or
  model is missing, jdf-stt stops and tells you, it never sends your audio anywhere instead.
- **The only network use is a model download.** A Whisper model is fetched only when you start
  it: jdf-stt asks first (or you run `jdf-stt models download NAME`). The one file fetched without
  asking is the 0.8 MB Silero voice-activity model (`silero-v6.2.0`), the first time a
  transcription needs it, even with `--model PATH`. To avoid that download, run
  `jdf-stt models download silero-v6.2.0` once while online, pass `--vad-model PATH` with your own
  file, or turn VAD off with `--no-vad`. Every download comes from Hugging Face over HTTPS and its
  size and sha256 are checked against the values built into jdf-stt before it is used; a file that
  does not match is deleted. Models live in `~/.cache/jdf-stt/models`.
- **Local LLM modes talk to localhost only.** The rewrite modes reach llama.cpp's `llama-server`
  or Ollama on `127.0.0.1`; jdf-stt refuses any other address.
- **Recordings are temporary.** Microphone audio and the converted 16 kHz copy of a file are
  deleted when the transcription ends, unless you ask to keep them (`--keep-audio PATH`).
  Outputs are written only where you ask (stdout, `-o DIR`, or next to the audio in a watch folder).

How this is checked, on every pull request (`tests/test_offline.py`):

- a source scan: only `models.py` (the download) and `llm.py` (the localhost client) import
  network modules, and no code runs a network tool such as `curl`;
- the file, watch-folder, bench, model-listing and Parakeet commands run with fake tools, the
  network blocked and every connection or name lookup recorded, so even a failed attempt fails
  the test; the model download may reach only the server it was given, and with `--model PATH`
  on a fresh cache the VAD model is the only file fetched (none with `--no-vad`). Three things are not
  run this way: `--mic` (the tests never open a microphone), the LLM modes (they talk to a
  server on localhost on purpose) and the MCP server (it speaks over stdin and stdout). Their
  tests, like every other test, run under a guard that refuses any connection that is not to
  localhost.

And on a Mac (`tests/real/test_real_offline.py`, run by hand): a real transcription with
`whisper-cli`, `ffmpeg` and jdf-stt under `sandbox-exec` with a profile that denies all network
access still gives the right words.

## Local LLM modes

`--mode` rewrites the transcript with a language model running on your Mac, never a cloud
service. jdf-stt talks to [llama.cpp](https://github.com/ggml-org/llama.cpp)'s `llama-server` or
to [Ollama](https://ollama.com) over localhost, and refuses any URL that is not on 127.0.0.1,
::1 or localhost. Proxy settings are ignored and redirects are not followed, so the text stays on
the machine. Ollama's cloud models (such as `gemma4:cloud` or `gpt-oss:120b-cloud`) would pass the
text on to ollama.com from the local server, so jdf-stt refuses them: by name, and by asking
Ollama (`/api/show`) about the model before sending anything. This holds whichever `--llm-backend`
you pick: a server that answers Ollama's `/api/version` is treated as Ollama even through its
OpenAI-compatible endpoint, and only a "not found" there lets the text go to a non-Ollama server;
if that check gets no clear answer, nothing is sent. jdf-stt does not download or start a model for you.

```sh
llama-server -m some-model.gguf                  # listens on http://127.0.0.1:8080
jdf-stt --mode email talk.m4a

ollama serve                                     # listens on http://127.0.0.1:11434
jdf-stt --mode notes --llm-backend ollama --llm-model llama3.2 talk.m4a
```

Built-in modes (`jdf-stt modes` lists them, with any you add):

| Mode | What you get |
|---|---|
| `clean` | punctuation and capitals fixed, no rewording |
| `email` | a clear, polite email body |
| `notes` | short bullet points |
| `message` | a short, casual chat message |

Add your own, or replace a built-in one, in `~/.config/jdf-stt/config.toml`:

```toml
[modes.tweet]
prompt = "Rewrite this as a tweet."

[transcribe]          # optional defaults, so a plain `jdf-stt --mode tweet` works
llm_backend = "ollama"
llm_model = "llama3.2"
```

Options: `--llm-backend llama.cpp|ollama` (default `llama.cpp`), `--llm-url URL` (default
`http://127.0.0.1:8080`, or `http://127.0.0.1:11434` for Ollama), `--llm-model NAME` (needed for
Ollama; llama-server uses the model it loaded). The reply replaces the text; srt, vtt and json
segments keep the words as transcribed. A mistyped `--mode` or a bad LLM option is reported before
any audio work, and before recording with `--mic`. If no server answers, or it takes more than 120 seconds,
jdf-stt stops with an error that names the backend and URL. It never tries anywhere else.

## Watch folders

Drop audio into a folder and the transcript appears next to it:

```sh
jdf-stt watch ~/Recordings                    # runs until Ctrl+C, looking every 2 s
jdf-stt watch ~/Recordings -f txt -f srt      # talk.m4a -> talk.txt and talk.srt
jdf-stt watch ~/Inbox ~/Voice --recursive     # several folders, subfolders too
jdf-stt watch ~/Recordings --once             # one pass, then exit (for cron or Shortcuts)
```

- Files ending in wav, mp3, m4a, flac, ogg, aiff, mp4 or mov count; hidden files and folders do not.
- A file is picked up once its size has stopped changing between two looks, so a recording or
  copy still in progress waits. `--interval SECONDS` sets the gap (default 2).
- A file is skipped when every output you asked for already exists, so running it again only
  does new work. Delete `talk.txt` to have `talk.m4a` transcribed again.
- Two files that would write the same transcript (`talk.mp3` and `talk.m4a`, or `memo.wav` in
  two watched folders with one `output_dir`) are reported and both left alone; rename one.
- A file that fails is reported and the others carry on; it is tried again once it changes.
  With `--once`, the exit code is 1 if any file failed or clashed.
- Every transcription option works here too (`-m`, `--language`, `--vocab`, `--mode`, ...).

## MCP server

`jdf-stt mcp` runs a local [MCP](https://modelcontextprotocol.io) server on stdio, so an AI
assistant on your Mac can transcribe files with your local model. It needs the optional `mcp`
extra (the official MCP SDK; the rest of jdf-stt has no dependencies), installed as shown in
[Install](#install):

```sh
jdf-stt mcp
```

To add it to Claude Code, for example:

```sh
claude mcp add jdf-stt -- jdf-stt mcp
```

Two tools:

- `transcribe_file(path, format="txt", language=None, model=None)`: the transcript as text,
  or as srt, vtt or json (the same JSON as `--format json`). Your `config.toml` defaults apply:
  leave `language` and `model` out to use them (`auto` detection and `small` unless you set
  others), or pass `language="auto"` to detect the language anyway.
- `list_models()`: every known model with its size and whether it is downloaded, the default
  model, the models folder and the available engines.

The server never downloads anything. If a model (or the small VAD model) is missing, the tool
returns an error naming the command to run, such as `jdf-stt models download small`. With
the whisper-cpp engine that includes the VAD model, so run `jdf-stt models download
silero-v6.2.0` once before the first transcription through the server.

## Menu-bar app

A native menu-bar app for macOS 15+ lives in [`packages/jdf-stt-app`](../jdf-stt-app). It drives
this CLI (`jdf-stt --mic --format json -o -`), so whatever the CLI can do, the app can do, and nothing
leaves the Mac either way.

One key (Right Option by default) does three things:

- **Hold** it and talk; release to insert the text.
- **Tap** it for hands-free; tap again to stop.
- **Double-tap** to lock: it records until the next press.
- **Esc** cancels and throws the recording away.

*Stop on Silence* (in the menu) makes a pause end any recording, a hold or a lock included, and
insert the text. If that already happened, your next press starts a new recording.

The text goes in at the cursor through Accessibility, without touching the clipboard. Only when
an app refuses that does it paste and put your clipboard back. Every result is kept in
`~/Library/Application Support/jdf-stt/history.json` and the last ten are in the menu (click to
copy). The icon shows whether a dictation is fully offline: jdf-stt found, the model and the
silence model downloaded, and any LLM mode on 127.0.0.1. It asks `jdf-stt status`, which prints
those settings as JSON the way a dictation would resolve them (the app's options, then
`config.toml`, then the defaults), so it checks what the CLI would really use.

Build it with `scripts/make-app.sh` (SwiftPM, ad-hoc signed); it asks for the microphone,
Accessibility and Input Monitoring the first time. Settings are in `defaults` for now, e.g.
`defaults write eu.joaof.jdf-stt model large-v3-turbo` (also `cliPath`, `mode`, `llmURL`,
`hotkeyKeyCode`). Each one set there overrides `config.toml`; unset, the CLI's own settings apply.

The app also offers two Shortcuts actions: **Dictate** (records until you pause and returns the
text) and **Transcribe Audio File** (an audio or video file in, text out). Both run the same CLI
on this Mac. They do not work yet: Shortcuts lists an app's actions from App Intents metadata
(`Metadata.appintents`) that only an Xcode build extracts, and `scripts/make-app.sh` builds with
SwiftPM, which does not, so the app it makes shows no actions in Shortcuts. The actions compile
but have never run; making them discoverable is
[jdf-suite#145](https://github.com/joaodinissf/jdf-suite/issues/145).

## Engines, live preview and latency

Engines are pluggable: `--engine NAME` picks one, and each lives in its own file under
`src/jdf_stt/engines/`.

- `whisper-cpp` (default): whisper.cpp's `whisper-cli`.
- `parakeet`: NVIDIA Parakeet through whisper.cpp's `parakeet-cli` (installed with
  `brew install whisper-cpp`). Give it a ggml Parakeet model by path; jdf-stt does not download
  Parakeet models, and Parakeet does not report a language. Experimental: so far it has been
  tested only against a stand-in for `parakeet-cli`, not with a real model.

  ```sh
  jdf-stt --engine parakeet --model ~/models/ggml-parakeet-tdt-0.6b-v3.bin talk.wav
  ```

**Live preview.** `jdf-stt live` runs whisper.cpp's `whisper-stream`, which listens to the
microphone and prints text as you speak. Ctrl+C stops it. Nothing is saved: it is for watching,
use `jdf-stt --mic` to keep a transcript. `--step` (ms of new audio per update, default 3000) and
`--length` (ms per window, default 10000) trade speed for accuracy; `--vad` updates after each
pause instead. Without `-l` it passes `-l auto`. Experimental: the command it builds is tested,
but the live display, microphone capture (macOS will likely ask to let your terminal app use the
microphone the first time) and language detection with `-l auto` have not been tried yet.

```sh
jdf-stt live -m large-v3-turbo -l en
```

**Latency.** `jdf-stt bench FILE` transcribes one file and prints how long it took next to the
audio's length (the real-time factor: below 1 is faster than real time). The time includes
loading the model, as it does when you dictate. `jdf-stt bench --raw -m MODEL` prints
whisper.cpp's own `whisper-bench` figures (load, encode, decode, total).

```console
$ jdf-stt bench talk.wav -m ~/.cache/huggingface/whisper-cpp/ggml-large-v3-turbo.bin
file              talk.wav
engine            whisper-cpp
model             ggml-large-v3-turbo.bin
audio             7.18 s
wall clock        3.20 s
real-time factor  0.45 (2.2x faster than real time)
```

## Development

From the repository root or this directory:

```sh
uv sync --package jdf-stt --extra mcp
uv run --package jdf-stt --extra mcp pytest            # unit tests, with fake whisper-cli and ffmpeg
uv run --group lint ruff check && uv run --group lint ruff format --check
```

Real runs use a real model and macOS `say` for speech. They are skipped unless asked for:

```sh
JDF_STT_REAL=1 JDF_STT_REAL_MODEL=/path/to/ggml-large-v3-turbo.bin \
  uv run --package jdf-stt --extra mcp pytest -m real
```

How the code is laid out:

- `src/jdf_stt/types.py` holds the shared options (`TranscribeOptions`) and the result
  (`Transcript`); `Transcript.to_dict()` is the JSON shape every consumer reads.
- `src/jdf_stt/registry.py` is where engines, commands, option groups, option checks and
  postprocessors plug in.
  Files in `engines/` and `features/` are found automatically: a new feature is a new file.
- `src/jdf_stt/pipeline.py` runs one file through the option checks, audio preparation, the
  engine and the postprocessors.
- Tests never touch the network: a guard in `tests/conftest.py` blocks every connection except
  to 127.0.0.1 in tests marked `localhost`. The fakes in `tests/fakes/` stand in for `whisper-cli`
  and `ffmpeg`; their switches are listed in `tests/fakes/_common.py`.

CI (`.github/workflows/jdf-stt-ci.yml`) runs the unit tests on Ubuntu for every pull request.
A macOS job with real `whisper-cli` and the tiny model runs only when started by hand.
