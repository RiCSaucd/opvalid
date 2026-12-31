# Spec Delta

## Purpose

Give a coding agent the same deployment pack the CLI writes, through one MCP tool.

## ADDED Requirements

### Requirement: Register validate_context
The MCP server SHALL register a tool named `validate_context` that requires a `deployment` string and a `paths` array of strings. The tool SHALL return the markdown pack for those paths, using the flag export and supersedes file from the server working directory or from `OPVALID_FLAGS` and `OPVALID_SUPERSEDES`.

#### Scenario: Tool is listed
- **WHEN** an MCP client lists tools
- **THEN** `validate_context` is present and its input schema has `deployment` and `paths`

#### Scenario: EU rollback pack
- **WHEN** the tool is called with deployment `eu-prod` and the merchant-trust REST and GraphQL score files
- **THEN** the text result labels the REST file under `act-on` and the GraphQL file under `explain-only`

#### Scenario: Unknown deployment is an error
- **WHEN** the deployment is not listed in supersedes.yml
- **THEN** the tool result is an error and the message names the unknown deployment
