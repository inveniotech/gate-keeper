# Gate-Keeper in Jenkins

Copy [the example Jenkinsfile](Jenkinsfile) into the root of the project to
scan. Use a Jenkins Pipeline job that reads its script from source control
and has a dedicated workspace. The example clears that workspace before
checking out the project. To add the scan to an existing scripted Pipeline,
copy the scan stage into a Linux agent context after a clean checkout.

1. Review [the release installer](../native-release/install.mjs) at a trusted
   Gate-Keeper commit and copy it into the project as
   `.ci/gatekeeper-install.mjs`.
2. Use a Linux agent labelled `linux` with Node.js 26 or later, Git, `tar`,
   GNU coreutils and the ICU libraries required by the native Linux CLI.
   Set `GATEKEEPER_CLI_VERSION` in the agent environment to an exact signed
   release version without the `cli-v` prefix. Set
   `GATEKEEPER_RELEASE_PUBLIC_KEY` to the agent path of the independently
   trusted Ed25519 public key in PEM format. Keep this key outside the checkout.
3. Let the agent reach the release download endpoint, or set
   `GATEKEEPER_RELEASE_SOURCE` to an agent directory containing the release
   archive, `SHA256SUMS` and `SHA256SUMS.sig`. Both modes verify the detached
   signature and archive checksum. The unsigned alpha releases cannot be
   installed by this example.
4. Configure Gate-Keeper for the project and run the job. The scan uses the
   UTC date of the checked-out commit and reserves `gatekeeper-evidence/`
   for its output.

Jenkins archives `results.gk.json` and `results.gk.json.sha256` on clean
scans and on scans with policy violations. Exit code 1 fails the build and
still archives both files. A scan tool error fails the build before
publishing evidence.

The build log includes the SHA-256 witness. Download both artefacts into the
same directory and run `sha256sum -c results.gk.json.sha256` to verify the
results file.

To check the integration on your instance, run a clean checkout, a checkout
with a synthetic policy violation and a checkout with invalid Gate-Keeper
configuration. Expect success with evidence, failure with evidence and
failure without evidence respectively.
