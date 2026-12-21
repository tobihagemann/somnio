import { defineConfig } from 'oxlint';
import type { OxlintOverride } from 'oxlint';

/**
 * The workspace's package graph, enforced on `packages/<name>/src/**` only, so a test file may
 * take a `devDependency` outside it. `ALLOWED_IMPORTS` lists what each package may import, and
 * `no-restricted-imports` bans the complement, subpaths at any depth included.
 */
const PACKAGES = ['protocol', 'core', 'data', 'server', 'cli', 'web'] as const;
type PackageName = (typeof PACKAGES)[number];
const ALLOWED_IMPORTS: Record<PackageName, readonly PackageName[]> = {
  protocol: [],
  core: ['protocol'],
  data: ['core'],
  server: ['protocol', 'core', 'data'],
  cli: ['protocol', 'core'],
  web: ['protocol', 'core'],
};

const boundaryRules = PACKAGES.map((name): OxlintOverride => ({
  files: [`packages/${name}/src/**/*.ts`],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: PACKAGES.filter((other) => other !== name && !ALLOWED_IMPORTS[name].includes(other)).map((other) => ({
          group: [`@somnio/${other}`, `@somnio/${other}/**`],
          message: `@somnio/${name} must not import @somnio/${other}`,
        })),
      },
    ],
  },
}));

export default defineConfig({
  plugins: ['typescript'],
  // The listed rules are the whole set: ESLint's recommended rules and typescript-eslint's
  // type-checked recommended ones (less what TypeScript itself checks), then the project's own.
  categories: { correctness: 'off' },
  options: { typeAware: true },
  // Only the npm workspace is linted: every top-level entry is ignored except the packages and
  // the workspace's own config files, so a new root directory (an asset pack, another session's
  // worktree under `.claude`) stays out without an entry of its own. Build output and the dev
  // asset pack stay out through `.gitignore`, which oxlint honors. The standalone `.mjs` scripts
  // are untyped JavaScript, which the type-aware `no-unsafe-*` rules would flag throughout.
  ignorePatterns: ['/*', '!/packages/', '!/oxlint.config.ts', '!/vitest.config.ts', 'packages/*/scripts/*.mjs'],
  rules: {
    'for-direction': 'error',
    'no-async-promise-executor': 'error',
    'no-case-declarations': 'error',
    'no-compare-neg-zero': 'error',
    'no-cond-assign': 'error',
    // ESLint's default, where oxlint's differs.
    'no-constant-binary-expression': ['error', { checkRelationalComparisons: false }],
    'no-constant-condition': 'error',
    'no-control-regex': 'error',
    'no-debugger': 'error',
    'no-delete-var': 'error',
    'no-dupe-else-if': 'error',
    'no-duplicate-case': 'error',
    'no-empty': 'error',
    'no-empty-character-class': 'error',
    'no-empty-pattern': 'error',
    'no-empty-static-block': 'error',
    'no-ex-assign': 'error',
    'no-extra-boolean-cast': 'error',
    'no-fallthrough': 'error',
    'no-global-assign': 'error',
    'no-invalid-regexp': 'error',
    // ESLint's defaults, where oxlint's differ.
    'no-irregular-whitespace': ['error', { skipRegExps: false, skipTemplates: false }],
    'no-loss-of-precision': 'error',
    'no-misleading-character-class': 'error',
    'no-nonoctal-decimal-escape': 'error',
    'no-prototype-builtins': 'error',
    'no-regex-spaces': 'error',
    'no-self-assign': 'error',
    'no-shadow-restricted-names': 'error',
    'no-sparse-arrays': 'error',
    'no-unassigned-vars': 'error',
    'no-unexpected-multiline': 'error',
    'no-unsafe-finally': 'error',
    'no-unsafe-optional-chaining': 'error',
    'no-unused-labels': 'error',
    'no-unused-private-class-members': 'error',
    'no-useless-assignment': 'error',
    'no-useless-backreference': 'error',
    'no-useless-catch': 'error',
    'no-useless-escape': 'error',
    'no-var': 'error',
    'prefer-const': 'error',
    'prefer-rest-params': 'error',
    'prefer-spread': 'error',
    'preserve-caught-error': 'error',
    'require-yield': 'error',
    'use-isnan': 'error',
    'valid-typeof': 'error',
    'no-array-constructor': 'error',
    'no-unused-expressions': 'error',
    'typescript/await-thenable': 'error',
    'typescript/ban-ts-comment': 'error',
    'typescript/no-array-delete': 'error',
    'typescript/no-base-to-string': 'error',
    'typescript/no-duplicate-enum-values': 'error',
    'typescript/no-duplicate-type-constituents': 'error',
    'typescript/no-empty-object-type': 'error',
    'typescript/no-explicit-any': 'error',
    'typescript/no-extra-non-null-assertion': 'error',
    'typescript/no-floating-promises': 'error',
    'typescript/no-for-in-array': 'error',
    'typescript/no-implied-eval': 'error',
    'typescript/no-misused-new': 'error',
    'typescript/no-misused-promises': 'error',
    'typescript/no-namespace': 'error',
    'typescript/no-non-null-asserted-optional-chain': 'error',
    'typescript/no-redundant-type-constituents': 'error',
    'typescript/no-require-imports': 'error',
    'typescript/no-this-alias': 'error',
    'typescript/no-unnecessary-type-assertion': 'error',
    'typescript/no-unnecessary-type-constraint': 'error',
    'typescript/no-unsafe-argument': 'error',
    'typescript/no-unsafe-assignment': 'error',
    'typescript/no-unsafe-call': 'error',
    'typescript/no-unsafe-declaration-merging': 'error',
    'typescript/no-unsafe-enum-comparison': 'error',
    'typescript/no-unsafe-function-type': 'error',
    'typescript/no-unsafe-member-access': 'error',
    'typescript/no-unsafe-return': 'error',
    'typescript/no-unsafe-unary-minus': 'error',
    'typescript/no-wrapper-object-types': 'error',
    'typescript/only-throw-error': 'error',
    'typescript/prefer-as-const': 'error',
    'typescript/prefer-namespace-keyword': 'error',
    'typescript/prefer-promise-reject-errors': 'error',
    'typescript/require-await': 'error',
    'typescript/restrict-plus-operands': 'error',
    'typescript/restrict-template-expressions': 'error',
    'typescript/triple-slash-reference': 'error',
    'typescript/unbound-method': 'error',
    // The project's own choices.
    // A leading underscore marks a parameter a stub keeps only to match its interface's arity.
    'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    eqeqeq: ['error', 'always'],
    'no-console': ['error', { allow: ['warn', 'error'] }],
    'typescript/consistent-type-imports': 'error',
    'typescript/switch-exhaustiveness-check': 'error',
  },
  overrides: [
    {
      files: ['packages/*/test/**/*.ts'],
      rules: {
        // Expectations are built from asymmetric matchers, which are `any`.
        'typescript/no-unsafe-assignment': 'off',
      },
    },
    ...boundaryRules,
  ],
});
