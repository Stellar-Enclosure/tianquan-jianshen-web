import { QueryClient } from '@tanstack/react-query'

export const createAdminQueryClient = () => new QueryClient({
  defaultOptions: {
    queries: { refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false, staleTime: 20_000 },
    mutations: { retry: false },
  },
})
