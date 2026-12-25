import type { CellData, CellValue, SheetCellMap, WorkbookDefinedName } from '../types';
import type { CrystalBallContext, DistributionDefinition } from '../engine/types';
import { expectedDistributionValue, lognormalFromArithmetic, validateDistribution } from '../engine/distributions';
import { inverseSample } from '../engine/sampling';
import { binomialCdf } from '../engine/binomial';
import { negativeBinomialCdf } from '../engine/negativeBinomial';

type FormulaScalar = number | string | boolean;
const BLANK_CELL = Symbol('blank-cell');
type FormulaAtom = FormulaScalar | typeof BLANK_CELL;
type FormulaArray = FormulaAtom[] & {
  __formulaArray?: {
    rows: number;
    columns: number;
    startRow: number;
    startColumn: number;
  };
};
type FormulaValue = FormulaAtom | FormulaArray;
type FormulaResolver = ((address: string, sheet?: string) => FormulaAtom) & {
  sheet: string;
  address: string;
  crystalBall?: CrystalBallContext;
  callbackProbabilityCache?: Map<string, number>;
  nextCallbackIndex?: () => number;
  isSubtotalReference?: (address: string, sheet?: string) => boolean;
};

type TokenKind = 'number' | 'string' | 'sheet' | 'cell' | 'identifier' | 'operator' | 'left-parenthesis' | 'right-parenthesis' | 'comma' | 'colon' | 'bang' | 'end';

type Token = {
  kind: TokenKind;
  text: string;
  position: number;
};

type FormulaNode =
  | { kind: 'literal'; value: FormulaAtom; omitted?: boolean }
  | { kind: 'reference'; sheet?: string; address: string }
  | { kind: 'range'; sheet?: string; start: string; end: string }
  | { kind: 'dynamic-range'; start: FormulaNode; end: FormulaNode }
  | { kind: 'unary'; operator: string; operand: FormulaNode }
  | { kind: 'binary'; operator: string; left: FormulaNode; right: FormulaNode }
  | { kind: 'call'; name: string; arguments: FormulaNode[] };

export type FormulaDiagnosticCode = 'parse' | 'cycle' | 'evaluation';

export type FormulaDiagnostic = {
  sheet?: string;
  address: string;
  formula: string;
  code: FormulaDiagnosticCode;
  message: string;
};

export type FormulaRecalculationResult = {
  cells: Record<string, CellData>;
  order: string[];
  diagnostics: FormulaDiagnostic[];
};

export type FormulaRecalculationOptions = {
  crystalBall?: CrystalBallContext;
  preserveValuesOnEvaluationError?: boolean;
  requireSupportedBranches?: boolean;
  definedNames?: WorkbookDefinedName[];
  iterativeCalculation?: {
    maximumIterations?: number;
    maximumChange?: number;
    initialValues?: 'neutral' | 'cached';
  };
};

export type FormulaWorkbookRecalculationResult = {
  sheetCells: SheetCellMap;
  order: string[];
  diagnostics: FormulaDiagnostic[];
  iteration: {
    enabled: boolean;
    maximumIterations: number;
    maximumChange: number;
    completedIterations: number;
    converged: boolean;
    finalMaximumChange: number;
    initialValues: 'neutral' | 'cached';
  };
};

const MAX_RANGE_CELLS = 10_000;
let evaluationContextAddress: string | undefined;

class FormulaSyntaxError extends Error {}

type ExcelErrorCode = '#N/A' | '#VALUE!' | '#DIV/0!' | '#REF!' | '#NAME?' | '#NUM!';

