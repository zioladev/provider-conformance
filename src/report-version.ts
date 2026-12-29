// The report contract version. Closed per version: the outcome vocabulary (§04) and
// attribution catalog (§05) are stable within a version; new categories require a bump.
//
// 0.2.0 changes the closed vocabulary: it adds the outcomes `provider_declined` and
// `execution_unverified`, the disposition `unknown`, and the definition disclosures
// `annotations` / `unchecked` (serialized under `provider.definition`), and the same observation
// can now grade differently (interop-runtime D46-D48). So `/1` no longer describes these reports.
//
// Decided Dec 29, 2026: `provider-conformance-single-report/2`, the second version of the
// single-provider contract, in a family of its own. `/2` and `/3` of `provider-conformance-report`
// belong to the trajectory lineage produced by @zioladev/interop-runtime, and a `/1.1` would read as
// `/1`-compatible, which it is not. Saved `provider-conformance-report/1` reports stay valid records
// of what `/1` measured and are never rewritten under the new name.
export const REPORT_VERSION = 'provider-conformance-single-report/2';
export const REPORT_GENERATOR = '@zioladev/provider-conformance';
export const REPORT_GENERATOR_VERSION = '0.2.0';
