<!-- cspell:words gkpk -->

# Bundled rule-pack signing rehearsal

This candidate assembles the six authored rule-pack documents for P0-08. The rehearsal identifier marks it for verification only. Use the explicit 0.2.0 engine floor required by the email rules and the 2026.11.0 source line. Run these commands from the repository root with Node.js 26, PowerShell and the repository's pinned .NET SDK.

~~~powershell
node ci/pack-release/assembly/build.mjs --metadata ci/pack-release/rehearsal/metadata.json --output ./rehearsal-candidate rule-packs/bvn.pack.json rule-packs/email.pack.json rule-packs/locations.pack.json rule-packs/nin.pack.json rule-packs/phone.pack.json rule-packs/processors.pack.json
dotnet run --file ci/pack-release/rehearsal/Verify.cs -- ./rehearsal-candidate /path/to/signature.bin ci/pack-release/rehearsal/public-key.json
~~~

Sign the exact bytes of `manifest.payload.json` with pure Ed25519. The file is a single UTF-8 JSON line without a byte order mark or trailing newline. Preserve both generated files byte for byte. The verification command expects the detached 64-byte signature and the independently trusted public-key record. It constructs the manifest armour in memory and hands the resulting pack to the same loader used by the command-line interface. A successful rehearsal reports `invenio.pack-signing-rehearsal 2026.11.0 (56 rules)`.

The public-key record contains the 32-byte Ed25519 public key in hexadecimal. The SHA-256 fingerprint covers the DER-encoded SubjectPublicKeyInfo. Verify the fingerprint against the custody record before accepting the key. The proposed identifier is `gkpk-prod-1`.

The current CLI does not yet embed a signed pack or this key. The standalone verifier exercises the loading and trust interfaces without wiring a rehearsal candidate into distributed builds. Embedding a signed release pack and its public key is a separate integration step.

## Repeatable verifier checks

Run `node --test ci/pack-release/rehearsal/verify.test.mjs` after restoring the file-based verifier once. The checks use the committed development fixture and reject changed content, a bad signature, a mismatched key identifier and malformed public-key records. They never sign with a production key.

Local validation used installed SDK 10.0.404 because pinned SDK 10.0.403 was unavailable. To reproduce that explicit local override, set `REHEARSAL_SDK_DLL` to the installed SDK's `dotnet.dll` path for the Node test command. Normal use requires the repository's pinned SDK.
