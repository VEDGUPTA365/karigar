import tseslint from 'typescript-eslint';

export default [
  { ignores: ['**/node_modules/**', '**/dist/**', '**/.next/**', '**/next-env.d.ts'] },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { parser: tseslint.parser },
    rules: {
      'no-debugger': 'error',
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['../*/repository', '../*/repository.*', '../*/repositories/**'], message: 'Use the owning module’s public service interface.' }]
      }]
    }
  }
];
