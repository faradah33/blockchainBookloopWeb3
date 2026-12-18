import react from '@vitejs/plugin-react'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
const projectRoot = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, projectRoot, '')
  const authHost = env.BOOKLOOP_AUTH_HOST || process.env.BOOKLOOP_AUTH_HOST || '127.0.0.1'
  const authPort = env.BOOKLOOP_AUTH_PORT || process.env.BOOKLOOP_AUTH_PORT || '4174'

  return {
    root: projectRoot,
    base: mode === 'development' ? '/' : '/blockchainBookloopWeb3/',
    plugins: [react()],
    server: {
      proxy: {
        '/api': {
          target: `http://${authHost}:${authPort}`,
          changeOrigin: true,
        },
      },
    },
  }
})
