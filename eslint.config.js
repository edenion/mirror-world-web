import js from '@eslint/js';
import ts from '@typescript-eslint/eslint-plugin';
import { defineConfig } from 'eslint/config';

export default defineConfig([
  { ignores: ['dist/**', 'coverage/**'] },
  {
    files: ['**/*.ts'],
    extends: [js.configs.recommended, ...ts.configs['flat/recommended']],
  },
  {
    files: ['src/core/**/*.ts', 'src/editor/model/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['@babylonjs/**', '@render/**', '@ui/**', '@audio/**',
            '**/render/**', '**/ui/**', '**/audio/**'],
          message: 'Core 只能依赖纯逻辑，浏览器适配器由入口注入。',
        }],
      }],
      'no-restricted-globals': ['error', 'window', 'document', 'navigator', 'performance', 'AudioContext'],
    },
  },
  {
    files: ['src/render/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', {
        selector: 'MethodDefinition[key.name=/^(update|render)$/] :matches(NewExpression, ObjectExpression, ArrayExpression, ArrayPattern, SpreadElement, TemplateLiteral)',
        message: '逐帧更新必须复用预分配的数据。',
      }, {
        selector: 'MethodDefinition[key.name=/^(update|render)$/] CallExpression[callee.property.name=/^(map|filter|flatMap|slice|concat)$/]',
        message: '逐帧更新不得复制或生成临时数组。',
      }],
    },
  },
]);
