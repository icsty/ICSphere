export const resourceBucket = 'academic-resources'
export const resourceFileLimit = 10 * 1024 * 1024
export const resourceMimeTypes = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const

export type Resource = {
  id: string
  title: string
  description: string
  category: string
  subject: string | null
  resource_type: 'file' | 'link'
  external_url: string | null
  status: 'draft' | 'published'
  updated_at: string
}
