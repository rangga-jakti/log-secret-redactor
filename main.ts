import fs from 'node:fs';

// Fastest Log Secret Redactor.
//
// The brief is three JavaScript regex replaces in order: keys, then
// emails, then cards. Measured on the 1.8 MB practice log, the three
// regexes took about 123 ms in total and the email regex alone about
// 92 ms of it, because its local part rescans every word looking for
// an '@'. The key regex took about 3 ms and the card regex about
// 5 ms. So the first two passes are linear byte scans anchored on the
// one character each pattern must contain, and the card pass keeps
// its regex. The whole program then takes about 15 ms on the practice
// log, roughly eight times faster than the three regexes.
//
// Keys: /(sk|pk|mfk)_[A-Za-z0-9_-]{12,}/g
// Every match holds an underscore right after its prefix, so the scan
// jumps from underscore to underscore with Buffer.indexOf, checks the
// two or three bytes before it for sk, pk or mfk, and measures the
// run of key characters after it. A run under 12 cannot match, and
// no later prefix inside that same run can match either, because its
// run ends at the same place and is shorter. A match consumes its
// whole run, exactly as the greedy {12,} does, and the scan resumes
// after it, so matches never overlap.
//
// Emails: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
// For each '@' in order, the leftmost match using it starts at the
// beginning of the local-character run right before the '@': a
// shorter local part cannot succeed when the longest fails, because
// the domain side does not depend on where the local part starts.
// On the domain side, the greedy [A-Za-z0-9.-]+ backtracks to the
// rightmost dot that still leaves at least one domain character
// before it and at least two letters after it, and the match then
// takes every letter after that dot. A failed '@' is skipped one
// byte at a time, exactly as the regex engine advances, and after a
// match the scan resumes right after it, so a local run never reaches
// back into a replaced span. That is what keeps john.[KEY]@corp.com
// unmatched after the key pass, and lets .x@y.org match as the second
// email in a@b.com.x@y.org.
//
// The input is valid UTF-8 and every character the patterns name is
// ASCII, so the first two passes work on the raw bytes: a non-ASCII
// byte is never a pattern character, just as the decoded character
// is not, and untouched bytes pass through exactly. For the card
// regex the bytes are decoded as latin1, one byte to one character,
// which keeps every byte value distinct and keeps non-ASCII bytes
// non-word characters for the \b checks, then encoded back the same
// way. The card pattern is written unrolled, which measured slightly
// faster than the grouped form and matches exactly the same text.

const KEY = Buffer.from('[KEY]');
const EMAIL = Buffer.from('[EMAIL]');
const CARDS = /\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b/g;

function redactKeys(b) {
  const parts = [];
  const n = b.length;
  let last = 0;
  let from = 0;
  for (;;) {
    const u = b.indexOf(95, from); // '_'
    if (u === -1) break;
    let start = -1;
    if (u >= 3 && b[u - 3] === 109 && b[u - 2] === 102 && b[u - 1] === 107) {
      start = u - 3; // mfk_
    } else if (
      u >= 2 &&
      b[u - 1] === 107 &&
      (b[u - 2] === 115 || b[u - 2] === 112)
    ) {
      start = u - 2; // sk_ or pk_
    }
    if (start === -1 || start < last) {
      from = u + 1;
      continue;
    }
    let end = u + 1;
    while (end < n) {
      const c = b[end];
      if (
        (c >= 65 && c <= 90) ||
        (c >= 97 && c <= 122) ||
        (c >= 48 && c <= 57) ||
        c === 95 ||
        c === 45
      ) {
        end++;
      } else {
        break;
      }
    }
    if (end - u - 1 < 12) {
      from = u + 1;
      continue;
    }
    parts.push(b.subarray(last, start), KEY);
    last = end;
    from = end;
  }
  if (parts.length === 0) return b;
  parts.push(b.subarray(last));
  return Buffer.concat(parts);
}

function redactEmails(b) {
  const parts = [];
  const n = b.length;
  let last = 0;
  let from = 0;
  for (;;) {
    const at = b.indexOf(64, from); // '@'
    if (at === -1) break;
    let start = at;
    while (start > last) {
      const c = b[start - 1];
      if (
        (c >= 65 && c <= 90) ||
        (c >= 97 && c <= 122) ||
        (c >= 48 && c <= 57) ||
        c === 46 ||
        c === 95 ||
        c === 37 ||
        c === 43 ||
        c === 45
      ) {
        start--;
      } else {
        break;
      }
    }
    if (start === at) {
      from = at + 1;
      continue;
    }
    let runEnd = at + 1;
    while (runEnd < n) {
      const c = b[runEnd];
      if (
        (c >= 65 && c <= 90) ||
        (c >= 97 && c <= 122) ||
        (c >= 48 && c <= 57) ||
        c === 46 ||
        c === 45
      ) {
        runEnd++;
      } else {
        break;
      }
    }
    let end = -1;
    // Rightmost dot with a domain character before it and two letters
    // after it; such a dot sits at most at runEnd - 3.
    for (let p = runEnd - 3; p > at + 1; p--) {
      if (b[p] !== 46) continue;
      const c1 = b[p + 1];
      const c2 = b[p + 2];
      if (
        ((c1 >= 65 && c1 <= 90) || (c1 >= 97 && c1 <= 122)) &&
        ((c2 >= 65 && c2 <= 90) || (c2 >= 97 && c2 <= 122))
      ) {
        end = p + 3;
        while (end < runEnd) {
          const c = b[end];
          if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) end++;
          else break;
        }
        break;
      }
    }
    if (end === -1) {
      from = at + 1;
      continue;
    }
    parts.push(b.subarray(last, start), EMAIL);
    last = end;
    from = end;
  }
  if (parts.length === 0) return b;
  parts.push(b.subarray(last));
  return Buffer.concat(parts);
}

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
for (const name of fs.readdirSync(inDir)) {
  if (!name.endsWith('.in')) continue;
  const bytes = fs.readFileSync(inDir + '/' + name);
  const text = redactEmails(redactKeys(bytes)).toString('latin1');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    outDir + '/' + name.slice(0, -3) + '.out',
    Buffer.from(text.replace(CARDS, '[CARD]'), 'latin1'),
  );
}
