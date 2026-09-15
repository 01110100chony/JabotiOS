const [suite, ...reasonParts] = process.argv.slice(2);
const reason = reasonParts.join(" ").trim();

if (!suite || !reason) {
  process.stderr.write("Usage: not-applicable.mjs <suite> <reason>\n");
  process.exitCode = 2;
} else {
  process.stdout.write(
    `TEST_${suite}=NOT_APPLICABLE milestone=M0 reason=${JSON.stringify(reason)}\n`,
  );
}