class FormulaEvaluationError extends Error {
  constructor(
    public readonly excelErrorCode: ExcelErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export function normalizeCellAddress(address: string) {
  const match = /^\$?([A-Z]{1,3})\$?([1-9]\d*)$/i.exec(address.trim());
  if (!match) return null;
  const column = columnToNumber(match[1]);
  const row = Number(match[2]);
  if (column < 1 || column > 16_384 || row > 1_048_576) return null;
  return `${match[1].toUpperCase()}${row}`;
}

export function extractFormulaDependencies(formula: string) {
  const node = parseFormula(formula);
  const dependencies = new Set<string>();
  collectDependencies(node, dependencies);
  return [...dependencies].sort((left, right) => left.localeCompare(right, 'zh-CN'));
}

export function expandDefinedNamesInFormula(formula: string, currentSheet: string, definedNames: WorkbookDefinedName[]) {
  if (!definedNames.length) return formula;
  const prefix = formula.trim().startsWith('=') ? '=' : '';
  const body = prefix ? formula.trim().slice(1) : formula.trim();
  return `${prefix}${expandDefinedNameBody(body, currentSheet, definedNames, [])}`;
}

export function recalculateCells(input: Record<string, CellData>, options: FormulaRecalculationOptions = {}): FormulaRecalculationResult {
  const sheetName = '当前工作表';
  const result = recalculateWorkbookCells({ [sheetName]: input }, options);
  return {
    cells: result.sheetCells[sheetName],
    order: result.order.map((item) => splitCellKey(item).address),
    diagnostics: result.diagnostics.map(({ address, formula, code, message }) => ({ address, formula, code, message })),
  };
}

export type PreparedWorkbookRecalculator = {
  recalculate: (
    input: SheetCellMap,
    runtimeOptions?: Pick<FormulaRecalculationOptions, 'crystalBall' | 'preserveValuesOnEvaluationError' | 'iterativeCalculation'>,
  ) => FormulaWorkbookRecalculationResult;
};

type CompiledWorkbookPlan = {
  compiled: Map<string, FormulaNode>;
  dependencies: Map<string, string[]>;
  scalarDependencies: Map<string, string[]>;
  parseDiagnostics: FormulaDiagnostic[];
  parseFailedCells: Set<string>;
  nonIterativeOrder: string[];
  cycleNodes: Set<string>;
  cyclePaths: Map<string, string>;
  components: string[][];
  cyclicComponents: Set<number>;
  worksheetRank: Map<string, number>;
  componentOrderHints: Map<number, string[]>;
};

function compileWorkbookPlan(
  sheetCells: SheetCellMap,
  options: Pick<FormulaRecalculationOptions, 'definedNames' | 'requireSupportedBranches'>,
): CompiledWorkbookPlan {
  const compiled = new Map<string, FormulaNode>();
  const dependencies = new Map<string, string[]>();
  const scalarDependencies = new Map<string, string[]>();
  const parseDiagnostics: FormulaDiagnostic[] = [];
  const parseFailedCells = new Set<string>();
  const definedNameIndex = indexDefinedNames(options.definedNames ?? []);

  for (const [sheet, cells] of Object.entries(sheetCells)) {
    for (const [address, cell] of Object.entries(cells)) {
      if (!cell.formula?.trim().startsWith('=')) continue;
      const key = createCellKey(sheet, address);
      try {
        const calculationFormula = expandDefinedNamesWithIndex(cell.formula, sheet, definedNameIndex);
        const node = parseFormula(calculationFormula);
        const refs = new Set<string>();
        const scalarRefs = new Set<string>();
        collectDependencies(node, refs, sheet, options.requireSupportedBranches, scalarRefs);
        if (options.requireSupportedBranches) {
          for (const ref of refs) {
            if (!Object.prototype.hasOwnProperty.call(sheetCells, splitCellKey(ref).sheet)) throw new FormulaSyntaxError('引用了未迁移的工作表。');
          }
        }
        compiled.set(key, node);
        dependencies.set(key, [...refs]);
        scalarDependencies.set(key, [...scalarRefs]);
      } catch (error) {
        parseDiagnostics.push({
          sheet,
          address,
          formula: cell.formula,
          code: 'parse',
          message: error instanceof Error ? error.message : '公式语法无效。',
        });
        parseFailedCells.add(key);
      }
    }
  }

  const state = new Map<string, 'visiting' | 'visited'>();
  const cycleNodes = new Set<string>();
  const cyclePaths = new Map<string, string>();
  const nonIterativeOrder: string[] = [];

  const visit = (key: string, path: string[]) => {
    if (state.get(key) === 'visited') return;
    if (state.get(key) === 'visiting') {
      const start = Math.max(0, path.indexOf(key));
      const trace = [...path.slice(start), key].map(formatCellKey).join(' → ');
      for (const cycleKey of path.slice(start)) {
        if (cycleNodes.has(cycleKey)) continue;
        cycleNodes.add(cycleKey);
        cyclePaths.set(cycleKey, trace);
      }
      return;
    }

    state.set(key, 'visiting');
    path.push(key);
    for (const dependency of dependencies.get(key) ?? []) {
      if (compiled.has(dependency)) visit(dependency, path);
    }
    path.pop();
    state.set(key, 'visited');
    if (!cycleNodes.has(key)) nonIterativeOrder.push(key);
  };

  for (const key of compiled.keys()) visit(key, []);

  const compiledKeys = [...compiled.keys()];
  const worksheetRank = new Map(compiledKeys.map((key, index) => [key, index] as const));
  const components = cycleNodes.size
    ? stronglyConnectedComponents(compiledKeys, (key) => (
      (dependencies.get(key) ?? []).filter((dependency) => compiled.has(dependency))
    ))
    : [];
  const cyclicComponents = new Set<number>();
  components.forEach((component, index) => {
    if (component.length > 1 || (dependencies.get(component[0]) ?? []).includes(component[0])) {
      cyclicComponents.add(index);
    }
  });

  return {
    compiled,
    dependencies,
    scalarDependencies,
    parseDiagnostics,
    parseFailedCells,
    nonIterativeOrder,
    cycleNodes,
    cyclePaths,
    components,
    cyclicComponents,
    worksheetRank,
    componentOrderHints: new Map<number, string[]>(),
  };
}

function executeWorkbookPlan(
  plan: CompiledWorkbookPlan,
  input: SheetCellMap,
  options: FormulaRecalculationOptions,
): FormulaWorkbookRecalculationResult {
  const iterative = normalizeIterativeOptions(options.iterativeCalculation);
  // Distribution callbacks are evaluated once per call site per trial in
  // Excel/Crystal Ball. Iterative passes may revisit a cell multiple times
  // within one recalculation, so reuse each call site's sampled probability
  // across iterations without ever bypassing callback evaluation with cached
  // worksheet values.
  const callbackProbabilityCache = iterative.enabled && options.crystalBall?.nextProbability
    ? new Map<string, number>()
    : undefined;
  const sheetCells: SheetCellMap = {};
  for (const [sheet, cells] of Object.entries(input)) {
    const nextCells: Record<string, CellData> = {};
    for (const [address, cell] of Object.entries(cells)) {
      nextCells[normalizeCellAddress(address) ?? address] = { ...cell };
    }
    sheetCells[sheet] = nextCells;
  }
  const diagnostics: FormulaDiagnostic[] = [...plan.parseDiagnostics];
  const failedCells = new Set<string>();
  for (const key of plan.parseFailedCells) {
    const { sheet, address } = splitCellKey(key);
    if (sheetCells[sheet]?.[address]) {
      sheetCells[sheet][address] = { ...sheetCells[sheet][address], value: '#公式错误' };
    }
  }

  if (!iterative.enabled) {
    for (const cycleKey of plan.cycleNodes) {
      const { sheet, address } = splitCellKey(cycleKey);
      const formula = sheetCells[sheet]?.[address]?.formula ?? '';
      diagnostics.push({
        sheet,
        address,
        formula,
        code: 'cycle',
        message: `检测到循环引用：${plan.cyclePaths.get(cycleKey) ?? formatCellKey(cycleKey)}。`,
      });
      if (sheetCells[sheet]?.[address]) {
        sheetCells[sheet][address] = { ...sheetCells[sheet][address], value: '#循环引用' };
      }
    }
    for (const key of plan.nonIterativeOrder) {
      evaluateCompiledCell(key, plan.compiled, sheetCells, options, diagnostics, failedCells, callbackProbabilityCache);
    }
    return {
      sheetCells,
      order: plan.nonIterativeOrder,
      diagnostics,
      iteration: {
        enabled: false,
        maximumIterations: iterative.maximumIterations,
        maximumChange: iterative.maximumChange,
        completedIterations: 0,
        converged: plan.cycleNodes.size === 0,
        finalMaximumChange: 0,
        initialValues: iterative.initialValues,
      },
    };
  }

  if (plan.cycleNodes.size) {
    if (iterative.initialValues === 'neutral') {
      for (const componentIndex of plan.cyclicComponents) {
        for (const key of plan.components[componentIndex]) {
          const { sheet, address } = splitCellKey(key);
          sheetCells[sheet][address] = { ...sheetCells[sheet][address], value: 0 };
        }
      }
    }

    const executedOrder: string[] = [];
    let completedIterations = 0;
    let converged = true;
    let finalMaximumChange = 0;
    for (let componentIndex = 0; componentIndex < plan.components.length; componentIndex += 1) {
      const component = plan.components[componentIndex];
      if (!plan.cyclicComponents.has(componentIndex)) {
        const single = component[0];
        evaluateCompiledCell(single, plan.compiled, sheetCells, options, diagnostics, failedCells, callbackProbabilityCache);
        executedOrder.push(single);
        continue;
      }
      const componentSet = new Set(component);
      const trackedKeys = new Set<string>(component);
      for (const key of component) {
        const { sheet, address } = splitCellKey(key);
        const cell = sheetCells[sheet]?.[address];
        if (cell?.formulaType === 'array' && cell.formulaRef) {
          for (const targetAddress of expandFormulaReference(cell.formulaRef)) {
            trackedKeys.add(createCellKey(sheet, targetAddress));
          }
        }
      }
      const hint = plan.componentOrderHints.get(componentIndex);
      let currentOrder = hint
        ? [...hint]
        : [...component].sort((left, right) => (plan.worksheetRank.get(left) ?? 0) - (plan.worksheetRank.get(right) ?? 0));
      let componentIterations = 0;
      let componentConverged = false;
      let componentChange = Number.POSITIVE_INFINITY;
      let componentDiagnostics: FormulaDiagnostic[] = [];
      for (let iteration = 1; iteration <= iterative.maximumIterations; iteration++) {
        const before = new Map<string, CellValue>();
        for (const key of trackedKeys) {
          const { sheet, address } = splitCellKey(key);
          before.set(key, sheetCells[sheet]?.[address]?.value ?? 0);
        }
        const effectiveDeps = new Map<string, Set<string>>();
        componentDiagnostics = [];
        for (const key of currentOrder) {
          const readDeps = new Set<string>();
          for (const scalarDep of plan.scalarDependencies.get(key) ?? []) {
            if (componentSet.has(scalarDep)) readDeps.add(scalarDep);
          }
          effectiveDeps.set(key, readDeps);
          evaluateCompiledCell(
            key,
            plan.compiled,
            sheetCells,
            options,
            componentDiagnostics,
            failedCells,
            callbackProbabilityCache,
            (resolvedKey) => {
              if (componentSet.has(resolvedKey)) readDeps.add(resolvedKey);
            },
          );
        }
        componentChange = maximumCellChange(before, sheetCells);
        componentIterations = iteration;
        if (componentChange <= iterative.maximumChange) {
          componentConverged = true;
          break;
        }
        currentOrder = orderComponentByEffectiveDependencies(currentOrder, effectiveDeps, plan.worksheetRank);
      }
      plan.componentOrderHints.set(componentIndex, currentOrder);
      executedOrder.push(...currentOrder);
      diagnostics.push(...componentDiagnostics);
      completedIterations = Math.max(completedIterations, componentIterations);
      finalMaximumChange = Math.max(finalMaximumChange, componentChange);
      if (!componentConverged) {
        converged = false;
        for (const key of currentOrder) {
          const { sheet, address } = splitCellKey(key);
          diagnostics.push({
            sheet,
            address,
            formula: sheetCells[sheet]?.[address]?.formula ?? '',
            code: 'cycle',
            message: `迭代计算在 ${componentIterations} 次后未收敛；循环单元格最大变化为 ${formatIterationChange(componentChange)}。`,
          });
        }
      }
    }
    return {
      sheetCells,
      order: executedOrder,
      diagnostics,
      iteration: {
        enabled: true,
        maximumIterations: iterative.maximumIterations,
        maximumChange: iterative.maximumChange,
        completedIterations,
        converged,
        finalMaximumChange,
        initialValues: iterative.initialValues,
      },
    };
  }

  for (const key of plan.nonIterativeOrder) {
    evaluateCompiledCell(key, plan.compiled, sheetCells, options, diagnostics, failedCells, callbackProbabilityCache);
  }

  return {
    sheetCells,
    order: plan.nonIterativeOrder,
    diagnostics,
    iteration: {
      enabled: true,
      maximumIterations: iterative.maximumIterations,
      maximumChange: iterative.maximumChange,
      completedIterations: 1,
      converged: true,
      finalMaximumChange: 0,
      initialValues: iterative.initialValues,
    },
  };
}

export function createWorkbookRecalculator(
  template: SheetCellMap,
  baseOptions: FormulaRecalculationOptions = {},
): PreparedWorkbookRecalculator {
  const normalizedTemplate: SheetCellMap = {};
  for (const [sheet, cells] of Object.entries(template)) {
    const nextCells: Record<string, CellData> = {};
    for (const [address, cell] of Object.entries(cells)) {
      nextCells[normalizeCellAddress(address) ?? address] = { ...cell };
    }
    normalizedTemplate[sheet] = nextCells;
  }
  const plan = compileWorkbookPlan(normalizedTemplate, baseOptions);
  return {
    recalculate: (input, runtimeOptions) => executeWorkbookPlan(plan, input, {
      ...baseOptions,
      ...runtimeOptions,
    }),
  };
}

export function recalculateWorkbookCells(input: SheetCellMap, options: FormulaRecalculationOptions = {}): FormulaWorkbookRecalculationResult {
  const normalizedInput: SheetCellMap = {};
  for (const [sheet, cells] of Object.entries(input)) {
    const nextCells: Record<string, CellData> = {};
    for (const [address, cell] of Object.entries(cells)) {
      nextCells[normalizeCellAddress(address) ?? address] = { ...cell };
    }
    normalizedInput[sheet] = nextCells;
  }
  const plan = compileWorkbookPlan(normalizedInput, options);
  return executeWorkbookPlan(plan, normalizedInput, options);
}

function stronglyConnectedComponents(nodes: string[], getDependencies: (key: string) => string[]): string[][] {
  let nextIndex = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];

  for (const root of nodes) {
    if (indices.has(root)) continue;
    const callStack: Array<{ key: string; deps: string[]; depIndex: number }> = [];
    const enter = (key: string) => {
      indices.set(key, nextIndex);
      lowlink.set(key, nextIndex);
      nextIndex += 1;
      stack.push(key);
      onStack.add(key);
      callStack.push({ key, deps: getDependencies(key), depIndex: 0 });
    };
    enter(root);
    while (callStack.length) {
      const frame = callStack[callStack.length - 1];
      if (frame.depIndex < frame.deps.length) {
        const dep = frame.deps[frame.depIndex++];
        if (!indices.has(dep)) {
          enter(dep);
        } else if (onStack.has(dep)) {
          lowlink.set(frame.key, Math.min(lowlink.get(frame.key)!, indices.get(dep)!));
        }
        continue;
      }
      callStack.pop();
      if (lowlink.get(frame.key) === indices.get(frame.key)) {
        const component: string[] = [];
        while (true) {
          const member = stack.pop()!;
          onStack.delete(member);
          component.push(member);
          if (member === frame.key) break;
        }
        components.push(component);
      }
      if (callStack.length) {
        const parent = callStack[callStack.length - 1];
        lowlink.set(parent.key, Math.min(lowlink.get(parent.key)!, lowlink.get(frame.key)!));
      }
    }
  }
  return components;
}

function orderComponentByEffectiveDependencies(
  component: string[],
  effectiveDeps: Map<string, Set<string>>,
  worksheetRank: Map<string, number>,
): string[] {
  const baseOrder = [...component].sort((left, right) => (worksheetRank.get(left) ?? 0) - (worksheetRank.get(right) ?? 0));
  const subComponents = stronglyConnectedComponents(baseOrder, (key) => [...(effectiveDeps.get(key) ?? [])]);
  const ordered: string[] = [];
  for (const sub of subComponents) {
    if (sub.length > 1) {
      sub.sort((left, right) => (worksheetRank.get(left) ?? 0) - (worksheetRank.get(right) ?? 0));
    }
    ordered.push(...sub);
  }
  return ordered;
}

function evaluateCompiledCell(
  key: string,
  compiled: Map<string, FormulaNode>,
  sheetCells: SheetCellMap,
  options: FormulaRecalculationOptions,
  diagnostics: FormulaDiagnostic[],
  failedCells: Set<string>,
  callbackProbabilityCache?: Map<string, number>,
  onResolve?: (resolvedKey: string) => void,
): void {
    const { sheet, address } = splitCellKey(key);
    const node = compiled.get(key);
    const formula = sheetCells[sheet]?.[address]?.formula ?? '';
    if (!node) return;
  const previousContext = evaluationContextAddress;
  evaluationContextAddress = address;
  failedCells.delete(key);
  let callbackCallSite = 0;
  try {
      const resolver = ((reference: string, referenceSheet?: string) => {
        const resolvedSheet = referenceSheet ?? sheet;
        const resolvedKey = createCellKey(resolvedSheet, reference);
        onResolve?.(resolvedKey);
        if (failedCells.has(resolvedKey)) {
          throw new Error(`${formatQualifiedAddress(resolvedSheet, reference)} 包含公式错误。`);
        }
        return resolveCellValue(sheetCells[resolvedSheet], reference, resolvedSheet);
      }) as FormulaResolver;
      resolver.sheet = sheet;
      resolver.address = address;
      resolver.crystalBall = options.crystalBall;
      resolver.callbackProbabilityCache = callbackProbabilityCache;
      resolver.nextCallbackIndex = () => callbackCallSite++;
      resolver.isSubtotalReference = (reference, referenceSheet) =>
        /^=\s*SUBTOTAL\s*\(/i.test(sheetCells[referenceSheet ?? sheet]?.[reference]?.formula ?? '');
      const value = evaluateNode(node, resolver);
      if (Array.isArray(value)) {
        const cell = sheetCells[sheet][address];
        const target = cell.formulaType === 'array' ? cell.formulaRef : undefined;
        if (!target) {
          const implicitValue = implicitIntersection(value, address);
          if (implicitValue === undefined) throw new Error('区域不能直接作为单元格结果。');
          sheetCells[sheet][address] = {
            ...sheetCells[sheet][address],
            value: outputValue(implicitValue),
          };
          return;
        }
        const targetAddresses = expandFormulaReference(target);
        if (targetAddresses.length !== value.length) throw new Error('数组公式结果大小与目标区域不一致。');
        targetAddresses.forEach((targetAddress, index) => {
          sheetCells[sheet][targetAddress] = {
            ...sheetCells[sheet][targetAddress],
            value: outputValue(value[index]),
          };
        });
        return;
      }
      sheetCells[sheet][address] = {
        ...sheetCells[sheet][address],
        value: outputValue(value),
      };
    } catch (error) {
      failedCells.add(key);
      diagnostics.push({
        sheet,
        address,
        formula,
        code: 'evaluation',
        message: error instanceof Error ? error.message : '公式计算失败。',
      });
      if (!options.preserveValuesOnEvaluationError) sheetCells[sheet][address] = { ...sheetCells[sheet][address], value: '#计算错误' };
    } finally {
      evaluationContextAddress = previousContext;
    }
}

function normalizeIterativeOptions(value: FormulaRecalculationOptions['iterativeCalculation']) {
  if (!value) return { enabled: false, maximumIterations: 100, maximumChange: 0.001, initialValues: 'neutral' as const };
  const maximumIterations = value.maximumIterations ?? 100;
  const maximumChange = value.maximumChange ?? 0.001;
  const initialValues = value.initialValues ?? 'neutral';
  if (!Number.isSafeInteger(maximumIterations) || maximumIterations < 1 || maximumIterations > 10_000) {
    throw new Error('迭代计算最大次数必须是 1 至 10000 之间的整数。');
  }
  if (!Number.isFinite(maximumChange) || maximumChange < 0) throw new Error('迭代计算最大变化必须是非负有限数值。');
  if (initialValues !== 'neutral' && initialValues !== 'cached') throw new Error('迭代计算初始值必须是 neutral 或 cached。');
  return { enabled: true, maximumIterations, maximumChange, initialValues };
}

function maximumCellChange(before: Map<string, CellValue>, sheetCells: SheetCellMap): number {
  let maximum = 0;
  for (const [key, previous] of before) {
    const { sheet, address } = splitCellKey(key);
    const current = sheetCells[sheet]?.[address]?.value ?? 0;
    if (typeof previous === 'number' && typeof current === 'number') {
      maximum = Math.max(maximum, Math.abs(current - previous));
    } else if (current !== previous) return Number.POSITIVE_INFINITY;
  }
  return maximum;
}

function formatIterationChange(value: number): string {
  return Number.isFinite(value) ? value.toPrecision(8) : '非有限值';
}

type DefinedNameIndex = {
  bySheet: Map<string, Map<string, WorkbookDefinedName>>;
  global: Map<string, WorkbookDefinedName>;
};

function indexDefinedNames(definedNames: WorkbookDefinedName[]): DefinedNameIndex | null {
  if (!definedNames.length) return null;
  const bySheet = new Map<string, Map<string, WorkbookDefinedName>>();
  const global = new Map<string, WorkbookDefinedName>();
  for (const item of definedNames) {
    const upper = item.name.toLocaleUpperCase('en-US');
    if (item.scopeSheet) {
      let sheetMap = bySheet.get(item.scopeSheet);
      if (!sheetMap) {
        sheetMap = new Map();
        bySheet.set(item.scopeSheet, sheetMap);
      }
      if (!sheetMap.has(upper)) sheetMap.set(upper, item);
    } else if (!global.has(upper)) {
      global.set(upper, item);
    }
  }
  return { bySheet, global };
}

function expandDefinedNamesWithIndex(formula: string, currentSheet: string, index: DefinedNameIndex | null): string {
  if (!index) return formula;
  const prefix = formula.trim().startsWith('=') ? '=' : '';
  const body = prefix ? formula.trim().slice(1) : formula.trim();
  return `${prefix}${expandDefinedNameBody(body, currentSheet, index, [])}`;
}

function expandDefinedNameBody(source: string, currentSheet: string, definedNames: WorkbookDefinedName[] | DefinedNameIndex, stack: string[]): string {
  if (stack.length > 32) throw new FormulaSyntaxError('定义名称嵌套超过 32 层。');
  const index = Array.isArray(definedNames) ? indexDefinedNames(definedNames) : definedNames;
  if (!index) return source;
  let output = '';
  let pos = 0;
  while (pos < source.length) {
    const character = source[pos];
    if (character === '"') {
      const end = copyQuotedSegment(source, pos, '"');
      output += source.slice(pos, end);
      pos = end;
      continue;
    }
    if (character === "'") {
      const end = copyQuotedSegment(source, pos, "'");
      output += source.slice(pos, end);
      pos = end;
      continue;
    }

    const match = /^[\p{L}_\\][\p{L}\p{N}_.\\]*/u.exec(source.slice(pos));
    if (!match) {
      output += character;
      pos++;
      continue;
    }

    const candidate = match[0];
    const previous = source[pos - 1] ?? '';
    const next = source.slice(pos + candidate.length).match(/^\s*(.)/)?.[1] ?? '';
    if (/[\p{L}\p{N}_.\\]/u.test(previous) || next === '(' || next === '!') {
      output += candidate;
      pos += candidate.length;
      continue;
    }

    const normalized = candidate.toLocaleUpperCase('en-US');
    const definition = index.bySheet.get(currentSheet)?.get(normalized) ?? index.global.get(normalized);
    if (!definition) {
      output += candidate;
      pos += candidate.length;
      continue;
    }
    const key = `${definition.scopeSheet ?? '*'}\u0000${normalized}`;
    if (stack.includes(key)) throw new FormulaSyntaxError(`定义名称“${definition.name}”存在循环引用。`);
    const target = definition.formula.trim().replace(/^=/, '');
    const expanded = expandDefinedNameBody(target, definition.scopeSheet ?? currentSheet, index, [...stack, key]);
    if (previous === '!') {
      const localReference = stripQualifiedSheetPrefix(expanded);
      output += localReference;
    } else output += `(${expanded})`;
    pos += candidate.length;
  }
  return output;
}

function stripQualifiedSheetPrefix(formula: string): string {
  const quoted = /^'(?:[^']|'')+'!/.exec(formula)?.[0];
  if (quoted) return formula.slice(quoted.length);
  const unquoted = /^[\p{L}_\\][\p{L}\p{N}_.\\]*!/u.exec(formula)?.[0];
  return unquoted ? formula.slice(unquoted.length) : formula;
}

