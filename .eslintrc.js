// The rules that need a TypeScript project. scripts/*.js aren't in one.
const typed = Object.keys(
  require('@typescript-eslint/eslint-plugin').configs[
    'recommended-requiring-type-checking'
  ].rules
).filter((rule) => rule.startsWith('@typescript-eslint/'));

module.exports = {
  root: true,
  env: {
    node: true,
    browser: true,
    es2018: true,
  },
  rules: {
    'no-console': 'warn',
    'no-debugger': 'warn',
    'arrow-body-style': 'off',
    'prettier/prettier': 'warn',
    'prefer-arrow-callback': 'warn',
    'vue/no-mutating-props': 'off',
    'vue/multi-word-component-names': 'off',
    'vue/no-useless-template-attributes': 'off',
    'vue/one-component-per-file': 'off',
    'vue/no-reserved-component-names': 'off',
    '@typescript-eslint/ban-ts-comment': 'off',
    '@typescript-eslint/no-var-requires': 'off',
    '@typescript-eslint/no-non-null-assertion': 'off',
    '@typescript-eslint/no-floating-promises': 'warn',
    '@typescript-eslint/no-misused-promises': 'warn',
  },
  parser: 'vue-eslint-parser',
  parserOptions: {
    parser: '@typescript-eslint/parser',
    project: true,
    tsconfigRootDir: __dirname,
    sourceType: 'module',
    extraFileExtensions: ['.vue'],
  },
  plugins: ['@typescript-eslint', 'prettier'],
  extends: [
    'plugin:vue/vue3-recommended',
    'plugin:@typescript-eslint/recommended',
    'plugin:@typescript-eslint/recommended-requiring-type-checking',
    'plugin:prettier/recommended',
  ],
  overrides: [
    {
      files: ['*.vue'],
      rules: {
        '@typescript-eslint/no-misused-promises': 'off',
        '@typescript-eslint/no-unsafe-assignment': 'off',
        '@typescript-eslint/no-unsafe-member-access': 'off',
        '@typescript-eslint/no-unsafe-call': 'off',
      },
    },
    {
      files: ['scripts/*.js'],
      extends: ['eslint:recommended'],
      env: { es2021: true },
      parserOptions: { project: null, ecmaVersion: 2022 },
      rules: Object.fromEntries(typed.map((rule) => [rule, 'off'])),
    },
  ],
  ignorePatterns: [
    '*.mjs',
    '.eslintrc.js',
    'node_modules',
    '*.spec.ts',
    // Issue 218: pesa as built from its source; see vendor/pesa/README.md.
    'vendor',
  ],
};
