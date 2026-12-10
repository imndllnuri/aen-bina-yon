import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { fetchStaff } from './api'

export const staffKeys = { all: ['staff'] as const, company: (companyId: string) => ['staff', companyId] as const }

export const useStaff = (companyId: string) => useQuery({ queryKey: staffKeys.company(companyId), queryFn: () => fetchStaff(companyId) })

export function useRefreshStaff() {
  const queryClient = useQueryClient()
  return useCallback(() => queryClient.invalidateQueries({ queryKey: staffKeys.all }), [queryClient])
}
