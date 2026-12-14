---
status: accepted
---

# Boilerlift versions apart from n8n

Boilerlift keeps its own semver, independent of n8n's version numbers. Raising the minimum n8n version (`MIN_N8N_VERSION` in `src/core/n8n/n8n-api.ts`) is a breaking change: a major bump, or a minor bump while below 1.0, with a `**Breaking:**` bullet in the release notes and a new row in the README Requirements table. A feature that needs a newer n8n does not raise the minimum: it detects support on the instance at run time from the API spec, as `deploy` does with `publishIfActive` (ADR-0003), and the README names that n8n version in the `Needs a newer n8n` column. The goal: a workflow author reads in one place which n8n each release needs, and an upgrade of Boilerlift never silently drops their instance.

## Considered options

- **Match n8n's version numbers.** Rejected: it breaks semver, since a Boilerlift breaking change could not be told apart from an n8n bump; it ties Boilerlift releases to n8n's release cadence; and one number cannot express a supported range of n8n versions plus the per-feature minimums.
