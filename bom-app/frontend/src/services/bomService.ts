import { api } from '@/lib/api'
import type { BomDocument, BomGenerationResult, CustomBomInput, QuickBomInput } from '@/types'

export const bomService = {
  generateQuick: (input: QuickBomInput) => api.post<BomGenerationResult>('/bom/quick', input).then(r => r.data),
  generateCustom: (input: CustomBomInput) => api.post<BomGenerationResult>('/bom/custom', input).then(r => r.data),
  list: (params?: { status?: string; bom_type?: string; limit?: number; offset_doc_id?: string }) => api.get<BomDocument[]>('/bom/', { params }).then(r => r.data),
  stats: () => api.get<Record<string, number>>('/bom/stats').then(r => r.data),
  get: (id: string) => api.get<BomDocument>(`/bom/${id}`).then(r => r.data),
  update: (id: string, data: object) => api.patch(`/bom/${id}`, data).then(r => r.data),
  transition: async (id: string, new_status: string, notes?: string, expected_revision?: number) => {
    const revision = expected_revision ?? (await api.get<BomDocument>(`/bom/${id}`)).data.current_revision
    return api.post(`/bom/${id}/transition`, { new_status, notes, expected_revision: revision }).then(r => r.data)
  },
  exportExcel: (id: string) => api.get(`/export/bom/${id}/excel`, { responseType: 'blob' }).then(r => r.data),
  exportPdf: (id: string) => api.get(`/export/bom/${id}/pdf`, { responseType: 'blob' }).then(r => r.data),
  aiCustomize: (id: string, instructions: string) => api.post(`/bom/${id}/ai-customize`, null, { params: { instructions } }).then(r => r.data),
}
