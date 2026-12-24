// frontend/src/components/timeline/TimelineVitalLayer.tsx
// 曲线层：监测数值、图例、Y 轴刻度、机械通气、生命体征折线与符号描记。
// 渲染与坐标全部来自 utils/timelineGeometry；图例标记与已描记符号带点击/纵向拖动回调，交互状态由父层持有。
// 必须渲染在网格层之后、事件层之前，保证曲线压在网格线上、事件标记压在曲线之上。

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { STEP_MIN } from '../../constants/record';
import {
  AIRWAY_Y,
  AXIS_R_X,
  BIS_Y,
  BP_BOUNDARY_TICKS,
  BP_HIGH_TICKS,
  BP_MINOR_TICKS,
  BP_TICKS,
  ETCO2_Y,
  GRID_W,
  GRID_X,
  LABEL_FONT_FAMILY,
  LABEL_FONT_SIZE,
  LABEL_FONT_WEIGHT,
  LEGEND_LABEL_MAX_W,
  LEGEND_ROWS,
  LEGEND_ROW_H,
  LEGEND_SYMBOL_X,
  LEGEND_TOP_Y,
  LEFT_COL_W,
  MON_CHART_TOP_Y,
  MON_H,
  MON_Y,
  PEEP_Y,
  ROW_TEXT_DY,
  SPO2_Y,
  TEMP_Y,
  TIDAL_Y,
  isEventLegendKey,
  isVitalMarkerKey,
  type VitalMarkerKey,
  type VitalMarkerPlacement,
} from '../../constants/timelineLayout';
import {
  bpValueFromY,
  fitLabelProps,
  hasVal,
  minuteFromSvgX,
  respRateFromY,
  xFromMinute,
  yFromBpHr,
  yFromRespRate,
} from '../../utils/timelineGeometry';
import { type VitalPoint } from '../../utils/recordUtils';
import type { VentilationInterval } from '../../types/record';
import VitalSymbol from './VitalSymbol';

export interface TimelineVitalLayerProps {
  /** 已按当前页窗口过滤的体征点 */
  pageVitals: VitalPoint[];
  /** 机械通气区间（独立于生命体征采样点，只记录通气频率 f） */
  ventilations: VentilationInterval[];
  /** 自主呼吸标记的分钟列表（与机械通气互斥，用于拖动端点时钳制） */
  spontaneousMins?: number[];
  /** 本页时间窗口起点（分钟） */
  ws: number;
  /** 本页时间窗口终点（分钟） */
  we: number;
  numCols: number;
  /** 是否为当前可交互页 */
  isActivePage?: boolean;
  /** 点击图例中的体征或事件标记：选中为待放置画笔 */
  onLegendMarkerClick?: (key: string) => void;
  /** 当前选中的画笔（体征键或事件键） */
  activeLegendMarker?: string | null;
  /** 点击画布上已描记的体征符号：回填录入面板 */
  onVitalSymbolClick?: (payload: { kind: VitalMarkerKey; min: number; value: number }) => void;
  /** 拖动已描记符号：时间点锁定不变，仅沿纵向反推数值 */
  onMoveVitalSymbol?: (payload: {
    kind: VitalMarkerKey;
    fromMin: number;
    toMin: number;
    value: number;
  }) => void;
  /** 符号拖动提交后通知父层吞掉浏览器补发的 click */
  onSymbolDragCommit?: () => void;
  /** 拖动机械通气线两端调整区间起止（频率 f 不变） */
  onResizeVentRange?: (payload: {
    id: string;
    startMin: number;
    endMin: number;
  }) => boolean;
  /** 上下拖动机械通气线改变通气频率 f（区间起止不变） */
  onMoveVentFrequency?: (payload: { id: string; frequency: number }) => boolean;
  /** 删除机械通气区间（选中后按 Delete/Backspace；画布不显示删除按钮） */
  onDeleteVentRange?: (payload: { id: string }) => boolean;
  /** 机械通气线拖动提交后通知父层吞掉浏览器补发的 click */
  onVentResizeCommit?: () => void;
  /** 加速模式下尚未提交的落点：以半透明符号 + 青色圈临时画在画布上 */
  pendingPlacements?: VitalMarkerPlacement[];
}

