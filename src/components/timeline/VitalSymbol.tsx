// frontend/src/components/timeline/VitalSymbol.tsx
// 生命体征与里程碑事件的图元描记。曲线层与图例、操作标记行共用同一套符号，
// 保证「图例符号 = 实际描记符号」，避免打印后图例与实际标记不一致。


export default function VitalSymbol({
  kind,
  cx,
  cy,
}: {
  kind: string;
  cx: number;
  cy: number;
}) {
  switch (kind) {
    case 'sbp':
      return (
        <polyline
          points={`${cx - 3.8},${cy - 3.5} ${cx},${cy + 3.2} ${cx + 3.8},${cy - 3.5}`}
          fill="none"
          stroke="#111827"
          strokeWidth="1.4"
        />
      );
    case 'dbp':
      return (
        <polyline
          points={`${cx - 3.8},${cy + 3.5} ${cx},${cy - 3.2} ${cx + 3.8},${cy + 3.5}`}
          fill="none"
          stroke="#111827"
          strokeWidth="1.4"
        />
      );
    case 'map':
      // 星号 *：水平线 + 两条对角线，共六条射线；与图例共用，保证打印一致。
      return (
        <g stroke="#111827" strokeWidth="1.2" strokeLinecap="round">
          <line x1={cx - 3.5} y1={cy} x2={cx + 3.5} y2={cy} />
          <line x1={cx - 3} y1={cy - 3} x2={cx + 3} y2={cy + 3} />
          <line x1={cx + 3} y1={cy - 3} x2={cx - 3} y2={cy + 3} />
        </g>
      );
    case 'hr':
      return <circle cx={cx} cy={cy} r="3.2" fill="#111827" />;
    case 'temp':
      return (
        <circle cx={cx} cy={cy} r="3.3" fill="#ffffff" stroke="#111827" strokeWidth="1.35" />
      );
    case 'anesthesia_start':
      return (
        <g stroke="#0f172a" strokeWidth="1.5">
          <line x1={cx - 4} y1={cy - 4} x2={cx + 4} y2={cy + 4} />
          <line x1={cx + 4} y1={cy - 4} x2={cx - 4} y2={cy + 4} />
        </g>
      );
    case 'intubation':
      return (
        <g stroke="#0f172a" strokeWidth="1.35" fill="#ffffff">
          <circle cx={cx} cy={cy} r="4.5" />
          <line x1={cx - 4.5} y1={cy} x2={cx + 4.5} y2={cy} />
        </g>
      );
    case 'extubation':
      return (
        <g stroke="#0f172a" strokeWidth="1.35" fill="#ffffff">
          <circle cx={cx} cy={cy} r="4.5" />
          <line x1={cx - 3.2} y1={cy + 3.2} x2={cx + 3.2} y2={cy - 3.2} />
        </g>
      );
    case 'surgery_start':
      return (
        <g>
          <circle cx={cx} cy={cy} r="4.5" fill="#ffffff" stroke="#0f172a" strokeWidth="1.35" />
          <circle cx={cx} cy={cy} r="1.6" fill="#0f172a" />
        </g>
      );
    case 'surgery_end':
      return (
        <g stroke="#0f172a" strokeWidth="1.3">
          <circle cx={cx} cy={cy} r="4.5" fill="#ffffff" />
          <line x1={cx - 3} y1={cy - 3} x2={cx + 3} y2={cy + 3} />
          <line x1={cx + 3} y1={cy - 3} x2={cx - 3} y2={cy + 3} />
        </g>
      );
    case 'spontaneous_breathing':
      // 空心圆：图例与画布共用，放大到可辨识尺寸，避免点画布落点后几乎看不见
      return (
        <circle cx={cx} cy={cy} r="3.6" fill="#ffffff" stroke="#0f172a" strokeWidth="1.6" />
      );
    default:
      return null;
  }
}
