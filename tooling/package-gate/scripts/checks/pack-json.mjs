/**
 * First package report in `npm pack --json` stdout.
 * npm and Yarn may print an info line (`ℹ [module] ...`) before the JSON.
 * npm 10 and npm 11 print an array; an object keyed by package name is also
 * accepted. npm 10 still runs a package's `prepare` script when packing its
 * directory, even with `--ignore-scripts`; here only the root package has one.
 * That build can print a `[baseline-...]` line, and husky can print
 * `HUSKY=0 skip install` with no newline before the JSON. Search for JSON
 * without requiring a line start, and skip false starts such as
 * `[baseline-...]`. The JSON value must run through the end of stdout.
 */
export function firstPackReport(stdout, missingMessage) {
  let from = 0;
  while (from < stdout.length) {
    const relative = stdout.slice(from).search(/[[{]/);
    if (relative === -1) break;
    const jsonStart = from + relative;
    try {
      const parsed = JSON.parse(stdout.slice(jsonStart));
      return Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
    } catch {
      from = jsonStart + 1;
    }
  }
  throw new Error(`${missingMessage}\n${stdout}`);
}
