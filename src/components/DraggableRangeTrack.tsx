// frontend/src/components/DraggableRangeTrack.tsx
import React, { useState } from 'react';
import type { RangeDragEdge } from '../hooks/useTimelineRangeDrag';
import { formatOffsetClock } from '../utils/recordUtils';
import { estimateLabelWidth } from '../utils/timelineGeometry';

export interface DraggableRangeTrackProps {
  x1: number;
  x2: number;
  y: number;
  color?: string;
  strokeWidth?: number;
  canDragStart: boolean; // 若区间从上一页跨页而来且起点不在本页，设为 false
  canDragEnd: boolean; // 若区间延续到下一页且终点不在本页，设为 false
  /** 端点短竖线是否绘制；默认跟随可拖拽状态，计时中线段禁用拖拽但仍需显示端点 */
  showStartCap?: boolean;
  showEndCap?: boolean;
  isDragging: boolean;
  startTimeStr: string;
  previewStartMin: number;
  previewEndMin: number;
  label?: string;
  labelX?: number; // 标签横坐标；不传则默认线段中点
  /** 计时中：在右端画一个实心点表示线段正在向「现在」延长 */
  liveEnd?: boolean;
  onStartDragEdge: (e: React.PointerEvent<SVGGraphicsElement>, edge: RangeDragEdge) => void;
  onStartDragMove?: (e: React.PointerEvent<SVGGraphicsElement>, anchorMin: number) => void;
  /** 点击线段或标签：跳转到录入面板对应记录 */
  onSegmentClick?: (e: React.MouseEvent<SVGGraphicsElement>) => void;
}

export const DraggableRangeTrack: React.FC<DraggableRangeTrackProps> = ({
  x1,
  x2,
  y,
  color = '#0f172a',
  strokeWidth = 1.6,
  canDragStart,
  canDragEnd,
  showStartCap = canDragStart,
  showEndCap = canDragEnd,
  isDragging,
  startTimeStr,
  previewStartMin,
  previewEndMin,
  label,
  labelX,
  liveEnd,
  onStartDragEdge,
  onStartDragMove,
  onSegmentClick,
}) => {
  const [hovered, setHovered] = useState(false);

  const safeX2 = Math.max(x1 + 2, x2);
  const midX = (x1 + safeX2) / 2;
  const textX = labelX ?? midX;
  const handleOpacity = isDragging ? 1 : hovered ? 0.9 : 0.25;

  return (
    <g
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      {/* 主横线 */}
      <line
        x1={x1}
        y1={y}
        x2={safeX2}
        y2={y}
        stroke={isDragging ? '#2563eb' : color}
        strokeWidth={isDragging ? strokeWidth + 0.6 : strokeWidth}
        onClick={onSegmentClick}
        style={{ cursor: onSegmentClick ? 'pointer' : undefined }}
      />

      {/* 计时中：右端实心点，区别于已封口的竖线端点 */}
      {liveEnd && <circle cx={safeX2} cy={y} r={2.6} fill={color} />}

      {/* 端点图形：用药与输液/输血统一画起止竖线（线段）；与能否拖拽解耦 */}
      {showStartCap && (
        <line x1={x1} y1={y - 4.5} x2={x1} y2={y + 4.5} stroke={color} strokeWidth={1.5} />
      )}
      {showEndCap && (
        <line
          x1={safeX2}
          y1={y - 4.5}
          x2={safeX2}
          y2={y + 4.5}
          stroke={color}
          strokeWidth={1.5}
        />
      )}

      {/* 透明加宽命中带：置于主横线之上，鼠标靠近整条线时触发 hover，按住中部可整体拖动线段 */}
      <line
        x1={x1}
        y1={y}
        x2={safeX2}
        y2={y}
        stroke="transparent"
        strokeWidth={14}
        className="no-print"
        style={{ cursor: onStartDragMove ? 'grab' : 'default' }}
        onPointerDown={
          onStartDragMove
            ? (e) => {
                // 命中带的屏幕包围盒即线段范围，按抓取位置换算成分钟锚点，整体平移时保持相对位置
                const box = e.currentTarget.getBoundingClientRect();
                const frac = box.width
                  ? Math.max(0, Math.min(1, (e.clientX - box.left) / box.width))
                  : 0;
                onStartDragMove(e, previewStartMin + frac * (previewEndMin - previewStartMin));
              }
            : undefined
        }
        onClick={onSegmentClick}
      />

      {/* 速率 / 剂量文本：写在线段上（形如 ---30---），不再悬在线段上方 */}
      {label && (
        <g className={label.startsWith('+') ? 'no-print' : undefined}>
          <rect
            x={textX - estimateLabelWidth(label) / 2 - 3}
            y={y - 7}
            width={estimateLabelWidth(label) + 6}
            height={14}
            fill="#ffffff"
            pointerEvents="none"
          />
          <text
            x={textX}
            y={y + 3.5}
            textAnchor="middle"
            fontSize={12}
            fill={isDragging ? '#2563eb' : color}
            style={{ cursor: onSegmentClick ? 'pointer' : 'default', userSelect: 'none' }}
            onClick={onSegmentClick}
          >
            {label}
          </text>
        </g>
      )}

      {/* 左端拖拽热区（仅屏幕交互可见，打印自动隐藏） */}
      {canDragStart && (
        <g
          className="no-print"
          style={{ cursor: 'ew-resize' }}
          onPointerDown={(e) => onStartDragEdge(e, 'start')}
        >
          <circle cx={x1} cy={y} r={9} fill="transparent" />
          <circle
            cx={x1}
            cy={y}
            r={hovered || isDragging ? 4.2 : 3}
            fill="#2563eb"
            stroke="#ffffff"
            strokeWidth={1}
            opacity={handleOpacity}
          />
        </g>
      )}

      {/* 右端拖拽热区（仅屏幕交互可见，打印自动隐藏） */}
      {canDragEnd && (
        <g
          className="no-print"
          style={{ cursor: 'ew-resize' }}
          onPointerDown={(e) => onStartDragEdge(e, 'end')}
        >
          <circle cx={safeX2} cy={y} r={9} fill="transparent" />
          <circle
            cx={safeX2}
            cy={y}
            r={hovered || isDragging ? 4.2 : 3}
            fill="#2563eb"
            stroke="#ffffff"
            strokeWidth={1}
            opacity={handleOpacity}
          />
        </g>
      )}

      {/* 拖拽时的实时时间提示气泡 */}
      {isDragging && (
        <g className="no-print" style={{ pointerEvents: 'none' }}>
          <rect
            x={midX - 58}
            y={y - 26}
            width={116}
            height={16}
            rx={4}
            fill="#1e293b"
          />
          <text
            x={midX}
            y={y - 15}
            textAnchor="middle"
            fontSize={11}
            fill="#ffffff"
          >
            {`${formatOffsetClock(startTimeStr, previewStartMin)}-${formatOffsetClock(
              startTimeStr,
              previewEndMin
            )} (${previewEndMin - previewStartMin}m)`}
          </text>
        </g>
      )}
    </g>
  );
};