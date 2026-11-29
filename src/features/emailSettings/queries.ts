import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { fetchEmailStatus } from './api'

export const emailKeys = {
  status: (companyId: string) => ['email-status', companyId] as const,
}

// The numbers change while the sender works, so the status is read again each time the card opens.
export const useEmailStatus = (companyId: string) =>
  useQuery({ queryKey: emailKeys.status(companyId), queryFn: () => fetchEmailStatus(companyId), staleTime: 0, refetchOnMount: 'always' })

export function useRefreshEmailStatus() {
  const queryClient = useQueryClient()
  return useCallback(() => queryClient.invalidateQueries({ queryKey: ['email-status'] }), [queryClient])
}
