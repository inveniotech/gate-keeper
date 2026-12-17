# Gate-Keeper in GitLab CI/CD

Copy [the scan job](gatekeeper.gitlab-ci.yml) into `.gitlab-ci.yml`. The job
uses the `test` stage and needs a Linux runner that supports container images.
If your pipeline defines custom stages, choose a stage from your list.

1. Review [the release installer](../native-release/install.mjs) at a trusted
   Gate-Keeper commit and commit a copy as `.ci/gatekeeper-install.mjs` in
   the project you want to scan. The job calls this copy to verify and install
   the signed binary.
2. Set the GitLab CI/CD variable `GATEKEEPER_CLI_VERSION` to an exact signed
   release version, omitting the `cli-v` tag prefix. Create
   `GATEKEEPER_RELEASE_PUBLIC_KEY` as a **File** variable and paste the
   independently trusted Ed25519 public key in PEM format as the value.
   Make the variables available to the branches or merge request pipelines
   that should run the job.
3. Run the pipeline. The scanner reads the project's Gate-Keeper
   configuration and uses the date portion of the commit timestamp for
   evaluation. Reserve `gatekeeper-evidence/` for the job's output.

A completed scan publishes `results.gk.json` and `results.gk.json.sha256`
as job artefacts. The job prints the same SHA-256 witness to its log. Exit
code 1 fails the job after the evidence is staged for upload. A scanner tool
error fails the job before any evidence is staged. The evidence is available
as a downloadable artefact.

After downloading the artefacts, run `sha256sum -c results.gk.json.sha256`
from the extracted `gatekeeper-evidence/` directory to verify the file.

To verify the job on your GitLab instance, run it on a clean checkout and on
a checkout with a synthetic policy violation. Check that the clean job
passes, the violation job fails and both jobs preserve a verifiable evidence
pair. Run a scan with invalid configuration and check that the failed job
publishes no evidence.
