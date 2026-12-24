// frontend/src/hooks/useTimelineRangeDrag.ts
import { useCallback, useEffect, useState } from 'react';
import type React from 'react';
import { MAX_MINUTES, PAGE_MINUTES, STEP_MIN } from '../constants/record';

// fluid/med-segment：改已有区间端点；fluid-move/med-move：整体平移；create-*：行内拖出新区间
export type RangeDragKind =
  | 'fluid'
  | 'med-segment'
  | 'fluid-move'
  | 'med-move'
  | 'create-med'
  | 'create-fluid';
export type RangeDragEdge = 'start' | 'end' | 'move';

// 新建区间时定位到哪一行：med 用药行 / infusion 输液行 / transfusion 输血行；laneIndex 为行序号
export interface CreateLaneTarget {
  source: 'med' | 'infusion' | 'transfusion';
  laneIndex: number;
  drugName: string; // 该行预印药名（创建记录的 name）
}

// 拖拽时该段可占用的范围：左侧最近段的末尾 ~ 右侧最近段的起点。
// 由外层按同泳道其他段算出，保证拖动已有段时不会挤动相邻段。
export interface RangeBounds {
  minStart: number;
  maxEnd: number;
}

export interface ActiveRangeDrag {
  kind: RangeDragKind;
  itemId: string;
  segIndex?: number; // 仅 kind === 'med-segment' / 'med-move' 时使用
  edge: RangeDragEdge;
  pointerId: number;
  // 按下时的屏幕坐标：用「实际像素位移」判断是轻点还是拖拽，
  // 不受分钟吸附影响（轻点时 1px 抖动会被 minuteFromClientX 吸附成不同的分钟，
  // 若用分钟值是否变化来判断，会把轻点误判成拖拽，导致点线段不跳转）。
  originClientX: number;
  originClientY: number;
  originStartMin: number;
  originEndMin: number;
  previewStartMin: number;
  previewEndMin: number;
  anchorMin?: number; // move / create 按下时的分钟基准
  createTarget?: CreateLaneTarget; // 仅 create-* 使用
  bounds?: RangeBounds; // 仅拖动已有段时传入，限制在相邻段之间的空隙
}

export interface UseTimelineRangeDragOptions {
  svgRef: React.RefObject<SVGSVGElement | null>;
  viewBoxW: number;
  gridX: number;
  gridW: number;
  windowStartMin: number;
  pageMinutes?: number;
  maxMinutes?: number;
  defaultStep?: number;
  onCommitRange: (payload: {
    kind: RangeDragKind;
    itemId: string;
    segIndex?: number;
    startMin: number;
    endMin: number;
    createTarget?: CreateLaneTarget;
  }) => void;
  /** 拖拽过程中实时回调预览起止分钟，供录入面板同步显示开始/结束时间 */
  onPreviewRange?: (payload: {
    kind: RangeDragKind;
    itemId: string;
    segIndex?: number;
    startMin: number;
    endMin: number;
    createTarget?: CreateLaneTarget;
  }) => void;
  /**
   * 已有线段「轻点」（pointerdown 后无位移）：因 beginDrag 在 pointerdown 调用了
   * preventDefault，浏览器不会补发 click，onClick 跳转会失效。这里在 pointerup
   * 主动补发，等价于点线段跳转到录入面板。create-* 的单击由 onCommitRange 处理，不走这里。
   */
  onTapNoMove?: (payload: { kind: RangeDragKind; itemId: string; segIndex?: number }) => void;
}

