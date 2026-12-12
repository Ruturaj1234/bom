import { api } from '@/lib/api'
import type { Category, Manufacturer, Product } from '@/types'

export const catalogueService = {
  manufacturers: () => api.get<Manufacturer[]>('/catalogue/manufacturers').then(r => r.data),
  categories:    () => api.get<Category[]>('/catalogue/categories').then(r => r.data),

  products: (params?: {
    q?: string; category_id?: string; manufacturer_id?: string;
    semantic?: boolean; page?: number; page_size?: number
  }) => api.get<Product[]>('/catalogue/products', { params }).then(r => r.data),

  product: (id: string) => api.get<Product>(`/catalogue/products/${id}`).then(r => r.data),

  createProduct: (data: object) => api.post<Product>('/catalogue/products', data).then(r => r.data),

  updateProduct: (id: string, data: object) =>
    api.patch<Product>(`/catalogue/products/${id}`, data).then(r => r.data),

  deactivateProduct: (id: string) =>
    api.delete(`/catalogue/products/${id}`).then(r => r.data),

  productRequests: (params?: { status?: string }) =>
    api.get('/catalogue/product-requests', { params }).then(r => r.data),

  createProductRequest: (data: object) =>
    api.post('/catalogue/product-requests', data).then(r => r.data),
}
