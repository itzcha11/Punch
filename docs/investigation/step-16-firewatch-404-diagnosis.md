# Stage 16 – FireWatch historical-byte 404 diagnosis

## Scope

Diagnose the Stage 15 retrieval failure for the HawkFi upgrade at slot 475826552. No transaction attribution logic, wallet labels, production data, or program state was changed.

## Retrieval result

GitHub Actions run 50039114750 completed with failure in the retrieval step. The workflow itself checked out the investigation branch, configured Node.js, ran the retrieval script, and uploaded its diagnostic artifact successfully.

The FireWatch bytes endpoint returned:

- HTTP status: 404
- Content type: text/plain;charset=UTF-8
- Response body: `Not found`
- Response length: 9 bytes
- ELF magic: absent
- No executable binary or executable hash was recovered.

The diagnostic artifact is attached to run 50039114750 as `hawkfi-firewatch-slot-475826552`.

## Root-cause evidence

The public FireWatch event for the exact upgrade signature
`Pjq62a61mtVnAFE6kTtT4FL4yLqwwT1qF4SGFEj2aQC7rJZs7kz5GMeTCsuKAbx5D3VWZkvFKqsp2YFmkJtcv3T`
explicitly reports:

- `program_bytes_available: false`
- `program_bytes_length_known: false`
- `program_bytes_len: null`
- `program_bytes_incomplete_reason: unknown_program_length`
- `program_bytes_chunk_count: 1902`
- `program_bytes_observed_extent: 1924096`
- `program_bytes_missing_ranges: []`
- `program_bytes_ordering_known: true`
- `program_bytes_sha256: null`
- `publicationReady: false`

This explains the observed 404: FireWatch has observed ordered chunks, but it does not consider the byte sequence a complete, publishable program binary because the program length is unknown. The 1,924,096-byte observed extent must not be treated as the proven executable length.

The compare page's generic download/byte controls therefore do not establish that downloadable bytes exist for this particular version. The Stage 15 endpoint probe was valid as a test, but this version's own metadata already marks its bytes unavailable.

## Conclusion

Stage 15 did not fail because of a GitHub Actions, Node.js, or ELF-validation defect. FireWatch's event metadata says the historical bytes are unavailable and not publication-ready; the endpoint's 404 is consistent with that state.

No historical HawkFi executable has been recovered for slot 475826552. No binary hash or source-level verification of the target transaction's executing code can be claimed.

## Next investigation

Do not retry the same FireWatch endpoint. The next useful route is an independent historical source: inspect the upgrade transaction and buffer account history, and determine whether another archive/provider retained the complete buffer or ProgramData bytes at the relevant slot. Preserve the distinction between buffer contents, deployed ProgramData contents, and a fully validated executable image.

## Evidence links

- FireWatch event: https://watch.ferno.ag/events/Pjq62a61mtVnAFE6kTtT4FL4yLqwwT1qF4SGFEj2aQC7rJZs7kz5GMeTCsuKAbx5D3VWZkvFKqsp2YFmkJtcv3T%3A2.0%3Aprogram_upgraded%3AFqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P
- Retrieval run: https://github.com/itzcha11/Punch/actions/runs/50039114750
- Stage 15 probe report: docs/investigation/step-15-firewatch-historical-binary-retrieval-probe.md