function copyQuotedSegment(source: string, start: number, quote: '"' | "'") {
  let index = start + 1;
  while (index < source.length) {
    if (source[index] !== quote) {
      index++;
      continue;
    }
    if (source[index + 1] === quote) {
      index += 2;
      continue;
    }
    return index + 1;
  }
  return source.length;
}

function parseFormula(formula: string) {
  const parser = new FormulaParser(tokenize(formula));
  return parser.parse();
}

class FormulaParser {
  private index = 0;

  constructor(private readonly tokens: Token[]) {}

  parse() {
    const node = this.parseComparison();
    const token = this.current();
    if (token.kind !== 'end') throw this.error(token, `无法识别“${token.text}”。`);
    return node;
  }

  private parseComparison(): FormulaNode {
    let node = this.parseConcatenation();
    while (this.matchOperator('=', '<>', '<', '<=', '>', '>=')) {
      const operator = this.previous().text;
      node = { kind: 'binary', operator, left: node, right: this.parseConcatenation() };
    }
    return node;
  }

  private parseConcatenation(): FormulaNode {
    let node = this.parseAddition();
    while (this.matchOperator('&')) node = { kind: 'binary', operator: '&', left: node, right: this.parseAddition() };
    return node;
  }

  private parseAddition(): FormulaNode {
    let node = this.parseMultiplication();
    while (this.matchOperator('+', '-')) {
      const operator = this.previous().text;
      node = { kind: 'binary', operator, left: node, right: this.parseMultiplication() };
    }
    return node;
  }

  private parseMultiplication(): FormulaNode {
    let node = this.parseUnary();
    while (this.matchOperator('*', '/')) {
      const operator = this.previous().text;
      node = { kind: 'binary', operator, left: node, right: this.parseUnary() };
    }
    return node;
  }

  private parseUnary(): FormulaNode {
    if (this.matchOperator('+', '-')) return { kind: 'unary', operator: this.previous().text, operand: this.parseUnary() };
    return this.parsePower();
  }

  private parsePower(): FormulaNode {
    let node = this.parsePercent();
    if (this.matchOperator('^')) node = { kind: 'binary', operator: '^', left: node, right: this.parseUnary() };
    return node;
  }

  private parsePercent(): FormulaNode {
    let node = this.parseRangeExpression();
    while (this.matchOperator('%')) node = { kind: 'unary', operator: '%', operand: node };
    return node;
  }

  private parseRangeExpression(): FormulaNode {
    let node = this.parsePrimary();
    while (this.match('colon')) node = { kind: 'dynamic-range', start: node, end: this.parsePrimary() };
    return node;
  }

  private parsePrimary(): FormulaNode {
    const token = this.current();
    if (this.match('number')) return { kind: 'literal', value: Number(token.text) };
    if (this.match('string')) return { kind: 'literal', value: token.text };

    if (this.match('sheet')) {
      this.consume('bang', '工作表名称后需要“!”。');
      return this.parseCellNode(this.consume('cell', '跨表引用需要单元格地址。'), token.text);
    }

    if (this.match('cell')) {
      return this.parseCellNode(token);
    }

    if (this.match('identifier')) {
      if (this.match('bang')) return this.parseCellNode(this.consume('cell', '跨表引用需要单元格地址。'), token.text);
      const name = token.text.toUpperCase();
      if (name === 'TRUE' && !this.check('left-parenthesis')) return { kind: 'literal', value: true };
      if (name === 'FALSE' && !this.check('left-parenthesis')) return { kind: 'literal', value: false };
      this.consume('left-parenthesis', `函数 ${name} 后需要左括号。`);
      const argumentsList: FormulaNode[] = [];
      if (!this.check('right-parenthesis')) {
        while (true) {
          argumentsList.push(this.check('comma') || this.check('right-parenthesis')
            ? { kind: 'literal', value: BLANK_CELL, omitted: true }
            : this.parseComparison());
          if (!this.match('comma')) break;
        }
      }
      this.consume('right-parenthesis', `函数 ${name} 缺少右括号。`);
      return { kind: 'call', name, arguments: argumentsList };
    }

    if (this.match('left-parenthesis')) {
      const node = this.parseComparison();
      this.consume('right-parenthesis', '表达式缺少右括号。');
      return node;
    }

    throw this.error(token, token.kind === 'end' ? '公式表达式不完整。' : `无法识别“${token.text}”。`);
  }

  private parseCellNode(startToken: Token, sheet?: string): FormulaNode {
    const start = normalizeCellAddress(startToken.text);
    if (!start) throw this.error(startToken, '单元格地址无效。');
    if (!this.match('colon')) return { kind: 'reference', sheet, address: start };
    const endToken = this.consume('cell', '区域结束位置必须是单元格地址。');
    const end = normalizeCellAddress(endToken.text);
    if (!end) throw this.error(endToken, '区域结束地址无效。');
    expandRange(start, end);
    return { kind: 'range', sheet, start, end };
  }

  private match(kind: TokenKind) {
    if (!this.check(kind)) return false;
    this.index++;
    return true;
  }

  private matchOperator(...operators: string[]) {
    if (this.current().kind !== 'operator' || !operators.includes(this.current().text)) return false;
    this.index++;
    return true;
  }

  private check(kind: TokenKind) {
    return this.current().kind === kind;
  }

  private consume(kind: TokenKind, message: string) {
    const token = this.current();
    if (!this.match(kind)) throw this.error(token, message);
    return token;
  }

  private current() {
    return this.tokens[this.index];
  }

  private previous() {
    return this.tokens[this.index - 1];
  }

  private error(token: Token, message: string) {
    return new FormulaSyntaxError(`${message}（位置 ${token.position + 1}）`);
  }
}

function tokenize(source: string) {
  const input = source.trim().startsWith('=') ? source.trim().slice(1) : source.trim();
  const tokens: Token[] = [];
  let index = 0;

  while (index < input.length) {
    const character = input[index];
    if (/\s/.test(character)) {
      index++;
      continue;
    }

    if (character === '"') {
      const start = index++;
      let value = '';
      let closed = false;
      while (index < input.length) {
        if (input[index] !== '"') {
          value += input[index++];
          continue;
        }
        if (input[index + 1] === '"') {
          value += '"';
          index += 2;
          continue;
        }
        index++;
        closed = true;
        break;
      }
      if (!closed) throw new FormulaSyntaxError(`文本缺少结束引号。（位置 ${start + 1}）`);
      tokens.push({ kind: 'string', text: value, position: start });
      continue;
    }

    if (character === "'") {
      const start = index++;
      let value = '';
      let closed = false;
      while (index < input.length) {
        if (input[index] !== "'") {
          value += input[index++];
          continue;
        }
        if (input[index + 1] === "'") {
          value += "'";
          index += 2;
          continue;
        }
        index++;
        closed = true;
        break;
      }
      if (!closed) throw new FormulaSyntaxError(`工作表名称缺少结束引号。（位置 ${start + 1}）`);
      tokens.push({ kind: 'sheet', text: value, position: start });
      continue;
    }

    const remaining = input.slice(index);
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(remaining);
    if (number) {
      tokens.push({ kind: 'number', text: number[0], position: index });
      index += number[0].length;
      continue;
    }

    const cell = /^\$?[A-Z]{1,3}\$?[1-9]\d*/i.exec(remaining);
    if (cell && input[index + cell[0].length] !== '(') {
      tokens.push({ kind: 'cell', text: cell[0], position: index });
      index += cell[0].length;
      continue;
    }

    const identifier = /^[A-Z_][A-Z0-9_.]*/i.exec(remaining);
    if (identifier) {
      tokens.push({ kind: 'identifier', text: identifier[0], position: index });
      index += identifier[0].length;
      continue;
    }

    const twoCharacterOperator = input.slice(index, index + 2);
    if (['<=', '>=', '<>'].includes(twoCharacterOperator)) {
      tokens.push({ kind: 'operator', text: twoCharacterOperator, position: index });
      index += 2;
      continue;
    }

    const punctuation: Record<string, TokenKind> = {
      '+': 'operator', '-': 'operator', '*': 'operator', '/': 'operator', '^': 'operator', '%': 'operator', '&': 'operator', '=': 'operator', '<': 'operator', '>': 'operator',
      '(': 'left-parenthesis', ')': 'right-parenthesis', ',': 'comma', ';': 'comma', ':': 'colon', '!': 'bang',
    };
    const kind = punctuation[character];
    if (!kind) throw new FormulaSyntaxError(`公式包含不支持的字符“${character}”。（位置 ${index + 1}）`);
    tokens.push({ kind, text: character, position: index++ });
  }

  tokens.push({ kind: 'end', text: '', position: input.length });
  return tokens;
}

