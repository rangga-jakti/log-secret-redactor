# Anchored-Scan Log Redactor

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f.svg)](https://make.fun/bounty/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f)
[![rank](https://make.fun/badge/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f/rangga-jakti/log-secret-redactor/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f/leaderboard)
[![reward](https://make.fun/badge/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f/rangga-jakti/log-secret-redactor/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f)

A log secret redactor in plain Node.js 22, written for least CPU time.
It masks API keys, email addresses and card numbers in that order and
leaves every other byte exactly as it was. It reads the one log file
in `/input` and writes the sanitized text to the matching file in
`/output`.

## How it is fast

The brief is three regex replaces, but measured on the 1.8 MB practice
log they are not equal: about 123 ms in total, of which the email
regex alone is about 92 ms, because its local part rescans every word
looking for an `@`. The key regex is about 3 ms and the card regex
about 5 ms.

- Keys and emails are linear byte scans anchored on the one character
  each pattern must contain: `Buffer.indexOf` jumps from underscore
  to underscore for keys and from `@` to `@` for emails, and each
  candidate is then checked with the same rules the regex applies,
  including its greedy and backtracking choices. The email scan takes
  the longest local run before the `@` and, on the domain side, the
  rightmost dot that still leaves a domain character before it and
  two letters after it.
- Cards keep their regex, written unrolled, on a latin1 decoding of
  the bytes: one byte becomes one character, so non-ASCII bytes stay
  non-word characters for the word-boundary checks and every untouched
  byte round-trips exactly.
- The result is about 15 ms on the practice log, roughly eight times
  faster than the three regexes.

## Run

```sh
node main.ts
```

Reads `/input/<id>.in`, writes `/output/<id>.out`. The folders can be
overridden with `MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR`.

## Checked locally

All four public examples, including the 1.8 MB practice log, match
their reference answers byte for byte. The two hand-written scans were
also fuzzed against the brief's original regexes on 200,000 random
inputs biased toward the tricky cases (keys inside words and inside
emails, second `@` signs, cards of five groups, non-ASCII letters
before cards) with zero mismatches. A second, independent critique pass
raised the continuous 16-digit card and the key-inside-email cases;
both already follow the brief's regexes exactly, as the fuzz corpus
covers them.
