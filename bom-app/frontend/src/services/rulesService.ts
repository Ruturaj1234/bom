import { api } from '@/lib/api'
import type { RuleProfile, Category, Manufacturer } from '@/types'

export const rulesService = {
  globalProfiles: () => api.get<RuleProfile[]>('/rules/global').then(r => r.data),
  activeGlobal: () => api.get<RuleProfile>('/rules/global/active').then(r => r.data),
  globalProfile: (id: string) => api.get<RuleProfile>(`/rules/global/${id}`).then(r => r.data),
  createGlobal: (data: object) => api.post<RuleProfile>('/rules/global', data).then(r => r.data),
  updateGlobal: (id: string, data: object) => api.patch<RuleProfile>(`/rules/global/${id}`, data).then(r => r.data),
  publishGlobal: (id: string, notes?: string) => api.post(`/rules/global/${id}/publish`, { notes }).then(r => r.data),
  personalProfiles: () => api.get<RuleProfile[]>('/rules/personal').then(r => r.data),
  personalProfile: (id: string) => api.get<RuleProfile>(`/rules/personal/${id}`).then(r => r.data),
  createPersonal: (data: object) => api.post<RuleProfile>('/rules/personal', data).then(r => r.data),
  updatePersonal: (id: string, data: object) => api.patch<RuleProfile>(`/rules/personal/${id}`, data).then(r => r.data),
  deletePersonal: (id: string) => api.delete(`/rules/personal/${id}`).then(r => r.data),
  customCatalogue: () => api.get<{categories: Category[]; manufacturers: Manufacturer[]}>('/rules/custom/catalogue').then(r => r.data),
  proposeCustom: (data: {instructions: string; pump_count: number; application_type: string}) => api.post<{available: boolean; message?: string; proposed_changes?: unknown}>('/rules/custom/propose', data).then(r => r.data),
}
