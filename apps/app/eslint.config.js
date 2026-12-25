const { defineConfig, globalIgnores } = require('eslint/config');
const expo = require('eslint-config-expo/flat');
const forkful = require('./eslint-rules/forkful');

module.exports = defineConfig([
  expo,
  globalIgnores(['dist/*', '.expo/*', 'src/theme/tokens.generated.js']),
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { forkful },
    rules: { 'forkful/text-input-max-length': 'error', 'forkful/scroll-input-persist-taps': 'error' },
  },
  // Tests render bare inputs and scroll views; the rules are for shipped screens.
  { files: ['**/*.test.{ts,tsx}', 'src/test/**'], rules: { 'forkful/text-input-max-length': 'off', 'forkful/scroll-input-persist-taps': 'off' } },
]);
