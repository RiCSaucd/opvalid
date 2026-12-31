# Spec Delta

## Purpose

Turn flag state and the supersedes graph into a budgeted pack an agent can read before it edits retrieved code.

## ADDED Requirements

### Requirement: Label each file for the deployment
The system SHALL label every requested file `act-on`, `explain-only`, or `verify-first` for the requested deployment.

#### Scenario: Uniform live guard
- **WHEN** every flag guard in a file is uniformly on and no supersedes edge leaves it in conflict
- **THEN** the label is `act-on`

#### Scenario: Inactive guard
- **WHEN** every flag guard in a file is off
- **THEN** the label is `explain-only`

#### Scenario: Partial or missing evidence
- **WHEN** a guard is conditional or names a flag absent from the export
- **THEN** the file label is `verify-first`

#### Scenario: Mixed guards
- **WHEN** a file contains both an act-on guard and an explain-only guard
- **THEN** the file label is `verify-first` and the evidence lists each flag

#### Scenario: Unguarded TypeScript
- **WHEN** a TypeScript or JavaScript file has no flag guard and supersedes.yml does not map the path
- **THEN** the label is `act-on`

#### Scenario: Unsupported language
- **WHEN** a file is not TypeScript or JavaScript and has neither an `@opvalid` annotation nor a supersedes path
- **THEN** the label is `verify-first`

### Requirement: Apply supersedes per deployment
The system SHALL apply a supersedes edge only to the deployments it lists, or to every deployment when that list is empty. An older flag that is off while its successor is uniformly on SHALL be explain-only. An older flag that is uniformly on while its successor is off SHALL be act-on. Both uniformly on, or a two-node cycle, SHALL be verify-first.

#### Scenario: Successor is the live path
- **WHEN** `trust-rest` is off in us-prod and `trust-graphql` is uniformly on
- **THEN** a file guarded only by `trust-rest` is explain-only and the evidence says it is superseded by `trust-graphql`

#### Scenario: Rollback keeps the older path
- **WHEN** `trust-rest` is uniformly on in eu-prod and `trust-graphql` is off
- **THEN** a file guarded only by `trust-rest` is act-on

#### Scenario: Both generations on
- **WHEN** the older flag and the newer flag are both uniformly on
- **THEN** a file guarded by the older flag is verify-first

### Requirement: Scan TypeScript and JavaScript flag guards
The system SHALL record string-literal arguments of `isEnabled`, `variation`, `boolVariation`, `useFlag`, `getFlag`, and `flags["key"]` style access in TypeScript and JavaScript. It SHALL also record `@opvalid flag:` annotations in any text file. Comment text SHALL NOT count as a call unless it carries that annotation.

#### Scenario: Call and bracket access
- **WHEN** a TypeScript file contains `isEnabled("from-call")` and `flags["from-bracket"]`
- **THEN** both keys are guards

#### Scenario: Commented call is ignored
- **WHEN** `isEnabled("from-comment")` appears only in a comment
- **THEN** `from-comment` is not a guard

#### Scenario: Annotation survives a comment
- **WHEN** a comment contains `@opvalid flag: from-annotation`
- **THEN** `from-annotation` is a guard

### Requirement: Stay inside the token budget
The system SHALL render the pack as markdown or JSON and SHALL keep the markdown within the requested token budget, estimated as `ceil(chars/4)`. It SHALL drop `act-on` files before `verify-first` files, and `verify-first` files before `explain-only` files. A pack that drops files SHALL set `truncated` and SHALL name the omitted files when that list fits.

#### Scenario: Budget holds the fixture
- **WHEN** `opvalid pack` runs on the merchant-trust `src` tree for us-prod with budget 1500
- **THEN** `truncated` is no, used tokens are at most 1500, and the REST score file is explain-only while the GraphQL score file is act-on

#### Scenario: Tight budget keeps explain-only
- **WHEN** the budget is one token below the full us-prod pack
- **THEN** `truncated` is yes, the REST score file remains included, and at least one act-on file is omitted

### Requirement: Pack command
The CLI SHALL implement `opvalid pack --deploy <name> --files <paths>` and SHALL read the flag export and `supersedes.yml` from explicit flags or from the working directory.

#### Scenario: Markdown pack exits 0
- **WHEN** pack runs on the merchant-trust fixture with `--deploy us-prod` and the Unleash export
- **THEN** the process exits 0 and stdout contains `deployment: us-prod`, `## explain-only`, and `## act-on`

#### Scenario: Missing path exits 1
- **WHEN** a `--files` path does not exist
- **THEN** the process exits 1 and stderr names the missing path
