# BARZ AI

**An AI songwriting and recording studio for Pakistani rappers who write in Roman Urdu and English.** It takes an artist from one idea to a finished, mastered song in the browser.

| | |
|---|---|
| **Live studio** | https://barz.168-231-105-99.sslip.io |
| **Landing page** | https://barz-ai-two.vercel.app |
| **Test login** | `demo@barz.test` |
| **Test password** | `Barz-B7YtJdaEGSf7` |

Use the test login: it already holds a finished demo song. The studio works best in Chrome on a computer, with headphones and a microphone.

![Recording in the Booth](docs/images/booth.png)

## The problem

An independent rapper writes lyrics in phone notes, finds beats on YouTube, records in one app and mixes in another, or pays for studio time. Most AI writing tools don't understand Roman Urdu, and most recording software is made for engineers. BARZ AI puts the whole path in one place and explains each step in plain words.

The AI suggests and the artist decides. Nothing the AI writes enters the song until the artist accepts it. Every screen works on real data: there are no mock screens.

## Guided tour (about 10 minutes)

Sign in with the test login above.

**First, see a finished song (2 minutes).** Open **Hands Off the Internet (demo)** and go through the steps at the top of the studio, from the lyrics to the take, the mix and the master.

**Then make your own:**

1. **Idea.** On the home page, type one line, such as "raat ki shift, chai aur sapne", and press **Start writing**.
2. **Beat.** Pick a beat from the library or upload an instrumental. The app finds its tempo and key. If the tempo looks doubled, click the half value and confirm. You can also skip this and record without a beat.
3. **Write.** Write a few bars, press **Paste lyrics** to add many lines at once, or ask the co-writer for a **Verse**. You can watch it plan the rhymes, write three drafts, judge them and fix the weak bars, which takes about 90 seconds. Accept it or reject it. Words that rhyme are highlighted by sound, not by spelling.
4. **Record.** Put headphones on and press **R**. The lyrics follow the beat while you rap. Only your voice is saved, so it can be mixed on its own later. No microphone? Use **Upload**.
5. **Feedback.** Open the take's analysis to see which bars were early, late or in the pocket.
6. **Fix the take (optional).** In the take's "…" menu press **Edit**. Split with **S**, delete a bad line, drag an off-beat one, and save it as a new take.
7. **Mix.** This is where the voice and the beat become one song. Press play and move the faders: you hear each change as it happens. Switch between **Original** and **Mixed** to compare.
8. **Release.** Render the mix, make the master and download it as WAV or MP3.
9. **Stems (optional).** Upload any song you have the right to use. It is split into vocals, drums, bass and everything else, and each part plays separately.

## What it does

- **Co-writer.** Claude writes with the artist: verses, hooks, punchlines, rewrites, titles and feedback.
- **Our own lyric engine.** Finds rhymes by sound in Roman Urdu and English, counts syllables, and shows rhyme schemes and flow.
- **Beat library.** Finds tempo, key and song sections.
- **Booth.** Records in the browser over a beat, with a teleprompter, count-in, live waveform and delay correction.
- **Take analysis.** Timing for each bar, clarity, breaths and pitch, in plain language.
- **Mix and master.** Noise removal, EQ, compression, de-essing, reverb, automatic levels, and a final master at streaming loudness.
- **Stem splitter.** Splits a song into four parts with a neural network, on a GPU when one is available.
- **Take editor.** Cut out bad lines, move off-beat ones, snap to the beat, undo, and save the result as a new take.
- **Pro recording controls.** Punch in and out, loop recording, a headphone mix, input gain with a clip light, and noise and echo switches.
- **WhatsApp and Chatwoot.** An artist texts an idea and it lands in the studio. New people reach a human in Chatwoot, and the bot stays quiet while a person is replying. n8n connects the parts. This runs locally for the demo and is not part of the live version ([how to run it](docs/runbooks/whatsapp.md)).

![Timing feedback for each bar](docs/images/take-analysis.png)

## How it is built

```mermaid
flowchart LR
  A[Browser<br/>React studio] -->|HTTPS| B[Node server<br/>Express API and job queue]
  B --> C[(MongoDB)]
  B --> D[Claude<br/>co-writer]
  B -->|private, token protected| E[Python audio service<br/>FastAPI]
  E --> F[Demucs on a GPU<br/>falls back to the CPU]
  B --- G[(Audio files)]
  E --- G
```

| Part | Technology |
|---|---|
| Studio app (`client/`) | React 19, Vite, TypeScript, TanStack Query, Tailwind v4, shadcn/ui, Web Audio |
| API and job worker (`server/`) | Node, Express 5, TypeScript, Mongoose, Zod, MongoDB |
| Contracts and lyric engine (`shared/`) | TypeScript, Zod |
| Audio service (`audio/`) | Python 3.12, FastAPI, librosa, pedalboard, pyloudnorm, ONNX Runtime, Demucs |
| Landing site (`landing/`) | Next.js, Tailwind v4, GSAP |
| Browser tests (`e2e/`) | Playwright |
| Deploy | Docker Compose on a VPS behind Traefik with HTTPS; the landing site on Vercel |

Heavy audio work runs as background jobs: the server saves the file, queues a job, and calls the Python service. The studio stays usable while a song is being processed.

## Why Python, and not only JavaScript

