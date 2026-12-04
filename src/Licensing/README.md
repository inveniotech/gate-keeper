# Standalone licence verification

`InvenioTech.Licensing` verifies version 1 licence tokens offline. Construct a `LicenceVerifier` with a trusted key set supplied by the host, then call `Verify` with the token text and a `TimeProvider`. The verifier copies the public keys at construction. The development public key in the [specification](../../docs/specs/licence-token-v1.md) is for tests only.

Successful verification returns the authenticated claims, whether the updates plan has lapsed as of the current UTC date, and an inclusive release-date coverage check. For a missing or invalid licence it returns a diagnostic without echoing the token. Token discovery and application integration are separate.

The library uses the existing [Ed25519 verifier](../Signing/README.md). Run the vector and verifier tests from the repository root with:

```powershell
dotnet test --filter 'FullyQualifiedName~Licence'
```