// For migration only. Normal spreadsheet evaluation keeps lazy IF and IFERROR semantics.
const portableFunctions = new Set([
  'IF', 'IFERROR', 'ISERROR', 'ISERR', 'ISNA', 'ISNUMBER', 'ISLOGICAL', 'ISTEXT', 'ISBLANK',
  'TRUE', 'FALSE', 'NA', 'AND', 'OR', 'NOT', 'MATCH',
  'VLOOKUP', 'INDEX', 'COLUMN', 'TRANSPOSE', 'FIND', 'SUM', 'AVERAGE', 'MIN',
  'MAX', 'MAXA', 'COUNT', 'COUNTA', 'COUNTIF', 'PI', 'CONCATENATE', 'NPV',
  'IRR', 'SUBTOTAL', 'SUMPRODUCT', 'ABS', 'SQRT', 'LN', 'LOG10', 'EXP',
  'ROUND', 'ROUNDUP', 'YEAR', 'MONTH', 'TEXT', 'NORMDIST', 'NORMSDIST', 'NORMSINV',
  'RADIANS', 'DEGREES', 'SIN', 'COS', 'TAN', 'ACOS', 'POWER', 'LOG',
]);

function collectDependencies(
  node: FormulaNode,
  target: Set<string>,
  currentSheet?: string,
  requireSupportedBranches = false,
  scalarTarget?: Set<string>,
) {
  if (node.kind === 'reference') {
    const key = dependencyKey(node.sheet, node.address, currentSheet);
    target.add(key);
    scalarTarget?.add(key);
  }
  else if (node.kind === 'range') expandRange(node.start, node.end).forEach((address) => target.add(dependencyKey(node.sheet, address, currentSheet)));
  else if (node.kind === 'dynamic-range') {
    collectDependencies(node.start, target, currentSheet, requireSupportedBranches, scalarTarget);
    collectDependencies(node.end, target, currentSheet, requireSupportedBranches, scalarTarget);
  }
  else if (node.kind === 'unary') collectDependencies(node.operand, target, currentSheet, requireSupportedBranches, scalarTarget);
  else if (node.kind === 'binary') {
    collectDependencies(node.left, target, currentSheet, requireSupportedBranches, scalarTarget);
    collectDependencies(node.right, target, currentSheet, requireSupportedBranches, scalarTarget);
  } else if (node.kind === 'call') {
    if (requireSupportedBranches && !portableFunctions.has(node.name) && !supportedCallback(node)) {
      throw new FormulaSyntaxError('不支持函数 ' + node.name + '。');
    }
    // GetForeStatFN reads the previous trial's statistics by address. It does
    // not depend on the current value of the forecast (which may use this cell).
    const statisticReference = node.name.replace(/^_XLL\./, '') === 'CB.GETFORESTATFN';
    node.arguments.forEach((argument, index) => {
      if (statisticReference && index === 0 && argument.kind === 'reference') return;
      collectDependencies(argument, target, currentSheet, requireSupportedBranches, scalarTarget);
    });
  }
}

type CallbackNode = Extract<FormulaNode, { kind: 'call' }>;
const callbackArity = new Map<string, [number, number]>([
  ['CB.NORMAL', [2, 5]], ['CB.TRIANGULAR', [3, 6]], ['CB.BINOMIAL', [2, 5]],
  ['CB.NEGBINOMIAL', [2, 5]], ['CB.LOGNORMAL', [2, 6]], ['CB.LOGNORMAL2', [2, 6]],
  ['CB.GETRUNPREFSFN', [1, 1]], ['CB.GETFORESTATFN', [2, 2]],
]);

function supportedCallback(node: CallbackNode) {
  const bounds = callbackArity.get(node.name.replace(/^_XLL\./, ''));
  return bounds && node.arguments.length >= bounds[0] && node.arguments.length <= bounds[1];
}

type CallbackDistribution = Extract<DistributionDefinition, {
  type: 'normal' | 'triangular' | 'binomial' | 'negative-binomial' | 'lognormal';
}>;

// CutInvCDF samples the probability interval, including both cutoff atoms for counts.
function cutoffCdf(d: CallbackDistribution, x: number, lower: boolean): number {
  const k = lower ? Math.ceil(x) - 1 : Math.floor(x);
  switch (d.type) {
    case 'binomial': return binomialCdf(k, d.trials, d.probability);
    case 'negative-binomial': return negativeBinomialCdf(k, d.probability, d.shape);
    case 'normal': return standardNormalCdf((x - d.mean) / d.standardDeviation);
    case 'lognormal': return x <= d.location ? 0 : standardNormalCdf((Math.log(x - d.location) - d.logMean) / d.logStandardDeviation);
    case 'triangular': {
      if (x <= d.minimum) return 0;
      if (x >= d.maximum) return 1;
      const width = d.maximum - d.minimum;
      return x < d.likeliest ? (x - d.minimum) ** 2 / (width * (d.likeliest - d.minimum))
        : 1 - (d.maximum - x) ** 2 / (width * (d.maximum - d.likeliest));
    }
  }
}

function evaluateCallback(node: CallbackNode, resolve: FormulaResolver): FormulaScalar {
  if (!supportedCallback(node)) throw new Error(`不支持函数 ${node.name}。`);
  const name = node.name.replace(/^_XLL\./, '');
  const context = resolve.crystalBall;
  const read = (index: number) => {
    const argument = node.arguments[index];
    if (!argument || (argument.kind === 'literal' && argument.omitted)) return undefined;
    return asScalar(evaluateNode(argument, resolve));
  };
  const numeric = (index: number, fallback?: number) => {
    const value = read(index);
    if (value === undefined || value === BLANK_CELL || value === '') {
      if (fallback !== undefined) return fallback;
      throw new Error(`${name} 缺少第 ${index + 1} 个参数。`);
    }
    return asNumber(value);
  };
  if (name === 'CB.GETRUNPREFSFN') {
    const index = numeric(0);
    const preference = context?.runPreferences?.[index] ?? (index === 1 ? 1000 : undefined);
    if (preference === undefined) throw new Error(`无法读取运行选项 ${index}。`);
    return preference;
  }
  if (name === 'CB.GETFORESTATFN') {
    const ref = node.arguments[0];
    if (ref.kind !== 'reference') throw new Error('CB.GetForeStatFN 需要预测单元格引用。');
    const index = numeric(1);
    const statistic = context?.forecastStatistic?.(ref.sheet ?? resolve.sheet, ref.address, index);
    if (statistic === undefined && index === 1) return 0;
    if (statistic === undefined) throw new Error(`预测单元格 ${ref.address} 尚无统计量 ${index}。`);
    return finiteResult(statistic);
  }

  const first = numeric(0);
  const second = numeric(1);
  const offset = name === 'CB.TRIANGULAR' ? 3 : 2;
  const low = numeric(offset, -Infinity);
  const high = numeric(offset + 1, Infinity);
  const label = read(offset + 2);
  let distribution: CallbackDistribution;
  switch (name) {
    case 'CB.TRIANGULAR':
      distribution = { type: 'triangular', minimum: first, likeliest: second, maximum: numeric(2) };
      break;
    case 'CB.NORMAL':
      distribution = { type: 'normal', mean: first, standardDeviation: second };
      break;
    case 'CB.BINOMIAL':
      distribution = { type: 'binomial', probability: first, trials: second };
      break;
    case 'CB.NEGBINOMIAL':
      distribution = { type: 'negative-binomial', probability: first, shape: second };
      break;
    case 'CB.LOGNORMAL':
      distribution = { type: 'lognormal', ...lognormalFromArithmetic(numeric(5, 0), first, second) };
      break;
    case 'CB.LOGNORMAL2':
      distribution = { type: 'lognormal', location: numeric(5, 0), logMean: first, logStandardDeviation: second };
      break;
    default: throw new Error(`不支持函数 ${name}。`);
  }
  const errors = validateDistribution(distribution);
  if (errors.length) throw new Error(errors[0]);
  const from = low === -Infinity ? 0 : cutoffCdf(distribution, low, true);
  const to = high === Infinity ? 1 : cutoffCdf(distribution, high, false);
  if (!(from < to)) throw new Error(`${name} 的截断区间没有概率质量。`);
  if (!context?.nextProbability) {
    const mode = context?.staticFunctionMode;
    if (!mode || mode === 'mean') {
      return finiteResult(truncatedCallbackExpectedValue(distribution, low, high, from, to));
    }
    const rawPercentile = Number.isFinite(context?.staticFunctionPercentile) ? context!.staticFunctionPercentile! : 0.5;
    const probability = mode === 'median' ? 0.5
      : mode === 'percentile' ? Math.min(1 - 1e-6, Math.max(1e-6, rawPercentile))
        : mode === 'p10' ? 0.1
          : mode === 'p25' ? 0.25
            : mode === 'p75' ? 0.75
              : mode === 'p90' ? 0.9
                : Math.random();
    const sampled = inverseSample(distribution, from + probability * (to - from));
    if (distribution.type === 'binomial' || distribution.type === 'negative-binomial') {
      return finiteResult(Math.max(Math.ceil(low), Math.min(Math.floor(high), sampled)));
    }
    return finiteResult(Math.max(low, Math.min(high, sampled)));
  }
  const labelText = typeof label === 'string' ? label : undefined;
  const callIndex = resolve.nextCallbackIndex ? resolve.nextCallbackIndex() : 0;
  let probability: number;
  if (resolve.callbackProbabilityCache) {
    const cacheKey = `${resolve.sheet}\u0000${resolve.address}\u0000${callIndex}\u0000${labelText ?? ''}`;
    const cached = resolve.callbackProbabilityCache.get(cacheKey);
    if (cached !== undefined) {
      probability = cached;
    } else {
      probability = context.nextProbability({
        sheet: resolve.sheet, address: resolve.address, name: labelText,
      });
      resolve.callbackProbabilityCache.set(cacheKey, probability);
    }
  } else {
    probability = context.nextProbability({
      sheet: resolve.sheet, address: resolve.address, name: labelText,
    });
  }
  if (!(probability >= 0 && probability <= 1)) throw new Error('抽样概率必须介于 0 和 1 之间。');
  const sampled = inverseSample(distribution, from + probability * (to - from));
  if (distribution.type === 'binomial' || distribution.type === 'negative-binomial') {
    return Math.max(Math.ceil(low), Math.min(Math.floor(high), sampled));
  }
  return Math.max(low, Math.min(high, sampled));
}

function truncatedCallbackExpectedValue(
  distribution: CallbackDistribution,
  low: number,
  high: number,
  from: number,
  to: number,
): number {
  const mass = to - from;
  if ((low === -Infinity && high === Infinity) || (from <= 0 && to >= 1) || !(mass > 0)) {
    return expectedDistributionValue(distribution);
  }
  if (distribution.type === 'normal') {
    const { mean, standardDeviation } = distribution;
    const alpha = low === -Infinity ? -Infinity : (low - mean) / standardDeviation;
    const beta = high === Infinity ? Infinity : (high - mean) / standardDeviation;
    const phiAlpha = Number.isFinite(alpha) ? Math.exp(-0.5 * alpha * alpha) / Math.sqrt(2 * Math.PI) : 0;
    const phiBeta = Number.isFinite(beta) ? Math.exp(-0.5 * beta * beta) / Math.sqrt(2 * Math.PI) : 0;
    return mean + standardDeviation * (phiAlpha - phiBeta) / mass;
  }
  if (distribution.type === 'lognormal') {
    const { location, logMean, logStandardDeviation } = distribution;
    const za = low <= location ? -Infinity : (Math.log(low - location) - logMean) / logStandardDeviation;
    const zb = high === Infinity ? Infinity : (Math.log(high - location) - logMean) / logStandardDeviation;
    const cdfA = za === -Infinity ? 0 : standardNormalCdf(za - logStandardDeviation);
    const cdfB = zb === Infinity ? 1 : standardNormalCdf(zb - logStandardDeviation);
    return location + Math.exp(logMean + 0.5 * logStandardDeviation * logStandardDeviation) * (cdfB - cdfA) / mass;
  }
  if (distribution.type === 'binomial') {
    const minK = Math.max(0, Number.isFinite(low) ? Math.ceil(low) : 0);
    const maxK = Math.min(distribution.trials, Number.isFinite(high) ? Math.floor(high) : distribution.trials);
    let weighted = 0;
    let prevCdf = minK > 0 ? binomialCdf(minK - 1, distribution.trials, distribution.probability) : 0;
    for (let k = minK; k <= maxK; k += 1) {
      const nextCdf = binomialCdf(k, distribution.trials, distribution.probability);
      weighted += k * (nextCdf - prevCdf);
      prevCdf = nextCdf;
    }
    return weighted / mass;
  }
  const samples = 64;
  let total = 0;
  for (let index = 0; index < samples; index += 1) {
    const u = from + ((index + 0.5) / samples) * mass;
    const sampled = inverseSample(distribution, u);
    total += distribution.type === 'negative-binomial'
      ? Math.max(Math.ceil(low), Math.min(Math.floor(high), sampled))
      : Math.max(low, Math.min(high, sampled));
  }
  return total / samples;
}