type MovingSymbol = { kind: VitalMarkerKey; fromMin: number; toMin: number; value: number };
type SymbolDrag = {
  kind: VitalMarkerKey;
  fromMin: number;
  value: number;
  startClientY: number;
  moved: boolean;
};

export default function TimelineVitalLayer({
  pageVitals,
  ventilations,
  spontaneousMins,
  ws,
  we,
  numCols,
  isActivePage,
  onLegendMarkerClick,
  activeLegendMarker,
  onVitalSymbolClick,
  onMoveVitalSymbol,
  onSymbolDragCommit,
  onResizeVentRange,
  onMoveVentFrequency,
  onDeleteVentRange,
  onVentResizeCommit,
  pendingPlacements,
}: TimelineVitalLayerProps) {
  const xAt = (min: number) => xFromMinute(min, ws);
  const minAt = (svgX: number, step: number) => minuteFromSvgX(svgX, ws, step);
  // 待放置画笔时不抢符号交互，保证点击/拖拽画布一律用于落点。
  const canInteractSymbol =
    isActivePage && !!(onVitalSymbolClick || onMoveVitalSymbol) && !activeLegendMarker;
  const dragRef = useRef<SymbolDrag | null>(null);
  const movingRef = useRef<MovingSymbol | null>(null);
  const [moving, setMoving] = useState<MovingSymbol | null>(null);
  // 机械通气线选中态与端点拖拽态：点击 ~~~ 线选中后两端出现手柄，横向拖拽手柄拉长/缩短。
  const [selectedVent, setSelectedVent] = useState<{
    id: string;
    startMin: number;
    endMin: number;
    y: number;
    frequency: number;
  } | null>(null);
  const [ventResize, setVentResize] = useState<{
    pointerId: number;
    id: string;
    edge: 'start' | 'end';
    startMin: number;
    endMin: number;
    y: number;
    frequency: number;
    previewMin: number;
  } | null>(null);
  // 上下拖动机械通气线时的实时预览（频率 f 与对应高度，松手后提交）
  const [ventPreview, setVentPreview] = useState<{
    id: string;
    frequency: number;
    y: number;
  } | null>(null);
  const ventSvgRef = useRef<SVGSVGElement | null>(null);
  const canInteractVent = Boolean(isActivePage && !activeLegendMarker && onResizeVentRange);

  // 机械通气区间：只来自独立的 ventilations，按通气频率 f 对应呼吸次数刻度决定高度，
  // 与生命体征采样点完全解耦。
  const ventRuns = useMemo(
    () =>
      (ventilations || []).map((it) => ({
        id: it.id,
        startMin: it.startMin,
        endMin: it.endMin,
        frequency: it.frequency,
        y: yFromRespRate(it.frequency),
      })),
    [ventilations]
  );

  // 指针纵坐标 → 本层 SVG 纵坐标；拖动锁定当前时间点，只沿纵向改数值，横坐标不参与换算。
  const svgY = (e: ReactPointerEvent<SVGGElement>) => {
    const svg = e.currentTarget.ownerSVGElement;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    if (!rect.height || !vb.height) return null;
    return ((e.clientY - rect.top) / rect.height) * vb.height;
  };

  const beginSymbolDrag = (
    e: ReactPointerEvent<SVGGElement>,
    kind: VitalMarkerKey,
    min: number,
    value: number
  ) => {
    if (!canInteractSymbol) return;
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 合成指针事件（自动化验证）没有真实指针，忽略捕获失败。
    }
    dragRef.current = {
      kind,
      fromMin: min,
      value,
      startClientY: e.clientY,
      moved: false,
    };
  };

  const onSymbolPointerMove = (e: ReactPointerEvent<SVGGElement>) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    // 只认纵向位移：横向拖动不改变任何数据，避免误把时间挪走。
    if (!d.moved && Math.abs(e.clientY - d.startClientY) < 3) return;
    d.moved = true;
    const y = svgY(e);
    if (y === null) return;
    const next: MovingSymbol = {
      kind: d.kind,
      fromMin: d.fromMin,
      toMin: d.fromMin,
      value: bpValueFromY(y),
    };
    movingRef.current = next;
    setMoving(next);
  };

  const onSymbolPointerUp = (e: ReactPointerEvent<SVGGElement>) => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const m = movingRef.current;
    movingRef.current = null;
    setMoving(null);
    if (d.moved && m) {
      onMoveVitalSymbol?.({ kind: m.kind, fromMin: m.fromMin, toMin: m.toMin, value: m.value });
      onSymbolDragCommit?.();
    } else {
      onVitalSymbolClick?.({ kind: d.kind, min: d.fromMin, value: d.value });
    }
  };

  const onSymbolPointerCancel = () => {
    dragRef.current = null;
    movingRef.current = null;
    setMoving(null);
  };

  // 光标提示纵向拖动：时间是锁定的，只能上下调数值。
  const symbolStyle = canInteractSymbol
    ? { cursor: moving ? 'grabbing' : 'ns-resize' }
    : undefined;

  // 机械通气端点拖拽：全局监听指针移动/松开，实时吸附 5 分钟格点并提交新起止。
  useEffect(() => {
    if (!ventResize) return;
    const handleMove = (e: PointerEvent) => {
      if (e.pointerId !== ventResize.pointerId) return;
      const svg = ventSvgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      const vbW = svg.viewBox.baseVal.width || 1;
      const svgX = ((e.clientX - rect.left) / rect.width) * vbW;
      const cur = ventResize;
      let next = minAt(svgX, STEP_MIN);
      // 同一时间段只容许一条机械通气标记：拖动端点时按相邻区间边界钳制，
      // 左端不得越过左侧区间末端（需留 1 个采样格），右端不得越过右侧区间起点。
      const others = (ventilations || []).filter((v) => v.id !== cur.id);
      if (cur.edge === 'start') {
        next = Math.min(next, cur.endMin);
        let leftEnd: number | null = null;
        for (const o of others) {
          if (o.endMin < cur.endMin && (leftEnd === null || o.endMin > leftEnd)) {
            leftEnd = o.endMin;
          }
        }
        if (leftEnd !== null) next = Math.max(next, leftEnd + STEP_MIN);
        // 一个时间轴只能有一种呼吸：端点不得停在或跨过自主呼吸分钟（含起止，闭区间互斥）。
        let guard: number | null = null;
        for (const p of spontaneousMins || []) {
          if (p >= next && p <= cur.endMin && (guard === null || p > guard)) guard = p;
        }
        if (guard !== null) next = Math.max(next, guard + STEP_MIN);
        next = Math.min(next, cur.endMin);
      } else {
        next = Math.max(next, cur.startMin);
        let rightStart: number | null = null;
        for (const o of others) {
          if (o.startMin > cur.startMin && (rightStart === null || o.startMin < rightStart)) {
            rightStart = o.startMin;
          }
        }
        if (rightStart !== null) next = Math.min(next, rightStart - STEP_MIN);
        let guard: number | null = null;
        for (const p of spontaneousMins || []) {
          if (p >= cur.startMin && p <= next && (guard === null || p < guard)) guard = p;
        }
        if (guard !== null) next = Math.min(next, guard - STEP_MIN);
        next = Math.max(next, cur.startMin);
      }
      setVentResize((prev) =>
        prev && prev.pointerId === e.pointerId ? { ...prev, previewMin: next } : prev
      );
    };
    const handleUp = (e: PointerEvent) => {
      if (e.pointerId !== ventResize.pointerId) return;
      document.body.classList.remove('range-dragging');
      const { id, edge, startMin: oldStart, endMin: oldEnd, previewMin } = ventResize;
      const startMin = edge === 'start' ? Math.min(previewMin, oldEnd) : oldStart;
      const endMin = edge === 'end' ? Math.max(previewMin, oldStart) : oldEnd;
      setVentResize(null);
      onVentResizeCommit?.();
      if (startMin !== oldStart || endMin !== oldEnd) {
        const ok = onResizeVentRange?.({ id, startMin, endMin });
        if (ok !== false) {
          setSelectedVent({
            id,
            startMin,
            endMin,
            y: ventResize.y,
            frequency: ventResize.frequency,
          });
        }
      }
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [ventResize, ws, ventilations, spontaneousMins, onResizeVentRange, onVentResizeCommit]);

  const beginVentResize = (
    e: ReactPointerEvent<SVGGElement>,
    target: { id: string; startMin: number; endMin: number; y: number; frequency: number },
    edge: 'start' | 'end'
  ) => {
    if (!canInteractVent) return;
    e.stopPropagation();
    e.preventDefault();
    window.getSelection()?.removeAllRanges();
    ventSvgRef.current = e.currentTarget.ownerSVGElement;
    document.body.classList.add('range-dragging');
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 合成指针事件没有真实指针，忽略捕获失败。
    }
    setVentResize({
      pointerId: e.pointerId,
      id: target.id,
      edge,
      startMin: target.startMin,
      endMin: target.endMin,
      y: target.y,
      frequency: target.frequency,
      previewMin: edge === 'start' ? target.startMin : target.endMin,
    });
  };

  // 选中机械通气线后按 Delete / Backspace 删除；输入框聚焦时不拦截按键。
  useEffect(() => {
    if (!selectedVent || !canInteractVent || !onDeleteVentRange) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      const ok = onDeleteVentRange({ id: selectedVent.id });
      if (ok !== false) {
        setSelectedVent(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [selectedVent, canInteractVent, onDeleteVentRange]);

  // 机械通气线上下拖动：指针纵向位移反推通气频率 f（8~60），区间起止与横向位置锁定；
  // 未产生位移时按点击处理，切换选中态（选中后两端手柄可横向拉长/缩短）。
  const beginVentMove = (
    e: ReactPointerEvent<SVGElement>,
    run: { id: string; startMin: number; endMin: number; frequency: number; y: number }
  ) => {
    if (!canInteractVent) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    window.getSelection()?.removeAllRanges();
    const target = e.currentTarget;
    const svg = target.ownerSVGElement;
    if (!svg) return;
    const pointerId = e.pointerId;
    ventSvgRef.current = svg;
    document.body.classList.add('range-dragging');
    try {
      target.setPointerCapture(pointerId);
    } catch {
      // 合成指针事件没有真实指针，忽略捕获失败。
    }
    const drag = {
      id: run.id,
      startMin: run.startMin,
      endMin: run.endMin,
      originalFrequency: run.frequency,
      startClientY: e.clientY,
      moved: false,
      previewFrequency: run.frequency,
      previewY: run.y,
    };
    const handleMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      // 只认纵向位移：横向拖动不改变时间区间。
      if (!drag.moved && Math.abs(ev.clientY - drag.startClientY) < 3) return;
      drag.moved = true;
      const rect = svg.getBoundingClientRect();
      if (!rect.height) return;
      const vbH = svg.viewBox.baseVal.height || 1;
      const y = ((ev.clientY - rect.top) / rect.height) * vbH;
      const frequency = respRateFromY(y);
      drag.previewFrequency = frequency;
      drag.previewY = yFromRespRate(frequency);
      setVentPreview({ id: drag.id, frequency, y: drag.previewY });
    };
    const finish = (ev: PointerEvent, cancelled: boolean) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      document.body.classList.remove('range-dragging');
      try {
        if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
      } catch {
        // 忽略捕获释放失败。
      }
      setVentPreview(null);
      if (cancelled) return;
      if (drag.moved) {
        onVentResizeCommit?.();
        const frequencyChanged = drag.previewFrequency !== drag.originalFrequency;
        if (frequencyChanged) {
          onMoveVentFrequency?.({ id: drag.id, frequency: drag.previewFrequency });
        }
        setSelectedVent({
          id: drag.id,
          startMin: drag.startMin,
          endMin: drag.endMin,
          y: drag.previewY,
          frequency: drag.previewFrequency,
        });
      } else {
        setSelectedVent((prev) =>
          prev?.id === drag.id &&
          prev.startMin === drag.startMin &&
          prev.endMin === drag.endMin
            ? null
            : {
                id: drag.id,
                startMin: drag.startMin,
                endMin: drag.endMin,
                y: drag.previewY,
                frequency: drag.previewFrequency,
              }
        );
      }
    };
    const handleUp = (ev: PointerEvent) => finish(ev, false);
    const handleCancel = (ev: PointerEvent) => finish(ev, true);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
  };

  const buildPolylinePoints = (
    extractor: (d: VitalPoint) => number | null | undefined,
    yMapper: (v: number | null | undefined) => number
  ) =>
    pageVitals
      .filter((d) => hasVal(extractor(d)))
      .map((d) => `${xAt(d.min).toFixed(1)},${yMapper(extractor(d)).toFixed(1)}`)
      .join(' ');

  return (
    <>
      {/* SPO2 / ETCO2 / BIS 数值：落在格中心避免压竖线；单位已由行标签标注 */}
      {pageVitals.map((v) => {
        const halfColW = GRID_W / numCols / 2;
        const sx = Math.min(GRID_X + GRID_W - halfColW, xAt(v.min) + halfColW);
        return (
          <g key={`mon-vals-${v.min}`}>
            {hasVal(v.temp) && (
              <text x={sx} y={TEMP_Y + ROW_TEXT_DY} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#b91c1c">
                {v.temp}
              </text>
            )}
            {hasVal(v.spo2) && (
              <text x={sx} y={SPO2_Y + ROW_TEXT_DY} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#0369a1">
                {v.spo2}
              </text>
            )}
            {hasVal(v.etco2) && (
              <text x={sx} y={ETCO2_Y + ROW_TEXT_DY} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#0f766e">
                {v.etco2}
              </text>
            )}
            {hasVal(v.bis) && (
              <text x={sx} y={BIS_Y + ROW_TEXT_DY} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#4338ca">
                {v.bis}
              </text>
            )}
            {hasVal(v.tidalVolume) && (
              <text x={sx} y={TIDAL_Y + ROW_TEXT_DY} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#0e7490">
                {v.tidalVolume}
              </text>
            )}
            {hasVal(v.airwayPressure) && (
              <text x={sx} y={AIRWAY_Y + ROW_TEXT_DY} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#b45309">
                {v.airwayPressure}
              </text>
            )}
            {hasVal(v.peep) && (
              <text x={sx} y={PEEP_Y + ROW_TEXT_DY} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#7c3aed">
                {v.peep}
              </text>
            )}
          </g>
        );
      })}

      {/* 监测图例 */}
      {LEGEND_ROWS.map((item, idx) => {
        const ry = LEGEND_TOP_Y + LEGEND_ROW_H / 2 + idx * LEGEND_ROW_H;
        const brushable = isVitalMarkerKey(item.key) || isEventLegendKey(item.key);
        const clickable = isActivePage && brushable && !!onLegendMarkerClick;
        const active = clickable && activeLegendMarker === item.key;
        return (
          <g
            key={item.key}
            onClick={
              clickable
                ? (e) => {
                    e.stopPropagation();
                    onLegendMarkerClick?.(item.key);
                  }
                : undefined
            }
            style={clickable ? { cursor: 'pointer' } : undefined}
          >
            {/* 透明热区仅覆盖文字 + 符号本身：不再延伸到 GRID_X（0min 竖线），
                避免靠近 0min 落点/画曲线时误点图例项把画笔切走；选中态淡绿底仅编辑时可见 */}
            {clickable && (
              <rect
                x={LEFT_COL_W}
                y={ry - LEGEND_ROW_H / 2}
                width={LEGEND_SYMBOL_X + 10 - LEFT_COL_W}
                height={LEGEND_ROW_H}
                fill={active ? '#ccfbf1' : 'transparent'}
                className="no-print"
              >
                <title>{`点击选中${item.label}标记，再点画布曲线区放置`}</title>
              </rect>
            )}
            <text
              x={LEFT_COL_W + 5}
              y={ry + 3}
              fontSize={LABEL_FONT_SIZE}
              fontFamily={LABEL_FONT_FAMILY}
              fontWeight={LABEL_FONT_WEIGHT}
              fill={active ? '#0f766e' : '#0f172a'}
              {...fitLabelProps(item.label, LABEL_FONT_SIZE, LEGEND_LABEL_MAX_W)}
            >
              {item.label}
            </text>
            {item.symbolKind && <VitalSymbol kind={item.symbolKind} cx={LEGEND_SYMBOL_X} cy={ry} />}
            {item.textSym && (
              <text x={LEGEND_SYMBOL_X} y={ry + 3} textAnchor="middle" fontSize="9" fontWeight="bold" fill="#0f172a">
                {item.textSym}
              </text>
            )}
          </g>
        );
      })}

      {/* Y 轴刻度行线：24 行、行高 17px，全量程每行 10mmHg（0~240） */}
      {BP_TICKS.map((tick) => {
        const ty = yFromBpHr(tick);
        return (
          <g key={`bp-${tick}`}>
            <line
              x1={GRID_X}
              y1={ty}
              x2={AXIS_R_X}
              y2={ty}
              stroke="#475569"
              strokeWidth="0.6"
              strokeDasharray="4 3"
            />
            <text
              x={GRID_X - 2}
              y={ty + 3}
              textAnchor="end"
              fontSize={tick >= 100 ? 8 : 9}
              fill="#1e293b"
            >
              {tick}
            </text>
          </g>
        );
      })}
      {/* 无数字刻度：次刻度 10 的奇数倍（含 190/210/230）与边界 0/240，同款虚线只画线不标数字 */}
      {[...BP_MINOR_TICKS, ...BP_HIGH_TICKS, ...BP_BOUNDARY_TICKS].map((tick) => {
        const ty = yFromBpHr(tick);
        return (
          <line
            key={`bp-nolabel-${tick}`}
            x1={GRID_X}
            y1={ty}
            x2={AXIS_R_X}
            y2={ty}
            stroke="#475569"
            strokeWidth="0.6"
            strokeDasharray="4 3"
          />
        );
      })}

      {/* 机械通气：独立的区间记录，只带通气频率 f（次/分）；高度按呼吸次数刻度映射，
          沿区间平铺 ~~~ 并在起点标注 f=xx。点击 ~~~ 线选中，两端手柄可横向拖拽拉长/缩短。 */}
      {ventRuns.map((run) => {
        const clippedStart = Math.max(run.startMin, ws);
        const clippedEnd = Math.min(run.endMin, we);
        if (clippedStart > clippedEnd) return null;
        const x1 = xAt(clippedStart);
        const x2 = xAt(clippedEnd);
        const preview = ventPreview?.id === run.id ? ventPreview : null;
        const y = preview ? preview.y : run.y;
        const shownFrequency = preview ? preview.frequency : run.frequency;
        const isSelected =
          !ventResize &&
          selectedVent?.id === run.id &&
          selectedVent.startMin === run.startMin &&
          selectedVent.endMin === run.endMin;
        const clickable = canInteractVent;
        return (
          <g
            key={run.id}
            onPointerDown={clickable ? (e) => beginVentMove(e, run) : undefined}
            style={{ cursor: clickable ? 'pointer' : undefined }}
          >
            <title>{`机械通气 f=${run.frequency} 次/分：点击选中后显示红色 × 可删除；上下拖动调整 f，拖两端调整时段，或按 Delete 删除`}</title>
            {x2 - x1 < 4 ? (
              <text
                x={(x1 + x2) / 2}
                y={y + 3.5}
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                fill="#0284c7"
              >
                ~~~
              </text>
            ) : (
              /* 沿区间等距平铺 ~~~，视觉上连成一条水平线；跨度越大符号越多 */
              (() => {
                const count = Math.max(1, Math.round((x2 - x1) / 16));
                return Array.from({ length: count }, (_, i) => (
                  <text
                    key={i}
                    x={x1 + ((i + 0.5) * (x2 - x1)) / count}
                    y={y + 3.5}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="#0284c7"
                  >
                    ~~~
                  </text>
                ));
              })()
            )}
            <text
              x={Math.min(x1 + 3, GRID_X + GRID_W - 30)}
              y={y - 4}
              fontSize="12"
              fontWeight="700"
              fill="#0369a1"
            >
              f={shownFrequency}
            </text>
            {isSelected && (
              <line
                x1={x1}
                y1={y}
                x2={x2}
                y2={y}
                stroke="#0284c7"
                strokeWidth="1.2"
                strokeDasharray="3 2"
                opacity={0.85}
                pointerEvents="none"
              />
            )}
            {clickable && (
              <line
                x1={x1}
                y1={run.y}
                x2={x2}
                y2={run.y}
                stroke="transparent"
                strokeWidth={10}
                style={{ cursor: 'pointer' }}
              />
            )}
          </g>
        );
      })}

      {/* 机械通气选中态：两端圆形手柄，按住横向拖动调整起止分钟 */}
      {canInteractVent &&
        (() => {
          const target =
            ventResize ??
            (selectedVent && ventRuns.some((r) => r.id === selectedVent.id)
              ? selectedVent
              : null);
          if (!target) return null;
          const startMin = ventResize
            ? ventResize.edge === 'start'
              ? Math.min(ventResize.previewMin, ventResize.endMin)
              : ventResize.startMin
            : target.startMin;
          const endMin = ventResize
            ? ventResize.edge === 'end'
              ? Math.max(ventResize.previewMin, ventResize.startMin)
              : ventResize.endMin
            : target.endMin;
          const x1 = xAt(startMin);
          const x2 = xAt(endMin);
          const y = ventPreview?.id === target.id ? ventPreview.y : target.y;
          return (
            <g className="no-print">
              <line
                x1={x1}
                y1={y}
                x2={x2}
                y2={y}
                stroke="#0284c7"
                strokeWidth="1.2"
                strokeDasharray="3 2"
                opacity={0.85}
                pointerEvents="none"
              />
              {(['start', 'end'] as const).map((edge) => (
                <g
                  key={edge}
                  style={{ cursor: 'ew-resize' }}
                  onPointerDown={(e) => beginVentResize(e, target, edge)}
                  onClick={(e) => e.stopPropagation()}
                >
                  <circle
                    cx={edge === 'start' ? x1 : x2}
                    cy={y}
                    r={5}
                    fill="#ffffff"
                    stroke="#0284c7"
                    strokeWidth={1.6}
                  />
                  <line
                    x1={edge === 'start' ? x1 : x2}
                    y1={y - 3}
                    x2={edge === 'start' ? x1 : x2}
                    y2={y + 3}
                    stroke="#0284c7"
                    strokeWidth={1.4}
                    pointerEvents="none"
                  />
                  <title>{`拖动${edge === 'start' ? '左端' : '右端'}拉长或缩短`}</title>
                </g>
              ))}
            </g>
          );
        })()}

      {/* 折线 */}
      {pageVitals.length > 1 && (
        <>
          <polyline fill="none" stroke="#334155" strokeWidth="1" strokeDasharray="3,2" points={buildPolylinePoints((d) => d.sbp, yFromBpHr)} />
          <polyline fill="none" stroke="#475569" strokeWidth="1" strokeDasharray="2,2" points={buildPolylinePoints((d) => d.dbp, yFromBpHr)} />
          <polyline fill="none" stroke="#64748b" strokeWidth="0.9" points={buildPolylinePoints((d) => d.map, yFromBpHr)} />
          <polyline fill="none" stroke="#0f172a" strokeWidth="1.2" points={buildPolylinePoints((d) => d.hr, yFromBpHr)} />
        </>
      )}

      {/* 符号描记（v/^/星号/●）：点击回填录入面板、按住上下拖动只改数值（时间锁定；待放置画笔时让位给画布落点） */}
      {pageVitals.map((v) => {
        const cx = xAt(v.min);
        const wrap = (kind: VitalMarkerKey, value: number, node: ReactNode) => (
          <g
            key={`${kind}-${v.min}`}
            onPointerDown={canInteractSymbol ? (e) => beginSymbolDrag(e, kind, v.min, value) : undefined}
            onPointerMove={canInteractSymbol ? onSymbolPointerMove : undefined}
            onPointerUp={canInteractSymbol ? onSymbolPointerUp : undefined}
            onPointerCancel={canInteractSymbol ? onSymbolPointerCancel : undefined}
            style={symbolStyle}
            opacity={moving && moving.kind === kind && moving.fromMin === v.min ? 0.25 : undefined}
          >
            {canInteractSymbol && <circle cx={cx} cy={yFromBpHr(value)} r="5" fill="transparent" className="no-print" />}
            {node}
          </g>
        );
        return (
          <g key={`pts-${v.min}`}>
            {hasVal(v.sbp) && wrap('sbp', Number(v.sbp), <VitalSymbol kind="sbp" cx={cx} cy={yFromBpHr(v.sbp)} />)}
            {hasVal(v.dbp) && wrap('dbp', Number(v.dbp), <VitalSymbol kind="dbp" cx={cx} cy={yFromBpHr(v.dbp)} />)}
            {hasVal(v.map) && wrap('map', Number(v.map), <VitalSymbol kind="map" cx={cx} cy={yFromBpHr(v.map)} />)}
            {hasVal(v.hr) && wrap('hr', Number(v.hr), <VitalSymbol kind="hr" cx={cx} cy={yFromBpHr(v.hr)} />)}
          </g>
        );
      })}

      {/* 拖动中的符号预览：时间点锁定在同一竖线上，只变纵向数值；释放时才写入数据，打印时隐藏 */}
      {moving &&
        (() => {
          const cx = xAt(moving.toMin);
          const cy = yFromBpHr(moving.value);
          const top = MON_CHART_TOP_Y;
          const bottom = MON_Y + MON_H;
          return (
            <g key="moving-symbol" opacity="0.85" className="no-print">
              <line
                x1={cx}
                y1={top}
                x2={cx}
                y2={bottom}
                stroke="#0d9488"
                strokeWidth="0.7"
                strokeDasharray="3,2"
              />
              <VitalSymbol kind={moving.kind} cx={cx} cy={cy} />
              <circle cx={cx} cy={cy} r="6" fill="none" stroke="#0d9488" strokeWidth="0.8" />
              <text
                x={cx + 9}
                y={cy - 2}
                fontSize="9"
                fontWeight="600"
                fill="#0f766e"
                stroke="#ffffff"
                strokeWidth="2.5"
                paintOrder="stroke"
              >
                {moving.value}
              </text>
            </g>
          );
        })()}

      {/* 加速模式暂存落点：半透明符号 + 青色圈，仅本层渲染，不触发整页数据更新；打印时隐藏 */}
      {pendingPlacements?.map((p) => {
        if (p.min < ws || p.min > we) return null;
        const cx = xAt(p.min);
        const cy = yFromBpHr(p.value);
        return (
          <g key={`pending-${p.kind}-${p.min}`} opacity="0.6" className="no-print">
            <VitalSymbol kind={p.kind} cx={cx} cy={cy} />
            <circle cx={cx} cy={cy} r="6" fill="none" stroke="#0d9488" strokeWidth="0.8" />
          </g>
        );
      })}
    </>
  );
}
