import { Component, type ErrorInfo, type ReactNode } from 'react';

type GridRendererBoundaryProps = {
  children: ReactNode;
  resetKey: string;
};

type GridRendererBoundaryState = {
  failed: boolean;
};

export default class GridRendererBoundary extends Component<GridRendererBoundaryProps, GridRendererBoundaryState> {
  state: GridRendererBoundaryState = { failed: false };

  static getDerivedStateFromError(): GridRendererBoundaryState {
    return { failed: true };
  }

  componentDidUpdate(previousProps: GridRendererBoundaryProps) {
    if (this.state.failed && previousProps.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Univer OSS 工作表渲染器加载失败。', error, info.componentStack);
  }

  render() {
    return this.state.failed ? (
      <div className="grid-renderer-error" data-grid-renderer-error="univer" role="alert">
        <strong>工作表加载失败</strong>
        <span>Univer 工作表渲染器未能初始化，请刷新页面后重试。</span>
      </div>
    ) : this.props.children;
  }
}
