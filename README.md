# Sandbox AI Civilization

[English](README.md) | [日本語](README.ja.md) | [简体中文](README.zh-CN.md)

A 2D simulator of a village on an island floating in the sky, where five characters, thinking and talking through a local LLM, gather resources, trade and chat while you watch.

<!-- readme-demo:demo:start -->

![Demo: posting a rumor, dropping stardust, and watching the villagers walk and talk](docs/images/demo.gif)

<!-- readme-demo:demo:end -->

## Features

- **Five characters who walk and talk**: A farmer, a woodcutter, a merchant, a storyteller and an apprentice roam the forest, farm, market and plaza, and talk in speech bubbles. Each has a personality, belongings, hunger, trust in the others, and memories.
- **A screen made for watching**: The sky and light change through morning, noon, dusk and night. The camera moves in on conversations and events by itself; spoken lines appear in speech bubbles and inner thoughts as subtitles. You can also hide the text and just watch the island.
- **The LLM thinks only at key moments**: Only "what to do next", "what to say when two characters meet", "the evening gathering" and "the diary of the day" are left to an LLM on the same PC. Walking and gathering run on lightweight rules, so the world never stops while waiting for a reply.
- **A village that makes its own laws**: At night the five sit around the campfire, one of them (in turn) proposes a law, and everyone votes. There are four kinds of law: food reserves, gathering limits, the exchange rate and rations. Once passed, a law changes daily life from the next day.
- **Works without an LLM**: When replies are slow or no LLM is running, a rule-based stand-in takes over. Labels on screen show which one made each decision.
- **Built to go easy on your PC**: Requests are sent one at a time (two at most). There is a pause button, a daily call limit, an automatic stop after a set number of days, and an automatic pause when you close the page.
- **Look into thoughts and memories**: Click a character to see the reason behind its goal, its thought log, the trust on both sides and its memories. Every night, the events of the day become a diary entry in the character's own voice, and you can still open the original events.
- **Step in with events**: Cause a food crisis, make stars (a rare resource) fall, or post a rumor on the plaza notice board. Rumors spread from person to person through conversation.
- **Automatic saving**: The world and memories are saved automatically, and the next launch continues where you left off.

## Requirements

- Node.js 24 or later (including `npm`)
- A recent browser (Chrome, Edge, Firefox, etc.)
- To use an LLM: [LM Studio](https://lmstudio.ai/) and a model downloaded in it (`google/gemma-4-e4b` by default). This model needs about 8.4 GB of free memory
- To use Claude instead of a local model: [Claude Code](https://claude.com/claude-code), signed in (no free memory needed)

## Installation & Usage

Install the dependencies once (use `npm.cmd` if `.ps1` scripts are blocked in Windows PowerShell).

```bash
npm install
```

To use an LLM, load the model first. If there is not enough free memory, the command tells you and does not load it. Skip this step to try the simulator without an LLM.

```bash
npm run llm:start
```

Start the simulator and open `http://127.0.0.1:8780` in your browser. The world starts moving when the page opens. Press Ctrl+C to save and quit.

```bash
npm start
```

When you are done with the LLM, unload the model from memory.

```bash
npm run llm:stop
```

### On-screen controls

| Action | What it does |
|---|---|
| Click a character, or a face at the bottom of the screen | The camera follows that person and you can look into their mind |
| Mouse wheel, or drag | Move in anywhere you like. The camera button returns to automatic mode |
| The three buttons at the bottom right | Trigger a food crisis, falling stars or a rumor |
| `H` | Hide or show the text |
| `F` | Enter or leave full screen |
| `Esc` | Close whatever is open |

## Running with the Claude Code CLI

Put the following line in `.env` and run `npm start`. `claude -p` then runs in the background and writes the goals, conversations, evening gatherings and diaries. `npm run llm:start` is not needed.

```bash
LLM_PROVIDER=claude
```

- Character states, memories and bulletin board rumors are sent to Anthropic and count against the usage limit of your signed-in plan. An in-game day (about 5 minutes) normally takes about 16 calls. `LLM_DAILY_LIMIT` caps the number of calls.
- All tools and hooks are turned off for these calls, so files on this PC are not touched.

## Configuration

It works without any configuration. To change something, copy `.env.example` to `.env` and edit it. `.env` is not tracked by Git.

| Variable | Default | Description |
|---|---|---|
| `LLM_PROVIDER` | `lmstudio` | Where to connect: `lmstudio` / `ollama` / `claude` / `off` (no LLM) |
| `LLM_CLAUDE_MODEL` | `haiku` | Model used with `claude` |
| `LLM_CLAUDE_PATH` | empty | Location of the `claude` command. Found automatically when empty |
| `LLM_MODEL` | `google/gemma-4-e4b` | Model name. Required for Ollama |
| `LLM_BASE_URL` | empty | URL to connect to. When empty, the standard URL of each provider is used |
| `LLM_API_KEY` | empty | Only for servers that require authentication |
| `LLM_CONCURRENCY` | `1` | Number of simultaneous requests (1–2) |
| `LLM_DAILY_LIMIT` | `24` | Maximum LLM calls per in-game day (0–60) |
| `MAX_DAYS` | `10` | Number of days before it stops automatically (1–100) |
| `AUTO_PAUSE_SECONDS` | `60` | Seconds from closing the page until it pauses (0 = never) |
| `PORT` | `8780` | Server port |

## Notes / Limitations

- Village laws are chosen from the four fixed kinds. The LLM does not invent entirely new kinds of law.
- LLM replies are checked for format and content before use, but lines may still sound unnatural at times. The interface and dialogue are in Japanese.
- It can only be used from a browser on the same PC. There is no authentication, so do not expose it to a network.
- Save data is stored in the `data/` folder. When you start a new world from the page, the previous one is kept as a separate file with a timestamp.
- Reply speed differs between models in LM Studio and Ollama. With slower models, the stand-in makes more of the decisions.

## Documentation for Developers

- [AGENTS.md](AGENTS.md): Project layout, hard constraints and coding conventions
- [docs/SPEC.md](docs/SPEC.md): Specification of what is implemented
- [docs/DECISIONS.md](docs/DECISIONS.md): Design decisions, non-goals and backlog
- [docs/VERIFY.md](docs/VERIFY.md): Checks to run after making changes
