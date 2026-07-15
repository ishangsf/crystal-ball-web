import type { DistributionType } from '@/types'

/** 分布参数定义 */
export interface DistributionParam {
  name: string
  label: string
  type: 'number'
  min?: number
  max?: number
  default: number
  step?: number
  description: string
}

/** 分布元数据 */
export interface DistributionMeta {
  type: DistributionType
  name: string
  nameEn: string
  description: string
  category: 'continuous' | 'discrete'
  params: DistributionParam[]
}

/** 所有可用分布的元数据（前端本地副本） */
export const DISTRIBUTION_META: DistributionMeta[] = [
  {
    type: 'normal',
    name: '正态分布',
    nameEn: 'Normal',
    description: '对称的钟形分布，由均值和标准差定义',
    category: 'continuous',
    params: [
      { name: 'mean', label: '均值', type: 'number', default: 0, step: 0.1, description: '分布的均值（μ）' },
      { name: 'std', label: '标准差', type: 'number', min: 0, default: 1, step: 0.1, description: '分布的标准差（σ）' }
    ]
  },
  {
    type: 'lognormal',
    name: '对数正态分布',
    nameEn: 'Lognormal',
    description: '取对数后服从正态分布，常用于建模正偏态变量',
    category: 'continuous',
    params: [
      { name: 'mu', label: '对数均值', type: 'number', default: 0, step: 0.1, description: '对数空间中的均值' },
      { name: 'sigma', label: '对数标准差', type: 'number', min: 0, default: 1, step: 0.1, description: '对数空间中的标准差' }
    ]
  },
  {
    type: 'uniform',
    name: '均匀分布',
    nameEn: 'Uniform',
    description: '在最小值和最大值之间等概率分布',
    category: 'continuous',
    params: [
      { name: 'min', label: '最小值', type: 'number', default: 0, step: 0.1, description: '分布的最小值' },
      { name: 'max', label: '最大值', type: 'number', default: 1, step: 0.1, description: '分布的最大值' }
    ]
  },
  {
    type: 'triangular',
    name: '三角分布',
    nameEn: 'Triangular',
    description: '由最小值、最可能值和最大值定义的三角形分布',
    category: 'continuous',
    params: [
      { name: 'min', label: '最小值', type: 'number', default: 0, step: 0.1, description: '分布的最小值' },
      { name: 'mode', label: '最可能值', type: 'number', default: 0.5, step: 0.1, description: '最可能出现的值' },
      { name: 'max', label: '最大值', type: 'number', default: 1, step: 0.1, description: '分布的最大值' }
    ]
  },
  {
    type: 'beta',
    name: 'Beta 分布',
    nameEn: 'Beta',
    description: '在 [0,1] 区间内灵活的形状分布，由两个形状参数控制',
    category: 'continuous',
    params: [
      { name: 'alpha', label: 'Alpha', type: 'number', min: 0, default: 2, step: 0.1, description: '形状参数 α' },
      { name: 'beta', label: 'Beta', type: 'number', min: 0, default: 2, step: 0.1, description: '形状参数 β' }
    ]
  },
  {
    type: 'betaPert',
    name: 'Beta-PERT 分布',
    nameEn: 'Beta-PERT',
    description: 'PERT 项目评估中常用的 Beta 分布变体',
    category: 'continuous',
    params: [
      { name: 'min', label: '最小值', type: 'number', default: 0, step: 0.1, description: '分布的最小值' },
      { name: 'mode', label: '最可能值', type: 'number', default: 0.5, step: 0.1, description: '最可能出现的值' },
      { name: 'max', label: '最大值', type: 'number', default: 1, step: 0.1, description: '分布的最大值' }
    ]
  },
  {
    type: 'gamma',
    name: 'Gamma 分布',
    nameEn: 'Gamma',
    description: '常用于建模等待时间和正偏态变量',
    category: 'continuous',
    params: [
      { name: 'shape', label: '形状', type: 'number', min: 0, default: 2, step: 0.1, description: '形状参数 k' },
      { name: 'scale', label: '尺度', type: 'number', min: 0, default: 1, step: 0.1, description: '尺度参数 θ' }
    ]
  },
  {
    type: 'weibull',
    name: 'Weibull 分布',
    nameEn: 'Weibull',
    description: '可靠性工程和生存分析中常用的分布',
    category: 'continuous',
    params: [
      { name: 'shape', label: '形状', type: 'number', min: 0, default: 2, step: 0.1, description: '形状参数 k' },
      { name: 'scale', label: '尺度', type: 'number', min: 0, default: 1, step: 0.1, description: '尺度参数 λ' }
    ]
  },
  {
    type: 'exponential',
    name: '指数分布',
    nameEn: 'Exponential',
    description: '描述独立事件发生的时间间隔',
    category: 'continuous',
    params: [
      { name: 'lambda', label: '率参数', type: 'number', min: 0, default: 1, step: 0.1, description: '率参数 λ' }
    ]
  },
  {
    type: 'poisson',
    name: '泊松分布',
    nameEn: 'Poisson',
    description: '描述单位时间内随机事件发生的次数',
    category: 'discrete',
    params: [
      { name: 'lambda', label: '率参数', type: 'number', min: 0, default: 1, step: 0.1, description: '平均发生率 λ' }
    ]
  },
  {
    type: 'binomial',
    name: '二项分布',
    nameEn: 'Binomial',
    description: 'n 次独立试验中成功的次数',
    category: 'discrete',
    params: [
      { name: 'n', label: '试验次数', type: 'number', min: 1, default: 10, step: 1, description: '试验次数 n' },
      { name: 'p', label: '成功概率', type: 'number', min: 0, max: 1, default: 0.5, step: 0.05, description: '每次试验成功的概率 p' }
    ]
  },
  {
    type: 'discrete',
    name: '离散分布',
    nameEn: 'Discrete',
    description: '自定义离散概率分布',
    category: 'discrete',
    params: [
      { name: 'values', label: '取值列表', type: 'number', default: 0, step: 0, description: '离散取值' },
      { name: 'probabilities', label: '概率列表', type: 'number', default: 0, step: 0, description: '对应概率（和为1）' }
    ]
  },
  {
    type: 'custom',
    name: '自定义分布',
    nameEn: 'Custom',
    description: '导入自定义数据拟合分布',
    category: 'continuous',
    params: [
      { name: 'data', label: '数据', type: 'number', default: 0, step: 0, description: '自定义数据数组' }
    ]
  }
]

/** 根据类型获取分布元数据 */
export function getDistributionMeta(type: DistributionType): DistributionMeta | undefined {
  return DISTRIBUTION_META.find((d) => d.type === type)
}

/** 获取连续分布列表 */
export function getContinuousDistributions(): DistributionMeta[] {
  return DISTRIBUTION_META.filter((d) => d.category === 'continuous')
}

/** 获取离散分布列表 */
export function getDiscreteDistributions(): DistributionMeta[] {
  return DISTRIBUTION_META.filter((d) => d.category === 'discrete')
}
