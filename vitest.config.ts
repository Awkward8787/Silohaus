import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'resources/**/*.test.ts', 'scripts/**/*.test.ts'],
    testTimeout: 30000,
    fileParallelism: false
  }
})
