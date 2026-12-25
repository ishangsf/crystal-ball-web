import type { ModelObject, WorkbookModel } from '../types';

export type ProjectState = {
  projects: WorkbookModel[];
  selectedProjectId: string | null;
  error: string | null;
};

export type ProjectAction =
  | { type: 'restore-state'; state: ProjectState }
  | { type: 'select-project'; projectId: string }
  | { type: 'select-sheet'; sheet: string }
  | { type: 'upsert-sheet'; sheet: string; select?: boolean }
  | { type: 'upsert-project'; project: WorkbookModel; select?: boolean }
  | { type: 'upsert-object'; object: ModelObject }
  | { type: 'add-object'; object: ModelObject }
  | { type: 'update-object'; objectId: string; changes: Partial<Omit<ModelObject, 'id'>> }
  | { type: 'delete-object'; objectId: string }
  | { type: 'clear-error' };

const fail = (state: ProjectState, error: string): ProjectState => ({ ...state, error });

const selectedProjectIndex = (state: ProjectState) =>
  state.projects.findIndex((project) => project.id === state.selectedProjectId);

const updateSelectedProject = (
  state: ProjectState,
  update: (project: WorkbookModel) => WorkbookModel,
): ProjectState => {
  const index = selectedProjectIndex(state);
  if (index < 0) return fail(state, '请先选择项目。');
  return {
    ...state,
    projects: state.projects.map((project, projectIndex) => projectIndex === index ? update(project) : project),
    error: null,
  };
};

const validateObject = (project: WorkbookModel, object: ModelObject, currentId?: string) => {
  if (!object.id.trim()) return '模型对象标识不能为空。';
  if (!object.name.trim()) return '模型对象名称不能为空。';
  if (!object.address.trim()) return '模型对象单元格地址不能为空。';
  if (!project.sheets.includes(object.sheet)) return `工作表“${object.sheet}”不属于当前项目。`;
  if (project.objects.some((candidate) => candidate.id === object.id && candidate.id !== currentId)) {
    return `模型对象标识“${object.id}”已存在。`;
  }
  return null;
};

export function createProjectState(projects: WorkbookModel[], selectedProjectId?: string): ProjectState {
  const copiedProjects = projects.map((project) => ({ ...project, objects: [...project.objects] }));
  const requestedProject = selectedProjectId
    ? copiedProjects.find((project) => project.id === selectedProjectId)
    : copiedProjects[0];
  return {
    projects: copiedProjects,
    selectedProjectId: requestedProject?.id ?? null,
    error: selectedProjectId && !requestedProject ? `找不到项目“${selectedProjectId}”。` : null,
  };
}

export function getSelectedProject(state: ProjectState): WorkbookModel | null {
  return state.projects.find((project) => project.id === state.selectedProjectId) ?? null;
}

export function selectProject(state: ProjectState, projectId: string): ProjectState {
  if (!state.projects.some((project) => project.id === projectId)) {
    return fail(state, `找不到项目“${projectId}”。`);
  }
  return { ...state, selectedProjectId: projectId, error: null };
}

export function selectWorksheet(state: ProjectState, sheet: string): ProjectState {
  const project = getSelectedProject(state);
  if (!project) return fail(state, '请先选择项目。');
  if (!project.sheets.includes(sheet)) return fail(state, `工作表“${sheet}”不属于当前项目。`);
  return updateSelectedProject(state, (current) => ({ ...current, activeSheet: sheet }));
}

export function upsertWorksheet(state: ProjectState, sheet: string, select = true): ProjectState {
  const trimmed = sheet.trim();
  if (!trimmed) return fail(state, '工作表名称不能为空。');
  const project = getSelectedProject(state);
  if (!project) return fail(state, '请先选择项目。');
  return updateSelectedProject(state, (current) => ({
    ...current,
    sheets: current.sheets.includes(trimmed) ? current.sheets : [...current.sheets, trimmed],
    activeSheet: select ? trimmed : current.activeSheet,
  }));
}

export function upsertProject(state: ProjectState, project: WorkbookModel, select = false): ProjectState {
  if (!project.id.trim()) return fail(state, '项目标识不能为空。');
  if (!project.name.trim()) return fail(state, '项目名称不能为空。');
  if (!project.sheets.length || !project.sheets.includes(project.activeSheet)) {
    return fail(state, '项目必须包含有效的当前工作表。');
  }
  const stored = { ...project, objects: [...project.objects] };
  const exists = state.projects.some((candidate) => candidate.id === project.id);
  return {
    projects: exists
      ? state.projects.map((candidate) => candidate.id === project.id ? stored : candidate)
      : [...state.projects, stored],
    selectedProjectId: select ? project.id : state.selectedProjectId,
    error: null,
  };
}

export function addModelObject(state: ProjectState, object: ModelObject): ProjectState {
  const project = getSelectedProject(state);
  if (!project) return fail(state, '请先选择项目。');
  const error = validateObject(project, object);
  if (error) return fail(state, error);
  return updateSelectedProject(state, (current) => ({ ...current, objects: [...current.objects, { ...object }] }));
}

export function upsertModelObject(state: ProjectState, object: ModelObject): ProjectState {
  const project = getSelectedProject(state);
  if (!project) return fail(state, '请先选择项目。');
  const existing = project.objects.find((candidate) => candidate.id === object.id);
  const error = validateObject(project, object, existing?.id);
  if (error) return fail(state, error);
  return updateSelectedProject(state, (current) => ({
    ...current,
    objects: existing
      ? current.objects.map((candidate) => candidate.id === object.id ? { ...object } : candidate)
      : [...current.objects, { ...object }],
  }));
}

export function updateModelObject(
  state: ProjectState,
  objectId: string,
  changes: Partial<Omit<ModelObject, 'id'>>,
): ProjectState {
  const project = getSelectedProject(state);
  if (!project) return fail(state, '请先选择项目。');
  const currentObject = project.objects.find((object) => object.id === objectId);
  if (!currentObject) return fail(state, `找不到模型对象“${objectId}”。`);
  const nextObject: ModelObject = { ...currentObject, ...changes, id: currentObject.id };
  const error = validateObject(project, nextObject, currentObject.id);
  if (error) return fail(state, error);
  return updateSelectedProject(state, (current) => ({
    ...current,
    objects: current.objects.map((object) => object.id === objectId ? nextObject : object),
  }));
}

export function deleteModelObject(state: ProjectState, objectId: string): ProjectState {
  const project = getSelectedProject(state);
  if (!project) return fail(state, '请先选择项目。');
  if (!project.objects.some((object) => object.id === objectId)) {
    return fail(state, `找不到模型对象“${objectId}”。`);
  }
  return updateSelectedProject(state, (current) => ({
    ...current,
    objects: current.objects.filter((object) => object.id !== objectId),
  }));
}

export function projectStateReducer(state: ProjectState, action: ProjectAction): ProjectState {
  if (action.type === 'restore-state') return action.state;
  switch (action.type) {
    case 'select-project': return selectProject(state, action.projectId);
    case 'select-sheet': return selectWorksheet(state, action.sheet);
    case 'upsert-sheet': return upsertWorksheet(state, action.sheet, action.select);
    case 'upsert-project': return upsertProject(state, action.project, action.select);
    case 'upsert-object': return upsertModelObject(state, action.object);
    case 'add-object': return addModelObject(state, action.object);
    case 'update-object': return updateModelObject(state, action.objectId, action.changes);
    case 'delete-object': return deleteModelObject(state, action.objectId);
    case 'clear-error': return { ...state, error: null };
  }
}
