# Reviewed CNS to ZSS conversion

IKEMaker can convert one legacy CNS state file or every CNS state file assigned
through a character DEF's `st`, `st1`, `st2`, and related entries.

The converter preserves the original CNS files. It translates StateDefs,
controllers, parameters, comments, trigger groups, `triggerall`, `persistent`,
and `ignorehitpause` into native IKEMEN 1.0 ZSS. Conditions sharing one trigger
number remain AND conditions; different trigger numbers remain OR alternatives.

## Mixed constants and state files

Older characters may assign one CNS file as both `cns =` and `st =`. IKEMaker
converts only its StateDef and State sections. Data, Size, Velocity, Movement,
Quotes, and other non-state sections are omitted from the ZSS and reported for
review. The original CNS remains assigned through `cns =` so those constants
are retained. A constants-only CNS is not convertible and is blocked.

## Review levels

- **Converted structure** means the syntax and trigger grouping were translated.
- **Review** means the output is available but compatibility behavior still needs
  human or runtime verification.
- **Unsupported** blocks saving or applying the conversion.

Three trigger layouts are refused as **Unsupported** because the IKEMEN compiler
does not read them the way a plain translation would:

- **Missing `trigger1`** (`cns-missing-trigger1`). A controller with only
  `triggerall`, or no triggers at all, is rejected by stock IKEMEN. Add the
  intended `trigger1` to the CNS, then convert again.
- **A gap in the numbered groups** (`cns-trigger-group-gap`), such as `trigger1`
  followed by `trigger3`. The compiler stops at the first missing number and
  ignores the groups after it. Renumber the groups consecutively, then convert
  again.

- **An invalid trigger number** (`cns-invalid-trigger-number`). Stock IKEMEN
  accepts trigger numbers 1 through 65536 written without a leading zero, so
  `trigger0`, `trigger01`, `trigger002`, and `trigger65537` are refused.
  `trigger01` is not `trigger1`: it is never merged into group 1, even when an
  ordinary `trigger1` is present. A malformed key such as `trigger1a` or
  `trigger1.5` is refused the same way (`malformed-trigger-name`). Correct or
  remove the line, then convert again.

No ZSS is written for a refused controller. IKEMaker never renumbers or invents
a trigger for you.

Redirected controllers using `ignorehitpause`, unknown controllers, unknown
parameters, duplicate parameters, malformed lines, and dynamically calculated
timing flags are explicitly reported. IKEMaker does not silently invent a
replacement.

## Applying a conversion

Use **IKEMEN: Convert CNS State Code to ZSS** for one file or **Convert a
Character's CNS State Files to ZSS** for a DEF-driven batch. Review the CNS and
ZSS panes, inspect every finding, then either save the ZSS without changing the
character or save all ZSS files and update only the DEF's state assignments.

All writes use stale-source checks, optional backups, mutation history, and the
Recovery Center. The original CNS files are never deleted automatically.
