**English** · [Français](SECURITY.fr.md)

# Security policy

## Supported versions

Only the latest commit on `main` is supported. Please reproduce an issue there before reporting it.

## Reporting a vulnerability

Report privately with GitHub private vulnerability reporting: open the repository's **Security** tab, then **Report a vulnerability**. Please do not open a public issue or pull request for a vulnerability, and do not include real personal data in a report.

Useful details: affected component, steps to reproduce, impact, and the version or commit.

## Scope

Sage is a local desktop app. It has no server and no account, and its data stays on your machine.

In scope: the app and its voice service, the encryption of the personal data files, the handling of keys and the recovery phrase, the local WebSocket service, and the VS Code extension.

Out of scope: vulnerabilities in third-party dependencies with no demonstrated impact on Sage (report them upstream), issues that require an already compromised machine or user account, and the voices and models you install yourself.

## Response

This is a personal project maintained on a best-effort basis. Reports are read and acknowledged when possible, and fixes are handled as time allows; no response or fix time is guaranteed.
