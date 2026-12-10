# Gate-Keeper GitHub Action

Check out the repository before calling the action. Use a signed CLI release
that supports `scan --sarif-output`, and provide a trusted Ed25519 public key
from your release verification setup. Use the commit date or another explicit
evaluation date so reruns can evaluate the same tree using the same date.

```yaml
- uses: actions/checkout@v4
  with:
    persist-credentials: false
- uses: inveniotech/gate-keeper-action@v1
  with:
    version: ${{ vars.GATEKEEPER_CLI_VERSION }}
    release-public-key: ${{ vars.GATEKEEPER_RELEASE_PUBLIC_KEY }}
    evaluated-on: ${{ vars.GATEKEEPER_EVALUATED_ON }}
```

This example uses the Marketplace tag once published. From the source
repository, use `./ci/github-action` after checkout. The unsigned CLI alpha
cannot be used. The action sets up Node.js 26 for the verified installer and
requires PowerShell and `tar` on the runner. It scans the checkout root using
the repository's Gate-Keeper configuration.

The action verifies the signed checksum manifest and archive bytes on every
run, including cache hits. Completed scans add a counts-only job summary and
upload `results.gk.json` and `results.gk.json.sha256` before enforcing the
policy result. The action also prints the SHA-256 checksum to the job log.
A policy violation fails the action with exit code 1. Scanner and setup
errors fail with a tool diagnostic. For multiple invocations in one workflow
run, specify a different `artefact-name` for each invocation.

Set `upload-sarif: 'true'` for repositories with GitHub code scanning enabled.
The caller needs `contents: read` for checkout and `security-events: write`
for SARIF upload, subject to GitHub's event and repository restrictions.
An unavailable or failed upload is reported as a warning, and the scan outcome
still determines policy failure. The default uploads only the evidence
artefact.

Set `evidence-folder` to a writable local directory or mounted share to keep
a second copy after the artefact upload. The action uses the repository
identity, evaluation date and revision from the evidence. It stores branch
scans under `<folder>/<repository-id>/<branch>/` and scans of pull request
merge refs under `<folder>/<repository-id>/prs/<number>/`. Each directory
contains `<date>-<revision>.gk.json` and its matching `.sha256` file. The
file name uses `norev` when the evidence has no revision. Set `repository.id`
in the scanner configuration if the checkout has no usable remote.

The folder copy uses the runner's existing filesystem permissions. It retries
a failed copy up to three times and fails the job if the copy cannot be
completed. The uploaded artefact and recorded scan result remain available.

Run `node --test ci/github-action/run.test.mjs ci/native-release/install.test.mjs`
from the source repository root. To prepare the release mirror payload,
run `node ci/github-action/stage.mjs <new-directory>`. The staging command
copies the canonical installer and validates that the staged runner can import
it. The GitHub Action checks workflow retains that payload for release review.
