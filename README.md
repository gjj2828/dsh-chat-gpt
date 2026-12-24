# dsh-chat-gpt

**English** · [简体中文](./README.zh-CN.md)

A general-purpose chat preset for **DeepSeek Harness (DSH)**. Ask a question in your language. Get a short answer for a simple fact, an illustrated explanation when a picture helps, or a file when you need a deliverable.

The preset is named `chat-gpt`. It uses the model you select in DSH. It does not provide a ChatGPT account, subscription, model or image generator, or change your default preset.

## Install

Use DSH with a configured model and Git access to GitHub. The declared DSH version range is `^0.3.0-rc.3`. No npm build is required.

1. If you already use `@local/dsh-chat-gpt`, finish any sessions that depend on it and disable the old bundle first. **Never enable two bundles that declare `preset-chat-gpt` at the same time.**
2. Open **Plugins → Add plugin** in DSH. Paste the Git URL below, then check that `@gjj2828/dsh-chat-gpt` is enabled and has loaded successfully.

   ```text
   git+https://github.com/gjj2828/dsh-chat-gpt.git
   ```

3. For photo search and interactive galleries, install and enable **both** optional plugins below through the same menu. The preset does not install them for you.
4. Start a **new session**, select **chat-gpt**, then choose a model. Use a vision-capable model for photos and rendered document pages.

For a reproducible install, append `#` and the full 40-character commit ID to the Git URL. If GitHub is unavailable from DSH, clone or download this repository, extract it to a stable directory and add that directory as a local plugin. Local installations may link to the directory; do not move it while in use.

## Try it

| Ask | What to look for |
| --- | --- |
| How many centimeters are in an inch? | A direct answer without a search or a card. |
| What is mesh-reinforced gypsum plaster? | An explanation with relevant photos or a labeled diagram, without having to request pictures. |
| Compare two quotes in these PDFs. | A comparison with page references and a note about missing information. |
| Summarize this spreadsheet by category and save a new workbook. | A separate output file, leaving the original intact. |

The instructions are written in English. Replies, captions and diagrams should follow the user's language. Ask for plain text or no network access if you prefer. Results depend on the model and available tools. A source article may still load when its photos have expired or block embedding.

## Requirements and optional features

The bundle contains configuration, not a new runtime. It has **no production npm dependencies**. Tool permissions do not install providers.

| Feature | What DSH needs |
| --- | --- |
| Conversation | A compatible DSH host, the bundled [preset components](./cordis.patch.yml) and a configured model. |
| Web research | A working search/fetch backend in DSH. |
| Photo search | [Image Hunt](https://github.com/fomalhaut1998/dsh-image-hunt) (`dsh-image-hunt`, reference version `1.4.1`) for `image_search`. Bulk image download tools are not enabled. |
| Photo verification | Nothing extra: this bundle ships `image_verify`, which fetches a candidate image and hands the pixels to the model so a search hit can be checked instead of guessed. Use a vision-capable model. |
| Galleries, interactive charts and diagrams | [GenUI](https://github.com/omdsh-dev/dsh-genui) (`@changfenhuang/dsh-genui`, reference version `0.21.0`). |
| PDF and Office files | DSH's `office` skill, document tools and Office Kit. Tools become available after the skill loads. Some conversions require a local workspace. |
| Calculations and file generation | DSH's workspace dependencies, Python and relevant libraries, a compatible shell provider and write access for outputs. |

### Platform selection

The preset follows DSH's built-in platform guards. The **host running DSH**, not the browser you use, determines the shell:

- Windows: `@deepseek-ai/dsh-tool-pwsh` (PowerShell).
- macOS and Linux: `@deepseek-ai/dsh-tool-bash` (Bash). PowerShell is not required.

Only the matching shell plugin is enabled. The matching DSH executor must be available. Tests check the selection rules for all three platforms; this is not an end-to-end DSH installation test on every OS. The original preset was exercised on Windows Desktop `0.3.0-rc.3`.

## Security and removal


## Security and removal

### Verified images and the read-only workspace

`image_search` returns URLs and titles only, so the preset checks the picture itself before it uses one: `image_verify` downloads the candidate, registers it in the session attachment store under the Harness home (`attachments/v1`, outside the workspace) and returns it as a visible image. The model then compares what it sees against the request instead of trusting a title.

The workspace stays read-only for the preset. Direct file editing tools (`write`, `edit`, `applyPatch`) are disabled, and `image_verify` writes a file only when the caller passes `save_to` **and** the user approves that write in the approval prompt. A rejected or cancelled approval leaves the workspace untouched, and a `save_to` path that points outside the workspace is refused. The bulk download tools of Image Hunt (`image_hunt`, `image_download`) are deliberately not enabled: they write into the workspace without asking.

Search terms and external image requests may reach third parties. Do not put confidential material in queries. The preset disables direct file editing tools, but the shell can still run general commands. **Prompt instructions are not a sandbox.** Prefer workspace-only writes with approval. Native document parsers run with host-user privileges outside the shell sandbox; only open trusted files.

To roll back, select another preset for new sessions, then disable or remove `@gjj2828/dsh-chat-gpt` in Plugins. Sessions that depend on a removed preset may no longer resume. Shared image and UI plugins can stay installed.

## Development

Use Node.js 22 or 24 and npm. The only direct test dependency is `js-yaml`.

```sh
npm ci --ignore-scripts
npm test
npm pack --dry-run
```

Tests cover the preset ID, allowlist, excluded skills, shell guards, English instructions, bilingual documentation, license and icon. To check an extracted npm archive, run `node test.cjs path/to/package` from the checkout. In Desktop's Electron Node mode with the DSH runtime environment, the test also validates bundled plugin schemas and exercises the native tool filter with test registrations.

## License

[MIT](./LICENSE) © 2026 gjj2828. External plugins and third-party images retain their own licenses.
