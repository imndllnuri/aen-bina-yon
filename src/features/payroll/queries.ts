import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { fetchStaffPayrolls } from './api'

export const payrollKeys = { staff: (staffId: string) => ['payroll', staffId] as const }

export const useStaffPayrolls = (staffId: string) => useQuery({ queryKey: payrollKeys.staff(staffId), queryFn: () => fetchStaffPayrolls(staffId) })

export function useRefreshPayrolls(staffId: string) {
  const queryClient = useQueryClient()
  return useCallback(() => queryClient.invalidateQueries({ queryKey: payrollKeys.staff(staffId) }), [queryClient, staffId])
}