export function useTimelineRangeDrag({
  svgRef,
  viewBoxW,
  gridX,
  gridW,
  windowStartMin,
  pageMinutes = PAGE_MINUTES,
  maxMinutes = MAX_MINUTES,
  defaultStep = STEP_MIN,
  onCommitRange,
  onPreviewRange,
  onTapNoMove,
}: UseTimelineRangeDragOptions) {
  const [dragState, setDragState] = useState<ActiveRangeDrag | null>(null);

  // 拖拽结束（pointerup / pointercancel）或组件卸载时恢复页面文本选择
  const isDragging = dragState !== null;
  useEffect(() => {
    if (!isDragging) return;
    document.body.classList.add('range-dragging');
    return () => {
      document.body.classList.remove('range-dragging');
    };
  }, [isDragging]);

  useEffect(
    () => () => {
      document.body.classList.remove('range-dragging');
    },
    []
  );

  const minuteFromClientX = useCallback(
    (clientX: number, fineStep: boolean): number => {
      const svgEl = svgRef.current;
      if (!svgEl) return windowStartMin;
      const rect = svgEl.getBoundingClientRect();
      if (!rect.width || !gridW) return windowStartMin;

      const svgX = ((clientX - rect.left) / rect.width) * viewBoxW;
      const step = fineStep ? 1 : defaultStep;
      const ratio = Math.max(0, Math.min(1, (svgX - gridX) / gridW));
      const rawMin = windowStartMin + ratio * pageMinutes;
      const snapped = Math.round(rawMin / step) * step;
      return Math.max(0, Math.min(maxMinutes, snapped));
    },
    [
      svgRef,
      viewBoxW,
      gridX,
      gridW,
      windowStartMin,
      pageMinutes,
      maxMinutes,
      defaultStep,
    ]
  );

  const beginDrag = useCallback(
    (
      e: React.PointerEvent<SVGGraphicsElement>,
      params: {
        kind: RangeDragKind;
        itemId: string;
        segIndex?: number;
        edge: RangeDragEdge;
        startMin: number;
        endMin: number;
        anchorMin?: number;
        createTarget?: CreateLaneTarget;
        bounds?: RangeBounds;
        originClientX?: number;
        originClientY?: number;
      }
    ) => {
      e.stopPropagation();
      e.preventDefault();
      // 原生文本选择由 mousedown 启动，仅取消 pointerdown 不够；
      // 拖拽期间全局禁用选中并清掉已有选区，避免拖出记录区时选中外面的文字
      window.getSelection()?.removeAllRanges();
      document.body.classList.add('range-dragging');
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 忽略不支持 pointerCapture 的环境
      }
      const anchor = params.anchorMin ?? params.startMin;
      setDragState({
        kind: params.kind,
        itemId: params.itemId,
        segIndex: params.segIndex,
        edge: params.edge,
        pointerId: e.pointerId,
        originClientX: params.originClientX ?? e.clientX,
        originClientY: params.originClientY ?? e.clientY,
        originStartMin: params.startMin,
        originEndMin: params.endMin,
        previewStartMin: params.startMin,
        previewEndMin: params.endMin,
        anchorMin: anchor,
        createTarget: params.createTarget,
        bounds: params.bounds,
      });
    },
    []
  );

  useEffect(() => {
    if (!dragState) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerId !== dragState.pointerId) return;
      const targetMin = minuteFromClientX(e.clientX, e.shiftKey);
      const minSpan = e.shiftKey ? 1 : defaultStep;

      // 相邻段划出的空隙：拖动已有段时被拖段自己停在这里，不去裁剪别的段
      const lower = dragState.bounds?.minStart ?? 0;
      const upper = dragState.bounds?.maxEnd ?? maxMinutes;
      let next: ActiveRangeDrag = dragState;
      if (dragState.edge === 'start') {
        const nextStart = Math.max(
          lower,
          Math.min(dragState.originEndMin - minSpan, targetMin)
        );
        next = { ...dragState, previewStartMin: nextStart };
      } else if (dragState.edge === 'end') {
        // create-* 允许从右往左拖：终点可以小于起点，提交时统一按 min/max 归一化。
        // 不能沿用已有段的「终点必须大于起点」约束，否则反向拖拽只会生成 1min 的极短段，
        // 看起来像空白行画不出线段。
        if (dragState.kind === 'create-med' || dragState.kind === 'create-fluid') {
          next = { ...dragState, previewEndMin: targetMin };
        } else {
          const nextEnd = Math.min(
            upper,
            Math.max(dragState.originStartMin + minSpan, targetMin)
          );
          next = { ...dragState, previewEndMin: nextEnd };
        }
      } else if (dragState.edge === 'move') {
        // move：整体平移，长度不变，起止都吸附到 defaultStep 并钳制在相邻段空隙内
        const span = dragState.originEndMin - dragState.originStartMin;
        const delta = targetMin - (dragState.anchorMin ?? dragState.originStartMin);
        const rawStart = dragState.originStartMin + delta;
        const snappedStart = Math.round(rawStart / defaultStep) * defaultStep;
        const nextStart = Math.max(lower, Math.min(upper - span, snappedStart));
        next = { ...dragState, previewStartMin: nextStart, previewEndMin: nextStart + span };
      }
      if (next === dragState) return;
      setDragState(next);
      // 实时把预览起止分钟抛给外层，录入面板同步刷新，拖动过程中数据不再停滞
      onPreviewRange?.({
        kind: next.kind,
        itemId: next.itemId,
        segIndex: next.segIndex,
        startMin: Math.min(next.previewStartMin, next.previewEndMin),
        endMin: Math.max(next.previewStartMin, next.previewEndMin),
        createTarget: next.createTarget,
      });
    };

    const handlePointerUpOrCancel = (e: PointerEvent) => {
      if (e.pointerId !== dragState.pointerId) return;
      const isCreate = dragState.kind === 'create-med' || dragState.kind === 'create-fluid';
      // 用指针实际像素位移判断「轻点」：阈值 5px 内视为点击（容忍手抖/触摸误差）。
      // 不能再用分钟值是否变化判断——透明命中带会吸附到分钟，1px 抖动就会改变分钟值，
      // 把轻点误判成拖拽，导致已有线段点击后不跳转录入面板。
      const movedPx = Math.hypot(
        e.clientX - dragState.originClientX,
        e.clientY - dragState.originClientY
      );
      const isTap = movedPx <= 5;
      const changed =
        dragState.previewStartMin !== dragState.originStartMin ||
        dragState.previewEndMin !== dragState.originEndMin;
      // create 即使未拖动也提交（起止相同表示单击，由上层透传为录体征）
      // 已有段：轻点走 onTapNoMove 跳转；真正拖动（像素位移超阈值）才提交区间变更
      if (isCreate) {
        const start = Math.min(dragState.previewStartMin, dragState.previewEndMin);
        const end = Math.max(dragState.previewStartMin, dragState.previewEndMin);
        onCommitRange({
          kind: dragState.kind,
          itemId: dragState.itemId,
          segIndex: dragState.segIndex,
          startMin: start,
          endMin: end,
          createTarget: dragState.createTarget,
        });
      } else if (isTap && onTapNoMove) {
        // 已有段轻点（像素位移在阈值内）：pointerdown 的 preventDefault 抑制了 click，
        // 主动补一次点击回调，让线段能跳转到录入面板对应记录。
        onTapNoMove({
          kind: dragState.kind,
          itemId: dragState.itemId,
          segIndex: dragState.segIndex,
        });
      } else if (!isTap && changed) {
        // 已有段真正拖动（像素位移超阈值且分钟区间确有变化）：提交区间更新。
        const start = Math.min(dragState.previewStartMin, dragState.previewEndMin);
        const end = Math.max(dragState.previewStartMin, dragState.previewEndMin);
        onCommitRange({
          kind: dragState.kind,
          itemId: dragState.itemId,
          segIndex: dragState.segIndex,
          startMin: start,
          endMin: end,
        });
      }
      setDragState(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUpOrCancel);
    window.addEventListener('pointercancel', handlePointerUpOrCancel);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUpOrCancel);
      window.removeEventListener('pointercancel', handlePointerUpOrCancel);
    };
  }, [
    dragState,
    minuteFromClientX,
    defaultStep,
    maxMinutes,
    onCommitRange,
    onPreviewRange,
    onTapNoMove,
  ]);

  return {
    dragState,
    startRangeDrag: beginDrag,
  };
}