function evaluateNode(node: FormulaNode, resolve: FormulaResolver): FormulaValue {
  if (node.kind === 'literal') return node.value;
  if (node.kind === 'reference') return resolve(node.address, node.sheet);
  if (node.kind === 'range') {
    const addresses = expandRange(node.start, node.end);
    const shape = rangeShape(node)!;
    const start = addressParts(node.start);
    return createFormulaArray(addresses.map((address) => resolve(address, node.sheet)), {
      ...shape,
      startRow: start.row,
      startColumn: start.column,
    });
  }
  if (node.kind === 'dynamic-range') {
    const start = resolveReferenceExpression(node.start, resolve);
    const end = resolveReferenceExpression(node.end, resolve);
    if ((start.sheet ?? '') !== (end.sheet ?? '')) throw new Error('动态区域的起止引用必须位于同一工作表。');
    const addresses = expandRange(start.address, end.address);
    const shape = rangeShape({ kind: 'range', sheet: start.sheet, start: start.address, end: end.address });
    const startParts = addressParts(start.address);
    return createFormulaArray(addresses.map((address) => resolve(address, start.sheet)), {
      ...(shape ?? { rows: 1, columns: addresses.length }),
      startRow: startParts.row,
      startColumn: startParts.column,
    });
  }
  if (node.kind === 'unary') {
    const operand = evaluateNode(node.operand, resolve);
    const applyUnary = (item: FormulaAtom) => {
      const value = asNumber(item);
      if (node.operator === '-') return -value;
      if (node.operator === '%') return value / 100;
      return value;
    };
    return Array.isArray(operand)
      ? broadcastValues([operand], ([item]) => applyUnary(item))
      : applyUnary(operand);
  }
  if (node.kind === 'binary') return evaluateBinary(node.operator, evaluateNode(node.left, resolve), evaluateNode(node.right, resolve));

  if (/^(?:_XLL\.)?CB\./.test(node.name)) return evaluateCallback(node, resolve);
  if (node.name === 'TRUE') {
    requireArgumentCount(node, 0, 0);
    return true;
  }
  if (node.name === 'FALSE') {
    requireArgumentCount(node, 0, 0);
    return false;
  }
  if (node.name === 'NA') {
    requireArgumentCount(node, 0, 0);
    throw new FormulaEvaluationError('#N/A', '#N/A');
  }
  if (node.name === 'IF') {
    requireArgumentCount(node, 2, 3);
    const condition = evaluateNode(node.arguments[0], resolve);
    if (Array.isArray(condition)) {
      return evaluateArrayIf(condition, node.arguments[1], node.arguments[2], resolve);
    }
    return isTruthy(condition) ? evaluateNode(node.arguments[1], resolve)
      : node.arguments[2] ? evaluateNode(node.arguments[2], resolve) : false;
  }
  if (node.name === 'IFERROR') {
    requireArgumentCount(node, 2, 2);
    try {
      const value = evaluateNode(node.arguments[0], resolve);
      return hasFormulaError(value) ? evaluateNode(node.arguments[1], resolve) : value;
    }
    catch { return evaluateNode(node.arguments[1], resolve); }
  }
  if (node.name === 'ISERROR') {
    requireArgumentCount(node, 1, 1);
    try { return hasFormulaError(evaluateNode(node.arguments[0], resolve)); }
    catch { return true; }
  }
  if (node.name === 'ISERR') {
    requireArgumentCount(node, 1, 1);
    try {
      const value = evaluateNode(node.arguments[0], resolve);
      return Array.isArray(value) ? value.map((item) => isFormulaErrorValue(item)) : isFormulaErrorValue(value);
    } catch (error) {
      return !(error instanceof FormulaEvaluationError && error.excelErrorCode === '#N/A');
    }
  }
  if (node.name === 'ISNA') {
    requireArgumentCount(node, 1, 1);
    try {
      const value = evaluateNode(node.arguments[0], resolve);
      return Array.isArray(value) ? value.map(() => false) : false;
    } catch (error) {
      return error instanceof FormulaEvaluationError && error.excelErrorCode === '#N/A';
    }
  }
  if (node.name === 'ISNUMBER') {
    requireArgumentCount(node, 1, 1);
    try {
      const value = evaluateNode(node.arguments[0], resolve);
      return Array.isArray(value)
        ? value.map((item) => typeof item === 'number' && Number.isFinite(item))
        : typeof value === 'number' && Number.isFinite(value);
    } catch { return false; }
  }
  if (node.name === 'ISLOGICAL') {
    requireArgumentCount(node, 1, 1);
    try {
      const value = evaluateNode(node.arguments[0], resolve);
      return Array.isArray(value) ? value.map((item) => typeof item === 'boolean') : typeof value === 'boolean';
    } catch { return false; }
  }
  if (node.name === 'ISTEXT') {
    requireArgumentCount(node, 1, 1);
    try {
      const value = evaluateNode(node.arguments[0], resolve);
      return Array.isArray(value) ? value.map((item) => typeof item === 'string') : typeof value === 'string';
    } catch { return false; }
  }
  if (node.name === 'ISBLANK') {
    requireArgumentCount(node, 1, 1);
    try {
      const value = evaluateNode(node.arguments[0], resolve);
      return Array.isArray(value) ? value.map((item) => item === BLANK_CELL) : value === BLANK_CELL;
    } catch { return false; }
  }
  if (node.name === 'AND') return evaluateLogicalFold(node, resolve, 'and');
  if (node.name === 'OR') return evaluateLogicalFold(node, resolve, 'or');
  if (node.name === 'NOT') {
    requireArgumentCount(node, 1, 1);
    const value = evaluateNode(node.arguments[0], resolve);
    return Array.isArray(value) ? broadcastValues([value], ([item]) => !isTruthy(item)) : !isTruthy(value);
  }
  if (node.name === 'MATCH') return evaluateMatch(node, resolve);
  if (node.name === 'VLOOKUP') return evaluateVlookup(node, resolve);
  if (node.name === 'INDEX') return evaluateIndex(node, resolve);
  if (node.name === 'COLUMN') return evaluateColumn(node);
  if (node.name === 'TRANSPOSE') return evaluateTranspose(node, resolve);
  if (node.name === 'FIND') return evaluateFind(node, resolve);

  const values = node.arguments.map((argument) => evaluateNode(argument, resolve));
  const numbers = numericValues(values);
  if (node.name === 'SUM') return numbers.reduce((sum, value) => sum + value, 0);
  if (node.name === 'AVERAGE') {
    if (!numbers.length) throw new Error('AVERAGE 没有可计算的数值。');
    return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
  }
  if (node.name === 'MIN') return numbers.length ? Math.min(...numbers) : 0;
  if (node.name === 'MAX') return numbers.length ? Math.max(...numbers) : 0;
  if (node.name === 'MAXA') {
    requireArgumentCount(node, 1, 255);
    const candidates = maxaValues(node.arguments, values);
    return candidates.length ? Math.max(...candidates) : 0;
  }
  if (node.name === 'COUNT') return numbers.length;
  if (node.name === 'COUNTA') return values.flatMap((value) => Array.isArray(value) ? value : [value])
    .filter((value) => value !== BLANK_CELL).length;
  if (node.name === 'COUNTIF') {
    requireArgumentCount(node, 2, 2);
    const candidates = Array.isArray(values[0]) ? values[0] : [values[0]];
    const criteria = asFormulaScalar(values[1]);
    return candidates.filter((value) => matchesCountIf(value as FormulaAtom, criteria)).length;
  }
  if (node.name === 'PI') {
    requireArgumentCount(node, 0, 0);
    return Math.PI;
  }
  if (node.name === 'CONCATENATE') return values.flatMap<FormulaAtom>((value) => Array.isArray(value) ? value : [value])
    .map((value) => formatAtomAsText(value)).join('');
  if (node.name === 'NPV') {
    if (values.length < 2) throw new Error('NPV 至少需要折现率和一个现金流参数。');
    const rate = asNumber(values[0]);
    if (rate <= -1) throw new Error('NPV 的折现率必须大于 -1。');
    return finiteResult(numericValues(values.slice(1)).reduce((total, cashFlow, index) => total + cashFlow / (1 + rate) ** (index + 1), 0));
  }
  if (node.name === 'IRR') {
    requireArgumentCount(node, 1, 2);
    const cashFlows = irrCashFlows(values[0]);
    const guess = values[1] === undefined ? 0.1 : asNumber(values[1]);
    return calculateIrr(cashFlows, guess);
  }
  if (node.name === 'SUBTOTAL') return evaluateSubtotal(node, resolve);
  if (node.name === 'SUMPRODUCT') {
    if (values.length < 1) throw new Error('SUMPRODUCT 至少需要一个区域。');
    const vectors = values.map(asNumericVector);
    const length = vectors[0].length;
    if (!vectors.every((vector) => vector.length === length)) throw new Error('SUMPRODUCT 的各区域必须具有相同大小。');
    return finiteResult(Array.from({ length }, (_, index) => vectors.reduce((product, vector) => product * vector[index], 1)).reduce((sum, value) => sum + value, 0));
  }
  if (node.name === 'ABS') return unaryMath(node, values, Math.abs);
  if (node.name === 'SQRT') return unaryMath(node, values, (value) => {
    if (value < 0) throw new Error('SQRT 不能计算负数。');
    return Math.sqrt(value);
  });
  if (node.name === 'LN') return unaryMath(node, values, (value) => {
    if (value <= 0) throw new Error('LN 的参数必须大于 0。');
    return Math.log(value);
  });
  if (node.name === 'LOG10') return unaryMath(node, values, (value) => {
    if (value <= 0) throw new Error('LOG10 的参数必须大于 0。');
    return Math.log10(value);
  });
  if (node.name === 'EXP') return unaryMath(node, values, Math.exp);
  if (node.name === 'ROUND') {
    requireArgumentCount(node, 1, 2);
    const value = asNumber(values[0]);
    const digits = values[1] === undefined ? 0 : Math.trunc(asNumber(values[1]));
    return roundAwayFromZero(value, digits);
  }
  if (node.name === 'ROUNDUP') {
    requireArgumentCount(node, 1, 2);
    const value = asNumber(values[0]);
    const digits = values[1] === undefined ? 0 : Math.trunc(asNumber(values[1]));
    return roundUpAwayFromZero(value, digits);
  }
  if (node.name === 'YEAR' || node.name === 'MONTH') {
    requireArgumentCount(node, 1, 1);
    const parts = excelDateParts(asNumber(values[0]));
    return node.name === 'YEAR' ? parts.year : parts.month;
  }
  if (node.name === 'TEXT') {
    requireArgumentCount(node, 2, 2);
    return formatExcelText(asFormulaScalar(values[0]), String(asFormulaScalar(values[1])));
  }
  if (node.name === 'NORMDIST') {
    requireArgumentCount(node, 4, 4);
    const value = asNumber(values[0]);
    const mean = asNumber(values[1]);
    const standardDeviation = asNumber(values[2]);
    if (standardDeviation <= 0) throw new Error('NORMDIST 的标准差必须大于 0。');
    const standardized = (value - mean) / standardDeviation;
    return isTruthy(values[3])
      ? standardNormalCdf(standardized)
      : Math.exp(-0.5 * standardized ** 2) / (standardDeviation * Math.sqrt(2 * Math.PI));
  }
  if (node.name === 'NORMSDIST') {
    requireArgumentCount(node, 1, 1);
    return standardNormalCdf(asNumber(values[0]));
  }
  if (node.name === 'NORMSINV') {
    requireArgumentCount(node, 1, 1);
    return inverseStandardNormal(asNumber(values[0]));
  }
  if (node.name === 'RADIANS') {
    requireArgumentCount(node, 1, 1);
    return asNumber(values[0]) * Math.PI / 180;
  }
  if (node.name === 'DEGREES') {
    requireArgumentCount(node, 1, 1);
    return asNumber(values[0]) * 180 / Math.PI;
  }
  if (node.name === 'SIN') return unaryMath(node, values, Math.sin);
  if (node.name === 'COS') return unaryMath(node, values, Math.cos);
  if (node.name === 'TAN') return unaryMath(node, values, Math.tan);
  if (node.name === 'ACOS') return unaryMath(node, values, (value) => {
    if (value < -1 || value > 1) throw new Error('ACOS 的参数必须在 -1 至 1 之间。');
    return Math.acos(value);
  });
  if (node.name === 'POWER') {
    requireArgumentCount(node, 2, 2);
    return finiteResult(asNumber(values[0]) ** asNumber(values[1]));
  }
  if (node.name === 'LOG') {
    requireArgumentCount(node, 1, 2);
    const value = asNumber(values[0]);
    const base = values[1] === undefined ? 10 : asNumber(values[1]);
    if (value <= 0 || base <= 0 || base === 1) throw new Error('LOG 的数值和底数无效。');
    return Math.log(value) / Math.log(base);
  }
  throw new Error(`不支持函数 ${node.name}。`);
}

