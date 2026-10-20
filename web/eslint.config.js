import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    rules: {
      // `const { x, y, ...rest } = a` drops fields on purpose; the dropped names are not "unused" mistakes.
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
    },
  },
  {
    // The shadcn kit (used as supplied) exports style helpers (buttonVariants, useFormField, …) next to its
    // components by design. The rule only affects hot reload while developing, never the built app.
    // main.tsx is the app's entry point (renders, exports nothing); plugin 0.5 flags it, hot reload never applies to it.
    files: ['src/components/ui/**', 'src/main.tsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
])
