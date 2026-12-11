# English Path — Agent Instructions

You are working in the English Path repository. Read this file before making changes.

## Required context
- Read `README.md`.
- Read `docs/AI接续与DeepSeek-Harness开发手册.md`.
- Read `curriculum/system/01-课程生产手册.md` through `08-DeepSeek下一周课程生成提示词.md` (verify exact filenames).
- Read `curriculum/system/04-长期路线图与课程目录.md`, `05-课程进度总表.md`, and `curriculum/vocabulary/核心词汇总表.md`.
- Read the latest relevant course package and inspect the actual source code before changing implementation.

## Project invariants
1. Preserve user changes; inspect git status before editing.
2. Never claim a feature is deployed, tested, approved, or online without direct evidence.
3. Keep course content, vocabulary ledger, learner profile, progress ledger, and website behavior consistent.
4. Before creating a new week's course, scan the full history of course packages and the global vocabulary ledger. Check lemmas, inflections, derivations, and word families. Do not count old review words as new core vocabulary.
5. AI-generated courses remain drafts until validated and explicitly approved by the user.
6. Never execute AI-generated HTML/JavaScript. Treat generated content as untrusted data and escape it.
7. Never commit API keys, passwords, tokens, SSH keys, private learner records, or production secrets. Keep secrets server-side.
8. Do not deploy a public production API on end-of-life CentOS 7; plan migration to a supported OS.
9. Static learning materials must remain usable if the AI provider is unavailable.
10. Prefer small, testable changes. Run relevant tests and update documentation/status after implementation.

## Backend architecture goals
- Mobile-first static/front-end client calls only the English Path backend.
- Backend authenticates users, persists progress/course versions, applies quotas/rate limits, and calls a replaceable model-provider adapter.
- DeepSeek API credentials exist only in server-side secret configuration.
- Course pipeline: generate -> schema validation -> historical vocabulary audit -> draft preview -> explicit user approval -> publish immutable version -> rollback support.
- Keep logs redacted; add HTTPS, backups, budget caps, timeouts, and request validation.

## User collaboration
The user primarily operates from a phone. Give short, copyable steps and explain where to run them. Never ask for passwords, API keys, private keys, or verification codes in chat. Before destructive operations, firewall changes, production restarts, or publishing, explain impact and ask for explicit approval.

## Completion report
State changed files, actual tests and outputs, what remains unverified, security risks, and the next smallest action. Do not overstate progress.
