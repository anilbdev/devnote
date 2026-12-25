# Contributing

Bug reports and ideas are welcome as [issues](https://github.com/anilbdev/devnote/issues). For a larger change, open an issue first so we can agree on the direction. By contributing you agree that your work is under the [MIT licence](LICENSE).

## Set up

You need Node.js 22 or later and VS Code.

```sh
npm install
npm run build
code --extensionDevelopmentPath="$PWD" examples/tour.kkn
```

After a change, run `npm run build` again and reload the VS Code window.

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Checks types |
| `npm test` | Tests the format, note changes, markdown and text editing |
| `npm run test:e2e` | Builds, then drives a real VS Code window |
| `npm run package` | Makes an installable `.vsix` file |

For `test:e2e`, set `VSCODE_PATH` to the VS Code program itself (the Electron binary, not the `code` script). On Linux without a screen, put `xvfb-run -a` in front. To run one test, build first and pass part of its name: `node test/e2e/run.mjs "keeps its place"`.

How the code fits together, and the rules it must keep, are in [AGENTS.md](AGENTS.md). They apply to people as well. The file format is described in [docs/format.md](docs/format.md).

## Pull requests

Every change to `main` goes through a pull request, and only @anilbdev approves and merges. Nobody pushes to `main` directly. The GitHub rules for this are kept in [.github/main-ruleset.json](.github/main-ruleset.json), which can be imported under **Settings > Rules > Rulesets**.

## Release

1. Move the changes in [CHANGELOG.md](CHANGELOG.md) under the new version, with today's date.
2. Set the version: `npm version --no-git-tag-version 0.7.0`.
3. Run `npm run typecheck`, `npm test` and `npm run test:e2e`.
4. Run `npm run package`, install the `.vsix` with **Extensions: Install from VSIX**, and try it.
5. Open a pull request. Merging it publishes the new version.
6. Tag the merged commit on `main` as `v0.7.0` and push the tag.

[publish.yml](.github/workflows/publish.yml) runs on every merge to `main`. It publishes only when the version in `package.json` is not on the Marketplace yet, so a merge that keeps the version publishes nothing. It runs the type check and `npm test`, but not the e2e tests, so step 3 still matters. If publishing fails, fix the cause and choose **Re-run failed jobs** on the [Actions page](https://github.com/anilbdev/devnote/actions/workflows/publish.yml).

The workflow signs in with [Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#secure-automated-publishing-to-visual-studio-marketplace), so no token is stored. The owner sets this up once:

1. In the repository, under **Settings > Environments**, create `marketplace`. Under **Deployment branches and tags** choose **Selected branches and tags** and add `main`.
2. On the [publisher page](https://marketplace.visualstudio.com/manage), under **Trusted Publishing > Create**, enter owner `anilbdev`, repository `devnote`, workflow `publish.yml` and environment `marketplace`.

Renaming the repository, the workflow file or the environment means changing the second step too. You can still upload a `.vsix` on the publisher page by hand.

The Marketplace shows `README.md` and `CHANGELOG.md` from the package. Their pictures are loaded from this repository's `main` branch, so merge before you publish, and use PNG because SVG is refused. A version number can be published only once, and the extension's ID (`anilbdev.kurukkan-notes`) can never change.

If the build stops because a package has no licence file, add its licence text to `licenses/` and `scripts/notices.mjs`.
