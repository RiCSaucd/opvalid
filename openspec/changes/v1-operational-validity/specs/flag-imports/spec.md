# Spec Delta

## Purpose

Read the feature-flag export a team already has, and the small supersedes graph that ties those flags to deployments.

## ADDED Requirements

### Requirement: Recognize Unleash and LaunchDarkly exports
The system SHALL parse an Unleash export whose top-level `features` array names flags, and a LaunchDarkly export given as `items`, a `flags` map, a flag array, or one flag object. It SHALL reject JSON that matches neither shape.

#### Scenario: Unleash features
- **WHEN** the export contains `features` entries with `name`
- **THEN** the provider is `unleash`

#### Scenario: LaunchDarkly items
- **WHEN** the export contains `items` entries with `key` and `environments`
- **THEN** the provider is `launchdarkly`

#### Scenario: Unrecognized export
- **WHEN** the JSON matches neither provider
- **THEN** loading fails and the error names both expected shapes

### Requirement: Classify each Unleash environment
The system SHALL classify a flag in an environment as on only when that environment enables it for every context, as off when the flag is disabled, archived, or rolled out to 0%, and as conditional when a partial rollout, constraint, segment, or unknown strategy applies.

#### Scenario: Default strategy is on
- **WHEN** the environment is enabled with a `default` strategy and no constraints
- **THEN** the flag is on for that environment

#### Scenario: Partial rollout is conditional
- **WHEN** the environment is enabled with `flexibleRollout` strictly between 0 and 100
- **THEN** the flag is conditional

#### Scenario: Disabled environment is off
- **WHEN** the environment `enabled` field is false
- **THEN** the flag is off

### Requirement: Classify each LaunchDarkly environment
The system SHALL classify a boolean flag as on when the environment is on and every context receives true, as off when the environment is off or every context receives false, and as conditional when rules, individual targets, prerequisites, or a split fallthrough apply.

#### Scenario: Uniform fallthrough true
- **WHEN** `on` is true, there are no rules or targets, and the fallthrough variation is `true`
- **THEN** the flag is on

#### Scenario: Targeting rules are conditional
- **WHEN** the environment is on and `rules` is non-empty
- **THEN** the flag is conditional

### Requirement: Parse supersedes.yml
The system SHALL accept version-1 YAML with a `deployments` map and a `supersedes` list. Each edge SHALL name distinct `newer` and `older` flags and MAY name a note, deployments, `olderPaths`, and `newerPaths`.

#### Scenario: Unknown deployment fails
- **WHEN** `deployments` lists names and the requested deployment is not among them
- **THEN** loading fails and the error lists the known deployment names

#### Scenario: Identical newer and older fails
- **WHEN** an edge sets `newer` and `older` to the same flag
- **THEN** parsing fails
