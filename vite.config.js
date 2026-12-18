import react from '@vitejs/plugin-react'
import process from 'node:process'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const authHost = env.BOOKLOOP_AUTH_HOST || process.env.BOOKLOOP_AUTH_HOST || '127.0.0.1'
  const authPort = env.BOOKLOOP_AUTH_PORT || process.env.BOOKLOOP_AUTH_PORT || '4174'

  return {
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
