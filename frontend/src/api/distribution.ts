import request from './request'
import type { DistributionType, Distribution } from '@/types'

interface DistributionMeta {
  type: DistributionType
  name: string
  description: string
  params: Array<{
    name: string
    label: string
    type: 'number'
    min?: number
    max?: number
    default: number
    description: string
  }>
}

/** 获取可用分布列表 */
export function getDistributions(): Promise<DistributionMeta[]> {
  return request.get('/distributions')
}

/** 对数据拟合分布 */
export function fitDistribution(data: number[]): Promise<Distribution> {
  return request.post('/distributions/fit', { data })
}
