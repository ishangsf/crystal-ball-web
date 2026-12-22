import eslint from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { fileURLToPath, URL } from 'node:url';

export default tseslint.config(
  {
    ignores: ['dist/**', '**/node_modules/**', '.tmp/**', 'tmp/**', 'tools/**', 'artifacts/**', 'src/src/**', 'src/artifacts/**', 'src/tmp/**', 'src/eslint.config.js', 'src/vite.config.ts'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { parserOptions: { tsconfigRootDir: fileURLToPath(new URL('.', import.meta.url)) } } },
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
);