BARZ AI is a JavaScript project: the interface, the API, the database layer, the job queue, the AI co-writer and the lyric engine are all TypeScript. Python does one job only, which is the audio itself. We used it because the tools this work depends on exist for Python and have no equivalent of the same quality for Node.

| What the product needs | Python library | Why not JavaScript |
|---|---|---|
| Split a song into vocals, drums, bass and other | **Demucs** (Meta), on PyTorch | The official model is a PyTorch program. PyTorch has no Node version. |
| Studio effects: EQ, compressor, limiter, reverb | **pedalboard** (Spotify) | It wraps the C++ audio engine used in professional plugins. Node has no comparable maintained library for processing files on a server. |
| Tempo, beat grid, key and pitch | **librosa**, NumPy, SciPy | These are the standard music-analysis tools. JavaScript options cover only parts of this. |
| Broadcast-standard loudness (LUFS) | **pyloudnorm** | It implements the ITU-R BS.1770 standard that streaming services use. |
| Match the voice to the lyrics, sound by sound | **wav2vec2** on ONNX Runtime with NumPy | The model can run from Node, but the signal processing around it needs NumPy and SciPy. |

There are two more reasons:

- **Node is built for many small requests, not long calculations.** Its JavaScript runs on one main thread, so a heavy calculation there would freeze the API for everyone. A separate service keeps the app responsive.
- **Doing it in JavaScript alone would mean rewriting these libraries ourselves.** That is years of signal-processing and machine-learning work, and the result would be slower and less proven.

Where JavaScript is the right tool for audio, we use it. Recording, playback, waveforms and the live mix preview all run in the browser with the Web Audio API, because they must react instantly. The final mix and master are made in Python.

The two sides share no code. They talk over a private HTTP API with a secret token, and the browser never reaches the Python service. The full decision is in [ADR 0001](docs/decisions/0001-mern-in-typescript-with-a-python-audio-service.md).

## Run it on your computer

You need Linux or macOS (or WSL on Windows), Git, Docker with Compose, and [mise](https://mise.jdx.dev), which installs the right Node, pnpm, Python and uv. Allow about 10 GB of disk space: the audio image contains the AI models.

**1. Get the code and install**

```bash
git clone https://github.com/WaqarAhmad321/barz-ai.git
cd barz-ai
mise install
pnpm install
cp .env.example .env
```

**2. Edit `.env`** and set these two:

| Variable | Value |
|---|---|
| `AUDIO_SERVICE_TOKEN` | Any long random text. `openssl rand -hex 32` makes one. |
| `AI_PROVIDER` | `stub` runs everything for free with sample AI answers. For the real co-writer keep `anthropic` and set `ANTHROPIC_API_KEY`. |

**3. Start the database and the audio service.** The first build downloads the models, so it takes a while.

```bash
docker compose up -d
docker compose ps          # wait until both say "healthy"
```

**4. Prepare the database and add a demo artist.** The last command shows the local login.

```bash
pnpm --filter @barz/server migrate up
pnpm --filter @barz/server seed
cat .data/demo-credentials.txt
```

**5. Start the app**

```bash
pnpm dev
```

Open http://localhost:5173 and sign in with the login from step 4. If you sign up with a new account instead, no email is sent: the message is saved as a file in `.data/mail/`, and the link is inside it.

If something doesn't start, see the fixes in the [local development guide](docs/runbooks/local-dev.md#common-problems).

## Tests

```bash
pnpm check                          # lint, types, unit and API tests
cd audio && uv sync && uv run pytest -q   # audio service tests
pnpm e2e                            # browser tests; setup is in the local development guide
```

There are more than 2,600 automated tests across the client, server, shared code and audio service, plus browser tests that go through the real app, including one from an idea to a finished master. Tests never call paid services.

## Folders

| Folder | What is inside |
|---|---|
| `client/` | The studio web app |
| `server/` | The API and background jobs |
| `shared/` | API contracts and the lyric engine |
| `audio/` | The Python audio service |
| `landing/` | The public website |
| `n8n/` | WhatsApp workflows |
| `e2e/` | Browser tests |
| `deploy/` | Production setup |
| `docs/` | Requirements, specs, decisions and guides: start at [docs/README.md](docs/README.md) |

## Known limits

- New sign-ups on the live site are not emailed a verification link yet, so please use the test login.
- Recording needs a microphone and permission in the browser.
- Very fast rap is sometimes not matched to its lyrics. Timing is then measured from the sound alone, and the page says so.
- The first stem split after a quiet period is slower, because the GPU has to start.

## Team

- **Waqar Ahmad:** design and development.
- **Ahmad Saad Tahir:** rapper. Tested the studio as an artist and shaped the recording, editing and mixing features.

BARZ AI is a semester project.

## Licence

All rights reserved. The audio service (`audio/`) uses [pedalboard](https://github.com/spotify/pedalboard), which is licensed under GPL-3.0, so if the code is ever open-sourced the audio service must be released under GPL-3.0 ([ADR 0009](docs/decisions/0009-dsp-with-pedalboard-pyloudnorm-and-librosa.md)). The lyric engine's data packs keep their own licences (CMUdict BSD-2-Clause; the Roman Urdu lexicon CC BY-SA 4.0), listed in `shared/data/NOTICE.md` and on the app's `/credits` page. The demo song's credits are in its Brief.
