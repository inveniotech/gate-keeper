# When should Gate-Keeper suggest a consent review?

**Draft for owner review · P3-09, card 01 · [issue 65](https://github.com/inveniotech/gate-keeper/issues/65) · IQ-84**

The [rule-pack specification](rule-pack-v1.md) reserves `consent.missing`. This proposal leaves the current schema and scanner unchanged. The [review corpus](examples/consent-missing/cases.json) records the proposed results before implementation.

## What the developer would see

A file that reads `customer.bvn` without a recognised helper call would receive one `note` at the start of `bvn`. The note alone would leave the default scan exit code at 0. The rule would use the identifier and category `consent.missing` and copy the [registered citation](../../rule-packs/citations.json) unchanged.

Proposed wording for review under IQ-57

> This file refers to a Bank Verification Number or National Identification Number. No consent helper call was found in this file. Consent is one of several lawful bases. A missing call does not mean consent was required. Review the applicable lawful basis and any checks performed elsewhere.

## Proposed matcher

Add a third, mutually exclusive matcher alongside pattern and list. The pack supplies both sets of names. The engine has no knowledge of consent, fields particular to a jurisdiction or legal wording.

```json
{
  "fieldWithoutCall": {
    "fields": ["bvn", "nin", "bankVerificationNumber", "nationalIdentificationNumber", "bank_verification_number", "national_identification_number"],
    "calls": ["check", "isGranted", "CheckAsync", "IsGrantedAsync"]
  }
}
```

1. Require both arrays to contain 1 to 64 distinct identifiers of at most 128 characters. An identifier starts with an ASCII letter or underscore and continues with ASCII letters, digits or underscores. Reject unknown properties and duplicates under the comparison used below.
2. Scan each decoded file independently. Read maximal runs of ASCII letters, digits and underscores. Compare whole runs to field names with ASCII case folding. A longer run such as `training` or `customerBvn` does not qualify. Remember the first matching field.
3. A call is an exact, case-sensitive name followed by zero or more spaces, tabs, carriage returns or line feeds and an opening parenthesis. A receiver is optional. A call anywhere in the same file cancels the note, including before the field. A reference without parentheses has no effect.
4. At end of file, emit at most one match at the first field using the existing one-based line and column convention. Never copy the identifier value into evidence. Reset all state between files. No cross-file inference or annotation is needed.

This is a text heuristic. Comments, strings and unrelated methods can look like fields or calls. A helper in another file cannot silence the note. The corpus makes both limitations visible. A scan can use a single pass with bounded state.

## Decisions requested

- Should the first version recognise only whole field names, or also compound names such as `customerBvn`?
- Should the pack include the .NET methods `CheckAsync` and `IsGrantedAsync` alongside the Node and Java methods? The draft includes both so the shipped adapters receive equivalent treatment.
- Is the proposed treatment of comments and strings acceptable? Language-aware parsing would need a separate contract.
- Should the capability require `minEngineVersion` 0.3.0? Confirm the version and the wording before implementation.

## Implementation acceptance

Update the schema, format specification and version together. Reject packs that declare a lower engine floor or mix matcher types. Older engines must reject unsupported packs before scanning. Keep existing packs valid.

Promote the examples into the golden corpus and regenerate shared conformance vectors. Check the command line, .NET, Node and JVM implementations against the same cases. Verify the default exit code, note severity, deterministic evidence, documentation generation and false-positive report. A source review note must never redact runtime values or block a request.
