// Hook installation, skipped under `CI` and by an install without dev dependencies, which has no
// husky (a bare `"prepare": "husky"` would fail that install with "command not found").
if (process.env.CI !== undefined) process.exit(0);
let husky;
try {
  husky = (await import('husky')).default;
} catch {
  process.exit(0);
}
console.log(husky());
