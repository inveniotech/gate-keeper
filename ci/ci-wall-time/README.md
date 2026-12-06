# CI wall-time benchmark

P4-08 (#53) extends the [NFR-012 measurement](../../docs/specs/quality-budgets.md#66-measuring-nfr-012-added-continuous-integration-time)
to the ASP.NET Core, Express, NestJS and Spring Boot samples and the Fastify
snapshot already pinned in the validation corpus. The existing native-release
benchmark still measures the 500-file reference sample.

The workflow publishes the default branch and candidate binaries on the same
hosted Linux runner. Both scan identical staged files using the default profile
with history disabled and the provisional local reference rule pack. It times
the scanner process through generation of JSON evidence and SARIF. The time
excludes checkout, installation and artefact upload. Findings may produce exit
code 1. Tool errors or an unexpected scan configuration fail the benchmark.

The cold arm drops the Linux filesystem cache before each invocation. The warm
arm primes the cache with an untimed scan of the same input and binary. Each
comparison discards its first pair and reports the median of three paired
measurements, alternating execution order. The candidate median must stay at
or below 30 seconds for every input and cache state. The JSON report also flags
relative regressions above 20 per cent for review. Only timing and version
metadata are retained.

Run the workflow from a pull request or dispatch it manually. For a local
smoke run using two built binaries and a clean checkout at the Fastify corpus
pin, run:

```text
node ci/ci-wall-time/measure.mjs <baseline binary> <candidate binary> <Fastify checkout> <report path> --warm-only
```

Omit `--warm-only` on a dedicated Linux runner with access without a password to reset
its filesystem cache. The host cache is shared by all processes on that runner.