function evaluateBinary(operator: string, left: FormulaValue, right: FormulaValue): FormulaValue {
  if (Array.isArray(left) || Array.isArray(right)) {
    return broadcastValues([left, right], ([leftItem, rightItem]) => evaluateBinary(operator, leftItem, rightItem) as FormulaAtom);
  }
  if (operator === '&') return `${textValue(left)}${textValue(right)}`;
  if (['=', '<>', '<', '<=', '>', '>='].includes(operator)) {
    const comparison = compareValues(asScalar(left), asScalar(right));
    if (operator === '=') return comparison === 0;
    if (operator === '<>') return comparison !== 0;
    if (operator === '<') return comparison < 0;
    if (operator === '<=') return comparison <= 0;
    if (operator === '>') return comparison > 0;
    return comparison >= 0;
  }
  const leftNumber = asNumber(left);
  const rightNumber = asNumber(right);
  if (operator === '+') return finiteResult(leftNumber + rightNumber);
  if (operator === '-') return finiteResult(leftNumber - rightNumber);
  if (operator === '*') return finiteResult(leftNumber * rightNumber);
  if (operator === '/') {
    if (rightNumber === 0) throw new Error('公式发生除零错误。');
    return finiteResult(leftNumber / rightNumber);
  }
  return finiteResult(leftNumber ** rightNumber);
}

function evaluateFind(node: Extract<FormulaNode, { kind: 'call' }>, resolve: FormulaResolver): FormulaValue {
  requireArgumentCount(node, 2, 3);
  const needle = evaluateNode(node.arguments[0], resolve);
  const haystack = evaluateNode(node.arguments[1], resolve);
  const start = node.arguments[2] ? evaluateNode(node.arguments[2], resolve) : 1;
  return broadcastValues([needle, haystack, start], ([needleValue, haystackValue, startValue]) => {
    const startIndex = Math.trunc(asNumber(startValue));
    if (startIndex < 1) throw new Error('FIND 的起始位置必须大于 0。');
    const found = textValue(haystackValue).indexOf(textValue(needleValue), startIndex - 1);
    if (found < 0) return Number.NaN;
    return found + 1;
  });
}

function evaluateMatch(
  node: Extract<FormulaNode, { kind: 'call' }>,
  resolve: FormulaResolver,
): number {
  requireArgumentCount(node, 2, 3);
  const lookup = asFormulaScalar(evaluateNode(node.arguments[0], resolve));
  const vector = asVector(evaluateNode(node.arguments[1], resolve));
  const matchType = node.arguments[2] ? Math.trunc(asNumber(evaluateNode(node.arguments[2], resolve))) : 1;
  if (![1, 0, -1].includes(matchType)) throw new Error('MATCH 的匹配类型必须是 -1、0 或 1。');
  if (matchType === 0) {
    const index = vector.findIndex((value) => value !== BLANK_CELL && compareValues(value, lookup) === 0);
    if (index < 0) throw new FormulaEvaluationError('#N/A', 'MATCH 未找到匹配值。');
    return index + 1;
  }
  let candidate = -1;
  vector.forEach((value, index) => {
    if (value === BLANK_CELL) return;
    const comparison = compareValues(value, lookup);
    if ((matchType === 1 && comparison <= 0) || (matchType === -1 && comparison >= 0)) candidate = index;
  });
  if (candidate < 0) throw new FormulaEvaluationError('#N/A', 'MATCH 未找到匹配值。');
  return candidate + 1;
}

function resolveReferenceExpression(
  node: FormulaNode,
  resolve: FormulaResolver,
): { sheet?: string; address: string } {
  if (node.kind === 'reference') return { sheet: node.sheet, address: node.address };
  if (node.kind !== 'call' || node.name !== 'INDEX') throw new Error('动态区域端点必须是单元格引用或 INDEX 引用。');
  requireArgumentCount(node, 2, 3);
  const source = node.arguments[0];
  if (source.kind !== 'range' && source.kind !== 'reference') throw new Error('动态区域中的 INDEX 必须引用连续单元格区域。');
  const shape = rangeShape(source)!;
  const startAddress = source.kind === 'reference' ? source.address : source.start;
  const start = addressParts(startAddress);
  let row = Math.trunc(asNumber(evaluateNode(node.arguments[1], resolve)));
  let column = node.arguments[2] ? Math.trunc(asNumber(evaluateNode(node.arguments[2], resolve))) : 1;
  if (shape.rows === 1 && column === 0) { column = row; row = 1; }
  if (shape.columns === 1 && column === 0) column = 1;
  if (row < 1 || row > shape.rows || column < 1 || column > shape.columns) throw new Error('动态区域中的 INDEX 行列序号超出区域。');
  return {
    sheet: source.sheet,
    address: `${numberToColumn(start.column + column - 1)}${start.row + row - 1}`,
  };
}

function evaluateArrayIf(
  condition: FormulaArray,
  trueNode: FormulaNode,
  falseNode: FormulaNode | undefined,
  resolve: FormulaResolver,
): FormulaArray {
  const length = condition.length;
  const trueAddresses = trueNode.kind === 'range' ? expandRange(trueNode.start, trueNode.end) : null;
  const falseAddresses = falseNode?.kind === 'range' ? expandRange(falseNode.start, falseNode.end) : null;
  if (trueAddresses && trueAddresses.length !== length) throw new Error('数组公式的各区域必须具有相同大小。');
  if (falseAddresses && falseAddresses.length !== length) throw new Error('数组公式的各区域必须具有相同大小。');

  const truthFlags = condition.map((item) => isTruthy(item));
  const anyTrue = truthFlags.some(Boolean);
  const anyFalse = truthFlags.some((flag) => !flag);

  let evaluatedTrue: FormulaValue | undefined;
  let evaluatedFalse: FormulaValue | undefined;
  if (!trueAddresses && anyTrue) {
    evaluatedTrue = evaluateNode(trueNode, resolve);
    if (Array.isArray(evaluatedTrue) && evaluatedTrue.length !== length) throw new Error('数组公式的各区域必须具有相同大小。');
  }
  if (!falseAddresses && anyFalse) {
    evaluatedFalse = falseNode ? evaluateNode(falseNode, resolve) : false;
    if (Array.isArray(evaluatedFalse) && evaluatedFalse.length !== length) throw new Error('数组公式的各区域必须具有相同大小。');
  }

  const values: FormulaAtom[] = new Array(length);
  for (let index = 0; index < length; index += 1) {
    if (truthFlags[index]) {
      values[index] = trueAddresses
        ? resolve(trueAddresses[index], (trueNode as Extract<FormulaNode, { kind: 'range' }>).sheet)
        : Array.isArray(evaluatedTrue) ? evaluatedTrue[index] : (evaluatedTrue as FormulaAtom);
    } else {
      values[index] = falseAddresses
        ? resolve(falseAddresses[index], (falseNode as Extract<FormulaNode, { kind: 'range' }>).sheet)
        : Array.isArray(evaluatedFalse) ? evaluatedFalse[index] : (evaluatedFalse as FormulaAtom);
    }
  }
  const metadata = condition.__formulaArray
    ?? (Array.isArray(evaluatedTrue) ? evaluatedTrue.__formulaArray : undefined)
    ?? (Array.isArray(evaluatedFalse) ? evaluatedFalse.__formulaArray : undefined)
    ?? { rows: 1, columns: length, startRow: 1, startColumn: 1 };
  return createFormulaArray(values, metadata);
}

function evaluateVlookup(
  node: Extract<FormulaNode, { kind: 'call' }>,
  resolve: FormulaResolver,
): FormulaAtom {
  requireArgumentCount(node, 3, 4);
  const tableNode = node.arguments[1];
  const table = rangeShape(tableNode);
  if (!table) throw new Error('VLOOKUP 的表区域必须是连续单元格区域。');
  const lookup = asFormulaScalar(evaluateNode(node.arguments[0], resolve));
  const column = Math.trunc(asNumber(evaluateNode(node.arguments[2], resolve)));
  const approximate = node.arguments[3] === undefined || isTruthy(evaluateNode(node.arguments[3], resolve));
  if (column < 1 || column > table.columns) throw new Error('VLOOKUP 的列序号超出表区域。');
  if (tableNode.kind === 'range') {
    const startParts = addressParts(tableNode.start);
    const endParts = addressParts(tableNode.end);
    const minRow = Math.min(startParts.row, endParts.row);
    const minColumn = Math.min(startParts.column, endParts.column);
    const keyColumnLetter = numberToColumn(minColumn);
    let row = -1;
    for (let index = 0; index < table.rows; index++) {
      const key = resolve(`${keyColumnLetter}${minRow + index}`, tableNode.sheet);
      if (key === BLANK_CELL) continue;
      const comparison = compareValues(key, lookup);
      if (comparison === 0) {
        row = index;
        // Excel 的近似匹配返回排序区域中最后一个“小于等于”项；
        // 重复键必须继续扫描。精确匹配仍返回第一个相等项。
        if (!approximate) break;
        continue;
      }
      if (approximate && comparison < 0) {
        row = index;
        continue;
      }
      if (approximate && comparison > 0) break;
    }
    if (row < 0) throw new FormulaEvaluationError('#N/A', 'VLOOKUP 未找到匹配值。');
    const resultAddress = `${numberToColumn(minColumn + column - 1)}${minRow + row}`;
    return resolve(resultAddress, tableNode.sheet);
  }
  const values = asVector(evaluateNode(tableNode, resolve));
  let row = -1;
  for (let index = 0; index < table.rows; index++) {
    const key = values[index * table.columns];
    if (key === BLANK_CELL) continue;
    const comparison = compareValues(key, lookup);
    if (comparison === 0) {
      row = index;
      if (!approximate) break;
      continue;
    }
    if (approximate && comparison < 0) {
      row = index;
      continue;
    }
    if (approximate && comparison > 0) break;
  }
  if (row < 0) throw new FormulaEvaluationError('#N/A', 'VLOOKUP 未找到匹配值。');
  return values[row * table.columns + column - 1] ?? BLANK_CELL;
}

function evaluateIndex(
  node: Extract<FormulaNode, { kind: 'call' }>,
  resolve: FormulaResolver,
): FormulaAtom {
  requireArgumentCount(node, 2, 3);
  const arrayNode = node.arguments[0];
  const shape = rangeShape(arrayNode);
  if (!shape) throw new Error('INDEX 的数组必须是连续单元格区域。');
  let row = Math.trunc(asNumber(evaluateNode(node.arguments[1], resolve)));
  let column = node.arguments[2] ? Math.trunc(asNumber(evaluateNode(node.arguments[2], resolve))) : 1;
  if (shape.rows === 1 && column === 0) { column = row; row = 1; }
  if (shape.columns === 1 && column === 0) column = 1;
  if (row < 1 || row > shape.rows || column < 1 || column > shape.columns) throw new Error('INDEX 的行列序号超出区域。');
  if (arrayNode.kind === 'range' || arrayNode.kind === 'reference') {
    const startParts = addressParts(arrayNode.kind === 'reference' ? arrayNode.address : arrayNode.start);
    const endParts = addressParts(arrayNode.kind === 'reference' ? arrayNode.address : arrayNode.end);
    const minRow = Math.min(startParts.row, endParts.row);
    const minColumn = Math.min(startParts.column, endParts.column);
    return resolve(`${numberToColumn(minColumn + column - 1)}${minRow + row - 1}`, arrayNode.sheet);
  }
  const values = asVector(evaluateNode(arrayNode, resolve));
  return values[(row - 1) * shape.columns + column - 1] ?? BLANK_CELL;
}

function evaluateColumn(node: Extract<FormulaNode, { kind: 'call' }>): number {
  requireArgumentCount(node, 1, 1);
  const argument = node.arguments[0];
  if (argument.kind !== 'reference' && argument.kind !== 'range') throw new Error('COLUMN 的参数必须是单元格引用。');
  return addressParts(argument.kind === 'reference' ? argument.address : argument.start).column;
}

function evaluateTranspose(
  node: Extract<FormulaNode, { kind: 'call' }>,
  resolve: FormulaResolver,
): FormulaAtom[] {
  requireArgumentCount(node, 1, 1);
  const shape = rangeShape(node.arguments[0]);
  if (!shape) return asVector(evaluateNode(node.arguments[0], resolve));
  const values = asVector(evaluateNode(node.arguments[0], resolve));
  return Array.from({ length: values.length }, (_, index) => {
    const targetRow = Math.floor(index / shape.rows);
    const targetColumn = index % shape.rows;
    return values[targetColumn * shape.columns + targetRow];
  });
}

