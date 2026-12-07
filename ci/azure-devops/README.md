# Gate-Keeper in Azure Pipelines

Copy [the pipeline](gatekeeper.azure-pipelines.yml) into
`azure-pipelines.yml` in the repository you want to scan. The example uses an
Ubuntu agent in Azure DevOps Services and the repository's Gate-Keeper
configuration.

1. Review [the release installer](../native-release/install.mjs) at a trusted
   Gate-Keeper commit and commit a copy as `.ci/gatekeeper-install.mjs` in
   the repository you want to scan.
2. Set the pipeline variable `GATEKEEPER_CLI_VERSION` to an exact signed
   release version, omitting the `cli-v` tag prefix. Set
   `GATEKEEPER_RELEASE_PUBLIC_KEY` to the independently trusted Ed25519
   public key in PEM format, preserving line breaks. The installer requires a
   signed release with a signed checksum manifest.
3. Set `GATEKEEPER_EVALUATED_ON` to a date in `YYYY-MM-DD` format. Reuse that
   date when rerunning a scan against the same checkout to reproduce the
   evaluation.

A completed scan publishes `results.gk.json` and `results.gk.json.sha256`
in the `gatekeeper-evidence` pipeline artefact, including when policy
violations fail the scan step with exit code 1. A tool error fails the step
without publishing evidence. The scan also prints the SHA-256 witness to
the job log. After downloading the artefact, run
`sha256sum -c results.gk.json.sha256` in the extracted directory.

For Static Analysis Results Interchange Format (SARIF) viewing in Azure
DevOps, install Microsoft's [SARIF SAST Scans Tab](https://marketplace.visualstudio.com/items?itemName=sariftools.scans)
extension. Generate a `.sarif` file using `scan --sarif-output` and publish
it in a separate artefact named `CodeAnalysisLogs` to see it on the build's
Scans tab.

Verify the pipeline in Azure DevOps Services with a clean checkout, a
synthetic policy violation and an invalid configuration. Check that the clean
run passes, the violation run fails and both runs publish verifiable evidence.
Check that the invalid configuration fails without publishing evidence.
