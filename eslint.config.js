import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

const banned = (object, property, message) => ({ object, property, message })
const inexact = ['log', 'log2', 'log10', 'log1p', 'exp', 'expm1', 'pow', 'sin', 'cos', 'tan',
  'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'cbrt', 'hypot']

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/.next/**', '**/.next-*/**', '**/.wrangler/**', '**/.turbo/**', '**/dist/**',
    '**/test-results/**', '**/playwright-report/**', '**/next-env.d.ts', '**/worker-configuration.d.ts', '**/.data/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      'no-undef': 'off',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  { files: ['apps/web/src/**/*.{ts,tsx}'], ...reactHooks.configs.flat['recommended-latest'] },
  // Our effects create workers and documents and then hand them to state, which this rule forbids.
  { files: ['apps/web/src/**/*.{ts,tsx}'], rules: { 'react-hooks/set-state-in-effect': 'off' } },
  {
    // The engine must give the same answer everywhere, so it may use nothing
    // that depends on the platform, the clock or another package.
    files: ['packages/engine/src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ regex: '^[^.]', message: 'The engine has no dependencies.' }] }],
      'no-restricted-globals': ['error', 'Date', 'performance', 'crypto', 'window', 'document', 'self',
        'globalThis', 'process', 'require', 'setTimeout', 'setInterval', 'queueMicrotask', 'structuredClone'],
      'no-restricted-properties': ['error',
        banned('Math', 'random', 'Use the seeded generator in random.ts.'),
        ...inexact.map((name) => banned('Math', name, 'Results may differ between browsers. Use math.ts.'))],
      'no-restricted-syntax': ['error',
        { selector: 'ForInStatement', message: 'Do not depend on object key order.' },
        { selector: "BinaryExpression[operator='**']", message: 'Use plain multiplication.' },
        { selector: "CallExpression[callee.property.name='localeCompare']", message: 'Depends on the locale.' }],
    },
  },
)