function evaluateSubtotal(node: Extract<FormulaNode, { kind: 'call' }>, resolve: FormulaResolver): number {
  requireArgumentCount(node, 2, 255);
  const code = Math.trunc(asNumber(evaluateNode(node.arguments[0], resolve)));
  if (code !== 9 && code !== 109) throw new Error(`SUBTOTAL 暂不支持函数编号 ${code}。`);
  let total = 0;
  for (const argument of node.arguments.slice(1)) {
    if (argument.kind === 'range') {
      for (const address of expandRange(argument.start, argument.end)) {
        if (resolve.isSubtotalReference?.(address, argument.sheet)) continue;
        const value = resolve(address, argument.sheet);
        if (value !== BLANK_CELL) total += numericValues([value]).reduce((sum, item) => sum + item, 0);
      }
      continue;
    }
    if (argument.kind === 'reference' && resolve.isSubtotalReference?.(argument.address, argument.sheet)) continue;
    total += numericValues([evaluateNode(argument, resolve)]).reduce((sum, item) => sum + item, 0);
  }
  return total;
}

function resolveCellValue(cells: Record<string, CellData> | undefined, address: string, sheet: string): FormulaAtom {
  if (!cells) throw new Error(`工作表“${sheet}”不存在。`);
  const cell = cells[address];
  const value = cell?.value;
  if (value === undefined) return BLANK_CELL;
  // Excel 会区分真正的空白单元格与公式返回的空文本 ""。
  // COUNTIF 等条件函数会把后者作为文本值参与条件判断。
  if (value === '' && !cell?.formula) return BLANK_CELL;
  if (typeof value === 'string' && value.startsWith('#')) {
    const message = `${formatQualifiedAddress(sheet, address)} 包含公式错误。`;
    if (value.trim().toUpperCase() === '#N/A') throw new FormulaEvaluationError('#N/A', message);
    throw new Error(message);
  }
  return value;
}

function numericValues(values: FormulaValue[]) {
  return values.flatMap((value) => Array.isArray(value) ? value : [value]).flatMap((value) => {
    if (value === BLANK_CELL) return [];
    if (typeof value === 'number') return Number.isFinite(value) ? [value] : [];
    if (typeof value === 'boolean') return [value ? 1 : 0];
    if (typeof value !== 'string') return [];
    if (value.trim() === '') return [];
    const number = Number(value);
    return Number.isFinite(number) ? [number] : [];
  });
}

function irrCashFlows(value: FormulaValue) {
  return (Array.isArray(value) ? value : [value]).flatMap((item) => {
    if (typeof item !== 'number') return [];
    if (!Number.isFinite(item)) throw new Error('IRR 的现金流必须是有限数值。');
    return [item];
  });
}

function asNumericVector(value: FormulaValue) {
  return (Array.isArray(value) ? value : [value]).map((item) => item === BLANK_CELL ? 0 : asNumber(item as FormulaScalar));
}

function asNumber(value: FormulaValue) {
  const scalar = asScalar(value);
  if (scalar === BLANK_CELL || typeof scalar === 'symbol') return 0;
  if (typeof scalar === 'number') return finiteResult(scalar);
  if (typeof scalar === 'boolean') return scalar ? 1 : 0;
  if (scalar.trim() === '') return 0;
  const number = Number(scalar);
  if (!Number.isFinite(number)) throw new Error(`“${scalar}”不能转换为数值。`);
  return number;
}

function asScalar(value: FormulaValue) {
  if (Array.isArray(value)) {
    const implicitValue = evaluationContextAddress ? implicitIntersection(value, evaluationContextAddress) : undefined;
    if (implicitValue !== undefined) return implicitValue;
    throw new Error('区域只能作为函数参数使用。');
  }
  return value;
}

function asFormulaScalar(value: FormulaValue): FormulaScalar {
  const scalar = asScalar(value);
  return scalar === BLANK_CELL ? '' : scalar;
}

function textValue(value: FormulaValue): string {
  return formatAtomAsText(asScalar(value));
}

function formatAtomAsText(value: FormulaAtom): string {
  if (value === BLANK_CELL) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return String(value);
}

function evaluateLogicalFold(
  node: Extract<FormulaNode, { kind: 'call' }>,
  resolve: FormulaResolver,
  mode: 'and' | 'or',
): boolean {
  requireArgumentCount(node, 1, 255);
  let sawLogical = false;
  let result = mode === 'and';
  for (const argument of node.arguments) {
    const value = evaluateNode(argument, resolve);
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'boolean') {
          sawLogical = true;
          result = mode === 'and' ? result && item : result || item;
        } else if (typeof item === 'number') {
          finiteResult(item);
          sawLogical = true;
          result = mode === 'and' ? result && item !== 0 : result || item !== 0;
        }
      }
      continue;
    }
    sawLogical = true;
    const truth = isTruthy(value);
    result = mode === 'and' ? result && truth : result || truth;
  }
  if (!sawLogical) throw new FormulaEvaluationError('#VALUE!', `${node.name} 没有可计算的逻辑值。`);
  return result;
}

function asVector(value: FormulaValue): FormulaAtom[] {
  return Array.isArray(value) ? value : [value];
}

function broadcastValues(
  values: FormulaValue[],
  operation: (items: FormulaAtom[]) => FormulaAtom,
): FormulaValue {
  const arrays = values.filter(Array.isArray) as FormulaArray[];
  const length = arrays.reduce((maximum, value) => Math.max(maximum, value.length), 1);
  if (arrays.some((value) => value.length !== length)) throw new Error('数组公式的各区域必须具有相同大小。');
  const result = Array.from({ length }, (_, index) => operation(values.map((value) =>
    Array.isArray(value) ? value[index] : value)));
  if (length === 1 && !arrays.length) return result[0];
  const metadata = arrays.map((value) => value.__formulaArray).find(Boolean);
  return createFormulaArray(result, metadata ?? { rows: 1, columns: length, startRow: 1, startColumn: 1 });
}

function createFormulaArray(values: FormulaAtom[], metadata: {
  rows: number;
  columns: number;
  startRow: number;
  startColumn: number;
}): FormulaArray {
  Object.defineProperty(values, '__formulaArray', { value: metadata, enumerable: false, configurable: true });
  return values as FormulaArray;
}

function implicitIntersection(value: FormulaArray, address: string): FormulaAtom | undefined {
  const metadata = value.__formulaArray;
  if (!metadata) return value.length === 1 ? value[0] : undefined;
  if (value.length === 1) return value[0];
  const target = addressParts(address);
  const rowOffset = target.row - metadata.startRow;
  const columnOffset = target.column - metadata.startColumn;
  if (metadata.rows === 1 && columnOffset >= 0 && columnOffset < metadata.columns) return value[columnOffset];
  if (metadata.columns === 1 && rowOffset >= 0 && rowOffset < metadata.rows) return value[rowOffset];
  if (metadata.rows > 1 && metadata.columns > 1
    && rowOffset >= 0 && rowOffset < metadata.rows
    && columnOffset >= 0 && columnOffset < metadata.columns) {
    return value[rowOffset * metadata.columns + columnOffset];
  }
  return undefined;
}

function maxaValues(argumentsList: FormulaNode[], values: FormulaValue[]): number[] {
  return values.flatMap((value, index) => {
    const argument = argumentsList[index];
    const referenceArgument = argument?.kind === 'reference' || argument?.kind === 'range' || argument?.kind === 'dynamic-range';
    return asVector(value).flatMap(item => {
      if (item === BLANK_CELL) return [];
      if (typeof item === 'string' && (referenceArgument || Array.isArray(value))) return [0];
      return [asNumber(item)];
    });
  });
}

function isFormulaErrorValue(value: FormulaAtom): boolean {
  return typeof value === 'number' && !Number.isFinite(value);
}

function hasFormulaError(value: FormulaValue): boolean {
  return Array.isArray(value) ? value.some(isFormulaErrorValue) : isFormulaErrorValue(value);
}

function rangeShape(node: FormulaNode): { rows: number; columns: number } | undefined {
  if (node.kind === 'reference') return { rows: 1, columns: 1 };
  if (node.kind !== 'range') return undefined;
  const start = addressParts(node.start);
  const end = addressParts(node.end);
  return {
    rows: Math.abs(end.row - start.row) + 1,
    columns: Math.abs(end.column - start.column) + 1,
  };
}

function matchesCountIf(candidate: FormulaAtom, criteria: FormulaScalar): boolean {
  if (criteria === '' || criteria === '=' || criteria === '<>') {
    const empty = candidate === BLANK_CELL || candidate === '';
    return criteria === '<>' ? !empty : empty;
  }
  if (candidate === BLANK_CELL) return false;
  if (candidate === '' && (typeof criteria === 'number' || typeof criteria === 'boolean')) return false;
  if (typeof criteria !== 'string') return compareValues(candidate, criteria) === 0;
  const parsed = /^(<=|>=|<>|=|<|>)(.*)$/.exec(criteria);
  if (!parsed) return candidate !== '' && compareValues(candidate, criteria) === 0;
  const operand = parsed[2] === '' ? '' : Number.isFinite(Number(parsed[2])) ? Number(parsed[2]) : parsed[2];
  if (candidate === '' && typeof operand === 'number') return parsed[1] === '<>';
  // COUNTIF 的关系条件只在相同数据域内比较：数值条件忽略文本，
  // 文本条件忽略数值。公式返回的 "" 仍是文本，真正空白已在上方排除。
  if (['<', '>', '<=', '>='].includes(parsed[1]) && typeof candidate !== typeof operand) return false;
  const comparison = compareValues(candidate, operand);
  if (parsed[1] === '<=') return comparison <= 0;
  if (parsed[1] === '>=') return comparison >= 0;
  if (parsed[1] === '<>') return comparison !== 0;
  if (parsed[1] === '<') return comparison < 0;
  if (parsed[1] === '>') return comparison > 0;
  return comparison === 0;
}

function calculateIrr(cashFlows: number[], guess: number): number {
  if (!cashFlows.every(Number.isFinite)) throw new Error('IRR 的现金流必须是有限数值。');
  if (!Number.isFinite(guess)) throw new Error('IRR 的 guess 必须是有限数值。');
  if (guess <= -1) throw new Error('IRR 的 guess 必须大于 -1。');
  if (cashFlows.length < 2 || !cashFlows.some((value) => value < 0) || !cashFlows.some((value) => value > 0)) {
    throw new Error('IRR 需要至少一个正现金流和一个负现金流。');
  }
  const npv = (rate: number) => cashFlows.reduce((total, cashFlow, index) => total + cashFlow / (1 + rate) ** index, 0);
  const derivative = (rate: number) => cashFlows.slice(1)
    .reduce((total, cashFlow, index) => total - (index + 1) * cashFlow / (1 + rate) ** (index + 2), 0);
  let rate = guess;
  for (let iteration = 0; iteration < 60; iteration++) {
    const value = npv(rate);
    if (Math.abs(value) <= 1e-10) return finiteResult(rate);
    const slope = derivative(rate);
    if (!Number.isFinite(slope) || Math.abs(slope) < 1e-14) break;
    const next = rate - value / slope;
    if (!Number.isFinite(next) || next <= -1) break;
    if (Math.abs(next - rate) <= 1e-12) return finiteResult(next);
    rate = next;
  }
  // 端点同号并不代表没有 IRR：现金流符号多次变化时，合法域内可能有多个根。
  // 在 x = 1 + rate > 0 的对数网格中寻找局部变号区间，再按 guess 选择最近根。
  const minimumX = 1e-12;
  const maximumX = 1e12;
  const sampleCount = 512;
  const sampleX = Array.from({ length: sampleCount + 1 }, (_, index) => (
    Math.exp(Math.log(minimumX) + (Math.log(maximumX) - Math.log(minimumX)) * index / sampleCount)
  ));
  const guessX = 1 + guess;
  if (guessX >= minimumX && guessX <= maximumX) sampleX.push(guessX);
  sampleX.sort((left, right) => left - right);

  const roots: number[] = [];
  const solveBracket = (leftX: number, rightX: number, leftValue: number, rightValue: number) => {
    if (leftValue === 0) return leftX - 1;
    if (rightValue === 0) return rightX - 1;
    if (Math.sign(leftValue) === Math.sign(rightValue)) return undefined;
    let lowerX = leftX;
    let upperX = rightX;
    let lowerValue = leftValue;
    for (let iteration = 0; iteration < 200; iteration++) {
      const middleX = (lowerX + upperX) / 2;
      const middleValue = npv(middleX - 1);
      if (!Number.isFinite(middleValue)) return undefined;
      if (Math.abs(middleValue) <= 1e-10 || upperX - lowerX <= 1e-12) return middleX - 1;
      if (Math.sign(middleValue) === Math.sign(lowerValue)) {
        lowerX = middleX;
        lowerValue = middleValue;
      } else {
        upperX = middleX;
      }
    }
    return undefined;
  };

  let previousX: number | undefined;
  let previousValue: number | undefined;
  for (const currentX of sampleX) {
    if (currentX === previousX) continue;
    const currentValue = npv(currentX - 1);
    if (!Number.isFinite(currentValue)) {
      previousX = undefined;
      previousValue = undefined;
      continue;
    }
    if (previousX !== undefined && previousValue !== undefined) {
      const root = solveBracket(previousX, currentX, previousValue, currentValue);
      if (root !== undefined && Number.isFinite(root) && root > -1) roots.push(root);
    }
    previousX = currentX;
    previousValue = currentValue;
  }
  if (roots.length) return finiteResult(roots.reduce((nearest, root) => (
    Math.abs(root - guess) < Math.abs(nearest - guess) ? root : nearest
  )));
  throw new Error('IRR 无法收敛。');
}

