module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  plugins: ['@typescript-eslint'],
  extends: ['eslint:recommended', 'plugin:@typescript-eslint/recommended'],
  overrides: [
    {
      // 架构红线：src/core 严禁引入引擎或 DOM 依赖
      files: ['src/core/**/*.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: ['@babylonjs/*', '@render/*', '@ui/*'],
                message: '架构红线：src/core 必须保持纯逻辑，禁止依赖渲染引擎或 UI 层！',
              },
            ],
          },
        ],
        'no-restricted-globals': ['error', 'window', 'document'],
      },
    },
  ],
};
