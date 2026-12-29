<div align="center">
  <img src="https://raw.githubusercontent.com/ReviewStage/stage-cli/main/assets/stage-mark.svg" alt="Stage" height="80">
  <h1>Stage</h1>
  <p>A code review tool that organizes local code changes into logical chapters and points out what to review before you dive into the code.</p>
  <p>If you like this, try out the full Stage experience on our website below!</p>
</div>

<p align="center">
  <a href="https://stagereview.app">Website</a>
  &nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="https://stagereview.app/explore">Examples</a>
  &nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="https://stagereview.app/blog">Blog</a>
  &nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="https://x.com/StageReviewApp">Twitter</a>
  &nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="https://discord.gg/kfEa6a4wTp">Discord</a>
  &nbsp;&nbsp;•&nbsp;&nbsp;
  <a href="https://stagereview.app/about">About Us</a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/stagereview"><img src="https://img.shields.io/npm/v/stagereview.svg" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/stagereview"><img src="https://img.shields.io/npm/dm/stagereview.svg" alt="npm downloads"></a>
  <a href="https://github.com/ReviewStage/stage-cli/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/stagereview.svg" alt="license"></a>
</p>

## About this fork

This is a fork of [ReviewStage/stage-cli](https://github.com/ReviewStage/stage-cli), based on Stage
0.1.7. It mostly improves reviewing pull requests that keep changing while you read them.

| What's different | Stage 0.1.7 | This fork |
|------------------|-------------|-----------|
| **PR gets new commits** | No warning that the review is out of date | A banner says how many commits were added and links to what changed. The header shows the commit you're reviewing |
| **Updating a review** | Generate every chapter again | [`/stage-refresh`](#update-a-review-after-new-commits) rewrites only the affected chapters and labels them "Updated" or "New" |
| **Comments on changed lines** | Counted in the chapter's comment badge, but not shown there | Listed under "Outdated comments" in the chapter showing their file |
| **Viewed files** | Stop syncing with GitHub once the PR has new commits | Keep syncing, except files changed since the review. After a force-push, or when 300 or more files changed, they're saved in the review only |
| **Comments in the UI** | Can be local or on GitHub | Always go to the GitHub PR. Commenting is turned off when that isn't possible, such as for uncommitted changes |
| **Coming back to a review** | No command to reopen one | `stagereview open <run-id>` reopens it with your progress, using the id in the page's link |
| **Resolving a thread** | No progress shown | Shows a spinner |

The npm package is the original Stage and has none of these changes. To use this fork, build it from
source with Node.js 24 and [pnpm](https://pnpm.io):

```bash
git clone https://github.com/ls-jason-rossiter/stage-cli.git
cd stage-cli
pnpm install
pnpm build
npm install -g ./packages/cli
npx skills add ls-jason-rossiter/stage-cli --global
```

Keep the clone, because the installed command runs from it. `stagereview --version` ends in `-fork.`
and a number when the fork is the one installed. The install steps below are for the
original Stage.

## Install

```bash
npm install -g stagereview
```

Then add the skill to your agent:

```bash
npx skills add ReviewStage/stage-cli
```

### Requirements

- Node.js 20 or newer
- A Git repository to review
- An AI agent that supports skills
- GitHub CLI (`gh`) installed and authenticated when reviewing GitHub pull requests

Stage runs locally and opens its review UI in your browser. It does not upload your source code.

## Uninstall

```bash
npx skills remove ReviewStage/stage-cli
npm uninstall -g stagereview
```

## Usage

In your AI agent, run:

```
/stage-chapters
```

This organizes your local changes into reviewable chapters and opens a browser UI. Everything happens on your machine.

Stage groups related changes into chapters, adds a prologue and risk context, and provides a
file-by-file review surface with inline comments. The UI also supports full-file previews,
image diffs, syntax themes, typography settings, continuous chapter review, and keyboard
navigation.

### Options

| Flag | Description |
|------|-------------|
| `--base <ref>` | Base ref to diff against (default: auto-detect main/master) |
| `--compare <ref>` | Compare ref to diff against `--base` |
| `--ref <mode>` | Diff scope: `work` (staged + unstaged + untracked), `staged`, or `unstaged` (default: auto-detect) |
| `--pr <number-or-url>` | Review a GitHub pull request by number or URL (requires `gh`) |
| `--instructions <text>` | One-off instructions for chapter generation (up to 1000 characters; `prep` command) |

Examples:

```bash
# Review only staged changes
/stage-chapters --ref staged

# Diff against a specific branch
/stage-chapters --base feature-a

# Compare two branches
/stage-chapters main feature
/stage-chapters main..feature
/stage-chapters --base main --compare feature

# Review a teammate's PR by number or URL
/stage-chapters --pr 123
/stage-chapters --pr https://github.com/owner/repo/pull/123
```

### Let your agent act on local comments

In this fork, comments made in the Stage UI always go to the GitHub PR. When that isn't possible
(no PR, uncommitted changes, or the PR has moved past the reviewed commit), commenting is turned off
and the UI says why. Local threads made earlier, or by an agent with `stagereview comments create`,
can still be handed to your coding agent:

```
/stage-resolve
```

The agent reads every open thread, makes the requested change (or answers the question), and
resolves the thread with a short summary. Its replies show up in the browser automatically with an
"Agent" badge. Pass the same refs or `--pr` you used for `/stage-chapters` so the agent looks at the
same diff.

Under the hood this uses `stagereview comments`, which works without the review server running:

```bash
stagereview comments list --status open --json      # threads for the current diff scope
stagereview comments show <threadId>                # one thread in full (ID or 6+ char prefix)
stagereview comments reply <threadId> --body "..."  # add a reply
stagereview comments resolve <threadId> --body "Fixed: ..."
stagereview comments reopen <threadId>
stagereview comments create --file src/foo.ts --line 12 --end-line 14 --body "..."
```

### Review a GitHub pull request

With `gh` authenticated and a GitHub `origin` remote configured, use `--pr` to review a pull
request without checking out its branch. Stage loads the PR's changes and exposes its review
timeline, comments, labels, viewed-file state, merge status, and stacked-PR navigation when
available. GitHub actions such as submitting comments, marking files viewed, and merging remain
subject to your GitHub permissions.

The header shows the commit the review was made against. If the PR gains commits afterwards, a banner
says how many and links to what changed.

Comments whose line has since changed appear in an "Outdated comments" section at the top of the
chapter showing their file, with the code they were made on.

Viewed files keep syncing with GitHub while a review is behind, except files the PR has changed
since. Those are saved in the review only, and Stage says so.

### Update a review after new commits

```
/stage-refresh 123
```

The agent keeps the chapters that still apply and rewrites only the ones the new commits affect,
which are labelled "Updated" or "New". If more than 10% of the diff's changed lines differ, it asks
whether you want a refresh or a full redo. Needs Node 22.13 or later.

### Additional instructions

Use `.stageinstructions` in the repository root for persistent review guidance, such as project
conventions or areas that deserve extra attention. For a one-off request, pass
`--instructions` to `stagereview prep`:

```bash
echo "Pay special attention to backward compatibility." > .stageinstructions
stagereview prep --instructions "Focus on changes to the public API."
```

Both sources are included in the chapter-generation prompt; the one-off instructions apply only
to that run.

### `.stageignore`

Add a `.stageignore` file to your repo root to exclude files from the diff analysis. Uses `.gitignore`-style patterns, one per line:

```
# Build artifacts
build/**
dist/**

# Generated code
*.generated.ts

# But keep this one
!dist/important.js
```

Ignored files still appear in the "Other changes" chapter so nothing is silently hidden. Comments (`#`), blank lines, and negation patterns (`!`) are supported — last matching pattern wins.

<img width="1840" height="1196" alt="Stage CLI" src="https://raw.githubusercontent.com/ReviewStage/stage-cli/main/assets/screenshot.png" />

## License

[MIT](LICENSE)