function outputValue(value: FormulaAtom): CellData['value'] {
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('公式结果不是有限数值。');
  if (value === BLANK_CELL) return 0;
  // Preserve native boolean values at runtime while keeping CellData['value']
  // compatible with out-of-slice ForecastBindingCellLike callers.
  return value as CellData['value'];
}

function expandFormulaReference(reference: string): string[] {
  const parts = reference.split(':');
  if (parts.length > 2) throw new Error('数组公式目标区域无效。');
  const start = normalizeCellAddress(parts[0]);
  const end = normalizeCellAddress(parts[1] ?? parts[0]);
  if (!start || !end) throw new Error('数组公式目标区域无效。');
  return expandRange(start, end);
}

function isTruthy(value: FormulaValue) {
  const scalar = asScalar(value);
  if (scalar === BLANK_CELL) return false;
  if (typeof scalar === 'boolean') return scalar;
  if (typeof scalar === 'number') return scalar !== 0;
  return scalar.trim() !== '' && scalar.toUpperCase() !== 'FALSE' && scalar !== '假';
}

function isAsciiText(value: string) {
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) > 0x7f) return false;
  }
  return true;
}

function compareValues(left: FormulaAtom, right: FormulaAtom) {
  if (typeof left === 'number' && typeof right === 'number') {
    return left === right ? 0 : left < right ? -1 : 1;
  }
  const normalizedLeft = left === BLANK_CELL ? 0 : left;
  const normalizedRight = right === BLANK_CELL ? 0 : right;
  if (typeof normalizedLeft === 'number' && typeof normalizedRight === 'number') {
    return normalizedLeft === normalizedRight ? 0 : normalizedLeft < normalizedRight ? -1 : 1;
  }
  const leftNumber = typeof normalizedLeft === 'boolean' ? Number(normalizedLeft) : Number(normalizedLeft);
  const rightNumber = typeof normalizedRight === 'boolean' ? Number(normalizedRight) : Number(normalizedRight);
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) return leftNumber === rightNumber ? 0 : leftNumber < rightNumber ? -1 : 1;
  const leftRaw = String(normalizedLeft);
  const rightRaw = String(normalizedRight);
  const leftText = isAsciiText(leftRaw) ? leftRaw.toLowerCase() : leftRaw.toLocaleLowerCase('zh-CN');
  const rightText = isAsciiText(rightRaw) ? rightRaw.toLowerCase() : rightRaw.toLocaleLowerCase('zh-CN');
  return leftText === rightText ? 0 : leftText < rightText ? -1 : 1;
}

function unaryMath(node: Extract<FormulaNode, { kind: 'call' }>, values: FormulaValue[], operation: (value: number) => number) {
  requireArgumentCount(node, 1, 1);
  return finiteResult(operation(asNumber(values[0])));
}

function requireArgumentCount(node: Extract<FormulaNode, { kind: 'call' }>, minimum: number, maximum: number) {
  if (node.arguments.length < minimum || node.arguments.length > maximum) {
    throw new Error(`${node.name} 需要 ${minimum === maximum ? minimum : `${minimum} 至 ${maximum}`} 个参数。`);
  }
}

function finiteResult(value: number) {
  if (!Number.isFinite(value)) throw new Error('公式结果不是有限数值。');
  return value;
}

function roundAwayFromZero(value: number, digits: number) {
  assertRoundingDigits(digits, 'ROUND');
  const factor = 10 ** digits;
  const scaled = finiteResult(Math.abs(value) * factor);
  const tolerance = Number.EPSILON * Math.max(1, scaled);
  return finiteResult(Math.sign(value) * Math.round(scaled + tolerance) / factor);
}

function roundUpAwayFromZero(value: number, digits: number) {
  assertRoundingDigits(digits, 'ROUNDUP');
  const factor = 10 ** digits;
  const scaled = finiteResult(Math.abs(value) * factor);
  const tolerance = Number.EPSILON * Math.max(1, scaled);
  return finiteResult(Math.sign(value) * Math.ceil(Math.max(0, scaled - tolerance)) / factor);
}

function assertRoundingDigits(digits: number, functionName: string) {
  if (!Number.isSafeInteger(digits) || digits < -308 || digits > 308) {
    throw new Error(`${functionName} 的小数位必须是 -308 至 308 之间的整数。`);
  }
}

function excelDateParts(value: number): { year: number; month: number } {
  const serial = Math.floor(value);
  if (serial < 0 || serial > 2_958_465) throw new Error('Excel 日期序列号超出支持范围。');
  if (serial === 60) return { year: 1900, month: 2 };
  const daysAfterJanuaryFirst = serial - 1 - (serial > 60 ? 1 : 0);
  const date = new Date(Date.UTC(1900, 0, 1 + daysAfterJanuaryFirst));
  if (Number.isNaN(date.valueOf())) throw new Error('Excel 日期序列号无效。');
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

function formatExcelText(value: FormulaScalar, format: string): string {
  if (typeof value === 'string') {
    if (!value.trim() || !Number.isFinite(Number(value))) return value;
    value = Number(value);
  }
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  const normalized = format.trim();
  if (normalized === '' || normalized.toLowerCase() === 'general') return String(value);
  if (/^0(?:\.0+)?$/.test(normalized)) {
    const decimals = normalized.includes('.') ? normalized.length - normalized.indexOf('.') - 1 : 0;
    return roundAwayFromZero(value, decimals).toFixed(decimals);
  }
  if (/^0(?:\.0+)?%$/.test(normalized)) {
    const decimalPoint = normalized.indexOf('.');
    const decimals = decimalPoint < 0 ? 0 : normalized.indexOf('%') - decimalPoint - 1;
    return `${roundAwayFromZero(value * 100, decimals).toFixed(decimals)}%`;
  }
  throw new Error(`TEXT 暂不支持格式“${format}”。`);
}

function standardNormalCdf(value: number): number {
  if (value === Number.POSITIVE_INFINITY) return 1;
  if (value === Number.NEGATIVE_INFINITY) return 0;
  return Math.min(1, Math.max(0, 0.5 * complementaryErrorFunction(-value / Math.SQRT2)));
}

function complementaryErrorFunction(value: number): number {
  const erfNumerator = [
    9.604973739870516, 90.02601972038427, 2232.005345946843,
    7003.325141128051, 55592.30130103949,
  ];
  const erfDenominator = [
    33.56171416475031, 521.3579497801527, 4594.323829709801,
    22629.000061389095, 49267.39426086359,
  ];
  const erfcNumerator = [
    2.461969814735305e-10, 0.5641895648310689, 7.463210564422699,
    48.63719709856814, 196.5208329560771, 526.4451949954773,
    934.5285271719576, 1027.5518868951572, 557.5353353693994,
  ];
  const erfcDenominator = [
    13.228195115474499, 86.70721408859897, 354.9377788878199,
    975.7085017432055, 1823.9091668790973, 2246.3376081871097,
    1656.6630919416134, 557.5353408177277,
  ];
  const absolute = Math.abs(value);
  if (absolute < 1) {
    const squared = value * value;
    return 1 - value * polynomial(squared, erfNumerator) / polynomialWithLeadingOne(squared, erfDenominator);
  }
  if (absolute > 37) return value < 0 ? 2 : 0;
  const tail = Math.exp(-absolute * absolute)
    * polynomial(absolute, erfcNumerator) / polynomialWithLeadingOne(absolute, erfcDenominator);
  return value < 0 ? 2 - tail : tail;
}

function polynomial(value: number, coefficients: number[]): number {
  return coefficients.slice(1).reduce((result, coefficient) => result * value + coefficient, coefficients[0]);
}

function polynomialWithLeadingOne(value: number, coefficients: number[]): number {
  let result = value + coefficients[0];
  for (let index = 1; index < coefficients.length; index++) result = result * value + coefficients[index];
  return result;
}

// Peter J. Acklam's rational approximation, followed by one Halley refinement.
function inverseStandardNormal(probability: number): number {
  if (!(probability > 0 && probability < 1)) throw new Error('NORMSINV 的概率必须大于 0 且小于 1。');
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lower = 0.02425;
  const upper = 1 - lower;
  let result: number;
  if (probability < lower) {
    const q = Math.sqrt(-2 * Math.log(probability));
    result = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5])
      / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (probability > upper) {
    const q = Math.sqrt(-2 * Math.log(1 - probability));
    result = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5])
      / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else {
    const q = probability - 0.5;
    const r = q * q;
    result = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q
      / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const error = standardNormalCdf(result) - probability;
  const density = Math.exp(-0.5 * result ** 2) / Math.sqrt(2 * Math.PI);
  return finiteResult(result - error / (density + result * error / 2));
}

const RANGE_EXPANSION_CACHE = new Map<string, string[]>();
const MAX_RANGE_CACHE_ENTRIES = 8_192;

function expandRange(start: string, end: string) {
  const cacheKey = `${start}:${end}`;
  const cached = RANGE_EXPANSION_CACHE.get(cacheKey);
  if (cached) return cached;
  const startParts = addressParts(start);
  const endParts = addressParts(end);
  const minimumColumn = Math.min(startParts.column, endParts.column);
  const maximumColumn = Math.max(startParts.column, endParts.column);
  const minimumRow = Math.min(startParts.row, endParts.row);
  const maximumRow = Math.max(startParts.row, endParts.row);
  const count = (maximumColumn - minimumColumn + 1) * (maximumRow - minimumRow + 1);
  if (count > MAX_RANGE_CELLS) throw new FormulaSyntaxError(`公式区域最多包含 ${MAX_RANGE_CELLS.toLocaleString('zh-CN')} 个单元格。`);
  const addresses: string[] = [];
  for (let row = minimumRow; row <= maximumRow; row++) {
    for (let column = minimumColumn; column <= maximumColumn; column++) addresses.push(`${numberToColumn(column)}${row}`);
  }
  if (RANGE_EXPANSION_CACHE.size >= MAX_RANGE_CACHE_ENTRIES) RANGE_EXPANSION_CACHE.clear();
  RANGE_EXPANSION_CACHE.set(cacheKey, addresses);
  return addresses;
}

function addressParts(address: string) {
  const normalized = normalizeCellAddress(address);
  if (!normalized) throw new FormulaSyntaxError(`单元格地址 ${address} 无效。`);
  const match = /^([A-Z]+)(\d+)$/.exec(normalized)!;
  return { column: columnToNumber(match[1]), row: Number(match[2]) };
}

function columnToNumber(column: string) {
  return [...column.toUpperCase()].reduce((value, character) => value * 26 + character.charCodeAt(0) - 64, 0);
}

function numberToColumn(value: number) {
  let column = '';
  let current = value;
  while (current > 0) {
    current--;
    column = String.fromCharCode(65 + current % 26) + column;
    current = Math.floor(current / 26);
  }
  return column;
}

function dependencyKey(sheet: string | undefined, address: string, currentSheet?: string) {
  if (currentSheet) return createCellKey(sheet ?? currentSheet, address);
  return sheet ? formatQualifiedAddress(sheet, address) : address;
}

function createCellKey(sheet: string, address: string) {
  return `${sheet}\u0000${address}`;
}

function splitCellKey(key: string) {
  const separator = key.indexOf('\u0000');
  return { sheet: key.slice(0, separator), address: key.slice(separator + 1) };
}

function formatCellKey(key: string) {
  const { sheet, address } = splitCellKey(key);
  return formatQualifiedAddress(sheet, address);
}

function formatQualifiedAddress(sheet: string, address: string) {
  return `'${sheet.replace(/'/g, "''")}'!${address}`;
}
